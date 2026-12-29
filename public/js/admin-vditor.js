/**
 * 后台文章页增强模块：
 *   1. Vditor 现代编辑器（支持即时渲染 IR / 所见即所得 WYSIWYG / 分屏 SV，自动同步暗黑模式与图片上传）
 *   2. 精简写作界面（发布设置右侧抽屉 + 摘要胶囊 + 本地 .md 一键导入）
 *   3. Cloudflare D1 秒发模式（检测到 /api/d1/status 返回 enabled:true 即启用 0 秒上线）
 */
(function (global) {
	"use strict";

	var VDITOR_CDN = "https://cdn.jsdelivr.net/npm/vditor@3.10.8";
	var vditorInstance = null;
	var vditorReady = false;
	var syncingFromVditor = false;
	var d1Enabled = false;
	var d1PostsCache = [];

	function $(id) {
		return document.getElementById(id);
	}

	function isDark() {
		return document.documentElement.classList.contains("dark");
	}

	// ── 1. 发布设置抽屉 & 摘要胶囊 ──────────────────────────────
	function updateMetaPills() {
		var cat = ($("category-input")?.value || "").trim() || "未分类";
		var tags = ($("tags-input")?.value || "").trim();
		var date = ($("date-input")?.value || "").trim() || "今天";
		var isDraft = Boolean($("draft-input")?.checked);
		var cover = ($("cover-input")?.value || "").trim();

		var pillCat = $("pill-cat");
		var pillTags = $("pill-tags");
		var pillDate = $("pill-date");
		var pillDraft = $("pill-draft");
		var pillCover = $("pill-cover");

		if (pillCat) pillCat.textContent = "分类：" + cat;
		if (pillTags) pillTags.textContent = tags ? "标签：" + tags : "添加标签";
		if (pillDate) pillDate.textContent = date;
		if (pillDraft) {
			pillDraft.textContent = isDraft ? "草稿" : "公开";
			pillDraft.classList.toggle("is-draft", isDraft);
		}
		if (pillCover) pillCover.textContent = cover ? "已设封面" : "设置封面";
	}

	function openSettingsDrawer() {
		var drawer = $("post-settings-drawer");
		var mask = $("post-settings-mask");
		if (drawer) drawer.classList.add("open");
		if (mask) mask.classList.add("open");
	}

	function closeSettingsDrawer() {
		var drawer = $("post-settings-drawer");
		var mask = $("post-settings-mask");
		if (drawer) drawer.classList.remove("open");
		if (mask) mask.classList.remove("open");
	}

	function bindDrawerEvents() {
		["category-input", "tags-input", "date-input", "draft-input", "cover-input"].forEach(function (id) {
			var el = $(id);
			if (!el) return;
			el.addEventListener("input", updateMetaPills);
			el.addEventListener("change", updateMetaPills);
		});
		document.addEventListener("keydown", function (e) {
			if (e.key === "Escape") closeSettingsDrawer();
		});
		updateMetaPills();
	}

	// ── 2. 本地 .md 文件一键导入 ───────────────────────────────
	function parseFrontmatter(text) {
		var fm = {};
		var body = text;
		var match = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
		if (!match) return { fm: fm, body: body };
		body = match[2] || "";
		var lines = match[1].split(/\r?\n/);
		lines.forEach(function (line) {
			var m = line.match(/^([a-zA-Z0-9_-]+)\s*:\s*(.*)$/);
			if (!m) return;
			var key = m[1].trim();
			var val = m[2].trim().replace(/^["']|["']$/g, "");
			fm[key] = val;
		});
		return { fm: fm, body: body };
	}

	function importLocalMdFile(file) {
		if (!file) return;
		var reader = new FileReader();
		reader.onload = function () {
			var raw = String(reader.result || "");
			var parsed = parseFrontmatter(raw);
			var fm = parsed.fm;
			var fallbackTitle = file.name.replace(/\.(md|mdx|txt)$/i, "");
			if ($("title-input")) $("title-input").value = fm.title || fallbackTitle;
			if ($("category-input") && fm.category) $("category-input").value = fm.category;
			if ($("description-input") && fm.description) $("description-input").value = fm.description;
			if ($("date-input") && fm.published) $("date-input").value = String(fm.published).slice(0, 10);
			if ($("cover-input") && fm.image) $("cover-input").value = fm.image;
			if ($("draft-input") && fm.draft !== undefined) $("draft-input").checked = fm.draft === "true";
			if ($("tags-input") && fm.tags) {
				var cleanTags = fm.tags.replace(/^\[|\]$/g, "").replace(/["']/g, "");
				$("tags-input").value = cleanTags;
			}
			setEditorValue(parsed.body.trim());
			updateMetaPills();
			if (typeof global.refreshDerived === "function") global.refreshDerived();
			if (typeof global.toast === "function") global.toast("已导入 " + file.name, "ok");
		};
		reader.readAsText(file, "utf-8");
	}

	// ── 3. Vditor 现代编辑器集成（失败自动回退原 textarea） ──────
	function setEditorValue(val) {
		var ta = $("content-input");
		if (ta) {
			ta.value = val || "";
			ta.dispatchEvent(new Event("input", { bubbles: true }));
		}
		if (vditorInstance && vditorReady && !syncingFromVditor) {
			try {
				vditorInstance.setValue(val || "");
			} catch (e) {}
		}
	}

	function getEditorValue() {
		if (vditorInstance && vditorReady) {
			try {
				return vditorInstance.getValue();
			} catch (e) {}
		}
		return $("content-input")?.value || "";
	}

	function loadVditorAssets(cb) {
		if (global.Vditor) return cb(true);
		var css = document.createElement("link");
		css.rel = "stylesheet";
		css.href = VDITOR_CDN + "/dist/index.css";
		document.head.appendChild(css);

		var js = document.createElement("script");
		js.src = VDITOR_CDN + "/dist/index.min.js";
		js.onload = function () { cb(Boolean(global.Vditor)); };
		js.onerror = function () { cb(false); };
		document.head.appendChild(js);
	}

	function mountVditor() {
		var host = $("vditor-host");
		var fallback = $("editor-container");
		var ta = $("content-input");
		if (!host || !ta) return;

		loadVditorAssets(function (ok) {
			if (!ok || !global.Vditor) {
				// CDN 加载失败：无缝回退原 textarea 编辑器
				host.classList.add("hidden");
				if (fallback) fallback.classList.remove("hidden");
				return;
			}

			var dark = isDark();
			vditorInstance = new global.Vditor("vditor-host", {
				value: ta.value || "",
				mode: "ir", // 即时渲染（类 Typora），工具栏支持一键切 WYSIWYG / SV
				minHeight: 520,
				placeholder: "直接开始写文章… 支持拖拽/粘贴图片、Markdown 快捷键、大纲与所见即所得切换",
				theme: dark ? "dark" : "classic",
				preview: {
					theme: { current: dark ? "dark" : "light" },
					hljs: { style: dark ? "github-dark" : "github" },
				},
				cache: { enable: false }, // 本地草稿由页面自身的 WBEditor.draftStore 统一管理
				counter: { enable: true, type: "text" },
				outline: { enable: false, position: "right" },
				toolbar: [
					"headings", "bold", "italic", "strike", "|",
					"list", "ordered-list", "check", "quote", "code", "inline-code", "|",
					"link", "table", "upload", "|",
					"undo", "redo", "|",
					"edit-mode", "outline", "fullscreen",
				],
				upload: {
					accept: "image/*",
					handler: function (files) {
						if (!files || !files.length) return null;
						if (typeof global.uploadBodyImageFile === "function") {
							Array.from(files).forEach(function (f) {
								global.uploadBodyImageFile(f, function (mdSnippet) {
									if (vditorInstance && vditorReady) {
										vditorInstance.insertValue("\n" + mdSnippet + "\n");
									}
								});
							});
							return null;
						}
						// 兼容旧版：调用页面已有上传按钮
						var input = $("body-file");
						if (input && typeof DataTransfer !== "undefined") {
							var dt = new DataTransfer();
							dt.items.add(files[0]);
							input.files = dt.files;
							input.dispatchEvent(new Event("change"));
						}
						return null;
					},
				},
				after: function () {
					vditorReady = true;
					if (fallback) fallback.classList.add("hidden");
					host.classList.remove("hidden");
					if (ta.value && vditorInstance.getValue() !== ta.value) {
						vditorInstance.setValue(ta.value);
					}
				},
				input: function (val) {
					syncingFromVditor = true;
					ta.value = val;
					ta.dispatchEvent(new Event("input", { bubbles: true }));
					syncingFromVditor = false;
				},
			});

			// 监听页面暗黑模式切换，同步 Vditor 主题
			var obs = new MutationObserver(function () {
				if (!vditorInstance || !vditorReady) return;
				var d = isDark();
				vditorInstance.setTheme(d ? "dark" : "classic", d ? "dark" : "light", d ? "github-dark" : "github");
			});
			obs.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });

			// 劫持 textarea.value 赋值（编辑已有文章 / 清空新建 / 恢复草稿时自动同步到 Vditor）
			var proto = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value");
			if (proto && proto.set && proto.get) {
				Object.defineProperty(ta, "value", {
					get: function () {
						return proto.get.call(this);
					},
					set: function (v) {
						proto.set.call(this, v);
						if (!syncingFromVditor && vditorInstance && vditorReady) {
							try {
								if (vditorInstance.getValue() !== String(v || "")) {
									vditorInstance.setValue(String(v || ""));
								}
							} catch (e) {}
						}
					},
				});
			}
		});
	}

	// ── 4. Cloudflare D1 秒发模式 ──────────────────────────────
	async function probeD1() {
		var badge = $("d1-mode-badge");
		var d1Btn = $("d1-publish-btn");
		try {
			var res = await fetch("/api/d1/status");
			var data = await res.json();
			d1Enabled = Boolean(data && data.enabled);
		} catch (e) {
			d1Enabled = false;
		}
		if (badge) {
			if (d1Enabled) {
				badge.textContent = "⚡ 秒发已就绪 (Cloudflare D1)";
				badge.className = "meta-pill is-d1-on";
				badge.title = "点击「秒发上线」无需等待 Cloudflare 重建，0 秒生效";
			} else {
				badge.textContent = "仓库模式（绑定 D1 可开启秒发）";
				badge.className = "meta-pill";
				badge.title = "在 Cloudflare 控制台为 firefly Worker 绑定名为 DB 的 D1 数据库即可开启秒发";
			}
		}
		if (d1Btn) {
			d1Btn.classList.toggle("hidden", !d1Enabled);
		}
		if (d1Enabled) {
			await loadD1PostFromQuery();
		}
	}

	async function savePostToD1() {
		if (!d1Enabled) {
			if (typeof global.toast === "function") {
				global.toast("尚未在 Cloudflare 绑定 D1 数据库（变量名 DB）", "err");
			}
			return;
		}
		var title = ($("title-input")?.value || "").trim();
		var body = getEditorValue().trim();
		if (!title) { global.toast?.("请填写标题", "err"); return; }
		if (!body) { global.toast?.("请填写正文", "err"); return; }

		var slug = typeof global.ensureSlug === "function"
			? global.ensureSlug()
			: (($("slug-input")?.value || "").trim() || ("post-" + Date.now()));
		var category = ($("category-input")?.value || "").trim();
		var tags = ($("tags-input")?.value || "")
			.split(/[,，]/)
			.map(function (t) { return t.trim(); })
			.filter(Boolean);
		var published = ($("date-input")?.value || "").trim() || new Date().toISOString().slice(0, 10);
		var description = ($("description-input")?.value || "").trim();
		var image = ($("cover-input")?.value || "").trim();
		var draft = Boolean($("draft-input")?.checked);

		var btn = $("d1-publish-btn");
		if (btn) { btn.disabled = true; btn.textContent = "秒发中…"; }
		try {
			var res = await fetch("/api/d1/posts", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					slug: slug,
					title: title,
					content: body,
					description: description,
					category: category,
					tags: tags,
					image: image,
					published: published,
					draft: draft,
				}),
			});
			var data = await res.json();
			if (!res.ok) throw new Error(data.error || ("HTTP " + res.status));
			global.toast?.(draft ? "已秒存为草稿 ✓" : "已秒发上线 ✓ 无需等待构建", "ok");
			var viewBtn = $("view-post-btn");
			if (viewBtn) {
				viewBtn.href = "/posts/" + slug + "/";
				viewBtn.classList.remove("hidden");
			}
			var editBar = $("edit-bar");
			if (editBar) editBar.classList.remove("hidden");
			if (typeof global.clearDraft === "function") global.clearDraft();
			if (typeof global.markClean === "function") global.markClean();
		} catch (e) {
			global.toast?.("秒发失败：" + e.message, "err");
		} finally {
			if (btn) { btn.disabled = false; btn.textContent = "⚡ 秒发上线"; }
		}
	}

	async function loadD1PostFromQuery() {
		try {
			var params = new URLSearchParams(location.search);
			var slug = params.get("edit");
			if (!slug) return;
			var res = await fetch("/api/d1/posts/" + encodeURIComponent(slug));
			if (!res.ok) return;
			var data = await res.json();
			var p = data && data.post;
			if (!p) return;
			if ($("title-input")) $("title-input").value = p.title || "";
			if ($("slug-input")) $("slug-input").value = p.slug || "";
			if ($("category-input")) $("category-input").value = p.category || "";
			if ($("tags-input")) $("tags-input").value = (p.tags || []).join(", ");
			if ($("date-input")) $("date-input").value = String(p.published || "").slice(0, 10);
			if ($("description-input")) $("description-input").value = p.description || "";
			if ($("cover-input")) $("cover-input").value = p.image || "";
			if ($("draft-input")) $("draft-input").checked = Boolean(p.draft);
			setEditorValue(p.content || "");
			updateMetaPills();
			if (typeof global.refreshDerived === "function") global.refreshDerived();
			global.toast?.("已载入 D1 文章：" + p.title, "ok");
		} catch (e) {}
	}

	// 导出给页面按钮使用
	global.WBPostsPro = {
		openSettings: openSettingsDrawer,
		closeSettings: closeSettingsDrawer,
		updateMetaPills: updateMetaPills,
		importMd: function () { $("import-md-file")?.click(); },
		saveToD1: savePostToD1,
		setEditorValue: setEditorValue,
		getEditorValue: getEditorValue,
		isD1Enabled: function () { return d1Enabled; },
	};

	function init() {
		bindDrawerEvents();
		mountVditor();
		probeD1();

		var mdFile = $("import-md-file");
		if (mdFile) {
			mdFile.addEventListener("change", function () {
				if (mdFile.files && mdFile.files[0]) {
					importLocalMdFile(mdFile.files[0]);
					mdFile.value = "";
				}
			});
		}

		// 标题栏支持拖拽 .md 文件直接导入
		var card = $("editor-card");
		if (card) {
			card.addEventListener("dragover", function (e) {
				if (e.dataTransfer && Array.from(e.dataTransfer.items || []).some(function (it) { return it.kind === "file"; })) {
					e.preventDefault();
				}
			});
			card.addEventListener("drop", function (e) {
				var files = e.dataTransfer && e.dataTransfer.files;
				if (!files || !files.length) return;
				var f = files[0];
				if (/\.(md|mdx)$/i.test(f.name)) {
					e.preventDefault();
					e.stopPropagation();
					importLocalMdFile(f);
				}
			});
		}
	}

	if (document.readyState === "loading") {
		document.addEventListener("DOMContentLoaded", init);
	} else {
		init();
	}
})(window);
