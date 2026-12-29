/**
 * Cloudflare D1 实时内容融合脚本（前台全站）
 * ============================================================
 * 在首页 (/)、归档 (/archive/)、分类 (/categories/)、标签 (/tags/)、朋友圈 (/moments/)
 * 自动合并展示 Cloudflare D1 中新发布的文章与动态，实现「写完 0 秒全站可见」。
 *
 * 未绑定 D1 时接口返回 { enabled: false }，本脚本什么都不做，零副作用。
 */
(function () {
	"use strict";

	var cachedPostsPromise = null;

	function esc(s) {
		return String(s || "")
			.replace(/&/g, "&amp;")
			.replace(/</g, "&lt;")
			.replace(/>/g, "&gt;")
			.replace(/"/g, "&quot;");
	}

	function fetchD1Posts() {
		if (!cachedPostsPromise) {
			cachedPostsPromise = fetch("/api/d1/posts")
				.then(function (r) { return r.ok ? r.json() : null; })
				.then(function (d) {
					return d && d.enabled && Array.isArray(d.posts) ? d.posts : [];
				})
				.catch(function () { return []; });
		}
		return cachedPostsPromise;
	}

	async function hydrateHomePosts() {
		var path = location.pathname.replace(/\/+$/, "") || "/";
		if (path !== "/") return;
		var container = document.getElementById("post-list-container");
		if (!container || container.dataset.d1Hydrated === "1") return;

		var posts = await fetchD1Posts();
		if (!posts.length) return;
		container.dataset.d1Hydrated = "1";

		var existingHrefs = new Set();
		container.querySelectorAll('a[href*="/posts/"]').forEach(function (a) {
			var h = (a.getAttribute("href") || "").replace(/\/+$/, "");
			if (h) existingHrefs.add(h);
		});

		var frag = document.createDocumentFragment();
		var added = 0;

		posts.forEach(function (post) {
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
					'" class="w-full h-full object-cover transition duration-300 hover:scale-105" loading="lazy" onerror="this.parentElement.style.display=\'none\'" /></a>'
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
			var countEl = document.getElementById("bento-post-count");
			if (countEl && !countEl.dataset.d1Added) {
				countEl.dataset.d1Added = "1";
				var base = parseInt(countEl.textContent || "0", 10);
				if (!Number.isNaN(base)) countEl.textContent = String(base + added);
			}
		}
	}

	async function hydrateArchive() {
		var path = location.pathname.replace(/\/+$/, "");
		if (path !== "/archive") return;
		var main = document.getElementById("swup-container");
		if (!main || main.querySelector("#d1-archive-block")) return;

		var posts = await fetchD1Posts();
		if (!posts.length) return;

		var params = new URLSearchParams(location.search);
		var catFilter = (params.get("category") || "").trim();
		var tagFilter = (params.get("tag") || "").trim();
		var uncat = params.get("uncategorized") === "true";

		var matched = posts.filter(function (p) {
			if (catFilter && String(p.category || "").trim() !== catFilter) return false;
			if (uncat && String(p.category || "").trim() !== "") return false;
			if (tagFilter && !(p.tags || []).includes(tagFilter)) return false;
			return true;
		});
		if (!matched.length) return;

		var block = document.createElement("div");
		block.id = "d1-archive-block";
		block.className = "card-base px-6 md:px-8 py-5 mb-4";

		var heading = "最新发布（" + matched.length + " 篇）";
		if (catFilter) heading = "分类「" + catFilter + "」最新文章（" + matched.length + " 篇）";
		else if (tagFilter) heading = "标签 #" + tagFilter + " 最新文章（" + matched.length + " 篇）";

		var itemsHtml = matched
			.map(function (p) {
				var href = "/posts/" + p.slug.replace(/^\/+|\/+$/g, "") + "/";
				var date = String(p.published || "").slice(0, 10);
				var tags = (p.tags || []).map(function (t) { return "#" + esc(t); }).join(" ");
				return (
					'<a href="' +
					esc(href) +
					'" data-no-swup class="flex items-baseline justify-between gap-4 py-2.5 border-b border-dashed border-(--line-divider) last:border-b-0 group">' +
					'<span class="font-medium text-90 group-hover:text-(--primary) transition-colors truncate">' +
					esc(p.title) +
					"</span>" +
					'<span class="text-xs text-50 shrink-0">' +
					(tags ? tags + " · " : "") +
					esc(date) +
					"</span></a>"
				);
			})
			.join("");

		block.innerHTML =
			'<div class="text-sm font-bold text-(--primary) mb-2">' +
			esc(heading) +
			"</div><div>" +
			itemsHtml +
			"</div>";

		var firstCard = main.querySelector(".card-base");
		if (firstCard && firstCard.nextSibling) {
			main.insertBefore(block, firstCard.nextSibling);
		} else {
			main.insertBefore(block, main.firstChild);
		}
	}

	async function hydrateCategories() {
		var path = location.pathname.replace(/\/+$/, "");
		if (path !== "/categories") return;
		var main = document.getElementById("swup-container");
		if (!main || main.dataset.d1CatHydrated === "1") return;

		var posts = await fetchD1Posts();
		if (!posts.length) return;
		main.dataset.d1CatHydrated = "1";

		var counts = {};
		posts.forEach(function (p) {
			var c = String(p.category || "").trim();
			if (c) counts[c] = (counts[c] || 0) + 1;
		});

		var grid = main.querySelector(".grid");
		if (!grid) return;

		var existing = new Set();
		grid.querySelectorAll("h2").forEach(function (h2) {
			var name = (h2.textContent || "").trim();
			existing.add(name);
			if (counts[name]) {
				var pEl = h2.parentElement && h2.parentElement.querySelector("p");
				if (pEl) {
					var m = (pEl.textContent || "").match(/\d+/);
					if (m) {
						var nextNum = parseInt(m[0], 10) + counts[name];
						pEl.textContent = pEl.textContent.replace(m[0], String(nextNum));
					}
				}
			}
		});

		Object.keys(counts).forEach(function (name) {
			if (existing.has(name)) return;
			var a = document.createElement("a");
			a.href = "/archive/?category=" + encodeURIComponent(name);
			a.className = "card-base p-6 flex items-center gap-4 group onload-animation";
			a.innerHTML =
				'<div class="shrink-0 w-14 h-14 rounded-full bg-(--primary)/10 flex items-center justify-center text-(--primary) font-bold text-lg">' +
				esc(name.slice(0, 1)) +
				"</div>" +
				'<div class="flex-1 min-w-0">' +
				'<h2 class="text-lg font-bold text-90 line-clamp-2 group-hover:text-(--primary) transition-colors">' +
				esc(name) +
				"</h2>" +
				'<p class="text-sm text-30 mt-1">' +
				counts[name] +
				" 篇文章</p></div>";
			grid.appendChild(a);
		});
	}

	async function hydrateTags() {
		var path = location.pathname.replace(/\/+$/, "");
		if (path !== "/tags") return;
		var main = document.getElementById("swup-container");
		if (!main || main.dataset.d1TagHydrated === "1") return;

		var posts = await fetchD1Posts();
		if (!posts.length) return;
		main.dataset.d1TagHydrated = "1";

		var counts = {};
		posts.forEach(function (p) {
			(p.tags || []).forEach(function (t) {
				var k = String(t || "").trim();
				if (k) counts[k] = (counts[k] || 0) + 1;
			});
		});

		var wrap = main.querySelector(".flex.flex-wrap.gap-2\\.5");
		if (!wrap) return;

		var existing = new Set();
		wrap.querySelectorAll("a.tag-item").forEach(function (a) {
			var label = (a.querySelector(".font-medium")?.textContent || "").replace(/^#/, "").trim();
			existing.add(label);
			if (counts[label]) {
				var badge = a.querySelector(".tag-count-badge");
				if (badge) {
					var cur = parseInt(badge.textContent || "0", 10);
					if (!isNaN(cur)) badge.textContent = String(cur + counts[label]);
				}
			}
		});

		Object.keys(counts).forEach(function (tag) {
			if (existing.has(tag)) return;
			var a = document.createElement("a");
			a.href = "/archive/?tag=" + encodeURIComponent(tag);
			a.className =
				"tag-item group inline-flex items-center gap-1.5 rounded-lg h-8 text-sm px-3 transition-all duration-200 hover:scale-105 hover:shadow-md";
			a.style.setProperty("--tag-depth", "0.5");
			a.innerHTML =
				'<span class="font-medium"><span class="opacity-50">#</span>' +
				esc(tag) +
				'</span><span class="tag-count-badge text-xs font-bold px-1.5 rounded-md min-w-[1.5rem] text-center">' +
				counts[tag] +
				"</span>";
			wrap.appendChild(a);
		});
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
							'" alt="配图" class="w-full h-36 sm:h-44 rounded-lg object-cover" loading="lazy" />'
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
		hydrateArchive();
		hydrateCategories();
		hydrateTags();
		hydrateMoments();
	}

	if (document.readyState === "loading") {
		document.addEventListener("DOMContentLoaded", run);
	} else {
		run();
	}
	document.addEventListener("swup:content:replace", run);
	document.addEventListener("swup:page:view", run);
	window.addEventListener("popstate", function () {
		setTimeout(run, 80);
	});
})();
