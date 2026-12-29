<script lang="ts">
import { onMount } from "svelte";
import {
	type AppearanceData,
	type D1Moment,
	type D1Post,
	type R2Image,
	type SiteInfoData,
	checkAuth,
	deleteD1Moment,
	deleteD1Post,
	deleteR2Image,
	formatBytes,
	getD1Status,
	getRepoJson,
	listD1Moments,
	listD1Posts,
	listR2Images,
	login,
	logout,
	parseLocalMarkdown,
	putRepoJson,
	renderMarkdownPreview,
	saveD1Moment,
	saveD1Post,
	uploadImageToR2,
} from "./studioApi";

type TabId = "home" | "posts" | "moments" | "media" | "settings";
type EditorMode = "write" | "split" | "preview";
type SettingsSub = "site" | "appearance";

let authChecked = $state(false);
let authed = $state(false);
let password = $state("");
let loginError = $state("");
let loggingIn = $state(false);

let activeTab = $state<TabId>("home");
let mobileNavOpen = $state(false);
let moreOpen = $state(false);
let isDark = $state(false);

// Cloudflare D1/R2 status & data
let d1Enabled = $state(false);
let r2Enabled = $state(false);
let posts = $state<D1Post[]>([]);
let moments = $state<D1Moment[]>([]);
let images = $state<R2Image[]>([]);
let loadingData = $state(false);

// Toast
let toasts = $state<{ id: number; text: string; kind: "ok" | "err" | "info" }[]>([]);
let toastSeq = 0;
function notify(text: string, kind: "ok" | "err" | "info" = "ok") {
	const id = ++toastSeq;
	toasts = [...toasts, { id, text, kind }];
	setTimeout(() => {
		toasts = toasts.filter((t) => t.id !== id);
	}, 3200);
}

// ── Home: Quick Moment ────────────────────────────────────────
let quickMomentText = $state("");
let quickMomentSending = $state(false);

// ── Posts Studio State ────────────────────────────────────────
let postListOpen = $state(true);
let postSearch = $state("");
let editorMode = $state<EditorMode>("write");
let settingsDrawerOpen = $state(false);
let savingPost = $state(false);
let uploadingPostImg = $state(false);
let postTextareaEl: HTMLTextAreaElement | undefined = $state();
let mdFileInputEl: HTMLInputElement | undefined = $state();
let postImgInputEl: HTMLInputElement | undefined = $state();
let coverImgInputEl: HTMLInputElement | undefined = $state();

// Current editing post
let editSlug = $state("");
let editOriginalSlug = $state("");
let editTitle = $state("");
let editContent = $state("");
let editDescription = $state("");
let editCategory = $state("生活");
let editTagsStr = $state("");
let editImage = $state("");
let editPublished = $state(todayStr());
let editDraft = $state(false);

// R2 Picker Modal (for inserting into post body or cover)
let pickerTarget = $state<"none" | "body" | "cover">("none");

// ── Moments State ─────────────────────────────────────────────
let momentText = $state("");
let momentImages = $state<string[]>([]);
let momentTagsStr = $state("");
let momentPinned = $state(false);
let savingMoment = $state(false);
let uploadingMomentImg = $state(false);
let momentImgInputEl: HTMLInputElement | undefined = $state();

// ── Media State ───────────────────────────────────────────────
let mediaSearch = $state("");
let mediaUploading = $state(false);
let mediaDragOver = $state(false);
let lightboxImg = $state<R2Image | null>(null);
let mediaFileInputEl: HTMLInputElement | undefined = $state();

// ── Settings State ────────────────────────────────────────────
let settingsSub = $state<SettingsSub>("site");
let settingsLoaded = $state(false);
let settingsLoading = $state(false);
let settingsSaving = $state(false);
let siteInfoSha = $state("");
let appearanceSha = $state("");
let siteInfo = $state<SiteInfoData>({
	siteTitle: "WWPPL Blog",
	siteSubtitle: "",
	siteUrl: "https://wwppl.dpdns.org",
	siteDescription: "",
	authorName: "WWPPL",
	bio: "",
	bannerLines: [],
	footerText: "",
	friendsDesc: "",
});
let bannerLinesText = $state("");
let appearance = $state<AppearanceData>({
	themeHue: 220,
	visitorCanChangeHue: true,
	defaultMode: "system",
	cardBorder: true,
	cardFollowTheme: false,
	wallpaperMode: "overlay",
	wallpaperSwitchable: false,
	wallpaperPlayer: false,
	bannerText: false,
	pages: {},
});

// Derived
let filteredPosts = $derived(
	posts.filter((p) => {
		const q = postSearch.trim().toLowerCase();
		if (!q) return true;
		return (
			p.title.toLowerCase().includes(q) ||
			p.slug.toLowerCase().includes(q) ||
			(p.category || "").toLowerCase().includes(q)
		);
	}),
);

let filteredImages = $derived(
	images.filter((img) => {
		const q = mediaSearch.trim().toLowerCase();
		if (!q) return true;
		return img.name.toLowerCase().includes(q) || img.id.toLowerCase().includes(q);
	}),
);

let wordCount = $derived(editContent.replace(/\s+/g, "").length);
let readMinutes = $derived(Math.max(1, Math.ceil(wordCount / 380)));
let previewHtml = $derived(
	editorMode === "write" ? "" : renderMarkdownPreview(editContent),
);

