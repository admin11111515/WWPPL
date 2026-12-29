/**
 * WWPPL 创作台统一 API 与工具层
 * 聚焦 Cloudflare D1 + R2 一等公民体验，同时兼容站点配置（GitHub Proxy）。
 */

export interface D1Post {
	slug: string;
	title: string;
	content: string;
	description: string;
	category: string;
	tags: string[];
	image: string;
	published: string;
	updated?: string;
	draft: boolean;
}

export interface D1Moment {
	id: string;
	content: string;
	images: string[];
	tags: string[];
	pinned: boolean;
	published: string;
}

export interface R2Image {
	id: string;
	name: string;
	mime: string;
	size: number;
	created: string;
	url: string;
}

export interface SiteInfoData {
	siteTitle: string;
	siteSubtitle: string;
	siteUrl: string;
	siteDescription: string;
	authorName: string;
	bio: string;
	bannerLines: string[];
	footerText: string;
	friendsDesc: string;
}

export interface AppearanceData {
	themeHue: number;
	visitorCanChangeHue: boolean;
	defaultMode: "light" | "dark" | "system";
	cardBorder: boolean;
	cardFollowTheme: boolean;
	wallpaperMode: "overlay" | "none" | "banner" | "fullscreen";
	wallpaperSwitchable: boolean;
	wallpaperPlayer: boolean;
	bannerText: boolean;
	pages: Record<string, boolean>;
}

const REPO_OWNER = "admin11111515";
const REPO_NAME = "WWPPL";
const REPO_BRANCH = "main";

async function reqJson<T>(url: string, init?: RequestInit): Promise<T> {
	const res = await fetch(url, init);
	const data = await res.json().catch(() => ({}));
	if (!res.ok) {
		throw new Error((data as { error?: string }).error || `HTTP ${res.status}`);
	}
	return data as T;
}

// ── Auth ──────────────────────────────────────────────────────
export async function checkAuth(): Promise<boolean> {
	try {
		const res = await fetch("/api/auth/status");
		if (!res.ok) return false;
		const data = await res.json();
		return Boolean(data?.authenticated);
	} catch {
		return false;
	}
}

export async function login(password: string): Promise<void> {
	await reqJson("/api/auth/login", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ password }),
	});
	try {
		localStorage.setItem("admin_auth", "1");
	} catch {}
}

export async function logout(): Promise<void> {
	try {
		localStorage.removeItem("admin_auth");
	} catch {}
	await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
}

// ── D1 Status & Posts ─────────────────────────────────────────
export async function getD1Status(): Promise<{ enabled: boolean; r2: boolean }> {
	try {
		const data = await reqJson<{ enabled?: boolean; r2?: boolean }>("/api/d1/status");
		return { enabled: Boolean(data.enabled), r2: Boolean(data.r2) };
	} catch {
		return { enabled: false, r2: false };
	}
}

export async function listD1Posts(): Promise<D1Post[]> {
	const data = await reqJson<{ enabled?: boolean; posts?: D1Post[] }>("/api/d1/posts?all=1");
	return Array.isArray(data.posts) ? data.posts : [];
}

export async function getD1Post(slug: string): Promise<D1Post | null> {
	const data = await reqJson<{ post?: D1Post }>(`/api/d1/posts/${encodeURIComponent(slug)}`);
	return data.post || null;
}

export async function saveD1Post(post: Partial<D1Post>): Promise<{ slug: string }> {
	return reqJson("/api/d1/posts", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(post),
	});
}

export async function deleteD1Post(slug: string): Promise<void> {
	await reqJson(`/api/d1/posts/${encodeURIComponent(slug)}`, { method: "DELETE" });
}

// ── D1 Moments ────────────────────────────────────────────────
export async function listD1Moments(): Promise<D1Moment[]> {
	const data = await reqJson<{ moments?: D1Moment[] }>("/api/d1/moments");
	return Array.isArray(data.moments) ? data.moments : [];
}

