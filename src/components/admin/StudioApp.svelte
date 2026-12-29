<script lang="ts">
import { onMount } from "svelte";
import {
	type AppearanceData,
	type D1Comment,
	type D1Moment,
	type D1Post,
	type R2Image,
	type SiteInfoData,
	type StaticPostMeta,
	buildMarkdownWithFrontmatter,
	checkAuth,
	deleteD1Comment,
	deleteD1Moment,
	deleteD1Post,
	deleteR2Image,
	formatBytes,
	getD1Status,
	getRepoJson,
	getRepoTextFile,
	listAllD1Comments,
	listD1Moments,
	listD1Posts,
	listR2Images,
	listStaticPosts,
	login,
	logout,
	parseLocalMarkdown,
	putRepoJson,
	putRepoTextFile,
	renderMarkdownPreview,
	replyD1Comment,
	saveD1Moment,
	saveD1Post,
	uploadImageToR2,
} from "./studioApi";

type TabId = "home" | "posts" | "tags" | "moments" | "comments" | "media" | "settings";
type EditorMode = "write" | "split" | "preview";
type SettingsSub = "site" | "appearance";
type PostSource = "d1" | "repo";

interface UnifiedPostItem {
	key: string; // "d1:<slug>" or "repo:<id>"
	source: PostSource;
	slug: string;
	title: string;
	published: string;
	category: string;
	tags: string[];
	draft: boolean;
	d1?: D1Post;
	repo?: StaticPostMeta;
}

let authChecked = $state(false);
let authed = $state(false);
let password = $state("");
let loginError = $state("");
let loggingIn = $state(false);
let loginTyping = $state(false);
let loginStageEl: HTMLDivElement | undefined = $state();
let charPurpleEl: HTMLDivElement | undefined = $state();
let charBlackEl: HTMLDivElement | undefined = $state();
let charOrangeEl: HTMLDivElement | undefined = $state();
let charYellowEl: HTMLDivElement | undefined = $state();
let purpleBlink = $state(false);
let blackBlink = $state(false);

let activeTab = $state<TabId>("home");
let mobileNavOpen = $state(false);
let moreOpen = $state(false);
let isDark = $state(false);

// Data
let d1Enabled = $state(false);
let r2Enabled = $state(false);
let d1Posts = $state<D1Post[]>([]);
let staticPosts = $state<StaticPostMeta[]>([]);
let moments = $state<D1Moment[]>([]);
let comments = $state<D1Comment[]>([]);
let images = $state<R2Image[]>([]);
let loadingData = $state(false);
let replyingCommentId = $state("");
let replyCommentText = $state("");
let sendingReply = $state(false);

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
let postSourceFilter = $state<"all" | "d1" | "repo">("all");
let editorMode = $state<EditorMode>("write");
let settingsDrawerOpen = $state(false);
let savingPost = $state(false);
let loadingRepoPost = $state(false);
let uploadingPostImg = $state(false);
let postDirty = $state(false);
let postTextareaEl: HTMLTextAreaElement | undefined = $state();
let mdFileInputEl: HTMLInputElement | undefined = $state();
let postImgInputEl: HTMLInputElement | undefined = $state();
let coverImgInputEl: HTMLInputElement | undefined = $state();

// Current editing post
let editSource = $state<PostSource>("d1");
let editRepoPath = $state("");
let editRepoSha = $state("");
let editSlug = $state("");
let editOriginalKey = $state("");
let editTitle = $state("");
let editContent = $state("");
let editDescription = $state("");
let editCategory = $state("生活");
let editTags = $state<string[]>([]);
let newTagInput = $state("");
let editImage = $state("");
let editPublished = $state(todayStr());
let editDraft = $state(false);

// R2 Picker Modal
let pickerTarget = $state<"none" | "body" | "cover">("none");

// ── Tags Manager State ────────────────────────────────────────
let selectedTag = $state<string | null>(null);
let renameTagValue = $state("");
let newManagedTag = $state("");
let customTags = $state<string[]>([]);
let tagBatchBusy = $state(false);

// ── Moments State ─────────────────────────────────────────────
let editMomentId = $state("");
let momentText = $state("");
let momentImages = $state<string[]>([]);
let momentTags = $state<string[]>([]);
let momentTagInput = $state("");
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

// ── Derived Unified Lists ─────────────────────────────────────
let unifiedPosts = $derived.by<UnifiedPostItem[]>(() => {
	const list: UnifiedPostItem[] = [];
	const seenSlugs = new Set<string>();
	for (const p of d1Posts) {
		seenSlugs.add(p.slug);
		list.push({
			key: `d1:${p.slug}`,
			source: "d1",
			slug: p.slug,
			title: p.title || p.slug,
			published: (p.published || "").slice(0, 10),
			category: p.category || "未分类",
			tags: p.tags || [],
			draft: Boolean(p.draft),
			d1: p,
		});
	}
	for (const s of staticPosts) {
		if (seenSlugs.has(s.id)) continue;
		const d = new Date(Number(s.published) || s.published || 0);
		const dateStr = Number.isNaN(d.getTime())
			? ""
			: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
		list.push({
			key: `repo:${s.id}`,
			source: "repo",
			slug: s.id,
			title: s.title || s.id,
			published: dateStr,
			category: s.category || "未分类",
			tags: Array.isArray(s.tags) ? s.tags : [],
			draft: false,
			repo: s,
		});
	}
	return list.sort((a, b) => (b.published || "").localeCompare(a.published || ""));
});

let filteredPosts = $derived(
	unifiedPosts.filter((p) => {
		if (postSourceFilter !== "all" && p.source !== postSourceFilter) return false;
		const q = postSearch.trim().toLowerCase();
		if (!q) return true;
		return (
			p.title.toLowerCase().includes(q) ||
			p.slug.toLowerCase().includes(q) ||
			p.category.toLowerCase().includes(q) ||
			p.tags.some((t) => t.toLowerCase().includes(q))
		);
	}),
);

let allCategories = $derived.by(() => {
	const set = new Set<string>(["生活", "技术", "读书", "音乐", "随笔"]);
	for (const p of unifiedPosts) {
		if (p.category && p.category !== "未分类") set.add(p.category);
	}
	return Array.from(set);
});

let tagStats = $derived.by(() => {
	const map = new Map<string, { tag: string; count: number; d1Count: number; posts: UnifiedPostItem[] }>();
	for (const ct of customTags) {
		const t = ct.trim();
		if (t && !map.has(t)) map.set(t, { tag: t, count: 0, d1Count: 0, posts: [] });
	}
	for (const p of unifiedPosts) {
		for (const raw of p.tags) {
			const t = raw.trim();
			if (!t) continue;
			let entry = map.get(t);
			if (!entry) {
				entry = { tag: t, count: 0, d1Count: 0, posts: [] };
				map.set(t, entry);
			}
			entry.count++;
			if (p.source === "d1") entry.d1Count++;
			entry.posts.push(p);
		}
	}
	return Array.from(map.values()).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
});

