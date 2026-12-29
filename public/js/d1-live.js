/**
 * Cloudflare D1 实时内容融合脚本（前台）
 * ============================================================
 * 当你在后台用「秒发模式（Cloudflare D1）」发布新文章或朋友圈时，
 * 静态 HTML 尚未重新构建。本脚本在首页和朋友圈页轻量拉取 /api/d1/*，
 * 把最新的 D1 文章/动态无缝置顶合并进列表，实现「写完刷新即见」。
 *
 * 未绑定 D1 时接口返回 { enabled: false }，本脚本什么都不做，零副作用。
 */
(function () {
	"use strict";

	function esc(s) {
		return String(s || "")
			.replace(/&/g, "&amp;")
			.replace(/</g, "&lt;")
			.replace(/>/g, "&gt;")
			.replace(/"/g, "&quot;");
	}

	async function hydrateHomePosts() {
		var path = location.pathname.replace(/\/+$/, "") || "/";
		if (path !== "/") return;
		var container = document.getElementById("post-list-container");
		if (!container || container.dataset.d1Hydrated === "1") return;

		try {
			var res = await fetch("/api/d1/posts");
			if (!res.ok) return;
			var data = await res.json();
			if (!data || !data.enabled || !Array.isArray(data.posts) || data.posts.length === 0) return;

			container.dataset.d1Hydrated = "1";

			// 收集静态页已有的文章链接，避免重复
			var existingHrefs = new Set();
			container.querySelectorAll('a[href*="/posts/"]').forEach(function (a) {
				var h = (a.getAttribute("href") || "").replace(/\/+$/, "");
				if (h) existingHrefs.add(h);
			});

			var frag = document.createDocumentFragment();
			var added = 0;

			data.posts.forEach(function (post) {
				var href = "/posts/" + post.slug.replace(/^\/+|\/+$/g, "") + "/";
				if (existingHrefs.has(href.replace(/\/+$/, ""))) return;

				var card = document.createElement("div");
				card.className =
					"card-base flex flex-col w-full rounded-(--radius-large) overflow-hidden relative onload-animation";
				card.dataset.d1Post = post.slug;

				var dateStr = String(post.published || "").slice(0, 10);
				var tagsHtml = (post.tags || [])
					.slice(0, 4)
					.map(function (t) {
						return (
							'<span class="text-xs px-2 py-0.5 rounded-md bg-(--btn-regular-bg) text-(--btn-content)">#' +
							esc(t) +
							"</span>"
						);
					})
					.join("");

				var coverHtml = post.image
					? '<a href="' +
						esc(href) +
						'" data-no-swup class="block w-full aspect-[2/1] overflow-hidden"><img src="' +
						esc(post.image) +
						'" alt="' +
						esc(post.title) +
						'" class="w-full h-full object-cover transition duration-300 hover:scale-105" loading="lazy" /></a>'
					: "";

				card.innerHTML =
					coverHtml +
					'<div class="p-5 flex flex-col gap-2.5">' +
					'<div class="flex items-center gap-2 text-xs text-50">' +
					'<span class="px-1.5 py-0.5 rounded bg-(--primary)/15 text-(--primary) font-medium">新发布</span>' +
					"<span>" +
					esc(dateStr) +
					"</span>" +
					(post.category ? "<span>· " + esc(post.category) + "</span>" : "") +
					"</div>" +
					'<a href="' +
					esc(href) +
					'" data-no-swup class="text-xl font-bold text-90 hover:text-(--primary) transition-colors line-clamp-2">' +
					esc(post.title) +
					"</a>" +
					(post.description
						? '<p class="text-sm text-75 line-clamp-2 m-0">' + esc(post.description) + "</p>"
						: "") +
					(tagsHtml ? '<div class="flex flex-wrap gap-1.5 mt-1">' + tagsHtml + "</div>" : "") +
					"</div>";

				frag.appendChild(card);
				added++;
			});

			if (added > 0) {
				container.insertBefore(frag, container.firstChild);
			}
		} catch (e) {
			// 静默降级，不影响静态内容
		}
	}

	async function hydrateMoments() {
		var path = location.pathname.replace(/\/+$/, "");
		if (path !== "/moments") return;
		var list =
			document.querySelector(".moments-list") ||
			document.querySelector("[data-moments-list]") ||
			document.getElementById("moments-list");
		if (!list || list.dataset.d1Hydrated === "1") return;

		try {
			var res = await fetch("/api/d1/moments");
			if (!res.ok) return;
			var data = await res.json();
			if (!data || !data.enabled || !Array.isArray(data.moments) || data.moments.length === 0) return;

			list.dataset.d1Hydrated = "1";
			var frag = document.createDocumentFragment();
			data.moments.forEach(function (m) {
				var item = document.createElement("div");
				item.className = "card-base p-5 mb-4 rounded-(--radius-large)";
				item.dataset.d1Moment = m.id;
				var timeStr = String(m.published || "").replace("T", " ").slice(0, 16);
				var imgsHtml = (m.images || [])
					.map(function (src) {
						return (
							'<img src="' +
							esc(src) +
							'" alt="配图" class="rounded-lg max-h-60 object-cover" loading="lazy" />'
						);
					})
					.join("");
				item.innerHTML =
					'<div class="text-xs text-50 mb-2 flex items-center gap-2">' +
					(m.pinned ? '<span class="text-(--primary) font-semibold">置顶</span>' : "") +
					"<span>" +
					esc(timeStr) +
					"</span></div>" +
					'<div class="text-90 whitespace-pre-wrap leading-relaxed">' +
					esc(m.content) +
					"</div>" +
					(imgsHtml ? '<div class="grid grid-cols-2 sm:grid-cols-3 gap-2 mt-3">' + imgsHtml + "</div>" : "");
				frag.appendChild(item);
			});
			list.insertBefore(frag, list.firstChild);
		} catch (e) {
			// 静默降级
		}
	}

	function run() {
		hydrateHomePosts();
		hydrateMoments();
	}

	if (document.readyState === "loading") {
		document.addEventListener("DOMContentLoaded", run);
	} else {
		run();
	}
	document.addEventListener("swup:content:replace", run);
	document.addEventListener("swup:page:view", run);
})();
