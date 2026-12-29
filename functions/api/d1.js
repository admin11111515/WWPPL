/**
 * Cloudflare D1 实时内容接口（文章 + 朋友圈）
 * ============================================================
 * 目标：写完立刻上线（0 秒生效），免等 2~4 分钟 Cloudflare 全站静态重建，
 * 且完全跑在 Cloudflare Workers + D1 免费层上，不需要任何服务器。
 *
 * 启用方式（只需一步）：
 *   Cloudflare 控制台 → Workers & Pages → firefly → Settings → Bindings
 *   新增 D1 Database 绑定，Variable name 填 `DB` 即可。
 *   首次请求会自动建表，无需手动跑 migration。
 *
 * 未绑定 `DB` 时：
 *   - GET /api/d1/status 返回 { enabled: false }
 *   - GET /api/d1/posts 和 /api/d1/moments 返回空数组（前台零报错）
 *   - 后台自动回退到原有的 GitHub 仓库写入模式
 */

import { json, verifySession } from "./_lib/session.js";

let schemaReady = false;

async function ensureSchema(db) {
	if (schemaReady) return;
	await db.batch([
		db.prepare(`
			CREATE TABLE IF NOT EXISTS posts (
				slug TEXT PRIMARY KEY,
				title TEXT NOT NULL,
				content TEXT NOT NULL DEFAULT '',
				description TEXT NOT NULL DEFAULT '',
				category TEXT NOT NULL DEFAULT '',
				tags TEXT NOT NULL DEFAULT '[]',
				image TEXT NOT NULL DEFAULT '',
				published TEXT NOT NULL,
				updated TEXT NOT NULL,
				draft INTEGER NOT NULL DEFAULT 0
			)
		`),
		db.prepare(`
			CREATE INDEX IF NOT EXISTS idx_posts_published
			ON posts(draft, published DESC)
		`),
		db.prepare(`
			CREATE TABLE IF NOT EXISTS moments (
				id TEXT PRIMARY KEY,
				content TEXT NOT NULL,
				images TEXT NOT NULL DEFAULT '[]',
				tags TEXT NOT NULL DEFAULT '[]',
				pinned INTEGER NOT NULL DEFAULT 0,
				published TEXT NOT NULL
			)
		`),
		db.prepare(`
			CREATE INDEX IF NOT EXISTS idx_moments_published
			ON moments(pinned DESC, published DESC)
		`),
		db.prepare(`
			CREATE TABLE IF NOT EXISTS images (
				id TEXT PRIMARY KEY,
				name TEXT NOT NULL DEFAULT '',
				mime TEXT NOT NULL DEFAULT 'image/webp',
				size INTEGER NOT NULL DEFAULT 0,
				data TEXT NOT NULL,
				created TEXT NOT NULL
			)
		`),
		db.prepare(`
			CREATE TABLE IF NOT EXISTS comments (
				id TEXT PRIMARY KEY,
				path TEXT NOT NULL,
				nick TEXT NOT NULL,
				qq TEXT NOT NULL DEFAULT '',
				website TEXT NOT NULL DEFAULT '',
				content TEXT NOT NULL,
				reply_to TEXT NOT NULL DEFAULT '',
				reply_nick TEXT NOT NULL DEFAULT '',
				is_admin INTEGER NOT NULL DEFAULT 0,
				created TEXT NOT NULL
			)
		`),
		db.prepare(`
			CREATE INDEX IF NOT EXISTS idx_comments_path
			ON comments(path, created DESC)
		`),
	]);
	schemaReady = true;
}

function safeJsonArray(raw) {
	if (Array.isArray(raw)) return raw;
	try {
		const parsed = JSON.parse(raw || "[]");
		return Array.isArray(parsed) ? parsed : [];
	} catch {
		return [];
	}
}

function normalizePostRow(row) {
	if (!row) return null;
	return {
		slug: row.slug,
		title: row.title,
		content: row.content,
		description: row.description || "",
		category: row.category || "",
		tags: safeJsonArray(row.tags),
		image: row.image || "",
		published: row.published,
		updated: row.updated,
		draft: Boolean(row.draft),
		source: "d1",
	};
}