let suggestedTags = $derived(
	tagStats.map((x) => x.tag).filter((t) => !editTags.includes(t)).slice(0, 12),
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

// ── Real Browser History Navigation (Back / Forward) ──────────
function pushRoute(tab: TabId, sub = "") {
	const hash = sub ? `#${tab}/${encodeURIComponent(sub)}` : `#${tab}`;
	if (location.hash !== hash) {
		history.pushState({ tab, sub }, "", hash);
	}
}

function switchTab(tab: TabId, push = true) {
	if (activeTab === "posts" && tab !== "posts" && postDirty) {
		if (!confirm("当前文章有未保存的改动，确定离开吗？")) return;
		postDirty = false;
	}
	activeTab = tab;
	mobileNavOpen = false;
	if (push) pushRoute(tab);
	if (tab === "settings" && !settingsLoaded && !settingsLoading) {
		loadSettings();
	}
}

function applyHashFromLocation() {
	const raw = location.hash.replace(/^#/, "");
	if (!raw) {
		activeTab = "home";
		return;
	}
	const slash = raw.indexOf("/");
	const tabPart = (slash === -1 ? raw : raw.slice(0, slash)) as TabId;
	const subPart = slash === -1 ? "" : decodeURIComponent(raw.slice(slash + 1));

	if (["home", "posts", "tags", "moments", "comments", "media", "settings"].includes(tabPart)) {
		activeTab = tabPart;
		if (tabPart === "settings" && !settingsLoaded && !settingsLoading) {
			loadSettings();
		}
		if (tabPart === "posts" && subPart && subPart !== editOriginalKey) {
			const match = unifiedPosts.find((p) => p.key === subPart);
			if (match) openUnifiedPost(match, false);
		}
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
		applyHashFromLocation();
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
		const [status, sPosts] = await Promise.all([getD1Status(), listStaticPosts()]);
		d1Enabled = status.enabled;
		r2Enabled = status.r2;
		staticPosts = sPosts;
		if (d1Enabled) {
			const [pList, mList, cList, imgRes] = await Promise.all([
				listD1Posts().catch(() => []),
				listD1Moments().catch(() => []),
				listAllD1Comments().catch(() => []),
				listR2Images().catch(() => ({ r2: false, images: [] })),
			]);
			d1Posts = pList;
			moments = mList;
			comments = cList;
			images = imgRes.images;
			if (imgRes.r2) r2Enabled = true;
		}
	} finally {
		loadingData = false;
	}
}

// ── Tag Chip Helpers ──────────────────────────────────────────
function addTag(raw: string) {
	const parts = raw
		.split(/[,，\s]+/)
		.map((s) => s.trim().replace(/^#/, ""))
		.filter(Boolean);
	if (!parts.length) return;
	const next = [...editTags];
	for (const t of parts) {
		if (!next.includes(t)) next.push(t);
	}
	editTags = next;
	newTagInput = "";
	postDirty = true;
}

function removeTag(t: string) {
	editTags = editTags.filter((x) => x !== t);
	postDirty = true;
}

function onTagKeydown(e: KeyboardEvent) {
	if (e.key === "Enter" || e.key === "," || e.key === "，") {
		e.preventDefault();
		addTag(newTagInput);
	} else if (e.key === "Backspace" && !newTagInput && editTags.length > 0) {
		editTags = editTags.slice(0, -1);
		postDirty = true;
	}
}

// ── Posts Actions (Unified D1 + Repo) ─────────────────────────
function newPost(push = true) {
	if (postDirty && !confirm("当前文章有未保存的改动，确定新建吗？")) return;
	editSource = "d1";
	editRepoPath = "";
	editRepoSha = "";
	editSlug = "";
	editOriginalKey = "";
	editTitle = "";
	editContent = "";
	editDescription = "";
	editCategory = "生活";
	editTags = [];
	newTagInput = "";
	editImage = "";
	editPublished = todayStr();
	editDraft = false;
	postDirty = false;
	activeTab = "posts";
	mobileNavOpen = false;
	if (push) pushRoute("posts");
}

async function openUnifiedPost(item: UnifiedPostItem, push = true) {
	if (postDirty && item.key !== editOriginalKey) {
		if (!confirm("当前文章有未保存的改动，确定切换文章吗？")) return;
	}
	activeTab = "posts";
	mobileNavOpen = false;
	if (push) pushRoute("posts", item.key);

	if (item.source === "d1" && item.d1) {
		const p = item.d1;
		editSource = "d1";
		editRepoPath = "";
		editRepoSha = "";
		editSlug = p.slug;
		editOriginalKey = item.key;
		editTitle = p.title || "";
		editContent = p.content || "";
		editDescription = p.description || "";
		editCategory = p.category || "生活";
		editTags = [...(p.tags || [])];
		editImage = p.image || "";
		editPublished = (p.published || todayStr()).slice(0, 10);
		editDraft = Boolean(p.draft);
		postDirty = false;
		return;
	}

	// 静态仓库文章：通过 GitHub 代理拉取原始 Markdown
	loadingRepoPost = true;
	editSource = "repo";
	editOriginalKey = item.key;
	editSlug = item.slug;
	editTitle = item.title;
	editCategory = item.category;
	editTags = [...item.tags];
	editPublished = item.published || todayStr();
	editContent = "正在读取仓库文章内容…";
	postDirty = false;

	try {
		const candidates = [`src/content/posts/${item.slug}.md`, `src/content/posts/${item.slug}.mdx`];
		let loaded: { text: string; sha: string; path: string } | null = null;
		for (const path of candidates) {
			try {
				const r = await getRepoTextFile(path);
				loaded = { ...r, path };
				break;
			} catch {}
		}
		if (!loaded) throw new Error("未在仓库找到对应 Markdown 文件");
		const parsed = parseLocalMarkdown(loaded.text);
		editRepoPath = loaded.path;
		editRepoSha = loaded.sha;
		if (parsed.title) editTitle = parsed.title;
		if (parsed.category) editCategory = parsed.category;
		if (parsed.tags) editTags = parsed.tags;
		editDescription = parsed.description || "";
		editImage = parsed.image || "";
		if (parsed.published) editPublished = parsed.published;
		editContent = parsed.body;
		editDraft = false;
		postDirty = false;
	} catch (err) {
		notify(`读取仓库文章失败：${err instanceof Error ? err.message : String(err)}`, "err");
	} finally {
		loadingRepoPost = false;
	}
}

async function publishPost() {
	if (newTagInput.trim()) addTag(newTagInput);
	if (!editTitle.trim()) {
		notify("先写个标题吧", "err");
		return;
	}

	savingPost = true;
	try {
		if (editSource === "repo" && editRepoPath && editRepoSha) {
			const md = buildMarkdownWithFrontmatter({
				title: editTitle.trim(),
				published: editPublished || todayStr(),
				tags: editTags,
				category: editCategory.trim() || "生活",
				description: editDescription.trim(),
				image: editImage.trim(),
				draft: editDraft,
				content: editContent,
			});
			const res = await putRepoTextFile(
				editRepoPath,
				md,
				editRepoSha,
				`content: update ${editTitle.trim()}`,
			);
			editRepoSha = res.sha;
			postDirty = false;
			// 更新本地列表里的元数据，立即可见
			staticPosts = staticPosts.map((s) =>
				s.id === editSlug
					? { ...s, title: editTitle.trim(), category: editCategory.trim(), tags: [...editTags] }
					: s,
			);
			notify("仓库文章已保存（Cloudflare 约 1–2 分钟生效）✓");
			return;
		}

		if (!d1Enabled) {
			notify("当前环境未连接 Cloudflare D1，请在线上后台发布", "err");
			return;
		}
		const slug =
			editSlug.trim() ||
			editTitle
				.trim()
				.replace(/[\\/?#%*:"<>|]/g, "-")
				.replace(/\s+/g, "-")
				.slice(0, 60);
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
			tags: editTags,
			image: editImage.trim(),
			published: editPublished || todayStr(),
			draft: editDraft,
		});
		editSlug = res.slug;
		editOriginalKey = `d1:${res.slug}`;
		postDirty = false;
		d1Posts = await listD1Posts();
		pushRoute("posts", editOriginalKey);
		notify(editDraft ? "草稿已保存 ✓" : "已 0 秒发布上线 ✓");
	} catch (err) {
		notify(`保存失败：${err instanceof Error ? err.message : String(err)}`, "err");
	} finally {
		savingPost = false;
	}
}

async function removeD1PostItem(item: UnifiedPostItem) {
	if (item.source !== "d1") {
		notify("仓库静态文章请在编辑器中修改，或从 Git 仓库删除", "info");
		return;
	}
	if (!confirm(`确定删除在线文章《${item.title}》吗？删除后立即从前台下线。`)) return;
	try {
		await deleteD1Post(item.slug);
		d1Posts = d1Posts.filter((x) => x.slug !== item.slug);
		if (editOriginalKey === item.key) {
			postDirty = false;
			newPost(false);
		}
		notify("文章已删除", "info");
	} catch (err) {
		notify(`删除失败：${err instanceof Error ? err.message : String(err)}`, "err");
	}
}

function insertAtCursor(before: string, after = "") {
	const el = postTextareaEl;
	if (!el) {
		editContent += before + after;
		postDirty = true;
		return;
	}
	const start = el.selectionStart ?? editContent.length;
	const end = el.selectionEnd ?? editContent.length;
	const sel = editContent.slice(start, end);
	editContent = editContent.slice(0, start) + before + sel + after + editContent.slice(end);
	postDirty = true;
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
			if (parsed.tags?.length) editTags = parsed.tags;
			if (parsed.description) editDescription = parsed.description;
			if (parsed.image) editImage = parsed.image;
			if (parsed.published) editPublished = parsed.published;
			editContent = parsed.body;
			postDirty = true;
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
		postDirty = true;
		notify("封面图已秒传至 R2 ✓");
	} catch (err) {
		notify(`封面上传失败：${err instanceof Error ? err.message : String(err)}`, "err");
	} finally {
		uploadingPostImg = false;
	}
}

// ── Batch Tag Operations ──────────────────────────────────────
function persistCustomTags(next: string[]) {
	customTags = next;
	try {
		localStorage.setItem("wwppl_custom_tags", JSON.stringify(next));
	} catch {}
}

function createManagedTag() {
	const t = newManagedTag.trim().replace(/^#/, "");
	if (!t) return;
	if (!customTags.includes(t)) persistCustomTags([...customTags, t]);
	newManagedTag = "";
	selectedTag = t;
	renameTagValue = t;
	notify(`已添加标签「#${t}」，写文章时可直接点选 ✓`);
}

function removeCustomUnusedTag(tag: string) {
	persistCustomTags(customTags.filter((x) => x !== tag));
	if (selectedTag === tag) selectedTag = null;
	notify(`已移除空标签「#${tag}」`, "info");
}

async function batchRenameTag(oldTag: string) {
	const next = renameTagValue.trim().replace(/^#/, "");
	if (!next || next === oldTag) return;
	const affectedD1 = d1Posts.filter((p) => (p.tags || []).includes(oldTag));
	if (affectedD1.length === 0) {
		notify("该标签目前只在静态仓库文章中，请点下方文章进入编辑后修改", "info");
		return;
	}
	tagBatchBusy = true;
	try {
		for (const p of affectedD1) {
			const updatedTags = Array.from(
				new Set((p.tags || []).map((t) => (t === oldTag ? next : t))),
			);
			await saveD1Post({ ...p, tags: updatedTags });
		}
		d1Posts = await listD1Posts();
		selectedTag = next;
		renameTagValue = next;
		notify(`已将 ${affectedD1.length} 篇在线文章的标签「${oldTag}」改为「${next}」✓`);
	} catch (err) {
		notify(`重命名失败：${err instanceof Error ? err.message : String(err)}`, "err");
	} finally {
		tagBatchBusy = false;
	}
}

async function batchDeleteTag(tag: string) {
	const affectedD1 = d1Posts.filter((p) => (p.tags || []).includes(tag));
	if (affectedD1.length === 0) {
		notify("该标签目前只在静态仓库文章中，请点下方文章进入编辑后移除", "info");
		return;
	}
	if (!confirm(`确定从 ${affectedD1.length} 篇在线文章中移除标签「#${tag}」吗？`)) return;
	tagBatchBusy = true;
	try {
		for (const p of affectedD1) {
			await saveD1Post({ ...p, tags: (p.tags || []).filter((t) => t !== tag) });
		}
		d1Posts = await listD1Posts();
		selectedTag = null;
		notify(`已移除标签「#${tag}」✓`, "info");
	} catch (err) {
		notify(`操作失败：${err instanceof Error ? err.message : String(err)}`, "err");
	} finally {
		tagBatchBusy = false;
	}
}

// ── Moments Actions (Create + Edit + Delete) ──────────────────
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

function startEditMoment(m: D1Moment) {
	editMomentId = m.id;
	momentText = m.content || "";
	momentImages = [...(m.images || [])];
	momentTags = [...(m.tags || [])];
	momentPinned = Boolean(m.pinned);
	window.scrollTo({ top: 0, behavior: "smooth" });
}

function cancelEditMoment() {
	editMomentId = "";
	momentText = "";
	momentImages = [];
	momentTags = [];
	momentTagInput = "";
	momentPinned = false;
}

function addMomentTag(raw: string) {
	const parts = raw.split(/[,，\s]+/).map((s) => s.trim().replace(/^#/, "")).filter(Boolean);
	if (!parts.length) return;
	momentTags = Array.from(new Set([...momentTags, ...parts]));
	momentTagInput = "";
}

async function publishMoment() {
	if (momentTagInput.trim()) addMomentTag(momentTagInput);
	if (!momentText.trim() && momentImages.length === 0) {
		notify("写点内容或配张图吧", "err");
		return;
	}
	savingMoment = true;
	try {
		await saveD1Moment({
			id: editMomentId || undefined,
			content: momentText.trim() || "分享图片",
			images: momentImages,
			tags: momentTags,
			pinned: momentPinned,
		});
		const wasEdit = Boolean(editMomentId);
		cancelEditMoment();
		moments = await listD1Moments();
		notify(wasEdit ? "动态已更新 ✓" : "朋友圈动态已秒发上线 ✓");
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
		if (editMomentId === m.id) cancelEditMoment();
		notify("动态已删除", "info");
	} catch (err) {
		notify(`删除失败：${err instanceof Error ? err.message : String(err)}`, "err");
	}
}

// ── Comments Actions ──────────────────────────────────────────
async function removeCommentItem(c: D1Comment) {
	if (!confirm(`确定删除 ${c.nick} 的这条评论吗？`)) return;
	try {
		await deleteD1Comment(c.id);
		comments = comments.filter((x) => x.id !== c.id);
		notify("评论已删除", "info");
	} catch (err) {
		notify(`删除失败：${err instanceof Error ? err.message : String(err)}`, "err");
	}
}

async function sendCommentReply(c: D1Comment) {
	if (!replyCommentText.trim()) return;
	sendingReply = true;
	try {
		await replyD1Comment({
			path: c.path,
			nick: siteInfo.authorName || "WWPPL",
			qq: "3057067320",
			content: replyCommentText.trim(),
			replyTo: c.id,
			replyNick: c.nick,
		});
		replyCommentText = "";
		replyingCommentId = "";
		comments = await listAllD1Comments();
		notify("已回复评论 ✓");
	} catch (err) {
		notify(`回复失败：${err instanceof Error ? err.message : String(err)}`, "err");
	} finally {
		sendingReply = false;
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

// ── Lifecycle, Popstate, Unsaved Guard & Shortcuts ────────────
onMount(() => {
	isDark = document.documentElement.classList.contains("dark");
	try {
		const savedTags = JSON.parse(localStorage.getItem("wwppl_custom_tags") || "[]");
		if (Array.isArray(savedTags)) customTags = savedTags.filter((x) => typeof x === "string");
	} catch {}
	if (!location.hash) {
		history.replaceState({ tab: "home", sub: "" }, "", "#home");
	}

	checkAuth().then(async (ok) => {
		authed = ok;
		authChecked = true;
		if (ok) {
			await bootstrapData();
			applyHashFromLocation();
		}
	});

	const onPop = () => applyHashFromLocation();
	const onBeforeUnload = (e: BeforeUnloadEvent) => {
		if (postDirty) {
			e.preventDefault();
			e.returnValue = "";
		}
	};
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

	window.addEventListener("popstate", onPop);
	window.addEventListener("hashchange", onPop);
	window.addEventListener("beforeunload", onBeforeUnload);
	window.addEventListener("keydown", onKey);

	// 登录页左侧角色动画：鼠标瞳孔追踪 + 自然眨眼 + 身体轻倾斜
	let mx = window.innerWidth / 2;
	let my = window.innerHeight / 2;
	let rafId = 0;
	let blinkT1: ReturnType<typeof setTimeout> | null = null;
	let blinkT2: ReturnType<typeof setTimeout> | null = null;

	const onMouseMove = (e: MouseEvent) => {
		mx = e.clientX;
		my = e.clientY;
	};
	window.addEventListener("mousemove", onMouseMove, { passive: true });

	const scheduleBlink = (which: "purple" | "black") => {
		const delay = 2800 + Math.random() * 3800;
		const t = setTimeout(() => {
			if (which === "purple") purpleBlink = true;
			else blackBlink = true;
			setTimeout(() => {
				if (which === "purple") purpleBlink = false;
				else blackBlink = false;
				scheduleBlink(which);
			}, 150);
		}, delay);
		if (which === "purple") blinkT1 = t;
		else blinkT2 = t;
	};
	scheduleBlink("purple");
	scheduleBlink("black");

	const animateChars = () => {
		if (!authed && loginStageEl && charPurpleEl && charBlackEl && charOrangeEl && charYellowEl) {
			loginStageEl.querySelectorAll<HTMLElement>("[data-char]").forEach((pupil) => {
				const ch = pupil.dataset.char;
				const maxDist = ch === "black" ? 4 : 5;
				const parent = pupil.classList.contains("st-eye-pupil") && pupil.parentElement
					? pupil.parentElement
					: pupil;
				const rect = parent.getBoundingClientRect();
				const cx = rect.left + rect.width / 2;
				const cy = rect.top + rect.height / 2;
				const dx = mx - cx;
				const dy = my - cy;
				const dist = Math.min(Math.hypot(dx, dy), maxDist);
				const angle = Math.atan2(dy, dx);
				const px = loginTyping ? -maxDist * 0.7 : Math.cos(angle) * dist;
				const py = loginTyping ? -maxDist * 0.4 : Math.sin(angle) * dist;
				pupil.style.transform = `translate(${px}px, ${py}px)`;
			});

			const sr = loginStageEl.getBoundingClientRect();
			const sdx = mx - (sr.left + sr.width / 2);
			const skew = Math.max(-6, Math.min(6, sdx / 120));
			charPurpleEl.style.transform = `skewX(${skew - 2}deg)`;
			charBlackEl.style.transform = `skewX(${skew * 1.2}deg)`;
			charOrangeEl.style.transform = `skewX(${skew * 0.5}deg)`;
			charYellowEl.style.transform = `skewX(${skew * 0.8}deg)`;
		}
		rafId = requestAnimationFrame(animateChars);
	};
	rafId = requestAnimationFrame(animateChars);

	return () => {
		cancelAnimationFrame(rafId);
		if (blinkT1) clearTimeout(blinkT1);
		if (blinkT2) clearTimeout(blinkT2);
		window.removeEventListener("mousemove", onMouseMove);
		window.removeEventListener("popstate", onPop);
		window.removeEventListener("hashchange", onPop);
		window.removeEventListener("beforeunload", onBeforeUnload);
		window.removeEventListener("keydown", onKey);
	};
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
	<div class="st-center"><div class="st-spinner"></div></div>
{:else if !authed}
	<div class="st-login-split">
		<div class="st-login-left">
			<div class="st-login-left-brand">
				<img src="/assets/avatar.png" alt="WWPPL" class="st-avatar" />
				<span>WWPPL 创作台</span>
			</div>

			<div class="st-characters">
				<div class="st-char-stage" bind:this={loginStageEl}>
					<div class="st-character st-char-purple" bind:this={charPurpleEl}>
						<div class="st-char-eyes">
							<div class="st-eye" class:blink={purpleBlink}><div class="st-eye-pupil" data-char="purple"></div></div>
							<div class="st-eye" class:blink={purpleBlink}><div class="st-eye-pupil" data-char="purple"></div></div>
						</div>
					</div>
					<div class="st-character st-char-black" bind:this={charBlackEl}>
						<div class="st-char-eyes">
							<div class="st-eye" class:blink={blackBlink}><div class="st-eye-pupil" data-char="black"></div></div>
							<div class="st-eye" class:blink={blackBlink}><div class="st-eye-pupil" data-char="black"></div></div>
						</div>
					</div>
					<div class="st-character st-char-orange" bind:this={charOrangeEl}>
						<div class="st-char-eyes">
							<div class="st-pupil-only" data-char="orange"></div>
							<div class="st-pupil-only" data-char="orange"></div>
						</div>
					</div>
					<div class="st-character st-char-yellow" bind:this={charYellowEl}>
						<div class="st-char-eyes">
							<div class="st-pupil-only" data-char="yellow"></div>
							<div class="st-pupil-only" data-char="yellow"></div>
						</div>
						<div class="st-yellow-mouth"></div>
					</div>
				</div>
			</div>

			<div class="st-login-left-foot">
				<a href="/">首页</a>
				<a href="/moments/">朋友圈</a>
				<a href="/about/">关于我</a>
			</div>
		</div>

		<div class="st-login-right">
			<form class="st-login-card" onsubmit={handleLogin}>
				<div class="st-login-brand">
					<img src="/assets/avatar.png" alt="WWPPL" class="st-avatar-lg" />
					<div>
						<h1>欢迎回来</h1>
						<p>输入密码进入 WWPPL 创作台</p>
					</div>
				</div>
				<input
					type="password"
					class="st-input"
					bind:value={password}
					onfocus={() => (loginTyping = true)}
					onblur={() => (loginTyping = false)}
					placeholder="••••••••"
					autocomplete="current-password"
				/>
				{#if loginError}<p class="st-err">{loginError}</p>{/if}
				<button type="submit" class="st-btn st-btn-primary st-w-full" disabled={loggingIn}>
					{loggingIn ? "验证中…" : "进入创作台"}
				</button>
				<a href="/" class="st-login-back">← 返回博客首页</a>
			</form>
		</div>
	</div>
{:else}
	<div class="st-shell">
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
					{#if unifiedPosts.length > 0}<em class="st-count">{unifiedPosts.length}</em>{/if}
				</button>
				<button type="button" class="st-nav-item" class:active={activeTab === "tags"} onclick={() => switchTab("tags")}>
					<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><circle cx="7" cy="7" r="1.2"/></svg>
					<span>标签与分类</span>
					{#if tagStats.length > 0}<em class="st-count">{tagStats.length}</em>{/if}
				</button>
				<button type="button" class="st-nav-item" class:active={activeTab === "moments"} onclick={() => switchTab("moments")}>
					<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8z"/></svg>
					<span>朋友圈</span>
					{#if moments.length > 0}<em class="st-count">{moments.length}</em>{/if}
				</button>
				<button type="button" class="st-nav-item" class:active={activeTab === "comments"} onclick={() => switchTab("comments")}>
					<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
					<span>评论</span>
					{#if comments.length > 0}<em class="st-count">{comments.length}</em>{/if}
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
				<button type="button" class="st-foot-btn" onclick={toggleTheme}>{isDark ? "浅色" : "深色"}</button>
				<button type="button" class="st-foot-btn st-foot-danger" onclick={handleLogout}>退出</button>
			</div>
		</aside>

		{#if mobileNavOpen}
			<button type="button" class="st-mask" aria-label="关闭菜单" onclick={() => (mobileNavOpen = false)}></button>
		{/if}

		<main class="st-main">
			<header class="st-mobile-bar">
				<button type="button" class="st-icon-btn" aria-label="菜单" onclick={() => (mobileNavOpen = true)}>☰</button>
				<span class="st-mobile-title">
					{activeTab === "home" ? "概览" : activeTab === "posts" ? "文章写作" : activeTab === "tags" ? "标签与分类" : activeTab === "moments" ? "朋友圈" : activeTab === "comments" ? "全站评论" : activeTab === "media" ? "R2 图床" : "站点设置"}
				</span>
				<button type="button" class="st-btn st-btn-sm st-btn-primary" onclick={() => newPost()}>+ 写文章</button>
			</header>

			<!-- ==================== TAB 1: 概览 ==================== -->
			{#if activeTab === "home"}
				<div class="st-page st-narrow">
					<div class="st-hero-head">
						<div>
							<h1 class="st-h1">{greeting()}</h1>
							<p class="st-sub">全部文章（在线 + 仓库）、标签、朋友圈与 R2 图床都在这里一站管理，支持浏览器前进后退。</p>
						</div>
						<button type="button" class="st-btn st-btn-primary" onclick={() => newPost()}>+ 写新文章</button>
					</div>

					<div class="st-stats-grid st-stats-4">
						<button type="button" class="st-stat-card" onclick={() => switchTab("posts")}>
							<span class="st-stat-num">{unifiedPosts.length}</span>
							<span class="st-stat-label">全部文章</span>
						</button>
						<button type="button" class="st-stat-card" onclick={() => switchTab("tags")}>
							<span class="st-stat-num">{tagStats.length}</span>
							<span class="st-stat-label">个标签</span>
						</button>
						<button type="button" class="st-stat-card" onclick={() => switchTab("moments")}>
							<span class="st-stat-num">{moments.length}</span>
							<span class="st-stat-label">朋友圈动态</span>
						</button>
						<button type="button" class="st-stat-card" onclick={() => switchTab("media")}>
							<span class="st-stat-num">{images.length}</span>
							<span class="st-stat-label">R2 图片</span>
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
							placeholder="想到什么先记下来，发布后立刻同步到首页「此刻 · 随记」和朋友圈…"
							onkeydown={(e) => {
								if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
									e.preventDefault();
									publishQuickMoment();
								}
							}}
						></textarea>
						<div class="st-card-foot">
							<button type="button" class="st-btn st-btn-ghost st-btn-sm" onclick={() => switchTab("moments")}>带图片 / 标签发动态 →</button>
							<button type="button" class="st-btn st-btn-primary st-btn-sm" disabled={quickMomentSending || !quickMomentText.trim()} onclick={publishQuickMoment}>
								{quickMomentSending ? "发布中…" : "发布动态"}
							</button>
						</div>
					</section>

					<section class="st-card">
						<div class="st-card-head">
							<h2>最近文章</h2>
							<button type="button" class="st-link-btn" onclick={() => switchTab("posts")}>全部管理 →</button>
						</div>
						{#if loadingData}
							<p class="st-empty">正在加载…</p>
						{:else if unifiedPosts.length === 0}
							<p class="st-empty">还没有文章，点右上角「+ 写新文章」开始吧。</p>
						{:else}
							<div class="st-list">
								{#each unifiedPosts.slice(0, 8) as p}
									<div class="st-list-row">
										<button type="button" class="st-list-main" onclick={() => openUnifiedPost(p)}>
											<span class="st-src-badge" class:online={p.source === "d1"}>{p.source === "d1" ? "在线" : "仓库"}</span>
											{#if p.draft}<span class="st-tag-draft">草稿</span>{/if}
											<span class="st-list-title">{p.title}</span>
										</button>
										<span class="st-list-meta">{p.published}{p.category ? ` · ${p.category}` : ""}</span>
										<a href={`/posts/${p.slug}/`} target="_blank" rel="noopener" class="st-link-btn">看前台</a>
									</div>
								{/each}
							</div>
						{/if}
					</section>
				</div>

			<!-- ==================== TAB 2: 文章写作工作台 ==================== -->
			{:else if activeTab === "posts"}
				<div class="st-editor-shell" class:list-hidden={!postListOpen}>
					{#if postListOpen}
						<aside class="st-post-list">
							<div class="st-post-list-head">
								<input type="search" class="st-input st-input-sm" bind:value={postSearch} placeholder="搜标题或标签…" />
								<button type="button" class="st-btn st-btn-primary st-btn-sm" onclick={() => newPost()}>+ 新建</button>
							</div>
							<div class="st-filter-tabs">
								<button type="button" class:active={postSourceFilter === "all"} onclick={() => (postSourceFilter = "all")}>全部 ({unifiedPosts.length})</button>
								<button type="button" class:active={postSourceFilter === "d1"} onclick={() => (postSourceFilter = "d1")}>在线 ({d1Posts.length})</button>
								<button type="button" class:active={postSourceFilter === "repo"} onclick={() => (postSourceFilter = "repo")}>仓库 ({staticPosts.length})</button>
							</div>
							<div class="st-post-list-scroll">
								{#if filteredPosts.length === 0}
									<p class="st-empty">没有匹配的文章</p>
								{:else}
									{#each filteredPosts as p}
										<div class="st-post-item" class:active={editOriginalKey === p.key}>
											<button type="button" class="st-post-item-btn" onclick={() => openUnifiedPost(p)}>
												<div class="st-post-item-title">
													<span class="st-src-badge" class:online={p.source === "d1"}>{p.source === "d1" ? "在线" : "仓库"}</span>
													{#if p.draft}<span class="st-tag-draft">草稿</span>{/if}
													<span>{p.title}</span>
												</div>
												<div class="st-post-item-meta">
													{p.published} · {p.category}
													{#if p.tags.length > 0} · #{p.tags.slice(0, 2).join(" #")}{/if}
												</div>
											</button>
											<div class="st-post-item-acts">
												<a href={`/posts/${p.slug}/`} target="_blank" rel="noopener" title="查看前台">↗</a>
												{#if p.source === "d1"}
													<button type="button" title="删除" onclick={() => removeD1PostItem(p)}>×</button>
												{/if}
											</div>
										</div>
									{/each}
								{/if}
							</div>
						</aside>
					{/if}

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
								<button type="button" class="st-btn st-btn-ghost st-btn-sm" onclick={() => (postListOpen = !postListOpen)}>
									{postListOpen ? "◧ 专注" : "◨ 列表"}
								</button>
								<span class="st-src-badge" class:online={editSource === "d1"}>
									{editSource === "d1" ? "D1 秒发" : "仓库文章"}
								</span>
								<span class="st-meta-pill">{wordCount} 字 · 约 {readMinutes} 分钟</span>
								{#if postDirty}<span class="st-dirty-pill">● 未保存</span>{/if}
								{#if uploadingPostImg || loadingRepoPost}<span class="st-meta-pill st-uploading">{loadingRepoPost ? "读取中…" : "传图中…"}</span>{/if}
							</div>

							<div class="st-canvas-bar-right">
								<div class="st-seg">
									<button type="button" class:active={editorMode === "write"} onclick={() => (editorMode = "write")}>写作</button>
									<button type="button" class:active={editorMode === "split"} onclick={() => (editorMode = "split")}>分屏</button>
									<button type="button" class:active={editorMode === "preview"} onclick={() => (editorMode = "preview")}>预览</button>
								</div>
								<button type="button" class="st-btn st-btn-ghost st-btn-sm" onclick={() => mdFileInputEl?.click()}>导入 .md</button>
								<button type="button" class="st-btn st-btn-ghost st-btn-sm" onclick={() => (settingsDrawerOpen = true)}>封面与高级</button>
								{#if editSlug}
									<a href={`/posts/${editSlug}/`} target="_blank" rel="noopener" class="st-btn st-btn-ghost st-btn-sm">看前台 ↗</a>
								{/if}
								<button type="button" class="st-btn st-btn-primary st-btn-sm" disabled={savingPost || loadingRepoPost} onclick={publishPost}>
									{savingPost ? "保存中…" : editSource === "repo" ? "保存到仓库" : editDraft ? "保存草稿" : "发布文章"}
								</button>
							</div>
						</div>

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

						<!-- 标题 + 内联分类与标签直编区（无需开抽屉！） -->
						<div class="st-title-wrap">
							<input
								type="text"
								class="st-title-input"
								bind:value={editTitle}
								oninput={() => (postDirty = true)}
								placeholder="输入文章标题…"
							/>

							<!-- 分类 + 标签直编条 -->
							<div class="st-inline-meta">
								<div class="st-cat-picker">
									<span class="st-inline-label">分类</span>
									<select class="st-cat-select" bind:value={editCategory} onchange={() => (postDirty = true)}>
										{#each allCategories as c}
											<option value={c}>{c}</option>
										{/each}
									</select>
								</div>

								<div class="st-tag-editor">
									<span class="st-inline-label">标签</span>
									{#each editTags as t}
										<span class="st-tag-chip">
											#{t}
											<button type="button" aria-label={`移除 ${t}`} onclick={() => removeTag(t)}>×</button>
										</span>
									{/each}
									<input
										type="text"
										class="st-tag-input"
										bind:value={newTagInput}
										onkeydown={onTagKeydown}
										onblur={() => { if (newTagInput.trim()) addTag(newTagInput); }}
										placeholder="输入标签按回车…"
									/>
								</div>
							</div>

							{#if suggestedTags.length > 0}
								<div class="st-suggest-tags">
									<span class="st-inline-label">点选已有标签：</span>
									{#each suggestedTags as st}
										<button type="button" class="st-suggest-btn" onclick={() => addTag(st)}>+ {st}</button>
									{/each}
								</div>
							{/if}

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

						<div class="st-pane-wrap" class:split={editorMode === "split"}>
							{#if editorMode !== "preview"}
								<textarea
									bind:this={postTextareaEl}
									class="st-md-editor"
									bind:value={editContent}
									oninput={() => (postDirty = true)}
									onpaste={onEditorPaste}
									placeholder="开始写作… 支持拖入或 Ctrl+V 贴图（自动压 WebP 秒传 R2），按 Ctrl+S 立即保存。"
								></textarea>
							{/if}
							{#if editorMode !== "write"}
								<div class="st-md-preview">{@html previewHtml}</div>
							{/if}
						</div>
					</section>
				</div>

				{#if settingsDrawerOpen}
					<button type="button" class="st-mask" aria-label="关闭设置" onclick={() => (settingsDrawerOpen = false)}></button>
					<aside class="st-drawer">
						<div class="st-drawer-head">
							<h3>封面与高级设置</h3>
							<button type="button" class="st-icon-btn" onclick={() => (settingsDrawerOpen = false)}>×</button>
						</div>
						<div class="st-drawer-body">
							<label class="st-field">
								<span>访问路径（Slug）</span>
								<input type="text" class="st-input" bind:value={editSlug} disabled={editSource === "repo"} oninput={() => (postDirty = true)} placeholder="留空自动按标题生成" />
							</label>
							<label class="st-field">
								<span>自定义分类</span>
								<input type="text" class="st-input" bind:value={editCategory} oninput={() => (postDirty = true)} placeholder="生活" />
							</label>
							<label class="st-field">
								<span>发布日期</span>
								<input type="date" class="st-input" bind:value={editPublished} onchange={() => (postDirty = true)} />
							</label>
							<label class="st-field">
								<span>文章摘要（留空自动截取）</span>
								<textarea class="st-textarea" rows="3" bind:value={editDescription} oninput={() => (postDirty = true)} placeholder="一句话介绍这篇文章…"></textarea>
							</label>
							<div class="st-field">
								<span>封面图</span>
								{#if editImage}
									<div class="st-cover-preview">
										<img src={editImage} alt="封面预览" />
										<button type="button" onclick={() => { editImage = ""; postDirty = true; }}>移除</button>
									</div>
								{/if}
								<input type="text" class="st-input" bind:value={editImage} oninput={() => (postDirty = true)} placeholder="/api/d1/img/..." />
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
								<input type="checkbox" bind:checked={editDraft} onchange={() => (postDirty = true)} />
							</label>
						</div>
						<div class="st-drawer-foot">
							<button type="button" class="st-btn st-btn-primary st-w-full" disabled={savingPost} onclick={() => { settingsDrawerOpen = false; publishPost(); }}>
								{editSource === "repo" ? "保存到仓库" : editDraft ? "保存草稿" : "立即发布"}
							</button>
						</div>
					</aside>
				{/if}

			<!-- ==================== TAB 3: 标签与分类管理 ==================== -->
			{:else if activeTab === "tags"}
				<div class="st-page st-narrow">
					<div class="st-hero-head">
						<div>
							<h1 class="st-h1">标签与分类</h1>
							<p class="st-sub">汇总全站所有文章标签（在线 + 仓库），支持新建常用标签、批量改名或点文章直接编辑。</p>
						</div>
						<div class="st-row-gap">
							<input
								type="text"
								class="st-input st-input-sm"
								style="width: 11rem;"
								bind:value={newManagedTag}
								onkeydown={(e) => { if (e.key === "Enter") { e.preventDefault(); createManagedTag(); } }}
								placeholder="输入新标签名…"
							/>
							<button type="button" class="st-btn st-btn-primary st-btn-sm" disabled={!newManagedTag.trim()} onclick={createManagedTag}>
								+ 新建标签
							</button>
						</div>
					</div>

					<section class="st-card">
						<div class="st-card-head">
							<h2>全部标签（{tagStats.length}）</h2>
						</div>
						{#if tagStats.length === 0}
							<p class="st-empty">还没有标签。</p>
						{:else}
							<div class="st-tag-cloud">
								{#each tagStats as item}
									<button
										type="button"
										class="st-tag-pill"
										class:active={selectedTag === item.tag}
										onclick={() => {
											selectedTag = item.tag;
											renameTagValue = item.tag;
										}}
									>
										<span>#{item.tag}</span>
										<em>{item.count}</em>
									</button>
								{/each}
							</div>
						{/if}
					</section>

					{#if selectedTag}
						{@const curTagObj = tagStats.find((x) => x.tag === selectedTag)}
						{#if curTagObj}
							<section class="st-card">
								<div class="st-card-head">
									<h2>管理标签「#{curTagObj.tag}」</h2>
									<span class="st-hint">共 {curTagObj.count} 篇文章（在线 {curTagObj.d1Count} 篇）</span>
								</div>
								<div class="st-row-gap" style="margin-bottom: 1rem;">
									<input type="text" class="st-input st-input-sm" style="max-width: 14rem;" bind:value={renameTagValue} placeholder="输入新标签名" />
									<button type="button" class="st-btn st-btn-primary st-btn-sm" disabled={tagBatchBusy || !renameTagValue.trim() || renameTagValue.trim() === curTagObj.tag} onclick={() => batchRenameTag(curTagObj.tag)}>
										批量重命名
									</button>
									{#if curTagObj.count === 0}
										<button type="button" class="st-btn st-btn-sm st-foot-danger" onclick={() => removeCustomUnusedTag(curTagObj.tag)}>
											删除此空标签
										</button>
									{:else}
										<button type="button" class="st-btn st-btn-sm st-foot-danger" disabled={tagBatchBusy} onclick={() => batchDeleteTag(curTagObj.tag)}>
											从在线文章移除
										</button>
									{/if}
								</div>

								<div class="st-list">
									{#each curTagObj.posts as p}
										<div class="st-list-row">
											<button type="button" class="st-list-main" onclick={() => openUnifiedPost(p)}>
												<span class="st-src-badge" class:online={p.source === "d1"}>{p.source === "d1" ? "在线" : "仓库"}</span>
												<span class="st-list-title">{p.title}</span>
											</button>
											<span class="st-list-meta">{p.published}</span>
											<button type="button" class="st-link-btn" onclick={() => openUnifiedPost(p)}>去编辑 →</button>
										</div>
									{/each}
								</div>
							</section>
						{/if}
					{/if}
				</div>

			<!-- ==================== TAB 4: 朋友圈 ==================== -->
			{:else if activeTab === "moments"}
				<div class="st-page st-narrow">
					<div class="st-hero-head">
						<div>
							<h1 class="st-h1">{editMomentId ? "编辑动态" : "朋友圈动态"}</h1>
							<p class="st-sub">配图自动压 WebP 存进 Cloudflare R2，发完 0 秒上线，支持随时编辑与删除。</p>
						</div>
						{#if editMomentId}
							<button type="button" class="st-btn st-btn-sm" onclick={cancelEditMoment}>取消编辑</button>
						{/if}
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

						<div class="st-inline-meta" style="margin-top: 0.65rem;">
							<div class="st-tag-editor">
								<span class="st-inline-label">标签</span>
								{#each momentTags as t}
									<span class="st-tag-chip">
										#{t}
										<button type="button" onclick={() => (momentTags = momentTags.filter((x) => x !== t))}>×</button>
									</span>
								{/each}
								<input
									type="text"
									class="st-tag-input"
									bind:value={momentTagInput}
									onkeydown={(e) => {
										if (e.key === "Enter" || e.key === "," || e.key === "，") {
											e.preventDefault();
											addMomentTag(momentTagInput);
										}
									}}
									placeholder="输入标签按回车…"
								/>
							</div>
						</div>

						<div class="st-moment-bar">
							<div class="st-row-gap">
								<button type="button" class="st-btn st-btn-ghost st-btn-sm" disabled={uploadingMomentImg} onclick={() => momentImgInputEl?.click()}>
									{uploadingMomentImg ? "上传中…" : "+ 配图"}
								</button>
								<label class="st-inline-check">
									<input type="checkbox" bind:checked={momentPinned} />
									<span>置顶</span>
								</label>
							</div>
							<button type="button" class="st-btn st-btn-primary st-btn-sm" disabled={savingMoment} onclick={publishMoment}>
								{savingMoment ? "保存中…" : editMomentId ? "保存修改" : "发布动态"}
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
											<div class="st-row-gap">
												<button type="button" class="st-link-btn" onclick={() => startEditMoment(m)}>编辑</button>
												<button type="button" class="st-link-danger" onclick={() => removeMoment(m)}>删除</button>
											</div>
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

			<!-- ==================== TAB 5: 评论管理 ==================== -->
			{:else if activeTab === "comments"}
				<div class="st-page st-narrow">
					<div class="st-hero-head">
						<div>
							<h1 class="st-h1">全站评论管理</h1>
							<p class="st-sub">汇总文章与留言板的全部评论（共 {comments.length} 条），支持直接回复或一键删除。</p>
						</div>
					</div>

					<section class="st-card">
						{#if comments.length === 0}
							<p class="st-empty">还没有收到评论。</p>
						{:else}
							<div class="st-moments-list">
								{#each comments as c}
									<article class="st-moment-item">
										<div class="st-moment-head">
											<div class="st-row-gap">
												<strong style="font-size: 0.88rem;">{c.nick}</strong>
												<a href={c.path === "/" ? "/" : `${c.path}/`} target="_blank" rel="noopener" class="st-src-badge" style="text-decoration:none;">
													{c.path} ↗
												</a>
												<span class="st-list-meta">{new Date(c.created).toLocaleString("zh-CN", { hour12: false }).slice(0, 16)}</span>
											</div>
											<div class="st-row-gap">
												<button type="button" class="st-link-btn" onclick={() => {
													replyingCommentId = replyingCommentId === c.id ? "" : c.id;
													replyCommentText = "";
												}}>回复</button>
												<button type="button" class="st-link-danger" onclick={() => removeCommentItem(c)}>删除</button>
											</div>
										</div>
										<p class="st-moment-text">
											{#if c.replyNick}<span style="color: var(--st-accent); font-weight: 600; margin-right: 0.35rem;">@{c.replyNick}</span>{/if}{c.content}
										</p>
										{#if replyingCommentId === c.id}
											<div class="st-row-gap" style="margin-top: 0.6rem;">
												<input
													type="text"
													class="st-input st-input-sm"
													style="flex: 1;"
													bind:value={replyCommentText}
													placeholder={`回复 @${c.nick}…`}
													onkeydown={(e) => { if (e.key === "Enter") { e.preventDefault(); sendCommentReply(c); } }}
												/>
												<button type="button" class="st-btn st-btn-primary st-btn-sm" disabled={sendingReply || !replyCommentText.trim()} onclick={() => sendCommentReply(c)}>
													{sendingReply ? "发送中…" : "发送"}
												</button>
											</div>
										{/if}
									</article>
								{/each}
							</div>
						{/if}
					</section>
				</div>

			<!-- ==================== TAB 6: R2 图床 ==================== -->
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
							<p class="st-sub">拖入图片或点上传，自动压 WebP 秒存 wwppl-media（10 GB 免费 + 0 流量费）。</p>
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
						<div class="st-card st-empty-box"><p>图床里还没有图片，直接把图片拖到这里即可上传。</p></div>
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

			<!-- ==================== TAB 6: 站点设置 ==================== -->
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
							if (pickerTarget === "cover") { editImage = img.url; postDirty = true; }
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

<div class="st-toasts" aria-live="polite">
	{#each toasts as t (t.id)}
		<div class="st-toast" class:err={t.kind === "err"} class:info={t.kind === "info"}>{t.text}</div>
	{/each}
</div>

<style>
	:global(html.studio-html),
	:global(body.studio-body) {
		height: 100%;
		margin: 0;
		overflow: hidden;
		background: var(--st-bg);
		color: var(--st-text);
		font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
		-webkit-font-smoothing: antialiased;
	}
	.st-shell * {
		scrollbar-width: thin;
		scrollbar-color: color-mix(in oklab, var(--st-text-3) 35%, transparent) transparent;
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

	.st-login-split {
		display: grid; grid-template-columns: 1fr; height: 100dvh; width: 100vw; overflow: hidden;
	}
	@media (min-width: 960px) {
		.st-login-split { grid-template-columns: 1.05fr 1fr; }
	}
	.st-login-left {
		display: none; position: relative; overflow: hidden;
		background: linear-gradient(140deg,
			oklch(0.60 0.14 var(--hue, 220)) 0%,
			oklch(0.48 0.16 var(--hue, 220)) 52%,
			oklch(0.34 0.13 var(--hue, 220)) 100%);
	}
	@media (min-width: 960px) {
		.st-login-left { display: flex; flex-direction: column; justify-content: space-between; }
	}
	.st-login-left::before {
		content: ""; position: absolute; inset: 0; pointer-events: none;
		background:
			radial-gradient(circle at 72% 28%, rgba(255, 255, 255, 0.15) 0%, transparent 52%),
			radial-gradient(circle at 28% 72%, rgba(255, 255, 255, 0.08) 0%, transparent 55%);
	}
	.st-login-left-brand {
		position: relative; z-index: 2; padding: 1.75rem 2rem;
		display: flex; align-items: center; gap: 0.65rem;
		color: rgba(255, 255, 255, 0.94); font-size: 1rem; font-weight: 700;
	}
	.st-login-left-foot {
		position: relative; z-index: 2; padding: 1.5rem 2rem;
		display: flex; gap: 1.5rem; font-size: 0.82rem;
	}
	.st-login-left-foot a { color: rgba(255, 255, 255, 0.62); text-decoration: none; transition: color 0.15s; }
	.st-login-left-foot a:hover { color: #fff; }

	.st-characters {
		position: relative; z-index: 2; display: flex; align-items: flex-end;
		justify-content: center; height: 400px; padding: 0 2rem;
	}
	.st-char-stage { position: relative; width: 420px; height: 380px; }
	.st-character {
		position: absolute; bottom: 0; transform-origin: bottom center;
		transition: transform 0.65s cubic-bezier(0.4, 0, 0.2, 1);
	}
	.st-char-eyes { position: absolute; display: flex; }
	.st-eye {
		border-radius: 50%; background: #fff; display: flex; align-items: center;
		justify-content: center; overflow: hidden; transition: height 0.14s ease; position: relative;
	}
	.st-eye.blink { height: 2px !important; }
	.st-eye-pupil {
		border-radius: 50%; background: #2d2d2d; transition: transform 0.1s ease-out; position: absolute;
	}
	.st-pupil-only { border-radius: 50%; background: #2d2d2d; transition: transform 0.1s ease-out; }
	.st-char-purple {
		left: 64px; width: 136px; height: 340px; border-radius: 10px 10px 0 0; z-index: 1;
		background: oklch(0.54 0.18 calc(var(--hue, 220) + 35));
	}
	.st-char-purple .st-char-eyes { gap: 26px; left: 36px; top: 38px; }
	.st-char-purple .st-eye { width: 18px; height: 18px; }
	.st-char-purple .st-eye-pupil { width: 7px; height: 7px; }
	.st-char-black {
		left: 192px; width: 96px; height: 260px; background: #2b2d34;
		border-radius: 8px 8px 0 0; z-index: 2;
	}
	.st-char-black .st-char-eyes { gap: 18px; left: 20px; top: 28px; }
	.st-char-black .st-eye { width: 16px; height: 16px; }
	.st-char-black .st-eye-pupil { width: 6px; height: 6px; }
	.st-char-orange {
		left: 0; width: 192px; height: 165px; background: #ff9b6b;
		border-radius: 96px 96px 0 0; z-index: 3;
	}
	.st-char-orange .st-char-eyes { gap: 26px; left: 64px; top: 72px; }
	.st-char-orange .st-pupil-only { width: 12px; height: 12px; }
	.st-char-yellow {
		left: 252px; width: 118px; height: 195px; background: #e8d754;
		border-radius: 59px 59px 0 0; z-index: 4;
	}
	.st-char-yellow .st-char-eyes { gap: 20px; left: 38px; top: 34px; }
	.st-char-yellow .st-pupil-only { width: 12px; height: 12px; }
	.st-yellow-mouth {
		position: absolute; width: 46px; height: 3px; background: #2d2d2d;
		border-radius: 2px; left: 35px; top: 78px;
	}

	.st-login-right { display: grid; place-items: center; padding: 1.5rem; background: var(--st-bg); }
	.st-login-card {
		width: 100%; max-width: 370px; background: var(--st-surface);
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

	.st-shell {
		display: grid;
		grid-template-columns: 224px minmax(0, 1fr);
		height: 100dvh;
		width: 100vw;
		overflow: hidden;
	}
	.st-rail {
		height: 100%; min-height: 0; display: flex; flex-direction: column;
		background: var(--st-surface); border-right: 1px solid var(--st-border);
		padding: 0.875rem 0.75rem; z-index: 40; box-sizing: border-box; overflow: hidden;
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

	.st-rail-foot { display: flex; gap: 0.35rem; padding-top: 0.75rem; border-top: 1px solid var(--st-border); }
	.st-foot-btn {
		flex: 1; padding: 0.4rem 0.35rem; border-radius: 8px; border: 1px solid var(--st-border);
		background: transparent; color: var(--st-text-2); font-size: 0.75rem;
		text-align: center; text-decoration: none; cursor: pointer;
	}
	.st-foot-btn:hover { background: var(--st-surface-2); color: var(--st-text); }
	.st-foot-danger:hover { color: var(--st-danger); border-color: color-mix(in oklab, var(--st-danger) 40%, transparent); }

	.st-main {
		min-width: 0; min-height: 0; height: 100%;
		display: flex; flex-direction: column; overflow: hidden;
	}
	.st-mobile-bar { display: none; flex: none; }

	.st-page {
		flex: 1; min-height: 0; overflow-y: auto; width: 100%; box-sizing: border-box;
		padding: 1.75rem max(2rem, calc((100% - 1080px) / 2)) 3rem;
	}
	.st-narrow {
		padding-inline: max(2rem, calc((100% - 820px) / 2));
	}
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
	.st-stats-4 { grid-template-columns: repeat(4, minmax(0, 1fr)); }
	@media (max-width: 640px) { .st-stats-4 { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
	.st-stat-card {
		background: var(--st-surface); border: 1px solid var(--st-border); border-radius: 14px;
		padding: 1rem 1.15rem; display: flex; flex-direction: column; align-items: flex-start;
		cursor: pointer; transition: border-color 0.15s, transform 0.15s; color: inherit;
	}
	.st-stat-card:hover { border-color: var(--st-accent); transform: translateY(-1px); }
	.st-stat-num { font-size: 1.55rem; font-weight: 700; font-variant-numeric: tabular-nums; }
	.st-stat-label { font-size: 0.76rem; color: var(--st-text-3); margin-top: 0.15rem; }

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
	.st-src-badge {
		flex: none; font-size: 0.66rem; padding: 0.1rem 0.4rem; border-radius: 5px; font-weight: 600;
		background: var(--st-surface-2); color: var(--st-text-3);
	}
	.st-src-badge.online { background: color-mix(in oklab, var(--st-ok) 15%, transparent); color: var(--st-ok); }
	.st-tag-draft, .st-tag-pin {
		font-size: 0.68rem; padding: 0.1rem 0.4rem; border-radius: 5px;
		background: var(--st-accent-soft); color: var(--st-accent); font-weight: 600;
	}
	.st-dirty-pill { font-size: 0.74rem; color: #d97706; font-weight: 600; }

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
		outline: none; border-color: var(--st-accent); box-shadow: 0 0 0 3px var(--st-accent-soft);
	}
	.st-input-sm { height: 30px; padding: 0 0.6rem; font-size: 0.8rem; border-radius: 7px; }
	.st-textarea { resize: vertical; line-height: 1.6; }
	.st-row-gap { display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap; }

	.st-seg {
		display: inline-flex; padding: 2px; border-radius: 8px;
		background: var(--st-surface-2); border: 1px solid var(--st-border);
	}
	.st-seg button {
		border: none; background: transparent; color: var(--st-text-2);
		font-size: 0.76rem; padding: 0.25rem 0.65rem; border-radius: 6px; cursor: pointer;
	}
	.st-seg button.active { background: var(--st-surface); color: var(--st-text); font-weight: 600; box-shadow: 0 1px 2px rgba(0,0,0,0.08); }

	/* Posts Workspace */
	.st-editor-shell { display: grid; grid-template-columns: 280px minmax(0, 1fr); flex: 1; min-height: 0; height: 100%; overflow: hidden; }
	.st-editor-shell.list-hidden { grid-template-columns: minmax(0, 1fr); }
	.st-post-list {
		display: flex; flex-direction: column; border-right: 1px solid var(--st-border);
		background: var(--st-surface); height: 100%; min-height: 0; overflow: hidden;
	}
	.st-post-list-head { display: flex; gap: 0.4rem; padding: 0.7rem 0.75rem 0.5rem; }
	.st-filter-tabs {
		display: flex; gap: 0.25rem; padding: 0 0.75rem 0.55rem; border-bottom: 1px solid var(--st-border);
	}
	.st-filter-tabs button {
		flex: 1; padding: 0.25rem 0.35rem; font-size: 0.72rem; border: none; border-radius: 6px;
		background: transparent; color: var(--st-text-3); cursor: pointer;
	}
	.st-filter-tabs button.active { background: var(--st-surface-2); color: var(--st-text); font-weight: 600; }
	.st-post-list-scroll { flex: 1; overflow-y: auto; padding: 0.4rem; }
	.st-post-item { display: flex; align-items: center; border-radius: 9px; margin-bottom: 0.2rem; transition: background 0.12s; }
	.st-post-item:hover { background: var(--st-surface-2); }
	.st-post-item.active { background: var(--st-accent-soft); }
	.st-post-item-btn {
		flex: 1; min-width: 0; background: none; border: none; padding: 0.55rem 0.6rem;
		text-align: left; cursor: pointer; color: inherit;
	}
	.st-post-item-title {
		display: flex; align-items: center; gap: 0.35rem;
		font-size: 0.84rem; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
	}
	.st-post-item-title span:last-child { overflow: hidden; text-overflow: ellipsis; }
	.st-post-item-meta { font-size: 0.71rem; color: var(--st-text-3); margin-top: 0.2rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.st-post-item-acts { display: flex; gap: 0.15rem; padding-right: 0.35rem; opacity: 0; transition: opacity 0.12s; }
	.st-post-item:hover .st-post-item-acts { opacity: 1; }
	.st-post-item-acts a, .st-post-item-acts button {
		width: 24px; height: 24px; border: none; background: transparent; border-radius: 5px;
		color: var(--st-text-3); cursor: pointer; display: grid; place-items: center; text-decoration: none;
	}
	.st-post-item-acts a:hover, .st-post-item-acts button:hover { background: var(--st-surface); color: var(--st-text); }

	.st-canvas { display: flex; flex-direction: column; height: 100%; min-height: 0; overflow: hidden; background: var(--st-surface); }
	.st-canvas-bar {
		display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; flex-wrap: wrap;
		padding: 0.55rem 1.25rem; border-bottom: 1px solid var(--st-border); background: var(--st-surface);
	}
	.st-canvas-bar-left, .st-canvas-bar-right { display: flex; align-items: center; gap: 0.45rem; flex-wrap: wrap; }
	.st-meta-pill { font-size: 0.75rem; color: var(--st-text-3); }
	.st-uploading { color: var(--st-accent); font-weight: 600; }

	/* Title + Inline Tag/Category Bar */
	.st-title-wrap { padding: 1.1rem 2rem 0.65rem; border-bottom: 1px solid var(--st-border); }
	.st-title-input {
		width: 100%; border: none; background: transparent; color: var(--st-text);
		font-size: 1.6rem; font-weight: 700; outline: none; margin-bottom: 0.6rem;
	}
	.st-inline-meta { display: flex; align-items: center; gap: 0.85rem; flex-wrap: wrap; margin-bottom: 0.45rem; }
	.st-inline-label { font-size: 0.73rem; color: var(--st-text-3); font-weight: 600; flex: none; }
	.st-cat-picker { display: inline-flex; align-items: center; gap: 0.4rem; }
	.st-cat-select {
		height: 26px; padding: 0 0.5rem; border-radius: 7px; border: 1px solid var(--st-border);
		background: var(--st-bg); color: var(--st-text); font-size: 0.78rem; cursor: pointer;
	}
	.st-tag-editor {
		display: flex; align-items: center; flex-wrap: wrap; gap: 0.35rem; flex: 1; min-width: 180px;
	}
	.st-tag-chip {
		display: inline-flex; align-items: center; gap: 0.25rem; padding: 0.15rem 0.5rem;
		border-radius: 6px; background: var(--st-accent-soft); color: var(--st-accent);
		font-size: 0.76rem; font-weight: 600;
	}
	.st-tag-chip button {
		border: none; background: none; color: inherit; cursor: pointer; padding: 0; font-size: 0.9rem; line-height: 1; opacity: 0.7;
	}
	.st-tag-chip button:hover { opacity: 1; }
	.st-tag-input {
		border: none; background: transparent; color: var(--st-text); font-size: 0.78rem;
		outline: none; min-width: 7rem; flex: 1; padding: 0.2rem 0.25rem;
	}
	.st-suggest-tags { display: flex; align-items: center; flex-wrap: wrap; gap: 0.3rem; margin-bottom: 0.55rem; }
	.st-suggest-btn {
		padding: 0.1rem 0.45rem; border-radius: 6px; border: 1px dashed var(--st-border);
		background: transparent; color: var(--st-text-3); font-size: 0.72rem; cursor: pointer;
	}
	.st-suggest-btn:hover { border-color: var(--st-accent); color: var(--st-accent); }

	.st-md-toolbar { display: flex; align-items: center; gap: 0.25rem; flex-wrap: wrap; padding-top: 0.35rem; border-top: 1px dashed var(--st-border); }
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
	.st-md-preview { padding: 1.25rem 2rem 4rem; overflow-y: auto; line-height: 1.8; font-size: 0.95rem; }
	.st-md-preview :global(h1), .st-md-preview :global(h2), .st-md-preview :global(h3) { margin: 1.25rem 0 0.5rem; font-weight: 700; }
	.st-md-preview :global(p) { margin: 0.65rem 0; }
	.st-md-preview :global(blockquote) { margin: 0.75rem 0; padding: 0.25rem 0.9rem; border-left: 3px solid var(--st-accent); color: var(--st-text-2); }
	.st-md-preview :global(pre) { background: var(--st-surface-2); padding: 0.85rem 1rem; border-radius: 10px; overflow-x: auto; }
	.st-md-preview :global(code) { font-family: ui-monospace, monospace; font-size: 0.86em; background: var(--st-surface-2); padding: 0.1rem 0.35rem; border-radius: 4px; }
	.st-md-preview :global(pre code) { background: none; padding: 0; }
	.st-md-preview :global(.md-img) { max-width: 100%; border-radius: 10px; margin: 0.5rem 0; }
	.st-md-preview :global(.md-empty) { color: var(--st-text-3); }

	/* Tag Cloud */
	.st-tag-cloud { display: flex; flex-wrap: wrap; gap: 0.5rem; }
	.st-tag-pill {
		display: inline-flex; align-items: center; gap: 0.4rem; padding: 0.4rem 0.75rem;
		border-radius: 9px; border: 1px solid var(--st-border); background: var(--st-bg);
		color: var(--st-text); font-size: 0.84rem; cursor: pointer; transition: all 0.12s;
	}
	.st-tag-pill em { font-style: normal; font-size: 0.72rem; color: var(--st-text-3); }
	.st-tag-pill:hover, .st-tag-pill.active {
		border-color: var(--st-accent); background: var(--st-accent-soft); color: var(--st-accent); font-weight: 600;
	}

	/* Drawer & Modals */
	.st-mask { position: fixed; inset: 0; background: rgba(0, 0, 0, 0.38); border: none; z-index: 60; cursor: pointer; }
	.st-drawer {
		position: fixed; top: 0; right: 0; bottom: 0; width: min(380px, 92vw);
		background: var(--st-surface); border-left: 1px solid var(--st-border);
		z-index: 70; display: flex; flex-direction: column; box-shadow: -8px 0 30px rgba(0, 0, 0, 0.12);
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
	.st-thumb { position: relative; width: 84px; height: 84px; flex: none; border-radius: 9px; overflow: hidden; border: 1px solid var(--st-border); background: var(--st-surface-2); }
	.st-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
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
	.st-media-card { background: var(--st-surface); border: 1px solid var(--st-border); border-radius: 12px; overflow: hidden; display: flex; flex-direction: column; }
	.st-media-thumb { width: 100%; height: 150px; flex: none; border: none; padding: 0; background: var(--st-surface-2); cursor: zoom-in; overflow: hidden; display: block; }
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

	.st-modal {
		position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%);
		width: min(620px, 92vw); max-height: 80vh; background: var(--st-surface);
		border: 1px solid var(--st-border); border-radius: 14px; z-index: 75;
		display: flex; flex-direction: column; overflow: hidden;
	}
	.st-modal-body { padding: 1rem; overflow-y: auto; }
	.st-picker-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(110px, 1fr)); gap: 0.6rem; }
	.st-picker-item { width: 100%; height: 110px; border: 1px solid var(--st-border); border-radius: 9px; overflow: hidden; padding: 0; cursor: pointer; display: block; background: var(--st-surface-2); }
	.st-picker-item img { width: 100%; height: 100%; object-fit: cover; display: block; }
	.st-lightbox {
		position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%);
		z-index: 80; max-width: 90vw; max-height: 88vh; display: flex; flex-direction: column;
		background: var(--st-surface); border-radius: 14px; overflow: hidden; border: 1px solid var(--st-border);
	}
	.st-lightbox img { max-width: 88vw; max-height: 76vh; object-fit: contain; display: block; background: #000; }
	.st-lightbox-bar { display: flex; align-items: center; justify-content: space-between; gap: 1rem; padding: 0.7rem 1rem; font-size: 0.82rem; }

	.st-toasts { position: fixed; right: 1.25rem; bottom: 1.25rem; z-index: 90; display: flex; flex-direction: column; gap: 0.5rem; }
	.st-toast {
		padding: 0.6rem 1rem; border-radius: 10px; font-size: 0.82rem; font-weight: 500;
		background: var(--st-text); color: var(--st-bg); box-shadow: 0 6px 20px rgba(0, 0, 0, 0.18);
	}
	.st-toast.err { background: var(--st-danger); color: #fff; }
	.st-toast.info { background: var(--st-surface); color: var(--st-text); border: 1px solid var(--st-border); }

	@media (max-width: 860px) {
		.st-shell { grid-template-columns: 1fr; }
		.st-rail { position: fixed; left: 0; top: 0; bottom: 0; height: 100dvh; width: 240px; transform: translateX(-105%); transition: transform 0.2s; }
		.st-rail.open { transform: none; }
		.st-mobile-bar {
			display: flex; align-items: center; justify-content: space-between;
			padding: 0.65rem 1rem; border-bottom: 1px solid var(--st-border); background: var(--st-surface);
		}
		.st-mobile-title { font-weight: 700; font-size: 0.92rem; }
		.st-page, .st-narrow { padding: 1.15rem 1rem 2.5rem; }
		.st-editor-shell { grid-template-columns: 1fr; grid-template-rows: auto minmax(0, 1fr); }
		.st-post-list { height: auto; max-height: 30vh; border-right: none; border-bottom: 1px solid var(--st-border); }
		.st-canvas { height: 100%; min-height: 0; }
		.st-title-wrap, .st-md-editor, .st-md-preview { padding-left: 1rem; padding-right: 1rem; }
	}
</style>