export async function saveD1Moment(moment: {
	id?: string;
	content: string;
	images: string[];
	tags: string[];
	pinned?: boolean;
}): Promise<{ id: string }> {
	return reqJson("/api/d1/moments", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(moment),
	});
}

export async function deleteD1Moment(id: string): Promise<void> {
	await reqJson(`/api/d1/moments/${encodeURIComponent(id)}`, { method: "DELETE" });
}

// ── R2 Images ─────────────────────────────────────────────────
export async function listR2Images(): Promise<{ r2: boolean; images: R2Image[] }> {
	const data = await reqJson<{ r2?: boolean; images?: R2Image[] }>("/api/d1/images");
	return { r2: Boolean(data.r2), images: Array.isArray(data.images) ? data.images : [] };
}

export async function deleteR2Image(id: string): Promise<void> {
	await reqJson(`/api/d1/images/${encodeURIComponent(id)}`, { method: "DELETE" });
}

/** 浏览器端自动缩放压缩为 WebP（GIF 保持原样）并秒传 R2 */
export async function uploadImageToR2(file: File): Promise<R2Image> {
	const isGif = file.type === "image/gif" || /\.gif$/i.test(file.name);
	let mime = file.type || "image/webp";
	let dataUrl: string;

	if (isGif) {
		dataUrl = await new Promise<string>((resolve, reject) => {
			const fr = new FileReader();
			fr.onload = () => resolve(String(fr.result || ""));
			fr.onerror = () => reject(new Error("读取图片失败"));
			fr.readAsDataURL(file);
		});
		mime = "image/gif";
	} else {
		dataUrl = await compressImageToWebp(file, 1600, 0.84);
		mime = dataUrl.startsWith("data:image/webp") ? "image/webp" : "image/jpeg";
	}

	const res = await reqJson<{ id: string; name: string; size: number; url: string }>(
		"/api/d1/images",
		{
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ name: file.name || "image.webp", mime, data: dataUrl }),
		},
	);
	return {
		id: res.id,
		name: res.name,
		mime,
		size: res.size,
		created: new Date().toISOString(),
		url: res.url,
	};
}

function compressImageToWebp(file: File, maxEdge: number, quality: number): Promise<string> {
	return new Promise((resolve, reject) => {
		const url = URL.createObjectURL(file);
		const img = new Image();
		img.onload = () => {
			URL.revokeObjectURL(url);
			const ratio = Math.min(1, maxEdge / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
			const w = Math.max(1, Math.round((img.naturalWidth || 1) * ratio));
			const h = Math.max(1, Math.round((img.naturalHeight || 1) * ratio));
			const canvas = document.createElement("canvas");
			canvas.width = w;
			canvas.height = h;
			const ctx = canvas.getContext("2d");
			if (!ctx) return reject(new Error("Canvas 不可用"));
			ctx.drawImage(img, 0, 0, w, h);
			const webp = canvas.toDataURL("image/webp", quality);
			if (webp.startsWith("data:image/webp")) resolve(webp);
			else resolve(canvas.toDataURL("image/jpeg", quality));
		};
		img.onerror = () => {
			URL.revokeObjectURL(url);
			reject(new Error("图片解码失败"));
		};
		img.src = url;
	});
}

// ── GitHub JSON Settings (siteInfo.json / appearance.json) ────
function decodeBase64Utf8(b64: string): string {
	const bin = atob(b64.replace(/\s+/g, ""));
	const bytes = new Uint8Array(bin.length);
	for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
	return new TextDecoder("utf-8").decode(bytes);
}

function encodeBase64Utf8(str: string): string {
	const bytes = new TextEncoder().encode(str);
	let bin = "";
	for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
	return btoa(bin);
}

export async function getRepoJson<T>(path: string): Promise<{ data: T; sha: string }> {
	const url = `/api/github/repos/${REPO_OWNER}/${REPO_NAME}/contents/${path}?ref=${REPO_BRANCH}&t=${Date.now()}`;
	const res = await reqJson<{ content: string; sha: string }>(url);
	return { data: JSON.parse(decodeBase64Utf8(res.content)) as T, sha: res.sha };
}

export async function putRepoJson<T>(
	path: string,
	data: T,
	sha: string,
	message: string,
): Promise<{ sha: string }> {
	const url = `/api/github/repos/${REPO_OWNER}/${REPO_NAME}/contents/${path}`;
	const content = encodeBase64Utf8(`${JSON.stringify(data, null, "\t")}\n`);
	const res = await reqJson<{ content?: { sha?: string } }>(url, {
		method: "PUT",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ message, content, sha, branch: REPO_BRANCH }),
	});
	return { sha: res.content?.sha || sha };
}

