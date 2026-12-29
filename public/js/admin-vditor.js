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
			if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && String(e.key || "").toLowerCase() === "s") {
				e.preventDefault();
				if (d1Enabled) {
					savePostToD1();
				} else {
					var pubBtn = $("publish-btn");
					if (pubBtn && !pubBtn.disabled) pubBtn.click();
				}
			}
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

	// ── 2.5. 客户端自动压图（WebP ≤ 1600px）+ D1 秒传图床 ─────────
	function fileToDataUrl(file) {
		return new Promise(function (resolve, reject) {
			var r = new FileReader();
			r.onload = function () { resolve(String(r.result || "")); };
			r.onerror = function () { reject(new Error("读取图片失败")); };
			r.readAsDataURL(file);
		});
	}

	async function compressImage(file) {
		// GIF 保留动图不重绘（只要不超过 1MB）
		if (file.type === "image/gif" && file.size <= 1024 * 1024) {
			var raw = await fileToDataUrl(file);
			return { data: raw, mime: "image/gif", name: file.name || "image.gif" };
		}
		var dataUrl = await fileToDataUrl(file);
		return new Promise(function (resolve) {
			var img = new Image();
			img.onload = function () {
				var maxW = 1600;
				var w = img.naturalWidth || img.width;
				var h = img.naturalHeight || img.height;
				if (w > maxW) {
					h = Math.round((h * maxW) / w);
					w = maxW;
				}
				var canvas = document.createElement("canvas");
				canvas.width = w;
				canvas.height = h;
				var ctx = canvas.getContext("2d");
				ctx.drawImage(img, 0, 0, w, h);
				var out = canvas.toDataURL("image/webp", 0.82);
				var mime = "image/webp";
				if (!out.startsWith("data:image/webp")) {
					out = canvas.toDataURL("image/jpeg", 0.85);
					mime = "image/jpeg";
				}
				resolve({ data: out, mime: mime, name: file.name || "image.webp" });
			};
			img.onerror = function () {
				resolve({ data: dataUrl, mime: file.type || "image/png", name: file.name || "image.png" });
			};
			img.src = dataUrl;
		});
	}

	async function uploadImageToD1(file) {
		var compressed = await compressImage(file);
		var res = await fetch("/api/d1/images", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(compressed),
		});
		var data = await res.json();
		if (!res.ok) throw new Error(data.error || ("HTTP " + res.status));
		return data;
	}

	global.WBD1Media = {
		compressImage: compressImage,
		uploadImage: uploadImageToD1,
	};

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
						var list = Array.from(files);
						// 优先走 Cloudflare D1 秒传图床：自动压 WebP，0 秒直接显示在编辑器里
						if (d1Enabled) {
							global.toast?.("正在上传 " + list.length + " 张图片…", "ok");
							Promise.all(
								list.map(function (f) {
									return uploadImageToD1(f).then(function (res) {
										var alt = (f.name || "图片").replace(/\.[^/.]+$/, "").replace(/[\[\]]/g, "");
										if (vditorInstance && vditorReady) {
											vditorInstance.insertValue("\n![" + alt + "](" + res.url + ")\n");
										}
									});
								}),
							)
								.then(function () {
									global.toast?.("图片已上传并插入 ✓（秒级生效）", "ok");
								})
								.catch(function (e) {
									global.toast?.("图片上传失败：" + e.message, "err");
								});
							return null;
						}
						// 未启用 D1 时回退原有 GitHub 仓库上传
						var input = $("body-file");
						if (input && typeof DataTransfer !== "undefined") {
							var dt = new DataTransfer();
							dt.items.add(list[0]);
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

	// ── 4. Cloudflare D1 秒发模式（简化为单一主按钮「发布文章」） ───
	async function probeD1() {
		var badge = $("d1-mode-badge");
		var d1Btn = $("d1-publish-btn");
		var repoBtn = $("save-btn");
		try {
			var res = await fetch("/api/d1/status");
			var data = await res.json();
			d1Enabled = Boolean(data && data.enabled);
		} catch (e) {
			d1Enabled = false;
		}
		if (badge) {
			if (d1Enabled) {
				badge.textContent = "⚡ 秒发已就绪";
				badge.className = "meta-pill is-d1-on";
				badge.title = "点击「发布文章」0 秒上线，图片同样秒传可见";
			} else {
				badge.textContent = "仓库模式";
				badge.className = "meta-pill";
			}
		}
		if (d1Btn) {
			d1Btn.textContent = "发布文章";
			d1Btn.classList.toggle("hidden", !d1Enabled);
		}
		// 启用 D1 时把原来的「提交到仓库」弱化成次要按钮「备份到仓库」，避免两个主按钮让人纠结
		if (repoBtn && d1Enabled) {
			repoBtn.classList.remove("btn-primary");
			repoBtn.classList.add("btn-ghost");
			repoBtn.textContent = "备份到仓库";
			repoBtn.title = "可选：同时写入一份 Markdown 到 GitHub 仓库备份";
		}
		if (d1Enabled) {
			await loadD1PostFromQuery();
			await renderD1PostsInSidebar();
		}
	}

	async function renderD1PostsInSidebar() {
		var listEl = $("post-list");
		if (!listEl) return;
		try {
			var res = await fetch("/api/d1/posts?all=1");
			if (!res.ok) return;
			var data = await res.json();
			d1PostsCache = Array.isArray(data.posts) ? data.posts : [];
		} catch (e) {
			return;
		}
		var existing = $("d1-sidebar-group");
		if (existing) existing.remove();
		if (!d1PostsCache.length) return;

		var wrap = document.createElement("div");
		wrap.id = "d1-sidebar-group";
		wrap.style.cssText = "margin-bottom:0.75rem;padding-bottom:0.625rem;border-bottom:1px dashed var(--line-soft);";

		var head = document.createElement("div");
		head.style.cssText = "font-size:0.7rem;color:var(--text-3);margin:0 0 0.375rem 0.25rem;font-weight:600;";
		head.textContent = "⚡ 在线文章（" + d1PostsCache.length + " 篇，改完秒生效）";
		wrap.appendChild(head);

		d1PostsCache.forEach(function (p) {
			var row = document.createElement("div");
			row.className = "post-item";
			row.style.cssText = "display:flex;align-items:center;gap:0.5rem;padding:0.5rem 0.625rem;border-radius:0.5rem;border:1px solid var(--line-soft);margin-bottom:0.375rem;background:var(--card-bg-soft);";

			var info = document.createElement("div");
			info.style.cssText = "flex:1;min-width:0;cursor:pointer;";
			info.innerHTML =
				'<div style="font-size:0.8125rem;font-weight:600;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' +
				(p.draft ? '<span style="color:#d97706;margin-right:0.25rem;">[草稿]</span>' : "") +
				String(p.title || p.slug).replace(/</g, "&lt;") +
				'</div><div style="font-size:0.6875rem;color:var(--text-3);">' +
				String(p.published || "").slice(0, 10) +
				(p.category ? " · " + String(p.category).replace(/</g, "&lt;") : "") +
				"</div>";
			info.onclick = function () { fillFormWithD1Post(p); };

			var viewA = document.createElement("a");
			viewA.href = "/posts/" + encodeURIComponent(p.slug) + "/";
			viewA.target = "_blank";
			viewA.rel = "noopener";
			viewA.className = "btn btn-ghost btn-sm";
			viewA.textContent = "看";
			viewA.title = "查看前台文章";

			var delBtn = document.createElement("button");
			delBtn.type = "button";
			delBtn.className = "btn btn-ghost btn-sm";
			delBtn.textContent = "删";
			delBtn.title = "删除这篇在线文章";
			delBtn.onclick = async function () {
				if (!confirm("确定删除「" + (p.title || p.slug) + "」？")) return;
				var r = await fetch("/api/d1/posts/" + encodeURIComponent(p.slug), { method: "DELETE" });
				if (r.ok) {
					global.toast?.("已删除 ✓", "ok");
					renderD1PostsInSidebar();
				} else {
					global.toast?.("删除失败", "err");
				}
			};

			row.appendChild(info);
			row.appendChild(viewA);
			row.appendChild(delBtn);
			wrap.appendChild(row);
		});

		listEl.insertBefore(wrap, listEl.firstChild);
	}

	function fillFormWithD1Post(p) {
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
		var viewBtn = $("view-post-btn");
		if (viewBtn && p.slug) {
			viewBtn.href = "/posts/" + p.slug + "/";
			viewBtn.classList.remove("hidden");
		}
		var editBar = $("edit-bar");
		if (editBar) editBar.classList.remove("hidden");
		if (typeof global.refreshDerived === "function") global.refreshDerived();
		global.toast?.("正在编辑：" + (p.title || p.slug), "ok");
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
		if (btn) { btn.disabled = true; btn.textContent = "发布中…"; }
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
			global.toast?.(draft ? "已存为草稿 ✓" : "已发布上线 ✓ 点右侧「查看前台」立刻看效果", "ok");
			var viewBtn = $("view-post-btn");
			if (viewBtn) {
				viewBtn.href = "/posts/" + slug + "/";
				viewBtn.classList.remove("hidden");
			}
			var editBar = $("edit-bar");
			if (editBar) editBar.classList.remove("hidden");
			if (typeof global.clearDraft === "function") global.clearDraft();
			if (typeof global.markClean === "function") global.markClean();
			renderD1PostsInSidebar();
		} catch (e) {
			global.toast?.("发布失败：" + e.message, "err");
		} finally {
			if (btn) { btn.disabled = false; btn.textContent = "发布文章"; }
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
			fillFormWithD1Post(p);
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

		// 封面上传接管：启用 D1 时直接秒传到 D1 并立刻显示预览（免等仓库重建）
		var coverFile = $("cover-file");
		if (coverFile) {
			coverFile.addEventListener("change", function (e) {
				if (!d1Enabled) return;
				var f = coverFile.files && coverFile.files[0];
				if (!f) return;
				e.stopImmediatePropagation();
				var btn = $("cover-upload-btn");
				if (btn) { btn.disabled = true; btn.textContent = "上传中…"; }
				uploadImageToD1(f)
					.then(function (res) {
						if ($("cover-input")) {
							$("cover-input").value = res.url;
							$("cover-input").dispatchEvent(new Event("input", { bubbles: true }));
						}
						updateMetaPills();
						if (typeof global.refreshDerived === "function") global.refreshDerived();
						global.toast?.("封面已上传 ✓（秒级生效）", "ok");
					})
					.catch(function (err) {
						global.toast?.("封面上传失败：" + err.message, "err");
					})
					.finally(function () {
						coverFile.value = "";
						if (btn) { btn.disabled = false; btn.textContent = "上传图片"; }
					});
			}, true);
		}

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
