/**
 * Cloudflare Worker 入口
 * ============================================================
 * 本站线上是「Worker + 静态资源 + 可选 Cloudflare D1」形态，完全零服务器：
 *   1. /api/d1/*  → Cloudflare D1 实时读写（写完秒上线，免等全站重建）
 *   2. /api/auth/*, /api/github/*, /api/contributions → 原有后台与统计接口
 *   3. /posts/<slug>/ → 静态层命中直接返回；若静态还没重建（404）则查 D1，
 *      命中即实时渲染文章页（HTTP 200），真正做到「写完立刻可访问」。
 */

import { onRequest as apiMiddleware } from "../functions/api/_middleware.js";
import { json, verifySession } from "../functions/api/_lib/session.js";
import { onRequest as login } from "../functions/api/auth/login.js";
import { onRequest as logout } from "../functions/api/auth/logout.js";
import { onRequest as status } from "../functions/api/auth/status.js";
import { onRequest as contributions } from "../functions/api/contributions.js";
import { getD1PostBySlug, handleD1Api, listPublishedD1Posts } from "../functions/api/d1.js";
import { onRequest as githubProxy } from "../functions/api/github/[[path]].js";
import { onRequest as meting } from "../functions/api/meting.js";
import { onRequest as weather } from "../functions/api/weather.js";

/** 需要服务端处理的接口 —— 精确路径，一一对应 */
const API_ROUTES = {
	"/api/auth/login": login,
	"/api/auth/logout": logout,
	"/api/auth/status": status,
	"/api/contributions": contributions,
	"/api/weather": weather,
	"/api/meting": meting,
	"/api/meting/": meting,
};

const GITHUB_PREFIX = "/api/github";
const D1_PREFIX = "/api/d1";

function pagesContext(request, env, next) {
	return {
		request,
		env,
		params: {},
		data: {},
		next: next || (() => json({ error: "not found" }, 404)),
	};
}

async function handleApi(request, env) {
	const { pathname } = new URL(request.url);

	// D1 实时读写接口（文章 & 朋友圈）
	if (pathname === D1_PREFIX || pathname.startsWith(`${D1_PREFIX}/`)) {
		return handleD1Api(request, env);
	}

	// /api/github 下面全是仓库读写，先过登录校验再转发
	if (pathname === GITHUB_PREFIX || pathname.startsWith(`${GITHUB_PREFIX}/`)) {
		return apiMiddleware(
			pagesContext(request, env, () => githubProxy(pagesContext(request, env))),
		);
	}

	const handler = API_ROUTES[pathname];
	if (handler) return handler(pagesContext(request, env));

	return null;
}

function escapeHtml(str) {
	return String(str || "")
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&#39;");
}

/**
 * 为尚未经过静态构建的新 D1 文章即时渲染完整文章页。
 * 复用博客的色相(--hue)与暗黑模式状态，客户端再用 marked 渲染完整 Markdown。
 */