// ── 轻量 Markdown 渲染器（零外部依赖，预览永不白屏） ──────────
function escHtml(s: string): string {
	return s
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;");
}

function inlineMd(text: string): string {
	return text
		.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, '<img src="$2" alt="$1" class="md-img" />')
		.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
		.replace(/`([^`]+)`/g, "<code>$1</code>")
		.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
		.replace(/\*([^*]+)\*/g, "<em>$1</em>")
		.replace(/~~([^~]+)~~/g, "<del>$1</del>");
}

export function renderMarkdownPreview(md: string): string {
	if (!md.trim()) return '<p class="md-empty">开始写作，右侧会实时呈现排版效果…</p>';
	const lines = md.replace(/\r\n/g, "\n").split("\n");
	const out: string[] = [];
	let inCode = false;
	let codeBuf: string[] = [];
	let inList = false;

	const closeList = () => {
		if (inList) {
			out.push("</ul>");
			inList = false;
		}
	};

	for (const raw of lines) {
		if (raw.trim().startsWith("```")) {
			closeList();
			if (!inCode) {
				inCode = true;
				codeBuf = [];
			} else {
				out.push(`<pre><code>${escHtml(codeBuf.join("\n"))}</code></pre>`);
				inCode = false;
			}
			continue;
		}
		if (inCode) {
			codeBuf.push(raw);
			continue;
		}
		const line = raw.trimEnd();
		if (!line.trim()) {
			closeList();
			continue;
		}
		const hMatch = line.match(/^(#{1,4})\s+(.*)$/);
		if (hMatch) {
			closeList();
			const lvl = hMatch[1].length;
			out.push(`<h${lvl}>${inlineMd(escHtml(hMatch[2]))}</h${lvl}>`);
			continue;
		}
		if (/^---+$/.test(line.trim())) {
			closeList();
			out.push("<hr />");
			continue;
		}
		if (line.startsWith("> ")) {
			closeList();
			out.push(`<blockquote>${inlineMd(escHtml(line.slice(2)))}</blockquote>`);
			continue;
		}
		const liMatch = line.match(/^[-*+]\s+(.*)$/);
		if (liMatch) {
			if (!inList) {
				out.push("<ul>");
				inList = true;
			}
			out.push(`<li>${inlineMd(escHtml(liMatch[1]))}</li>`);
			continue;
		}
		closeList();
		out.push(`<p>${inlineMd(escHtml(line))}</p>`);
	}
	if (inCode) out.push(`<pre><code>${escHtml(codeBuf.join("\n"))}</code></pre>`);
	closeList();
	return out.join("\n");
}