function todayStr(): string {
	const d = new Date();
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function greeting(): string {
	const h = new Date().getHours();
	if (h < 6) return "夜深了，早点休息";
	if (h < 11) return "早安，开始今天吧";
	if (h < 14) return "午安，记得好好吃饭";
	if (h < 18) return "下午好，写点什么吧";
	return "晚上好，欢迎回到创作台";
}

function switchTab(tab: TabId) {
	activeTab = tab;
	mobileNavOpen = false;
	if (typeof history !== "undefined") {
		history.replaceState(null, "", `#${tab}`);
	}
	if (tab === "settings" && !settingsLoaded && !settingsLoading) {
		loadSettings();
	}
}

function toggleTheme() {
	isDark = !isDark;
	document.documentElement.classList.toggle("dark", isDark);
	try {
		localStorage.setItem("theme", isDark ? "dark" : "light");
	} catch {}
}

async function handleLogin(e?: Event) {
	e?.preventDefault();
	if (!password.trim()) {
		loginError = "请输入后台密码";
		return;
	}
	loggingIn = true;
	loginError = "";
	try {
		await login(password);
		authed = true;
		password = "";
		await bootstrapData();
	} catch (err) {
		loginError = err instanceof Error ? err.message : "密码错误";
	} finally {
		loggingIn = false;
	}
}

async function handleLogout() {
	await logout();
	authed = false;
	notify("已退出登录", "info");
}

async function bootstrapData() {
	loadingData = true;
	try {
		const status = await getD1Status();
		d1Enabled = status.enabled;
		r2Enabled = status.r2;
		if (d1Enabled) {
			const [pList, mList, imgRes] = await Promise.all([
				listD1Posts().catch(() => []),
				listD1Moments().catch(() => []),
				listR2Images().catch(() => ({ r2: false, images: [] })),
			]);
			posts = pList;
			moments = mList;
			images = imgRes.images;
			if (imgRes.r2) r2Enabled = true;
		}
	} finally {
		loadingData = false;
	}
}

// ── Posts Actions ─────────────────────────────────────────────
function newPost() {
	editSlug = "";
	editOriginalSlug = "";
	editTitle = "";
	editContent = "";
	editDescription = "";
	editCategory = "生活";
	editTagsStr = "";
	editImage = "";
	editPublished = todayStr();
	editDraft = false;
	switchTab("posts");
}

function openPost(p: D1Post) {
	editSlug = p.slug;
	editOriginalSlug = p.slug;
	editTitle = p.title || "";
	editContent = p.content || "";
	editDescription = p.description || "";
	editCategory = p.category || "生活";
	editTagsStr = (p.tags || []).join(", ");
	editImage = p.image || "";
	editPublished = (p.published || todayStr()).slice(0, 10);
	editDraft = Boolean(p.draft);
	switchTab("posts");
}

async function publishPost() {
	if (!editTitle.trim()) {
		notify("先写个标题吧", "err");
		return;
	}
	if (!d1Enabled) {
		notify("当前环境未连接 Cloudflare D1，请在线上后台发布", "err");
		return;
	}
	savingPost = true;
	try {
		const slug =
			editSlug.trim() ||
			editTitle
				.trim()
				.replace(/[\\/?#%*:"<>|]/g, "-")
				.replace(/\s+/g, "-")
				.slice(0, 60);
		const tags = editTagsStr
			.split(/[,，\s]+/)
			.map((s) => s.trim())
			.filter(Boolean);
		const res = await saveD1Post({
			slug,
			title: editTitle.trim(),
			content: editContent,
			description:
				editDescription.trim() ||
				editContent
					.replace(/[#>*`!\[\]()]/g, "")
					.replace(/\s+/g, " ")
					.trim()
					.slice(0, 90),
			category: editCategory.trim() || "生活",
			tags,
			image: editImage.trim(),
			published: editPublished || todayStr(),
			draft: editDraft,
		});
		editSlug = res.slug;
		editOriginalSlug = res.slug;
		posts = await listD1Posts();
		notify(editDraft ? "草稿已保存" : "已 0 秒发布上线 ✓");
	} catch (err) {
		notify(`发布失败：${err instanceof Error ? err.message : String(err)}`, "err");
	} finally {
		savingPost = false;
	}
}

async function removePost(p: D1Post) {
	if (!confirm(`确定删除文章《${p.title}》吗？删除后立即从前台下线。`)) return;
	try {
		await deleteD1Post(p.slug);
		posts = posts.filter((x) => x.slug !== p.slug);
		if (editOriginalSlug === p.slug) newPost();
		notify("文章已删除", "info");
	} catch (err) {
		notify(`删除失败：${err instanceof Error ? err.message : String(err)}`, "err");
	}
}

function insertAtCursor(before: string, after = "") {
	const el = postTextareaEl;
	if (!el) {
		editContent += before + after;
		return;
	}
	const start = el.selectionStart ?? editContent.length;
	const end = el.selectionEnd ?? editContent.length;
	const sel = editContent.slice(start, end);
	editContent = editContent.slice(0, start) + before + sel + after + editContent.slice(end);
	requestAnimationFrame(() => {
		el.focus();
		const pos = start + before.length + sel.length;
		el.setSelectionRange(pos, pos);
	});
}

async function handleEditorFiles(files: FileList | File[]) {
	const arr = Array.from(files);
	for (const f of arr) {
		if (/\.(md|mdx)$/i.test(f.name)) {
			const text = await f.text();
			const parsed = parseLocalMarkdown(text);
			if (parsed.title) editTitle = parsed.title;
			if (parsed.category) editCategory = parsed.category;
			if (parsed.tags?.length) editTagsStr = parsed.tags.join(", ");
			if (parsed.description) editDescription = parsed.description;
			if (parsed.image) editImage = parsed.image;
			if (parsed.published) editPublished = parsed.published;
			editContent = parsed.body;
			notify(`已导入 ${f.name}`);
			continue;
		}
		if (f.type.startsWith("image/")) {
			uploadingPostImg = true;
			try {
				const img = await uploadImageToR2(f);
				images = [img, ...images.filter((x) => x.id !== img.id)];
				insertAtCursor(`\n![${f.name.replace(/\.[^.]+$/, "")}](${img.url})\n`);
				notify("图片已秒传至 R2 并插入正文 ✓");
			} catch (err) {
				notify(`图片上传失败：${err instanceof Error ? err.message : String(err)}`, "err");
			} finally {
				uploadingPostImg = false;
			}
		}
	}
}

function onEditorPaste(e: ClipboardEvent) {
	const items = e.clipboardData?.files;
	if (items && items.length > 0) {
		const imgs = Array.from(items).filter((f) => f.type.startsWith("image/"));
		if (imgs.length > 0) {
			e.preventDefault();
			handleEditorFiles(imgs);
		}
	}
}

async function handleCoverUpload(files: FileList | null) {
	if (!files || !files[0]) return;
	uploadingPostImg = true;
	try {
		const img = await uploadImageToR2(files[0]);
		images = [img, ...images.filter((x) => x.id !== img.id)];
		editImage = img.url;
		notify("封面图已秒传至 R2 ✓");
	} catch (err) {
		notify(`封面上传失败：${err instanceof Error ? err.message : String(err)}`, "err");
	} finally {
		uploadingPostImg = false;
	}
}

// ── Moments Actions ───────────────────────────────────────────
async function publishQuickMoment() {
	if (!quickMomentText.trim()) return;
	quickMomentSending = true;
	try {
		await saveD1Moment({ content: quickMomentText.trim(), images: [], tags: [] });
		quickMomentText = "";
		moments = await listD1Moments();
		notify("动态已 0 秒发布 ✓");
	} catch (err) {
		notify(`发布失败：${err instanceof Error ? err.message : String(err)}`, "err");
	} finally {
		quickMomentSending = false;
	}
}

async function publishMoment() {
	if (!momentText.trim() && momentImages.length === 0) {
		notify("写点内容或配张图吧", "err");
		return;
	}
	savingMoment = true;
	try {
		const tags = momentTagsStr
			.split(/[,，\s]+/)
			.map((s) => s.trim())
			.filter(Boolean);
		await saveD1Moment({
			content: momentText.trim() || "分享图片",
			images: momentImages,
			tags,
			pinned: momentPinned,
		});
		momentText = "";
		momentImages = [];
		momentTagsStr = "";
		momentPinned = false;
		moments = await listD1Moments();
		notify("朋友圈动态已秒发上线 ✓");
	} catch (err) {
		notify(`发布失败：${err instanceof Error ? err.message : String(err)}`, "err");
	} finally {
		savingMoment = false;
	}
}

async function handleMomentImages(files: FileList | File[]) {
	const arr = Array.from(files).filter((f) => f.type.startsWith("image/"));
	if (!arr.length) return;
	uploadingMomentImg = true;
	try {
		for (const f of arr) {
			const img = await uploadImageToR2(f);
			images = [img, ...images.filter((x) => x.id !== img.id)];
			momentImages = [...momentImages, img.url];
		}
		notify(`已上传 ${arr.length} 张配图到 R2 ✓`);
	} catch (err) {
		notify(`配图上传失败：${err instanceof Error ? err.message : String(err)}`, "err");
	} finally {
		uploadingMomentImg = false;
	}
}

async function removeMoment(m: D1Moment) {
	if (!confirm("确定删除这条动态吗？")) return;
	try {
		await deleteD1Moment(m.id);
		moments = moments.filter((x) => x.id !== m.id);
		notify("动态已删除", "info");
	} catch (err) {
		notify(`删除失败：${err instanceof Error ? err.message : String(err)}`, "err");
	}
}

// ── Media Actions ─────────────────────────────────────────────
async function handleMediaUpload(files: FileList | File[]) {
	const arr = Array.from(files).filter((f) => f.type.startsWith("image/"));
	if (!arr.length) return;
	mediaUploading = true;
	let okCount = 0;
	try {
		for (const f of arr) {
			const img = await uploadImageToR2(f);
			images = [img, ...images.filter((x) => x.id !== img.id)];
			okCount++;
		}
		notify(`成功上传 ${okCount} 张图片至 R2 ✓`);
	} catch (err) {
		notify(`上传中断：${err instanceof Error ? err.message : String(err)}`, "err");
	} finally {
		mediaUploading = false;
	}
}

async function removeImage(img: R2Image) {
	if (!confirm(`确定删除图片 ${img.name || img.id} 吗？`)) return;
	try {
		await deleteR2Image(img.id);
		images = images.filter((x) => x.id !== img.id);
		if (lightboxImg?.id === img.id) lightboxImg = null;
		notify("图片已删除", "info");
	} catch (err) {
		notify(`删除失败：${err instanceof Error ? err.message : String(err)}`, "err");
	}
}

function copyText(text: string, label: string) {
	navigator.clipboard
		.writeText(text)
		.then(() => notify(`已复制${label}`))
		.catch(() => notify("复制失败", "err"));
}

// ── Settings Actions ──────────────────────────────────────────
async function loadSettings() {
	settingsLoading = true;
	try {
		const [si, ap] = await Promise.all([
			getRepoJson<SiteInfoData>("src/data/siteInfo.json"),
			getRepoJson<AppearanceData>("src/data/appearance.json"),
		]);
		siteInfo = si.data;
		siteInfoSha = si.sha;
		bannerLinesText = (si.data.bannerLines || []).join("\n");
		appearance = ap.data;
		appearanceSha = ap.sha;
		settingsLoaded = true;
	} catch (err) {
		notify(`读取站点配置失败：${err instanceof Error ? err.message : String(err)}`, "err");
	} finally {
		settingsLoading = false;
	}
}

async function saveSettings() {
	settingsSaving = true;
	try {
		if (settingsSub === "site") {
			const payload: SiteInfoData = {
				...siteInfo,
				bannerLines: bannerLinesText
					.split(/\r?\n/)
					.map((l) => l.trim())
					.filter(Boolean),
			};
			const res = await putRepoJson(
				"src/data/siteInfo.json",
				payload,
				siteInfoSha,
				"chore(admin): update siteInfo",
			);
			siteInfoSha = res.sha;
			notify("站点信息已提交，约 1–2 分钟后全站生效 ✓");
		} else {
			const res = await putRepoJson(
				"src/data/appearance.json",
				appearance,
				appearanceSha,
				"chore(admin): update appearance",
			);
			appearanceSha = res.sha;
			notify("外观配置已提交，约 1–2 分钟后全站生效 ✓");
		}
	} catch (err) {
		notify(`保存失败：${err instanceof Error ? err.message : String(err)}`, "err");
	} finally {
		settingsSaving = false;
	}
}

// ── Lifecycle & Global Shortcuts ──────────────────────────────
onMount(() => {
	isDark = document.documentElement.classList.contains("dark");
	const hash = location.hash.replace(/^#/, "") as TabId;
	if (["home", "posts", "moments", "media", "settings"].includes(hash)) {
		activeTab = hash;
	}

	checkAuth().then(async (ok) => {
		authed = ok;
		authChecked = true;
		if (ok) {
			await bootstrapData();
			if (activeTab === "settings") loadSettings();
		}
	});

	const onKey = (e: KeyboardEvent) => {
		if (e.key === "Escape") {
			settingsDrawerOpen = false;
			pickerTarget = "none";
			lightboxImg = null;
			mobileNavOpen = false;
		}
		if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
			if (activeTab === "posts") {
				e.preventDefault();
				publishPost();
			} else if (activeTab === "settings" && settingsLoaded) {
				e.preventDefault();
				saveSettings();
			}
		}
	};
	window.addEventListener("keydown", onKey);
	return () => window.removeEventListener("keydown", onKey);
});

const legacyLinks = [
	{ name: "相册管理", href: "/admin/gallery/" },
	{ name: "友链管理", href: "/admin/friends/" },
	{ name: "导航菜单", href: "/admin/nav/" },
	{ name: "侧栏公告", href: "/admin/announcement/" },
	{ name: "说明页（关于/留言）", href: "/admin/pages/" },
	{ name: "追番设置", href: "/admin/anime/" },
	{ name: "音乐歌单", href: "/admin/music/" },
];
</script>

{#if !authChecked}
	<div class="st-center">
		<div class="st-spinner"></div>
	</div>
{:else if !authed}
	<div class="st-login-wrap">
		<form class="st-login-card" onsubmit={handleLogin}>
			<div class="st-login-brand">
				<img src="/assets/avatar.png" alt="WWPPL" class="st-avatar-lg" />
				<div>
					<h1>WWPPL 创作台</h1>
					<p>输入后台密码继续</p>
				</div>
			</div>
			<input
				type="password"
				class="st-input"
				bind:value={password}
				placeholder="••••••••"
				autocomplete="current-password"
			/>
			{#if loginError}
				<p class="st-err">{loginError}</p>
			{/if}
			<button type="submit" class="st-btn st-btn-primary st-w-full" disabled={loggingIn}>
				{loggingIn ? "验证中…" : "进入创作台"}
			</button>
			<a href="/" class="st-login-back">← 返回博客首页</a>
		</form>
	</div>
{:else}
	<div class="st-shell">
		<!-- 左侧导航栏 -->
		<aside class="st-rail" class:open={mobileNavOpen}>
			<div class="st-rail-top">
				<button type="button" class="st-brand" onclick={() => switchTab("home")}>
					<img src="/assets/avatar.png" alt="WWPPL" class="st-avatar" />
					<div class="st-brand-meta">
						<span class="st-brand-name">WWPPL</span>
						<span class="st-brand-sub">
							<i class="st-dot" class:ok={d1Enabled}></i>
							{d1Enabled ? (r2Enabled ? "D1 + R2 就绪" : "D1 已就绪") : "本地预览"}
						</span>
					</div>
				</button>
			</div>

			<nav class="st-nav">
				<button type="button" class="st-nav-item" class:active={activeTab === "home"} onclick={() => switchTab("home")}>
					<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5.5v-6.5h-5V21H4a1 1 0 0 1-1-1z"/></svg>
					<span>概览</span>
				</button>
				<button type="button" class="st-nav-item" class:active={activeTab === "posts"} onclick={() => switchTab("posts")}>
					<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/></svg>
					<span>文章</span>
					{#if posts.length > 0}<em class="st-count">{posts.length}</em>{/if}
				</button>
				<button type="button" class="st-nav-item" class:active={activeTab === "moments"} onclick={() => switchTab("moments")}>
					<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8z"/></svg>
					<span>朋友圈</span>
					{#if moments.length > 0}<em class="st-count">{moments.length}</em>{/if}
				</button>
				<button type="button" class="st-nav-item" class:active={activeTab === "media"} onclick={() => switchTab("media")}>
					<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg>
					<span>图床</span>
					{#if images.length > 0}<em class="st-count">{images.length}</em>{/if}
				</button>
				<button type="button" class="st-nav-item" class:active={activeTab === "settings"} onclick={() => switchTab("settings")}>
					<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
					<span>站点设置</span>
				</button>

				<div class="st-nav-divider"></div>
				<button type="button" class="st-nav-more-btn" onclick={() => (moreOpen = !moreOpen)}>
					<span>更多板块</span>
					<span class="st-caret" class:open={moreOpen}>▸</span>
				</button>
				{#if moreOpen}
					<div class="st-nav-legacy">
						{#each legacyLinks as item}
							<a href={item.href} class="st-nav-legacy-item">{item.name}</a>
						{/each}
					</div>
				{/if}
			</nav>

			<div class="st-rail-foot">
				<a href="/" target="_blank" rel="noopener" class="st-foot-btn">看前台 ↗</a>
				<button type="button" class="st-foot-btn" onclick={toggleTheme}>
					{isDark ? "浅色" : "深色"}
				</button>
				<button type="button" class="st-foot-btn st-foot-danger" onclick={handleLogout}>退出</button>
			</div>
		</aside>

		{#if mobileNavOpen}
			<button type="button" class="st-mask" aria-label="关闭菜单" onclick={() => (mobileNavOpen = false)}></button>
		{/if}

		<!-- 主工作区 -->
		<main class="st-main">
			<!-- 移动端顶栏 -->
			<header class="st-mobile-bar">
				<button type="button" class="st-icon-btn" aria-label="菜单" onclick={() => (mobileNavOpen = true)}>☰</button>
				<span class="st-mobile-title">
					{activeTab === "home" ? "概览" : activeTab === "posts" ? "文章写作" : activeTab === "moments" ? "朋友圈" : activeTab === "media" ? "R2 图床" : "站点设置"}
				</span>
				<button type="button" class="st-btn st-btn-sm st-btn-primary" onclick={newPost}>+ 写文章</button>
			</header>

			<!-- ==================== TAB 1: 概览 ==================== -->
			{#if activeTab === "home"}
				<div class="st-page st-narrow">
					<div class="st-hero-head">
						<div>
							<h1 class="st-h1">{greeting()}</h1>
							<p class="st-sub">写文章、发朋友圈、传图全部直连 Cloudflare D1 + R2，0 秒生效。</p>
						</div>
						<button type="button" class="st-btn st-btn-primary" onclick={newPost}>+ 写新文章</button>
					</div>

					<div class="st-stats-grid">
						<button type="button" class="st-stat-card" onclick={() => switchTab("posts")}>
							<span class="st-stat-num">{posts.length}</span>
							<span class="st-stat-label">在线文章</span>
						</button>
						<button type="button" class="st-stat-card" onclick={() => switchTab("moments")}>
							<span class="st-stat-num">{moments.length}</span>
							<span class="st-stat-label">朋友圈动态</span>
						</button>
						<button type="button" class="st-stat-card" onclick={() => switchTab("media")}>
							<span class="st-stat-num">{images.length}</span>
							<span class="st-stat-label">R2 图床图片</span>
						</button>
					</div>

					<section class="st-card">
						<div class="st-card-head">
							<h2>随手记一句</h2>
							<span class="st-hint">Ctrl + Enter 直发朋友圈</span>
						</div>
						<textarea
							class="st-textarea"
							rows="3"
							bind:value={quickMomentText}
							placeholder="想到什么先记下来，发布后立刻出现在首页「此刻 · 随记」和朋友圈…"
							onkeydown={(e) => {
								if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
									e.preventDefault();
									publishQuickMoment();
								}
							}}
						></textarea>
						<div class="st-card-foot">
							<button type="button" class="st-btn st-btn-ghost st-btn-sm" onclick={() => switchTab("moments")}>带图片发动态 →</button>
							<button type="button" class="st-btn st-btn-primary st-btn-sm" disabled={quickMomentSending || !quickMomentText.trim()} onclick={publishQuickMoment}>
								{quickMomentSending ? "发布中…" : "发布动态"}
							</button>
						</div>
					</section>

					<section class="st-card">
						<div class="st-card-head">
							<h2>最近在线文章</h2>
							<button type="button" class="st-link-btn" onclick={() => switchTab("posts")}>全部管理 →</button>
						</div>
						{#if loadingData}
							<p class="st-empty">正在加载…</p>
						{:else if posts.length === 0}
							<p class="st-empty">还没有在线文章，点右上角「+ 写新文章」开始第一篇吧。</p>
						{:else}
							<div class="st-list">
								{#each posts.slice(0, 6) as p}
									<div class="st-list-row">
										<button type="button" class="st-list-main" onclick={() => openPost(p)}>
											{#if p.draft}<span class="st-tag-draft">草稿</span>{/if}
											<span class="st-list-title">{p.title}</span>
										</button>
										<span class="st-list-meta">{(p.published || "").slice(0, 10)}{p.category ? ` · ${p.category}` : ""}</span>
										<a href={`/posts/${encodeURIComponent(p.slug)}/`} target="_blank" rel="noopener" class="st-link-btn">看前台</a>
									</div>
								{/each}
							</div>
						{/if}
					</section>
				</div>

			<!-- ==================== TAB 2: 文章写作工作台 ==================== -->
			{:else if activeTab === "posts"}
				<div class="st-editor-shell" class:list-hidden={!postListOpen}>
					<!-- 左侧文章列表 -->
					{#if postListOpen}
						<aside class="st-post-list">
							<div class="st-post-list-head">
								<input type="search" class="st-input st-input-sm" bind:value={postSearch} placeholder="搜索文章…" />
								<button type="button" class="st-btn st-btn-primary st-btn-sm" onclick={newPost}>+ 新建</button>
							</div>
							<div class="st-post-list-scroll">
								{#if filteredPosts.length === 0}
									<p class="st-empty">暂无在线文章</p>
								{:else}
									{#each filteredPosts as p}
										<div class="st-post-item" class:active={editOriginalSlug === p.slug}>
											<button type="button" class="st-post-item-btn" onclick={() => openPost(p)}>
												<div class="st-post-item-title">
													{#if p.draft}<span class="st-tag-draft">草稿</span>{/if}
													{p.title}
												</div>
												<div class="st-post-item-meta">
													{(p.published || "").slice(0, 10)} · {p.category || "未分类"}
												</div>
											</button>
											<div class="st-post-item-acts">
												<a href={`/posts/${encodeURIComponent(p.slug)}/`} target="_blank" rel="noopener" title="查看前台">↗</a>
												<button type="button" title="删除" onclick={() => removePost(p)}>×</button>
											</div>
										</div>
									{/each}
								{/if}
							</div>
						</aside>
					{/if}

					<!-- 右侧沉浸式编辑画布 -->
					<section
						class="st-canvas"
						ondragover={(e) => e.preventDefault()}
						ondrop={(e) => {
							e.preventDefault();
							if (e.dataTransfer?.files?.length) handleEditorFiles(e.dataTransfer.files);
						}}
					>
						<div class="st-canvas-bar">
							<div class="st-canvas-bar-left">
								<button
									type="button"
									class="st-btn st-btn-ghost st-btn-sm"
									onclick={() => (postListOpen = !postListOpen)}
									title="折叠/展开文章列表"
								>
									{postListOpen ? "◧ 专注" : "◨ 列表"}
								</button>
								<span class="st-meta-pill">{wordCount} 字 · 约 {readMinutes} 分钟</span>
								{#if uploadingPostImg}<span class="st-meta-pill st-uploading">上传图片中…</span>{/if}
							</div>

							<div class="st-canvas-bar-right">
								<div class="st-seg">
									<button type="button" class:active={editorMode === "write"} onclick={() => (editorMode = "write")}>写作</button>
									<button type="button" class:active={editorMode === "split"} onclick={() => (editorMode = "split")}>分屏</button>
									<button type="button" class:active={editorMode === "preview"} onclick={() => (editorMode = "preview")}>预览</button>
								</div>
								<button type="button" class="st-btn st-btn-ghost st-btn-sm" onclick={() => mdFileInputEl?.click()}>导入 .md</button>
								<button type="button" class="st-btn st-btn-ghost st-btn-sm" onclick={() => (settingsDrawerOpen = true)}>发布设置</button>
								{#if editOriginalSlug}
									<a href={`/posts/${encodeURIComponent(editOriginalSlug)}/`} target="_blank" rel="noopener" class="st-btn st-btn-ghost st-btn-sm">看前台 ↗</a>
								{/if}
								<button type="button" class="st-btn st-btn-primary st-btn-sm" disabled={savingPost} onclick={publishPost}>
									{savingPost ? "发布中…" : editDraft ? "保存草稿" : "发布文章"}
								</button>
							</div>
						</div>

						<!-- 隐藏文件输入 -->
						<input bind:this={mdFileInputEl} type="file" accept=".md,.mdx" class="st-hidden" onchange={(e) => {
							const f = (e.currentTarget as HTMLInputElement).files;
							if (f?.length) handleEditorFiles(f);
							(e.currentTarget as HTMLInputElement).value = "";
						}} />
						<input bind:this={postImgInputEl} type="file" accept="image/*" multiple class="st-hidden" onchange={(e) => {
							const f = (e.currentTarget as HTMLInputElement).files;
							if (f?.length) handleEditorFiles(f);
							(e.currentTarget as HTMLInputElement).value = "";
						}} />

						<!-- 标题 + 工具栏 -->
						<div class="st-title-wrap">
							<input
								type="text"
								class="st-title-input"
								bind:value={editTitle}
								placeholder="无标题文章…"
							/>
							<div class="st-md-toolbar">
								<button type="button" onclick={() => insertAtCursor("\n## ")} title="二级标题">H2</button>
								<button type="button" onclick={() => insertAtCursor("\n### ")} title="三级标题">H3</button>
								<button type="button" onclick={() => insertAtCursor("**", "**")} title="加粗"><b>B</b></button>
								<button type="button" onclick={() => insertAtCursor("*", "*")} title="斜体"><i>I</i></button>
								<button type="button" onclick={() => insertAtCursor("\n> ")} title="引用">“”</button>
								<button type="button" onclick={() => insertAtCursor("`", "`")} title="行内代码">&lt;/&gt;</button>
								<button type="button" onclick={() => insertAtCursor("\n```\n", "\n```\n")} title="代码块">代码块</button>
								<button type="button" onclick={() => insertAtCursor("[链接文字](https://", ")")} title="链接">链接</button>
								<span class="st-tb-sep"></span>
								<button type="button" onclick={() => postImgInputEl?.click()} title="上传图片至 R2">传图</button>
								<button type="button" onclick={() => (pickerTarget = "body")} title="从 R2 图床选图">图库</button>
							</div>
						</div>

						<!-- 编辑 / 预览区 -->
						<div class="st-pane-wrap" class:split={editorMode === "split"}>
							{#if editorMode !== "preview"}
								<textarea
									bind:this={postTextareaEl}
									class="st-md-editor"
									bind:value={editContent}
									onpaste={onEditorPaste}
									placeholder="开始写作… 支持直接拖入或 Ctrl+V 粘贴图片（自动压 WebP 秒传 R2），按 Ctrl+S 立即发布。"
								></textarea>
							{/if}
							{#if editorMode !== "write"}
								<div class="st-md-preview">
									{@html previewHtml}
								</div>
							{/if}
						</div>
					</section>
				</div>

				<!-- 右侧发布设置抽屉 -->
				{#if settingsDrawerOpen}
					<button type="button" class="st-mask" aria-label="关闭设置" onclick={() => (settingsDrawerOpen = false)}></button>
					<aside class="st-drawer">
						<div class="st-drawer-head">
							<h3>发布设置</h3>
							<button type="button" class="st-icon-btn" onclick={() => (settingsDrawerOpen = false)}>×</button>
						</div>
						<div class="st-drawer-body">
							<label class="st-field">
								<span>访问路径（Slug）</span>
								<input type="text" class="st-input" bind:value={editSlug} placeholder="留空自动按标题生成" />
							</label>
							<div class="st-field">
								<span>分类</span>
								<input type="text" class="st-input" bind:value={editCategory} placeholder="生活" />
								<div class="st-chips">
									{#each ["生活", "技术", "读书", "音乐", "随笔"] as c}
										<button type="button" class:active={editCategory === c} onclick={() => (editCategory = c)}>{c}</button>
									{/each}
								</div>
							</div>
							<label class="st-field">
								<span>标签（逗号或空格分隔）</span>
								<input type="text" class="st-input" bind:value={editTagsStr} placeholder="日常, 随笔" />
							</label>
							<label class="st-field">
								<span>发布日期</span>
								<input type="date" class="st-input" bind:value={editPublished} />
							</label>
							<label class="st-field">
								<span>摘要（留空自动截取正文）</span>
								<textarea class="st-textarea" rows="3" bind:value={editDescription} placeholder="一句话介绍这篇文章…"></textarea>
							</label>
							<div class="st-field">
								<span>封面图</span>
								{#if editImage}
									<div class="st-cover-preview">
										<img src={editImage} alt="封面预览" />
										<button type="button" onclick={() => (editImage = "")}>移除</button>
									</div>
								{/if}
								<input type="text" class="st-input" bind:value={editImage} placeholder="/api/d1/img/..." />
								<div class="st-row-gap">
									<button type="button" class="st-btn st-btn-ghost st-btn-sm" onclick={() => coverImgInputEl?.click()}>上传封面</button>
									<button type="button" class="st-btn st-btn-ghost st-btn-sm" onclick={() => (pickerTarget = "cover")}>从 R2 选图</button>
								</div>
								<input bind:this={coverImgInputEl} type="file" accept="image/*" class="st-hidden" onchange={(e) => {
									handleCoverUpload((e.currentTarget as HTMLInputElement).files);
									(e.currentTarget as HTMLInputElement).value = "";
								}} />
							</div>
							<label class="st-switch-row">
								<span>存为草稿（不公开显示）</span>
								<input type="checkbox" bind:checked={editDraft} />
							</label>
						</div>
						<div class="st-drawer-foot">
							<button type="button" class="st-btn st-btn-primary st-w-full" disabled={savingPost} onclick={() => { settingsDrawerOpen = false; publishPost(); }}>
								{editDraft ? "保存草稿" : "立即发布"}
							</button>
						</div>
					</aside>
				{/if}

			<!-- ==================== TAB 3: 朋友圈 ==================== -->
			{:else if activeTab === "moments"}
				<div class="st-page st-narrow">
					<div class="st-hero-head">
						<div>
							<h1 class="st-h1">朋友圈动态</h1>
							<p class="st-sub">配图自动压 WebP 存进 Cloudflare R2，发完 0 秒上线。</p>
						</div>
					</div>

					<section
						class="st-card"
						ondragover={(e) => e.preventDefault()}
						ondrop={(e) => {
							e.preventDefault();
							if (e.dataTransfer?.files?.length) handleMomentImages(e.dataTransfer.files);
						}}
					>
						<textarea
							class="st-textarea"
							rows="4"
							bind:value={momentText}
							placeholder="记录这一刻的想法… 支持直接粘贴或拖拽图片进来（Ctrl+Enter 发布）"
							onpaste={(e) => {
								const files = e.clipboardData?.files;
								if (files?.length) {
									e.preventDefault();
									handleMomentImages(files);
								}
							}}
							onkeydown={(e) => {
								if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
									e.preventDefault();
									publishMoment();
								}
							}}
						></textarea>

						{#if momentImages.length > 0}
							<div class="st-thumbs">
								{#each momentImages as src, idx}
									<div class="st-thumb">
										<img {src} alt="配图" />
										<button type="button" onclick={() => (momentImages = momentImages.filter((_, i) => i !== idx))}>×</button>
									</div>
								{/each}
							</div>
						{/if}

						<div class="st-moment-bar">
							<div class="st-row-gap">
								<button type="button" class="st-btn st-btn-ghost st-btn-sm" disabled={uploadingMomentImg} onclick={() => momentImgInputEl?.click()}>
									{uploadingMomentImg ? "上传中…" : "+ 配图"}
								</button>
								<input type="text" class="st-input st-input-sm" style="width: 10rem;" bind:value={momentTagsStr} placeholder="标签（可选）" />
								<label class="st-inline-check">
									<input type="checkbox" bind:checked={momentPinned} />
									<span>置顶</span>
								</label>
							</div>
							<button type="button" class="st-btn st-btn-primary st-btn-sm" disabled={savingMoment} onclick={publishMoment}>
								{savingMoment ? "发布中…" : "发布动态"}
							</button>
						</div>
						<input bind:this={momentImgInputEl} type="file" accept="image/*" multiple class="st-hidden" onchange={(e) => {
							const f = (e.currentTarget as HTMLInputElement).files;
							if (f?.length) handleMomentImages(f);
							(e.currentTarget as HTMLInputElement).value = "";
						}} />
					</section>

					<section class="st-card">
						<div class="st-card-head">
							<h2>已发布动态（{moments.length}）</h2>
							<a href="/moments/" target="_blank" rel="noopener" class="st-link-btn">看前台 ↗</a>
						</div>
						{#if moments.length === 0}
							<p class="st-empty">还没有动态，写下第一条吧。</p>
						{:else}
							<div class="st-moments-list">
								{#each moments as m}
									<article class="st-moment-item">
										<div class="st-moment-head">
											<span class="st-list-meta">
												{#if m.pinned}<span class="st-tag-pin">置顶</span>{/if}
												{(m.published || "").slice(0, 16).replace("T", " ")}
											</span>
											<button type="button" class="st-link-danger" onclick={() => removeMoment(m)}>删除</button>
										</div>
										<p class="st-moment-text">{m.content}</p>
										{#if m.images?.length}
											<div class="st-thumbs">
												{#each m.images as src}
													<div class="st-thumb"><img {src} alt="" loading="lazy" /></div>
												{/each}
											</div>
										{/if}
										{#if m.tags?.length}
											<div class="st-moment-tags">
												{#each m.tags as t}<span>#{t}</span>{/each}
											</div>
										{/if}
									</article>
								{/each}
							</div>
						{/if}
					</section>
				</div>

			<!-- ==================== TAB 4: R2 图床 ==================== -->
			{:else if activeTab === "media"}
				<div
					class="st-page"
					class:drag-over={mediaDragOver}
					ondragover={(e) => { e.preventDefault(); mediaDragOver = true; }}
					ondragleave={() => (mediaDragOver = false)}
					ondrop={(e) => {
						e.preventDefault();
						mediaDragOver = false;
						if (e.dataTransfer?.files?.length) handleMediaUpload(e.dataTransfer.files);
					}}
				>
					<div class="st-hero-head">
						<div>
							<h1 class="st-h1">Cloudflare R2 图床</h1>
							<p class="st-sub">拖入图片或点上传，自动压 WebP 秒存 `wwppl-media`（10 GB 免费 + 0 流量费）。</p>
						</div>
						<div class="st-row-gap">
							<input type="search" class="st-input st-input-sm" style="width: 12rem;" bind:value={mediaSearch} placeholder="按文件名搜索…" />
							<button type="button" class="st-btn st-btn-primary st-btn-sm" disabled={mediaUploading} onclick={() => mediaFileInputEl?.click()}>
								{mediaUploading ? "上传中…" : "+ 上传图片"}
							</button>
						</div>
					</div>
					<input bind:this={mediaFileInputEl} type="file" accept="image/*" multiple class="st-hidden" onchange={(e) => {
						const f = (e.currentTarget as HTMLInputElement).files;
						if (f?.length) handleMediaUpload(f);
						(e.currentTarget as HTMLInputElement).value = "";
					}} />

					{#if filteredImages.length === 0}
						<div class="st-card st-empty-box">
							<p>图床里还没有图片，直接把图片拖到这里即可上传。</p>
						</div>
					{:else}
						<div class="st-media-grid">
							{#each filteredImages as img}
								<div class="st-media-card">
									<button type="button" class="st-media-thumb" onclick={() => (lightboxImg = img)}>
										<img src={img.url} alt={img.name} loading="lazy" />
									</button>
									<div class="st-media-info">
										<div class="st-media-name" title={img.name}>{img.name || img.id}</div>
										<div class="st-media-meta">{formatBytes(img.size)}</div>
										<div class="st-media-acts">
											<button type="button" onclick={() => copyText(img.url, "图片链接")}>链接</button>
											<button type="button" onclick={() => copyText(`![${img.name || "image"}](${img.url})`, "Markdown")}>MD</button>
											<button type="button" class="danger" onclick={() => removeImage(img)}>删</button>
										</div>
									</div>
								</div>
							{/each}
						</div>
					{/if}
				</div>

			<!-- ==================== TAB 5: 站点设置 ==================== -->
			{:else if activeTab === "settings"}
				<div class="st-page st-narrow">
					<div class="st-hero-head">
						<div>
							<h1 class="st-h1">站点设置</h1>
							<p class="st-sub">修改基本信息与外观配色，保存后自动提交并触发 Cloudflare 构建。</p>
						</div>
						<button type="button" class="st-btn st-btn-primary" disabled={settingsSaving || !settingsLoaded} onclick={saveSettings}>
							{settingsSaving ? "保存中…" : "保存配置"}
						</button>
					</div>

					<div class="st-seg" style="margin-bottom: 1rem;">
						<button type="button" class:active={settingsSub === "site"} onclick={() => (settingsSub = "site")}>基本信息</button>
						<button type="button" class:active={settingsSub === "appearance"} onclick={() => (settingsSub = "appearance")}>外观与壁纸</button>
					</div>

					{#if settingsLoading}
						<div class="st-card"><p class="st-empty">正在读取配置…</p></div>
					{:else if settingsSub === "site"}
						<section class="st-card st-form">
							<label class="st-field">
								<span>站点标题</span>
								<input type="text" class="st-input" bind:value={siteInfo.siteTitle} />
							</label>
							<label class="st-field">
								<span>作者名</span>
								<input type="text" class="st-input" bind:value={siteInfo.authorName} />
							</label>
							<label class="st-field">
								<span>个人签名</span>
								<textarea class="st-textarea" rows="2" bind:value={siteInfo.bio}></textarea>
							</label>
							<label class="st-field">
								<span>站点描述（搜索引擎与分享卡片）</span>
								<textarea class="st-textarea" rows="2" bind:value={siteInfo.siteDescription}></textarea>
							</label>
							<label class="st-field">
								<span>首页展示句子（一行一句）</span>
								<textarea class="st-textarea" rows="4" bind:value={bannerLinesText}></textarea>
							</label>
							<label class="st-field">
								<span>友链页简介</span>
								<input type="text" class="st-input" bind:value={siteInfo.friendsDesc} />
							</label>
						</section>
					{:else}
						<section class="st-card st-form">
							<div class="st-field">
								<span>主题色相（{appearance.themeHue}°）</span>
								<div class="st-hue-row">
									<input type="range" min="0" max="360" bind:value={appearance.themeHue} class="st-range" />
									<span class="st-swatch" style={`background: oklch(0.62 0.14 ${appearance.themeHue})`}></span>
								</div>
							</div>
							<div class="st-field">
								<span>默认明暗模式</span>
								<div class="st-chips">
									{#each [["system", "跟随系统"], ["light", "浅色"], ["dark", "深色"]] as [val, label]}
										<button type="button" class:active={appearance.defaultMode === val} onclick={() => (appearance.defaultMode = val as AppearanceData["defaultMode"])}>{label}</button>
									{/each}
								</div>
							</div>
							<div class="st-field">
								<span>壁纸模式</span>
								<div class="st-chips">
									{#each [["overlay", "全屏背景（推荐）"], ["none", "纯净无壁纸"], ["banner", "顶部横幅"], ["fullscreen", "全屏海报"]] as [val, label]}
										<button type="button" class:active={appearance.wallpaperMode === val} onclick={() => (appearance.wallpaperMode = val as AppearanceData["wallpaperMode"])}>{label}</button>
									{/each}
								</div>
							</div>
							<label class="st-switch-row">
								<span>卡片边框与阴影</span>
								<input type="checkbox" bind:checked={appearance.cardBorder} />
							</label>
							<label class="st-switch-row">
								<span>允许访客自行切换主题色</span>
								<input type="checkbox" bind:checked={appearance.visitorCanChangeHue} />
							</label>
						</section>
					{/if}
				</div>
			{/if}
		</main>
	</div>
{/if}

<!-- R2 选图弹窗 -->
{#if pickerTarget !== "none"}
	<button type="button" class="st-mask" aria-label="关闭选图" onclick={() => (pickerTarget = "none")}></button>
	<div class="st-modal">
		<div class="st-drawer-head">
			<h3>从 R2 图床选择图片</h3>
			<button type="button" class="st-icon-btn" onclick={() => (pickerTarget = "none")}>×</button>
		</div>
		<div class="st-modal-body">
			{#if images.length === 0}
				<p class="st-empty">R2 图床还没有图片</p>
			{:else}
				<div class="st-picker-grid">
					{#each images as img}
						<button type="button" class="st-picker-item" onclick={() => {
							if (pickerTarget === "cover") editImage = img.url;
							else insertAtCursor(`\n![${img.name || "image"}](${img.url})\n`);
							pickerTarget = "none";
							notify("已插入图片");
						}}>
							<img src={img.url} alt={img.name} loading="lazy" />
						</button>
					{/each}
				</div>
			{/if}
		</div>
	</div>
{/if}

<!-- 大图预览弹窗 -->
{#if lightboxImg}
	<button type="button" class="st-mask" aria-label="关闭预览" onclick={() => (lightboxImg = null)}></button>
	<div class="st-lightbox">
		<img src={lightboxImg.url} alt={lightboxImg.name} />
		<div class="st-lightbox-bar">
			<span>{lightboxImg.name || lightboxImg.id}</span>
			<div class="st-row-gap">
				<button type="button" class="st-btn st-btn-sm" onclick={() => copyText(lightboxImg!.url, "链接")}>复制链接</button>
				<button type="button" class="st-btn st-btn-sm" onclick={() => (lightboxImg = null)}>关闭</button>
			</div>
		</div>
	</div>
{/if}

<!-- Toast 通知 -->
<div class="st-toasts" aria-live="polite">
	{#each toasts as t (t.id)}
		<div class="st-toast" class:err={t.kind === "err"} class:info={t.kind === "info"}>{t.text}</div>
	{/each}
</div>

<style>
	:global(body.studio-body) {
		margin: 0;
		background: var(--st-bg);
		color: var(--st-text);
		font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
		-webkit-font-smoothing: antialiased;
	}
	:global(:root) {
		--st-bg: #f6f7f9;
		--st-surface: #ffffff;
		--st-surface-2: #f1f3f6;
		--st-border: #e5e7eb;
		--st-text: #18181b;
		--st-text-2: #52525b;
		--st-text-3: #8a8f98;
		--st-accent: oklch(0.52 0.14 var(--hue, 220));
		--st-accent-soft: color-mix(in oklab, var(--st-accent) 12%, transparent);
		--st-danger: #dc2626;
		--st-ok: #16a34a;
	}
	:global(:root.dark) {
		--st-bg: #111215;
		--st-surface: #181a1f;
		--st-surface-2: #22252c;
		--st-border: #2a2e37;
		--st-text: #f4f4f5;
		--st-text-2: #a1a1aa;
		--st-text-3: #71717a;
		--st-accent: oklch(0.72 0.12 var(--hue, 220));
		--st-accent-soft: color-mix(in oklab, var(--st-accent) 16%, transparent);
		--st-danger: #f87171;
		--st-ok: #4ade80;
	}

	.st-hidden { display: none; }
	.st-w-full { width: 100%; }
	.st-center { min-height: 100vh; display: grid; place-items: center; }
	.st-spinner {
		width: 28px; height: 28px; border-radius: 50%;
		border: 2.5px solid var(--st-border); border-top-color: var(--st-accent);
		animation: spin 0.7s linear infinite;
	}
	@keyframes spin { to { transform: rotate(360deg); } }

	/* Login */
	.st-login-wrap { min-height: 100vh; display: grid; place-items: center; padding: 1.5rem; }
	.st-login-card {
		width: 100%; max-width: 360px; background: var(--st-surface);
		border: 1px solid var(--st-border); border-radius: 16px; padding: 2rem;
		display: flex; flex-direction: column; gap: 1rem;
		box-shadow: 0 10px 30px rgba(0, 0, 0, 0.06);
	}
	.st-login-brand { display: flex; align-items: center; gap: 0.85rem; margin-bottom: 0.25rem; }
	.st-login-brand h1 { margin: 0; font-size: 1.15rem; font-weight: 700; }
	.st-login-brand p { margin: 0.15rem 0 0; font-size: 0.8rem; color: var(--st-text-3); }
	.st-avatar-lg { width: 44px; height: 44px; border-radius: 12px; object-fit: cover; }
	.st-err { margin: 0; font-size: 0.8rem; color: var(--st-danger); }
	.st-login-back { text-align: center; font-size: 0.8rem; color: var(--st-text-3); text-decoration: none; margin-top: 0.25rem; }
	.st-login-back:hover { color: var(--st-accent); }

	/* App Shell */
	.st-shell { display: grid; grid-template-columns: 224px minmax(0, 1fr); min-height: 100vh; }
	.st-rail {
		position: sticky; top: 0; height: 100vh; display: flex; flex-direction: column;
		background: var(--st-surface); border-right: 1px solid var(--st-border);
		padding: 0.875rem 0.75rem; z-index: 40;
	}
	.st-rail-top { padding-bottom: 0.75rem; margin-bottom: 0.5rem; border-bottom: 1px solid var(--st-border); }
	.st-brand {
		width: 100%; display: flex; align-items: center; gap: 0.625rem;
		background: none; border: none; padding: 0.35rem; border-radius: 10px;
		cursor: pointer; text-align: left; color: inherit;
	}
	.st-brand:hover { background: var(--st-surface-2); }
	.st-avatar { width: 32px; height: 32px; border-radius: 8px; object-fit: cover; }
	.st-brand-meta { display: flex; flex-direction: column; line-height: 1.25; }
	.st-brand-name { font-size: 0.9rem; font-weight: 700; }
	.st-brand-sub { font-size: 0.7rem; color: var(--st-text-3); display: inline-flex; align-items: center; gap: 0.35rem; }
	.st-dot { width: 6px; height: 6px; border-radius: 50%; background: #f59e0b; display: inline-block; }
	.st-dot.ok { background: var(--st-ok); }

	.st-nav { flex: 1; display: flex; flex-direction: column; gap: 0.2rem; overflow-y: auto; }
	.st-nav-item {
		display: flex; align-items: center; gap: 0.625rem; width: 100%;
		padding: 0.55rem 0.75rem; border-radius: 9px; border: none; background: transparent;
		color: var(--st-text-2); font-size: 0.875rem; font-weight: 500; cursor: pointer;
		transition: background 0.12s, color 0.12s; text-align: left;
	}
	.st-nav-item:hover { background: var(--st-surface-2); color: var(--st-text); }
	.st-nav-item.active { background: var(--st-accent-soft); color: var(--st-accent); font-weight: 600; }
	.st-count {
		margin-left: auto; font-style: normal; font-size: 0.7rem;
		padding: 0.1rem 0.45rem; border-radius: 99px;
		background: var(--st-surface-2); color: var(--st-text-3);
	}
	.st-nav-item.active .st-count { background: color-mix(in oklab, var(--st-accent) 18%, transparent); color: var(--st-accent); }
	.st-nav-divider { height: 1px; background: var(--st-border); margin: 0.6rem 0.25rem; }
	.st-nav-more-btn {
		display: flex; align-items: center; justify-content: space-between;
		padding: 0.4rem 0.75rem; background: none; border: none; color: var(--st-text-3);
		font-size: 0.75rem; font-weight: 600; cursor: pointer;
	}
	.st-caret { transition: transform 0.15s; }
	.st-caret.open { transform: rotate(90deg); }
	.st-nav-legacy { display: flex; flex-direction: column; gap: 0.125rem; padding: 0.2rem 0; }
	.st-nav-legacy-item {
		padding: 0.4rem 0.75rem 0.4rem 1.25rem; border-radius: 7px; font-size: 0.8rem;
		color: var(--st-text-3); text-decoration: none;
	}
	.st-nav-legacy-item:hover { background: var(--st-surface-2); color: var(--st-text); }

	.st-rail-foot {
		display: flex; gap: 0.35rem; padding-top: 0.75rem; border-top: 1px solid var(--st-border);
	}
	.st-foot-btn {
		flex: 1; padding: 0.4rem 0.35rem; border-radius: 8px; border: 1px solid var(--st-border);
		background: transparent; color: var(--st-text-2); font-size: 0.75rem;
		text-align: center; text-decoration: none; cursor: pointer;
	}
	.st-foot-btn:hover { background: var(--st-surface-2); color: var(--st-text); }
	.st-foot-danger:hover { color: var(--st-danger); border-color: color-mix(in oklab, var(--st-danger) 40%, transparent); }

	.st-main { min-width: 0; display: flex; flex-direction: column; }
	.st-mobile-bar { display: none; }

	/* Pages & Cards */
	.st-page { padding: 1.75rem 2rem 3rem; width: 100%; max-width: 1120px; margin: 0 auto; box-sizing: border-box; }
	.st-narrow { max-width: 820px; }
	.st-hero-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 1rem; flex-wrap: wrap; margin-bottom: 1.5rem; }
	.st-h1 { margin: 0; font-size: 1.45rem; font-weight: 700; letter-spacing: -0.01em; }
	.st-sub { margin: 0.3rem 0 0; font-size: 0.85rem; color: var(--st-text-3); }

	.st-card {
		background: var(--st-surface); border: 1px solid var(--st-border);
		border-radius: 14px; padding: 1.25rem; margin-bottom: 1rem;
	}
	.st-card-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 0.75rem; }
	.st-card-head h2 { margin: 0; font-size: 0.92rem; font-weight: 600; }
	.st-card-foot { display: flex; align-items: center; justify-content: space-between; margin-top: 0.75rem; }
	.st-hint { font-size: 0.75rem; color: var(--st-text-3); }
	.st-empty { margin: 0.5rem 0; font-size: 0.85rem; color: var(--st-text-3); text-align: center; padding: 1.25rem 0; }
	.st-empty-box { padding: 3rem 1.5rem; text-align: center; color: var(--st-text-3); }

	.st-stats-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0.75rem; margin-bottom: 1rem; }
	.st-stat-card {
		background: var(--st-surface); border: 1px solid var(--st-border); border-radius: 14px;
		padding: 1.1rem 1.25rem; display: flex; flex-direction: column; align-items: flex-start;
		cursor: pointer; transition: border-color 0.15s, transform 0.15s; color: inherit;
	}
	.st-stat-card:hover { border-color: var(--st-accent); transform: translateY(-1px); }
	.st-stat-num { font-size: 1.6rem; font-weight: 700; font-variant-numeric: tabular-nums; }
	.st-stat-label { font-size: 0.78rem; color: var(--st-text-3); margin-top: 0.2rem; }

	/* List */
	.st-list { display: flex; flex-direction: column; }
	.st-list-row {
		display: flex; align-items: center; gap: 0.75rem; padding: 0.65rem 0.5rem;
		border-bottom: 1px solid var(--st-border); border-radius: 8px;
	}
	.st-list-row:last-child { border-bottom: none; }
	.st-list-row:hover { background: var(--st-surface-2); }
	.st-list-main {
		flex: 1; min-width: 0; display: flex; align-items: center; gap: 0.5rem;
		background: none; border: none; color: inherit; cursor: pointer; text-align: left; padding: 0;
	}
	.st-list-title { font-size: 0.9rem; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.st-list-meta { font-size: 0.75rem; color: var(--st-text-3); white-space: nowrap; }
	.st-tag-draft, .st-tag-pin {
		font-size: 0.68rem; padding: 0.1rem 0.4rem; border-radius: 5px;
		background: var(--st-accent-soft); color: var(--st-accent); font-weight: 600;
	}

	/* Controls */
	.st-btn {
		display: inline-flex; align-items: center; justify-content: center; gap: 0.35rem;
		height: 36px; padding: 0 0.95rem; border-radius: 9px; border: 1px solid var(--st-border);
		background: var(--st-surface); color: var(--st-text); font-size: 0.85rem; font-weight: 500;
		cursor: pointer; text-decoration: none; transition: all 0.12s; white-space: nowrap;
	}
	.st-btn:hover { background: var(--st-surface-2); }
	.st-btn:disabled { opacity: 0.55; cursor: not-allowed; }
	.st-btn-sm { height: 30px; padding: 0 0.7rem; font-size: 0.78rem; border-radius: 7px; }
	.st-btn-primary { background: var(--st-accent); border-color: var(--st-accent); color: #fff; }
	.st-btn-primary:hover { filter: brightness(1.06); background: var(--st-accent); }
	.st-btn-ghost { background: transparent; border-color: transparent; color: var(--st-text-2); }
	.st-btn-ghost:hover { background: var(--st-surface-2); color: var(--st-text); }
	.st-icon-btn {
		width: 30px; height: 30px; border-radius: 7px; border: none; background: transparent;
		color: var(--st-text-2); font-size: 1.15rem; cursor: pointer; display: grid; place-items: center;
	}
	.st-icon-btn:hover { background: var(--st-surface-2); color: var(--st-text); }
	.st-link-btn { background: none; border: none; color: var(--st-text-3); font-size: 0.78rem; cursor: pointer; text-decoration: none; }
	.st-link-btn:hover { color: var(--st-accent); }
	.st-link-danger { background: none; border: none; color: var(--st-text-3); font-size: 0.78rem; cursor: pointer; }
	.st-link-danger:hover { color: var(--st-danger); }

	.st-input, .st-textarea {
		width: 100%; box-sizing: border-box; padding: 0.55rem 0.75rem;
		border-radius: 9px; border: 1px solid var(--st-border); background: var(--st-bg);
		color: var(--st-text); font-size: 0.875rem; font-family: inherit;
		transition: border-color 0.15s, box-shadow 0.15s;
	}
	.st-input:focus, .st-textarea:focus {
		outline: none; border-color: var(--st-accent);
		box-shadow: 0 0 0 3px var(--st-accent-soft);
	}
	.st-input-sm { height: 30px; padding: 0 0.6rem; font-size: 0.8rem; border-radius: 7px; }
	.st-textarea { resize: vertical; line-height: 1.6; }
	.st-row-gap { display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap; }

	/* Segmented Control */
	.st-seg {
		display: inline-flex; padding: 2px; border-radius: 8px;
		background: var(--st-surface-2); border: 1px solid var(--st-border);
	}
	.st-seg button {
		border: none; background: transparent; color: var(--st-text-2);
		font-size: 0.76rem; padding: 0.25rem 0.65rem; border-radius: 6px; cursor: pointer;
	}
	.st-seg button.active { background: var(--st-surface); color: var(--st-text); font-weight: 600; box-shadow: 0 1px 2px rgba(0,0,0,0.08); }

	/* Posts Editor Workspace */
	.st-editor-shell { display: grid; grid-template-columns: 268px minmax(0, 1fr); height: 100vh; overflow: hidden; }
	.st-editor-shell.list-hidden { grid-template-columns: minmax(0, 1fr); }
	.st-post-list {
		display: flex; flex-direction: column; border-right: 1px solid var(--st-border);
		background: var(--st-surface); height: 100vh; overflow: hidden;
	}
	.st-post-list-head { display: flex; gap: 0.4rem; padding: 0.75rem; border-bottom: 1px solid var(--st-border); }
	.st-post-list-scroll { flex: 1; overflow-y: auto; padding: 0.4rem; }
	.st-post-item {
		display: flex; align-items: center; border-radius: 9px; margin-bottom: 0.2rem;
		transition: background 0.12s;
	}
	.st-post-item:hover { background: var(--st-surface-2); }
	.st-post-item.active { background: var(--st-accent-soft); }
	.st-post-item-btn {
		flex: 1; min-width: 0; background: none; border: none; padding: 0.6rem 0.65rem;
		text-align: left; cursor: pointer; color: inherit;
	}
	.st-post-item-title { font-size: 0.85rem; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.st-post-item-meta { font-size: 0.72rem; color: var(--st-text-3); margin-top: 0.2rem; }
	.st-post-item-acts { display: flex; gap: 0.15rem; padding-right: 0.4rem; opacity: 0; transition: opacity 0.12s; }
	.st-post-item:hover .st-post-item-acts { opacity: 1; }
	.st-post-item-acts a, .st-post-item-acts button {
		width: 24px; height: 24px; border: none; background: transparent; border-radius: 5px;
		color: var(--st-text-3); cursor: pointer; display: grid; place-items: center; text-decoration: none;
	}
	.st-post-item-acts a:hover, .st-post-item-acts button:hover { background: var(--st-surface); color: var(--st-text); }

	.st-canvas { display: flex; flex-direction: column; height: 100vh; overflow: hidden; background: var(--st-surface); }
	.st-canvas-bar {
		display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; flex-wrap: wrap;
		padding: 0.6rem 1.25rem; border-bottom: 1px solid var(--st-border); background: var(--st-surface);
	}
	.st-canvas-bar-left, .st-canvas-bar-right { display: flex; align-items: center; gap: 0.45rem; flex-wrap: wrap; }
	.st-meta-pill { font-size: 0.75rem; color: var(--st-text-3); }
	.st-uploading { color: var(--st-accent); font-weight: 600; }

	.st-title-wrap { padding: 1.25rem 2rem 0.75rem; border-bottom: 1px solid var(--st-border); }
	.st-title-input {
		width: 100%; border: none; background: transparent; color: var(--st-text);
		font-size: 1.65rem; font-weight: 700; outline: none; margin-bottom: 0.65rem;
	}
	.st-md-toolbar { display: flex; align-items: center; gap: 0.25rem; flex-wrap: wrap; }
	.st-md-toolbar button {
		height: 26px; padding: 0 0.5rem; border: none; background: transparent; border-radius: 6px;
		color: var(--st-text-2); font-size: 0.78rem; cursor: pointer;
	}
	.st-md-toolbar button:hover { background: var(--st-surface-2); color: var(--st-text); }
	.st-tb-sep { width: 1px; height: 14px; background: var(--st-border); margin: 0 0.25rem; }

	.st-pane-wrap { flex: 1; min-height: 0; display: grid; grid-template-columns: 1fr; }
	.st-pane-wrap.split { grid-template-columns: 1fr 1fr; }
	.st-md-editor {
		width: 100%; height: 100%; box-sizing: border-box; resize: none; border: none; outline: none;
		padding: 1.25rem 2rem 4rem; background: var(--st-surface); color: var(--st-text);
		font-family: "JetBrains Mono Variable", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
		font-size: 0.92rem; line-height: 1.8; overflow-y: auto;
	}
	.st-pane-wrap.split .st-md-editor { border-right: 1px solid var(--st-border); }
	.st-md-preview {
		padding: 1.25rem 2rem 4rem; overflow-y: auto; line-height: 1.8; font-size: 0.95rem;
	}
	.st-md-preview :global(h1), .st-md-preview :global(h2), .st-md-preview :global(h3) { margin: 1.25rem 0 0.5rem; font-weight: 700; }
	.st-md-preview :global(p) { margin: 0.65rem 0; }
	.st-md-preview :global(blockquote) { margin: 0.75rem 0; padding: 0.25rem 0.9rem; border-left: 3px solid var(--st-accent); color: var(--st-text-2); }
	.st-md-preview :global(pre) { background: var(--st-surface-2); padding: 0.85rem 1rem; border-radius: 10px; overflow-x: auto; }
	.st-md-preview :global(code) { font-family: ui-monospace, monospace; font-size: 0.86em; background: var(--st-surface-2); padding: 0.1rem 0.35rem; border-radius: 4px; }
	.st-md-preview :global(pre code) { background: none; padding: 0; }
	.st-md-preview :global(.md-img) { max-width: 100%; border-radius: 10px; margin: 0.5rem 0; }
	.st-md-preview :global(.md-empty) { color: var(--st-text-3); }

	/* Drawer & Modals */
	.st-mask { position: fixed; inset: 0; background: rgba(0, 0, 0, 0.38); border: none; z-index: 60; cursor: pointer; }
	.st-drawer {
		position: fixed; top: 0; right: 0; bottom: 0; width: min(380px, 92vw);
		background: var(--st-surface); border-left: 1px solid var(--st-border);
		z-index: 70; display: flex; flex-direction: column;
		box-shadow: -8px 0 30px rgba(0, 0, 0, 0.12);
	}
	.st-drawer-head { display: flex; align-items: center; justify-content: space-between; padding: 1rem 1.25rem; border-bottom: 1px solid var(--st-border); }
	.st-drawer-head h3 { margin: 0; font-size: 0.95rem; font-weight: 700; }
	.st-drawer-body { flex: 1; overflow-y: auto; padding: 1.25rem; display: flex; flex-direction: column; gap: 1rem; }
	.st-drawer-foot { padding: 1rem 1.25rem; border-top: 1px solid var(--st-border); }

	.st-form { display: flex; flex-direction: column; gap: 1.1rem; }
	.st-field { display: flex; flex-direction: column; gap: 0.4rem; font-size: 0.82rem; font-weight: 600; color: var(--st-text-2); }
	.st-chips { display: flex; flex-wrap: wrap; gap: 0.35rem; margin-top: 0.25rem; }
	.st-chips button {
		padding: 0.25rem 0.65rem; border-radius: 7px; border: 1px solid var(--st-border);
		background: var(--st-bg); color: var(--st-text-2); font-size: 0.78rem; cursor: pointer;
	}
	.st-chips button.active { background: var(--st-accent-soft); border-color: var(--st-accent); color: var(--st-accent); font-weight: 600; }
	.st-switch-row { display: flex; align-items: center; justify-content: space-between; font-size: 0.85rem; color: var(--st-text); cursor: pointer; }
	.st-cover-preview { position: relative; border-radius: 10px; overflow: hidden; border: 1px solid var(--st-border); }
	.st-cover-preview img { width: 100%; height: 140px; object-fit: cover; display: block; }
	.st-cover-preview button {
		position: absolute; top: 6px; right: 6px; padding: 0.2rem 0.5rem; font-size: 0.72rem;
		border: none; border-radius: 6px; background: rgba(0, 0, 0, 0.65); color: #fff; cursor: pointer;
	}
	.st-hue-row { display: flex; align-items: center; gap: 0.75rem; }
	.st-range { flex: 1; }
	.st-swatch { width: 28px; height: 28px; border-radius: 8px; border: 1px solid var(--st-border); flex: none; }

	/* Moments & Media */
	.st-moment-bar { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; flex-wrap: wrap; margin-top: 0.75rem; }
	.st-inline-check { display: inline-flex; align-items: center; gap: 0.3rem; font-size: 0.8rem; color: var(--st-text-2); cursor: pointer; }
	.st-thumbs { display: flex; flex-wrap: wrap; gap: 0.5rem; margin-top: 0.65rem; }
	.st-thumb { position: relative; width: 72px; height: 72px; border-radius: 9px; overflow: hidden; border: 1px solid var(--st-border); }
	.st-thumb img { width: 100%; height: 100%; object-fit: cover; }
	.st-thumb button {
		position: absolute; top: 2px; right: 2px; width: 20px; height: 20px; border: none; border-radius: 50%;
		background: rgba(0, 0, 0, 0.65); color: #fff; cursor: pointer; font-size: 12px; line-height: 1;
	}
	.st-moments-list { display: flex; flex-direction: column; gap: 0.9rem; }
	.st-moment-item { padding-bottom: 0.9rem; border-bottom: 1px solid var(--st-border); }
	.st-moment-item:last-child { border-bottom: none; padding-bottom: 0; }
	.st-moment-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 0.35rem; }
	.st-moment-text { margin: 0; font-size: 0.9rem; line-height: 1.65; white-space: pre-wrap; }
	.st-moment-tags { display: flex; gap: 0.4rem; margin-top: 0.4rem; font-size: 0.75rem; color: var(--st-accent); }

	.st-page.drag-over { outline: 2px dashed var(--st-accent); outline-offset: -8px; }
	.st-media-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(185px, 1fr)); gap: 0.85rem; }
	.st-media-card {
		background: var(--st-surface); border: 1px solid var(--st-border);
		border-radius: 12px; overflow: hidden; display: flex; flex-direction: column;
	}
	.st-media-thumb { aspect-ratio: 4/3; border: none; padding: 0; background: var(--st-surface-2); cursor: zoom-in; overflow: hidden; }
	.st-media-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; transition: transform 0.2s; }
	.st-media-card:hover .st-media-thumb img { transform: scale(1.04); }
	.st-media-info { padding: 0.6rem 0.7rem; }
	.st-media-name { font-size: 0.78rem; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.st-media-meta { font-size: 0.7rem; color: var(--st-text-3); margin: 0.15rem 0 0.45rem; }
	.st-media-acts { display: flex; gap: 0.3rem; }
	.st-media-acts button {
		flex: 1; height: 26px; border: 1px solid var(--st-border); border-radius: 6px;
		background: var(--st-bg); color: var(--st-text-2); font-size: 0.72rem; cursor: pointer;
	}
	.st-media-acts button:hover { border-color: var(--st-accent); color: var(--st-accent); }
	.st-media-acts button.danger:hover { border-color: var(--st-danger); color: var(--st-danger); }

	/* Modal & Lightbox */
	.st-modal {
		position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%);
		width: min(620px, 92vw); max-height: 80vh; background: var(--st-surface);
		border: 1px solid var(--st-border); border-radius: 14px; z-index: 75;
		display: flex; flex-direction: column; overflow: hidden;
	}
	.st-modal-body { padding: 1rem; overflow-y: auto; }
	.st-picker-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(110px, 1fr)); gap: 0.6rem; }
	.st-picker-item { aspect-ratio: 1; border: 1px solid var(--st-border); border-radius: 9px; overflow: hidden; padding: 0; cursor: pointer; }
	.st-picker-item img { width: 100%; height: 100%; object-fit: cover; display: block; }
	.st-lightbox {
		position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%);
		z-index: 80; max-width: 90vw; max-height: 88vh; display: flex; flex-direction: column;
		background: var(--st-surface); border-radius: 14px; overflow: hidden; border: 1px solid var(--st-border);
	}
	.st-lightbox img { max-width: 88vw; max-height: 76vh; object-fit: contain; display: block; background: #000; }
	.st-lightbox-bar { display: flex; align-items: center; justify-content: space-between; gap: 1rem; padding: 0.7rem 1rem; font-size: 0.82rem; }

	/* Toasts */
	.st-toasts { position: fixed; right: 1.25rem; bottom: 1.25rem; z-index: 90; display: flex; flex-direction: column; gap: 0.5rem; }
	.st-toast {
		padding: 0.6rem 1rem; border-radius: 10px; font-size: 0.82rem; font-weight: 500;
		background: var(--st-text); color: var(--st-bg); box-shadow: 0 6px 20px rgba(0, 0, 0, 0.18);
	}
	.st-toast.err { background: var(--st-danger); color: #fff; }
	.st-toast.info { background: var(--st-surface); color: var(--st-text); border: 1px solid var(--st-border); }

	@media (max-width: 860px) {
		.st-shell { grid-template-columns: 1fr; }
		.st-rail { position: fixed; left: 0; top: 0; bottom: 0; width: 240px; transform: translateX(-105%); transition: transform 0.2s; }
		.st-rail.open { transform: none; }
		.st-mobile-bar {
			display: flex; align-items: center; justify-content: space-between;
			padding: 0.65rem 1rem; border-bottom: 1px solid var(--st-border); background: var(--st-surface);
		}
		.st-mobile-title { font-weight: 700; font-size: 0.92rem; }
		.st-page { padding: 1.15rem 1rem 2.5rem; }
		.st-editor-shell { grid-template-columns: 1fr; height: auto; min-height: calc(100vh - 50px); }
		.st-post-list { height: auto; max-height: 220px; border-right: none; border-bottom: 1px solid var(--st-border); }
		.st-canvas { height: auto; min-height: 75vh; }
		.st-title-wrap, .st-md-editor, .st-md-preview { padding-left: 1rem; padding-right: 1rem; }
	}
</style>