function normalizeMomentRow(row) {
	if (!row) return null;
	return {
		id: row.id,
		content: row.content,
		images: safeJsonArray(row.images),
		tags: safeJsonArray(row.tags),
		pinned: Boolean(row.pinned),
		published: row.published,
		source: "d1",
	};
}

export async function getD1PostBySlug(env, slug, includeDraft = false) {
	if (!env?.DB || !slug) return null;
	await ensureSchema(env.DB);
	const sql = includeDraft
		? "SELECT * FROM posts WHERE slug = ? LIMIT 1"
		: "SELECT * FROM posts WHERE slug = ? AND draft = 0 LIMIT 1";
	const row = await env.DB.prepare(sql).bind(slug).first();
	return normalizePostRow(row);
}

export async function listPublishedD1Posts(env, limit = 30) {
	if (!env?.DB) return [];
	await ensureSchema(env.DB);
	const { results } = await env.DB.prepare(
		"SELECT * FROM posts WHERE draft = 0 ORDER BY published DESC LIMIT ?",
	)
		.bind(limit)
		.all();
	return (results || []).map(normalizePostRow);
}

const commentCooldown = new Map();

export async function handleD1Api(request, env) {
	const url = new URL(request.url);
	const subpath = url.pathname.replace(/^\/api\/d1\/?/, "").replace(/\/+$/, "");
	const method = request.method.toUpperCase();
	const hasDb = Boolean(env?.DB);

	// 1. 状态探针
	if (subpath === "status" && method === "GET") {
		if (!hasDb) return json({ enabled: false, r2: Boolean(env?.MEDIA) });
		try {
			await ensureSchema(env.DB);
			return json({ enabled: true, r2: Boolean(env?.MEDIA) });
		} catch (e) {
			return json({ enabled: false, r2: Boolean(env?.MEDIA), error: e?.message || String(e) });
		}
	}

	// 未绑定 D1 时，读接口返回空列表，写接口提示 503
	if (!hasDb) {
		if (method === "GET") {
			if (subpath === "posts") return json({ enabled: false, posts: [] });
			if (subpath === "moments") return json({ enabled: false, moments: [] });
			return json({ enabled: false, error: "D1 未绑定" }, 404);
		}
		return json(
			{
				error:
					"尚未在 Cloudflare 绑定 D1 数据库（变量名 DB）。请先在控制台绑定后再使用秒发模式。",
			},
			503,
		);
	}

	await ensureSchema(env.DB);

	// 2. 文章接口：/api/d1/posts 或 /api/d1/posts/:slug
	if (subpath === "posts" || subpath.startsWith("posts/")) {
		const slugParam = subpath === "posts"
			? ""
			: decodeURIComponent(subpath.slice("posts/".length));

		if (method === "GET") {
			const authed = await verifySession(request, env);
			const includeDraft = authed && url.searchParams.get("all") === "1";

			if (slugParam) {
				const post = await getD1PostBySlug(env, slugParam, authed);
				if (!post) return json({ error: "文章不存在" }, 404);
				return json({ post });
			}

			const sql = includeDraft
				? "SELECT * FROM posts ORDER BY published DESC, updated DESC"
				: "SELECT slug, title, description, category, tags, image, published, updated, draft FROM posts WHERE draft = 0 ORDER BY published DESC, updated DESC";
			const { results } = await env.DB.prepare(sql).all();
			return new Response(
				JSON.stringify({
					enabled: true,
					posts: (results || []).map(normalizePostRow),
				}),
				{
					status: 200,
					headers: {
						"Content-Type": "application/json",
						"Cache-Control": includeDraft ? "no-store" : "public, max-age=15",
						"X-Content-Type-Options": "nosniff",
					},
				},
			);
		}

		// 写操作必须校验后台登录态
		if (!(await verifySession(request, env))) {
			return json({ error: "unauthorized" }, 401);
		}

		if (method === "POST" || method === "PUT") {
			let body;
			try {
				body = await request.json();
			} catch {
				return json({ error: "请求体不是合法 JSON" }, 400);
			}
			const slug = String(body.slug || slugParam || "")
				.trim()
				.replace(/^\/+|\/+$/g, "");
			const title = String(body.title || "").trim();
			if (!slug || !title) {
				return json({ error: "标题和路径（slug）不能为空" }, 400);
			}
			if (slug.includes("..")) {
				return json({ error: "路径格式不合法" }, 400);
			}

			const nowIso = new Date().toISOString();
			const published = String(body.published || nowIso.slice(0, 10)).trim();
			const tags = Array.isArray(body.tags)
				? body.tags.map((t) => String(t).trim()).filter(Boolean)
				: String(body.tags || "")
						.split(/[,，]/)
						.map((t) => t.trim())
						.filter(Boolean);

			await env.DB.prepare(
				`INSERT INTO posts (slug, title, content, description, category, tags, image, published, updated, draft)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
				 ON CONFLICT(slug) DO UPDATE SET
				   title = excluded.title,
				   content = excluded.content,
				   description = excluded.description,
				   category = excluded.category,
				   tags = excluded.tags,
				   image = excluded.image,
				   published = excluded.published,
				   updated = excluded.updated,
				   draft = excluded.draft`,
			)
				.bind(
					slug,
					title,
					String(body.content || ""),
					String(body.description || "").trim(),
					String(body.category || "").trim(),
					JSON.stringify(tags),
					String(body.image || "").trim(),
					published,
					nowIso,
					body.draft ? 1 : 0,
				)
				.run();

			return json({ ok: true, slug, updated: nowIso });
		}

		if (method === "DELETE") {
			if (!slugParam) return json({ error: "缺少文章路径" }, 400);
			await env.DB.prepare("DELETE FROM posts WHERE slug = ?").bind(slugParam).run();
			return json({ ok: true, slug: slugParam });
		}

		return json({ error: "method not allowed" }, 405);
	}

	// 3. 朋友圈动态接口：/api/d1/moments 或 /api/d1/moments/:id
	if (subpath === "moments" || subpath.startsWith("moments/")) {
		const idParam = subpath === "moments"
			? ""
			: decodeURIComponent(subpath.slice("moments/".length));

		if (method === "GET") {
			const { results } = await env.DB.prepare(
				"SELECT * FROM moments ORDER BY pinned DESC, published DESC",
			).all();
			return new Response(
				JSON.stringify({
					enabled: true,
					moments: (results || []).map(normalizeMomentRow),
				}),
				{
					status: 200,
					headers: {
						"Content-Type": "application/json",
						"Cache-Control": "public, max-age=15",
						"X-Content-Type-Options": "nosniff",
					},
				},
			);
		}

		if (!(await verifySession(request, env))) {
			return json({ error: "unauthorized" }, 401);
		}

		if (method === "POST" || method === "PUT") {
			let body;
			try {
				body = await request.json();
			} catch {
				return json({ error: "请求体不是合法 JSON" }, 400);
			}
			const content = String(body.content || "").trim();
			if (!content) return json({ error: "动态内容不能为空" }, 400);
			const id =
				String(body.id || idParam || "").trim() ||
				`m_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
			const published = String(body.published || new Date().toISOString()).trim();
			const images = Array.isArray(body.images)
				? body.images.map((x) => String(x).trim()).filter(Boolean)
				: [];
			const tags = Array.isArray(body.tags)
				? body.tags.map((x) => String(x).trim()).filter(Boolean)
				: [];

			await env.DB.prepare(
				`INSERT INTO moments (id, content, images, tags, pinned, published)
				 VALUES (?, ?, ?, ?, ?, ?)
				 ON CONFLICT(id) DO UPDATE SET
				   content = excluded.content,
				   images = excluded.images,
				   tags = excluded.tags,
				   pinned = excluded.pinned,
				   published = excluded.published`,
			)
				.bind(
					id,
					content,
					JSON.stringify(images),
					JSON.stringify(tags),
					body.pinned ? 1 : 0,
					published,
				)
				.run();

			return json({ ok: true, id, published });
		}

		if (method === "DELETE") {
			if (!idParam) return json({ error: "缺少动态 ID" }, 400);
			await env.DB.prepare("DELETE FROM moments WHERE id = ?").bind(idParam).run();
			return json({ ok: true, id: idParam });
		}

		return json({ error: "method not allowed" }, 405);
	}

	// 4. Cloudflare R2 唯一图床（wwppl-media，10 GB 免费 + 0 流量费）：
	//    GET    /api/d1/img/:id    → 公开读取 R2 图片（1 年 CDN 缓存）
	//    GET    /api/d1/images     → 后台列出 R2 已上传图片
	//    POST   /api/d1/images     → 后台上传图片到 R2（单张上限 10 MB，按内容哈希去重）
	//    DELETE /api/d1/images/:id → 后台从 R2 删除图片
	if (subpath.startsWith("img/") && method === "GET") {
		const rawId = decodeURIComponent(subpath.slice("img/".length));
		const id = rawId.replace(/\.[a-z0-9]+$/i, "");
		if (!id) return new Response("Not Found", { status: 404 });
		if (!env?.MEDIA) return new Response("R2 Not Configured", { status: 503 });

		const r2Obj = (await env.MEDIA.get(rawId)) || (await env.MEDIA.get(id));
		if (r2Obj) {
			const headers = new Headers();
			r2Obj.writeHttpMetadata(headers);
			if (!headers.has("Content-Type")) headers.set("Content-Type", "image/webp");
			headers.set("Cache-Control", "public, max-age=31536000, immutable");
			headers.set("X-Content-Type-Options", "nosniff");
			if (r2Obj.httpEtag) headers.set("ETag", r2Obj.httpEtag);
			return new Response(r2Obj.body, { status: 200, headers });
		}

		// 若存在建 R2 前遗留在 D1 里的旧图，首次读取时自动迁入 R2 并清空 D1 里的 base64
		const row = await env.DB.prepare(
			"SELECT mime, data FROM images WHERE id = ? AND data != '' LIMIT 1",
		)
			.bind(id)
			.first();
		if (!row || !row.data) return new Response("Not Found", { status: 404 });
		const binStr = atob(row.data);
		const bytes = new Uint8Array(binStr.length);
		for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
		const mime = row.mime || "image/webp";
		const ext = mime.split("/")[1]?.replace("jpeg", "jpg") || "webp";
		await env.MEDIA.put(`${id}.${ext}`, bytes, {
			httpMetadata: {
				contentType: mime,
				cacheControl: "public, max-age=31536000, immutable",
			},
		}).catch(() => {});
		await env.DB.prepare("UPDATE images SET data = '' WHERE id = ?")
			.bind(id)
			.run()
			.catch(() => {});
		return new Response(bytes, {
			status: 200,
			headers: {
				"Content-Type": mime,
				"Cache-Control": "public, max-age=31536000, immutable",
				"X-Content-Type-Options": "nosniff",
			},
		});
	}

	if (subpath === "images" || subpath.startsWith("images/")) {
		const idParam = subpath === "images"
			? ""
			: decodeURIComponent(subpath.slice("images/".length)).replace(/\.[a-z0-9]+$/i, "");

		if (!(await verifySession(request, env))) {
			return json({ error: "unauthorized" }, 401);
		}

		if (method === "GET") {
			const { results } = await env.DB.prepare(
				"SELECT id, name, mime, size, created FROM images ORDER BY created DESC LIMIT 200",
			).all();
			const list = (results || []).map((r) => {
				const ext = (r.mime || "image/webp").split("/")[1]?.replace("jpeg", "jpg") || "webp";
				return {
					id: r.id,
					name: r.name,
					mime: r.mime,
					size: r.size,
					created: r.created,
					url: `/api/d1/img/${r.id}.${ext}`,
				};
			});
			return json({ enabled: true, r2: Boolean(env?.MEDIA), images: list });
		}

		if (method === "POST") {
			if (!env?.MEDIA) {
				return json({ error: "未绑定 Cloudflare R2（MEDIA）存储桶" }, 503);
			}
			let body;
			try {
				body = await request.json();
			} catch {
				return json({ error: "请求体不是合法 JSON" }, 400);
			}
			const base64 = String(body.data || "").replace(/^data:[^;]+;base64,/, "").trim();
			const mime = String(body.mime || "image/webp").trim();
			const name = String(body.name || "image.webp").trim().slice(0, 120);
			if (!base64) return json({ error: "缺少图片数据" }, 400);
			if (!/^image\/(webp|png|jpeg|jpg|gif|avif)$/i.test(mime)) {
				return json({ error: "不支持的图片格式" }, 400);
			}
			const approxBytes = Math.floor((base64.length * 3) / 4);
			if (approxBytes > 10 * 1024 * 1024) {
				return json({ error: "单张图片不能超过 10 MB" }, 413);
			}

			// 按内容 SHA-256 前 16 位做 ID，同图自动去重
			const digest = await crypto.subtle.digest(
				"SHA-256",
				new TextEncoder().encode(base64),
			);
			const id = Array.from(new Uint8Array(digest))
				.slice(0, 8)
				.map((b) => b.toString(16).padStart(2, "0"))
				.join("");
			const ext = mime.split("/")[1].replace("jpeg", "jpg");
			const key = `${id}.${ext}`;
			const created = new Date().toISOString();

			const binStr = atob(base64);
			const bytes = new Uint8Array(binStr.length);
			for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
			await env.MEDIA.put(key, bytes, {
				httpMetadata: {
					contentType: mime,
					cacheControl: "public, max-age=31536000, immutable",
				},
			});
			// D1 仅存轻量索引（不存图片二进制）
			await env.DB.prepare(
				`INSERT OR IGNORE INTO images (id, name, mime, size, data, created)
				 VALUES (?, ?, ?, ?, '', ?)`,
			)
				.bind(id, name, mime, bytes.length, created)
				.run();

			return json({
				ok: true,
				id,
				name,
				size: bytes.length,
				storage: "r2",
				url: `/api/d1/img/${key}`,
			});
		}

		if (method === "DELETE") {
			if (!idParam) return json({ error: "缺少图片 ID" }, 400);
			if (env?.MEDIA) {
				const row = await env.DB.prepare("SELECT mime FROM images WHERE id = ? LIMIT 1")
					.bind(idParam)
					.first();
				const ext = (row?.mime || "image/webp").split("/")[1]?.replace("jpeg", "jpg") || "webp";
				await env.MEDIA.delete(`${idParam}.${ext}`).catch(() => {});
			}
			await env.DB.prepare("DELETE FROM images WHERE id = ?").bind(idParam).run();
			return json({ ok: true, id: idParam });
		}

		return json({ error: "method not allowed" }, 405);
	}

	// 5. 自建国内直连评论系统：/api/d1/comments 或 /api/d1/comments/:id
	if (subpath === "comments" || subpath.startsWith("comments/")) {
		const idParam = subpath === "comments"
			? ""
			: decodeURIComponent(subpath.slice("comments/".length));

		if (method === "GET") {
			const isAdmin = await verifySession(request, env);
			const allMode = url.searchParams.get("all") === "1";
			if (allMode) {
				if (!isAdmin) return json({ error: "unauthorized" }, 401);
				const { results } = await env.DB.prepare(
					"SELECT id, path, nick, qq, website, content, reply_to, reply_nick, is_admin, created FROM comments ORDER BY created DESC LIMIT 120",
				).all();
				const list = (results || []).map((r) => ({
					id: r.id,
					path: r.path,
					nick: r.nick,
					qq: r.qq || "",
					website: r.website || "",
					content: r.content,
					replyTo: r.reply_to || "",
					replyNick: r.reply_nick || "",
					isAdmin: Boolean(r.is_admin),
					created: r.created,
				}));
				return json({ enabled: true, isAdmin: true, comments: list });
			}

			const pagePath = (url.searchParams.get("path") || "/")
				.trim()
				.replace(/\/+$/, "") || "/";
			const { results } = await env.DB.prepare(
				"SELECT id, path, nick, qq, website, content, reply_to, reply_nick, is_admin, created FROM comments WHERE path = ? ORDER BY created DESC LIMIT 200",
			)
				.bind(pagePath)
				.all();
			const list = (results || []).map((r) => ({
				id: r.id,
				path: r.path,
				nick: r.nick,
				qq: r.qq || "",
				website: r.website || "",
				content: r.content,
				replyTo: r.reply_to || "",
				replyNick: r.reply_nick || "",
				isAdmin: Boolean(r.is_admin),
				created: r.created,
			}));
			return new Response(
				JSON.stringify({ enabled: true, isAdmin, comments: list }),
				{
					status: 200,
					headers: {
						"Content-Type": "application/json",
						"Cache-Control": "no-store",
						"X-Content-Type-Options": "nosniff",
					},
				},
			);
		}

		if (method === "POST") {
			let body;
			try {
				body = await request.json();
			} catch {
				return json({ error: "请求体不是合法 JSON" }, 400);
			}
			// 蜜罐防机器人：隐藏字段有值直接拦截
			if (body.hp && String(body.hp).trim() !== "") {
				return json({ error: "请求被拒绝" }, 400);
			}
			const hasAdminSession = await verifySession(request, env);
			if (!hasAdminSession) {
				const ip = request.headers.get("CF-Connecting-IP") || "anon";
				const lastAt = commentCooldown.get(ip) || 0;
				const nowMs = Date.now();
				if (nowMs - lastAt < 10000) {
					return json({ error: "发言太快了，请 10 秒后再试" }, 429);
				}
				commentCooldown.set(ip, nowMs);
				if (commentCooldown.size > 500) commentCooldown.clear();
			}
			const pagePath = String(body.path || "/")
				.trim()
				.replace(/\/+$/, "") || "/";
			const nick = String(body.nick || "").trim().slice(0, 30);
			const content = String(body.content || "").trim().slice(0, 1500);
			if (!nick) return json({ error: "请填写昵称" }, 400);
			if (!content) return json({ error: "评论内容不能为空" }, 400);

			// 提取纯数字 QQ（支持直接填 QQ 号或 xxx@qq.com）用于自动头像
			const rawContact = String(body.qq || body.email || "").trim();
			const qqMatch = rawContact.match(/^([1-9]\d{4,11})(?:@qq\.com)?$/i);
			const qq = qqMatch ? qqMatch[1] : "";

			let website = String(body.website || "").trim().slice(0, 200);
			if (website && !/^https?:\/\//i.test(website)) {
				website = `https://${website}`;
			}
			try {
				if (website) new URL(website);
			} catch {
				website = "";
			}

			const replyTo = String(body.replyTo || "").trim().slice(0, 64);
			const replyNick = String(body.replyNick || "").trim().slice(0, 30);
			const isAdmin = hasAdminSession && Boolean(body.asAdmin) ? 1 : 0;
			const id = `c_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
			const created = new Date().toISOString();

			await env.DB.prepare(
				`INSERT INTO comments (id, path, nick, qq, website, content, reply_to, reply_nick, is_admin, created)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			)
				.bind(id, pagePath, nick, qq, website, content, replyTo, replyNick, isAdmin, created)
				.run();

			return json({
				ok: true,
				comment: {
					id,
					path: pagePath,
					nick,
					qq,
					website,
					content,
					replyTo,
					replyNick,
					isAdmin: Boolean(isAdmin),
					created,
				},
			});
		}

		if (method === "DELETE") {
			if (!(await verifySession(request, env))) {
				return json({ error: "unauthorized" }, 401);
			}
			if (!idParam) return json({ error: "缺少评论 ID" }, 400);
			await env.DB.prepare("DELETE FROM comments WHERE id = ?").bind(idParam).run();
			return json({ ok: true, id: idParam });
		}

		return json({ error: "method not allowed" }, 405);
	}

	return json({ error: "not found" }, 404);
}