/** 解析本地 .md 文件的 YAML frontmatter */
export function parseLocalMarkdown(text: string): {
	title?: string;
	category?: string;
	tags?: string[];
	description?: string;
	image?: string;
	published?: string;
	body: string;
} {
	const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
	if (!m) return { body: text };
	const fm: Record<string, string> = {};
	for (const line of m[1].split(/\r?\n/)) {
		const kv = line.match(/^([a-zA-Z0-9_-]+)\s*:\s*(.*)$/);
		if (kv) fm[kv[1].trim()] = kv[2].trim().replace(/^["']|["']$/g, "");
	}
	const tagsRaw = (fm.tags || "").replace(/^\[|\]$/g, "");
	const tags = tagsRaw
		? tagsRaw
				.split(/[,，]/)
				.map((s) => s.trim().replace(/^["']|["']$/g, ""))
				.filter(Boolean)
		: [];
	return {
		title: fm.title,
		category: fm.category,
		tags,
		description: fm.description,
		image: fm.image,
		published: fm.published ? fm.published.slice(0, 10) : undefined,
		body: m[2] || "",
	};
}

export function formatBytes(bytes: number): string {
	if (!bytes) return "0 B";
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
	return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}


// ── Static Repo Posts (read/write via GitHub Proxy) ───────────
export interface StaticPostMeta {
	id: string;
	title: string;
	published: number | string;
	category?: string;
	tags?: string[];
	description?: string;
	image?: string;
}

export async function listStaticPosts(): Promise<StaticPostMeta[]> {
	try {
		const res = await fetch("/api/allPostMeta.json");
		if (!res.ok) return [];
		const data = await res.json();
		return Array.isArray(data) ? (data as StaticPostMeta[]) : [];
	} catch {
		return [];
	}
}

export async function getRepoTextFile(path: string): Promise<{ text: string; sha: string }> {
	const url = `/api/github/repos/${REPO_OWNER}/${REPO_NAME}/contents/${path}?ref=${REPO_BRANCH}&t=${Date.now()}`;
	const res = await reqJson<{ content: string; sha: string }>(url);
	return { text: decodeBase64Utf8(res.content), sha: res.sha };
}

export async function putRepoTextFile(
	path: string,
	text: string,
	sha: string,
	message: string,
): Promise<{ sha: string }> {
	const url = `/api/github/repos/${REPO_OWNER}/${REPO_NAME}/contents/${path}`;
	const content = encodeBase64Utf8(text);
	const res = await reqJson<{ content?: { sha?: string } }>(url, {
		method: "PUT",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ message, content, sha, branch: REPO_BRANCH }),
	});
	return { sha: res.content?.sha || sha };
}

export function buildMarkdownWithFrontmatter(post: {
	title: string;
	published: string;
	tags: string[];
	category: string;
	description: string;
	image: string;
	draft: boolean;
	content: string;
}): string {
	const escQ = (s: string) => s.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
	const lines = [
		"---",
		`title: "${escQ(post.title)}"`,
		`published: ${post.published || new Date().toISOString().slice(0, 10)}`,
		`tags: [${post.tags.map((t) => `"${escQ(t)}"`).join(", ")}]`,
		`category: "${escQ(post.category || "生活")}"`,
		`description: "${escQ(post.description || "")}"`,
	];
	if (post.image) lines.push(`image: "${escQ(post.image)}"`);
	if (post.draft) lines.push("draft: true");
	lines.push("---", "");
	return `${lines.join("\n")}${post.content.trimStart()}\n`;
}


// ── D1 Comments (Admin Moderation) ────────────────────────────
export interface D1Comment {
	id: string;
	path: string;
	nick: string;
	qq: string;
	website: string;
	content: string;
	replyTo: string;
	replyNick: string;
	isAdmin: boolean;
	created: string;
}

export async function listAllD1Comments(): Promise<D1Comment[]> {
	const data = await reqJson<{ comments?: D1Comment[] }>("/api/d1/comments?all=1");
	return Array.isArray(data.comments) ? data.comments : [];
}

export async function deleteD1Comment(id: string): Promise<void> {
	await reqJson(`/api/d1/comments/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export async function replyD1Comment(payload: {
	path: string;
	nick: string;
	qq?: string;
	content: string;
	replyTo: string;
	replyNick: string;
}): Promise<void> {
	await reqJson("/api/d1/comments", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(payload),
	});
}