function renderD1PostHtml(post) {
	const title = escapeHtml(post.title);
	const desc = escapeHtml(post.description || post.title);
	const dateStr = escapeHtml(String(post.published || "").slice(0, 10));
	const cat = escapeHtml(post.category || "");
	const tagsHtml = (post.tags || [])
		.map((t) => `<span class="tag">#${escapeHtml(t)}</span>`)
		.join("");
	const coverHtml = post.image
		? `<img class="cover" src="${escapeHtml(post.image)}" alt="${title}" loading="eager" />`
		: "";
	// 把原文安全塞进 application/json，避免 </script> 注入
	const rawContentJson = JSON.stringify(post.content || "").replace(/</g, "\\u003c");

	return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title} - WWPPL Blog</title>
  <meta name="description" content="${desc}" />
  <link rel="icon" href="/favicon/favicon.ico" />
  <script>
    (function(){
      var t = localStorage.getItem("theme") || "system";
      var dark = t === "dark" || (t === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
      if (dark) document.documentElement.classList.add("dark");
      var hue = localStorage.getItem("hue") || "270";
      document.documentElement.style.setProperty("--hue", hue);
    })();
  </script>
  <style>
    :root { --hue: 270; --primary: oklch(0.62 0.16 var(--hue)); --bg: #f6f7fb; --card: #ffffff; --text: #1f2328; --muted: #656d76; --line: rgba(0,0,0,0.08); }
    html.dark { --bg: #12141a; --card: #1b1e27; --text: #e6edf3; --muted: #8b949e; --line: rgba(255,255,255,0.1); }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif; background: var(--bg); color: var(--text); line-height: 1.8; }
    .topbar { position: sticky; top: 0; z-index: 10; backdrop-filter: blur(12px); background: color-mix(in oklab, var(--card) 82%, transparent); border-bottom: 1px solid var(--line); }
    .topbar-in { max-width: 860px; margin: 0 auto; padding: 0.75rem 1.25rem; display: flex; align-items: center; justify-content: space-between; }
    .topbar a { color: var(--text); text-decoration: none; font-weight: 600; font-size: 0.9375rem; }
    .topbar a:hover { color: var(--primary); }
    .wrap { max-width: 860px; margin: 1.75rem auto 4rem; padding: 0 1rem; }
    article { background: var(--card); border: 1px solid var(--line); border-radius: 1rem; padding: clamp(1.25rem, 4vw, 2.5rem); box-shadow: 0 8px 30px -16px rgba(0,0,0,0.15); }
    .cover { width: 100%; max-height: 420px; object-fit: cover; border-radius: 0.75rem; margin-bottom: 1.5rem; }
    h1 { margin: 0 0 0.75rem; font-size: clamp(1.5rem, 3.5vw, 2.15rem); line-height: 1.3; }
    .meta { display: flex; flex-wrap: wrap; gap: 0.625rem 1rem; color: var(--muted); font-size: 0.875rem; margin-bottom: 1.5rem; padding-bottom: 1rem; border-bottom: 1px solid var(--line); }
    .tag { background: color-mix(in oklab, var(--primary) 12%, transparent); color: var(--primary); padding: 0.1rem 0.55rem; border-radius: 999px; font-size: 0.8125rem; }
    .prose img { max-width: 100%; border-radius: 0.5rem; height: auto; }
    .prose pre { background: #161822; color: #e6edf3; padding: 1rem; border-radius: 0.625rem; overflow-x: auto; font-size: 0.875rem; }
    .prose code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 0.9em; }
    .prose :not(pre) > code { background: color-mix(in oklab, var(--primary) 12%, transparent); padding: 0.15rem 0.35rem; border-radius: 0.25rem; }
    .prose blockquote { margin: 1rem 0; padding: 0.5rem 1rem; border-left: 3px solid var(--primary); background: color-mix(in oklab, var(--primary) 6%, transparent); border-radius: 0 0.5rem 0.5rem 0; }
    .prose a { color: var(--primary); }
    .prose h2, .prose h3 { margin-top: 1.75rem; }
    .prose table { width: 100%; border-collapse: collapse; margin: 1rem 0; }
    .prose th, .prose td { border: 1px solid var(--line); padding: 0.5rem 0.75rem; text-align: left; }
  </style>
</head>
<body>
  <header class="topbar">
    <div class="topbar-in">
      <a href="/">← 返回 WWPPL Blog</a>
      <a href="/admin/posts/?edit=${encodeURIComponent(post.slug)}">编辑此文</a>
    </div>
  </header>
  <main class="wrap">
    <article>
      ${coverHtml}
      <h1>${title}</h1>
      <div class="meta">
        <span>发布于 ${dateStr}</span>
        ${cat ? `<span>分类：${cat}</span>` : ""}
        ${post.draft ? `<span class="tag">草稿预览</span>` : ""}
        ${tagsHtml}
      </div>
      <div class="prose" id="d1-post-body"></div>
    </article>
  </main>
  <script id="d1-post-raw" type="application/json">${rawContentJson}</script>
  <script>
    (function(){
      var raw = JSON.parse(document.getElementById("d1-post-raw").textContent || '""');
      var el = document.getElementById("d1-post-body");
      function renderFallback(md) {
        return md
          .replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;")
          .replace(/^### (.+)$/gm,"<h3>$1</h3>")
          .replace(/^## (.+)$/gm,"<h2>$1</h2>")
          .replace(/^# (.+)$/gm,"<h1>$1</h1>")
          .replace(/!\\[([^\\]]*)\\]\\(([^)]+)\\)/g,'<img src="$2" alt="$1" />')
          .replace(/\\[([^\\]]+)\\]\\(([^)]+)\\)/g,'<a href="$2" target="_blank" rel="noopener">$1</a>')
          .replace(/\\*\\*(.+?)\\*\\*/g,"<strong>$1</strong>")
          .replace(/\\n\\n/g,"</p><p>");
      }
      var s = document.createElement("script");
      s.src = "https://cdn.jsdelivr.net/npm/marked/marked.min.js";
      s.onload = function(){ el.innerHTML = window.marked ? window.marked.parse(raw) : "<p>" + renderFallback(raw) + "</p>"; };
      s.onerror = function(){ el.innerHTML = "<p>" + renderFallback(raw) + "</p>"; };
      document.head.appendChild(s);
    })();
  </script>
</body>
</html>`;
}

/**
 * 优先复用 Astro 构建出的全站主题壳子页（/posts/live/index.html），
 * 把 D1 文章的真实标题、摘要、日期、字数与正文 JSON 替换进去。
 * 这样秒发文章拥有与静态文章 100% 一致的导航栏、壁纸、侧边栏、字体与排版。
 */
async function renderD1PostResponse(request, env, post) {
	const title = escapeHtml(post.title);
	const desc = escapeHtml(post.description || post.title);
	const dateStr = escapeHtml(String(post.published || "").slice(0, 10));
	const words = String(post.content || "").replace(/\s+/g, "").length;
	const minutes = Math.max(1, Math.round(words / 300));
	const postJson = JSON.stringify(post).replace(/</g, "\\u003c");

	try {
		const tplRes = await env.ASSETS.fetch(
			new URL("/posts/live/index.html", request.url).toString(),
		);
		if (tplRes.ok) {
			let html = await tplRes.text();
			html = html
				.replaceAll("__D1_TITLE__", title)
				.replaceAll("__D1_DESC__", desc)
				.replaceAll("__D1_DATE__", dateStr)
				.replaceAll("__D1_WORDS__", String(words))
				.replaceAll("2026-01-01", dateStr)
				.replaceAll("0 字", `${words} 字`)
				.replaceAll("1 分钟", `${minutes} 分钟`)
				.replace("__D1_POST_JSON__", postJson);
			return new Response(html, {
				status: 200,
				headers: {
					"Content-Type": "text/html; charset=utf-8",
					"Cache-Control": post.draft ? "no-store" : "public, max-age=15",
					"X-Content-Type-Options": "nosniff",
				},
			});
		}
	} catch {
		// 模板不存在时退回下方简洁版兜底
	}

	return new Response(renderD1PostHtml(post), {
		status: 200,
		headers: {
			"Content-Type": "text/html; charset=utf-8",
			"Cache-Control": post.draft ? "no-store" : "public, max-age=15",
			"X-Content-Type-Options": "nosniff",
		},
	});
}

async function notFoundPage(request, env) {
	const page = await env.ASSETS.fetch(new URL("/404.html", request.url).toString());
	if (page.ok) {
		return new Response(page.body, { status: 404, headers: page.headers });
	}
	return new Response("Not Found", { status: 404 });
}

export default {
	async fetch(request, env) {
		const { pathname } = new URL(request.url);

		if (pathname === "/api" || pathname.startsWith("/api/")) {
			const response = await handleApi(request, env);
			if (response) return response;
		}

		const response = await env.ASSETS.fetch(request);

		// 动态将 Cloudflare D1 新文章合并进 /rss.xml，避免 RSS 订阅漏掉秒发文章
		if (pathname === "/rss.xml" && response.ok && env?.DB) {
			try {
				const d1Posts = await listPublishedD1Posts(env, 25);
				if (d1Posts.length > 0) {
					let xml = await response.text();
					const origin = new URL(request.url).origin;
					const itemsXml = d1Posts
						.filter((p) => !xml.includes(`/posts/${p.slug}/`))
						.map((p) => {
							const link = `${origin}/posts/${encodeURIComponent(p.slug)}/`;
							const pub = new Date(p.published || Date.now()).toUTCString();
							return `<item><title>${escapeHtml(p.title)}</title><link>${link}</link><guid isPermaLink="true">${link}</guid><description>${escapeHtml(p.description || p.title)}</description><pubDate>${pub}</pubDate></item>`;
						})
						.join("");
					if (itemsXml) {
						xml = xml.includes("<item>")
							? xml.replace("<item>", `${itemsXml}<item>`)
							: xml.replace("</channel>", `${itemsXml}</channel>`);
					}
					return new Response(xml, {
						status: 200,
						headers: {
							"Content-Type": "application/xml; charset=utf-8",
							"Cache-Control": "public, max-age=300",
						},
					});
				}
			} catch {
				// 失败直接返回静态 RSS
			}
		}

		if (response.status === 404) {
			// 新发在 Cloudflare D1 的文章：静态层 404 时直接套用全站主题壳子实时渲染
			if (pathname.startsWith("/posts/") && env?.DB) {
				const slug = decodeURIComponent(
					pathname.replace(/^\/posts\//, "").replace(/\/+$/, ""),
				);
				if (slug && slug !== "live") {
					const authed = await verifySession(request, env);
					const post = await getD1PostBySlug(env, slug, authed);
					if (post) {
						return renderD1PostResponse(request, env, post);
					}
				}
			}
			return notFoundPage(request, env);
		}
		return response;
	},
};
