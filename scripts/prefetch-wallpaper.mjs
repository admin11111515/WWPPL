/**
 * 抓 Bing 每日壁纸，落到 public/images/wallpaper/bing/，并写 src/data/wallpaper.json。
 *
 *   node scripts/prefetch-wallpaper.mjs          # 真的抓、真的写
 *   node scripts/prefetch-wallpaper.mjs --dry    # 只报告，不写文件也不下载
 *
 * 它是干嘛用的
 * ------------
 * 首页横幅现在只热链一个第三方随机图 API（t.alcy.cc）。那个 API 一挂、一慢、
 * 或者改了防盗链，首页第一屏就是一块空白的深色背景 —— 而这是访客最先看到的东西。
 * 所以留一条降级链：随机图 → 今天的 Bing 壁纸（本地文件）→ 仓库自带的 d1/m1。
 * 后面两级都需要「本地就有这张图」，这个脚本负责把前一级准备好。
 *
 * 为什么不热链 Bing 的图片地址：
 *   ① Bing 的 th?id=... 地址带签名参数，过一阵就换；
 *   ② 热链会把访客的 IP 送给 Bing，也没有缓存可言；
 *   ③ 对方挂了降级链就断在这儿了。存成本地文件才叫保底。
 *
 * 保底约定（很重要）
 *   - 抓不到 / 下不动 / 解析失败 → **不碰已有文件**，退出码 0。
 *     构建和 CI 都不该因为「今天没抓到壁纸」而失败；
 *   - 只有至少一张图真的下载并校验通过，才重写 wallpaper.json，
 *     避免把昨天好好的数据覆盖成空数组。
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const DRY = process.argv.includes("--dry");

const BING_API = "https://www.bing.com/HPImageArchive.aspx?format=js&idx=0&n=8&mkt=zh-CN";
const BING_HOST = "https://www.bing.com";
const IMG_DIR = join(root, "public/images/wallpaper/bing");
const JSON_PATH = join(root, "src/data/wallpaper.json");
/** 保留最近几张。只留 5 张：降级链最多用到前两张，留太多是白占仓库体积（一张 ~330KB） */
const KEEP = 5;
/** 小于这个体积的响应一律当失败 —— 多半是错误页或半截图 */
const MIN_BYTES = 40 * 1024;

const UA =
	"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36";

const log = (...a) => console.log(...a);

async function fetchWithTimeout(url, { timeout = 20000, ...init } = {}) {
	const ctl = new AbortController();
	const timer = setTimeout(() => ctl.abort(), timeout);
	try {
		return await fetch(url, { ...init, signal: ctl.signal });
	} finally {
		clearTimeout(timer);
	}
}

/** 上一次成功写下的数据（用于「今天没抓到时别把旧数据抹掉」） */
function readPrev() {
	try {
		if (!existsSync(JSON_PATH)) return { images: [] };
		const prev = JSON.parse(readFileSync(JSON_PATH, "utf8"));
		return { ...prev, images: Array.isArray(prev.images) ? prev.images : [] };
	} catch {
		return { images: [] };
	}
}

// ── 1. 问 Bing 要清单 ──
log("取 Bing 每日壁纸清单…");
let raw = null;
try {
	const res = await fetchWithTimeout(BING_API, { headers: { "user-agent": UA } });
	if (!res.ok) {
		log(`  清单接口 ${res.status}，不写文件`);
		process.exit(0);
	}
	raw = await res.json();
} catch (e) {
	log(`  清单接口失败：${e?.message ?? e}，不写文件`);
	process.exit(0);
}

const all = Array.isArray(raw?.images) ? raw.images : [];
if (!all.length) {
	log("  清单里没有图片（接口改版了？），不写文件");
	process.exit(0);
}

// ⚠️ 只处理最新的 KEEP 张，多下来的**看都不看**。
// 否则会来回打转：清理阶段删掉第 6 张 → 下次运行发现「没下载过」又去下 → 下完又被清掉，
// 每次构建都白下几百 KB、json 也被重写一遍（工作区天天脏）。
const list = [...all]
	.sort((a, b) => String(b.startdate ?? "").localeCompare(String(a.startdate ?? "")))
	.slice(0, KEEP);
log(`  拿到 ${all.length} 条，只取最新 ${list.length} 条`);

// ── 2. 逐张下载 + 校验 ──
if (!DRY) mkdirSync(IMG_DIR, { recursive: true });

const picked = [];
/** 本次真正新下载了几张。0 张 = 今天已经抓过，就别重写 json（否则本地每次构建都把工作区弄脏） */
let downloaded = 0;
for (const item of list) {
	// startdate 是 "20261102" 这种格式，转成 2026-11-02 当文件名
	const sd = String(item.startdate ?? "");
	const date =
		sd.length === 8 ? `${sd.slice(0, 4)}-${sd.slice(4, 6)}-${sd.slice(6, 8)}` : sd || "unknown";
	const base = String(item.urlbase ?? "");
	if (!base) {
		log(`  ${date} 没有 urlbase，跳过`);
		continue;
	}
	// 1920x1080 比 UHD 小得多，当横幅够用；挂 _1920x1080.jpg 是 Bing 一直没变过的规则
	const url = `${BING_HOST}${base}_1920x1080.jpg`;
	const file = `${date}.jpg`;
	const abs = join(IMG_DIR, file);

	if (DRY) {
		log(`  ${date} → ${url}（--dry：不下载）`);
		picked.push({ date, src: `/images/wallpaper/bing/${file}`, title: item.title ?? "", copyright: item.copyright ?? "" });
		continue;
	}

	// 已经下过就不再下一次（脚本可能一天跑好几次）
	if (existsSync(abs)) {
		const size = readFileSync(abs).length;
		if (size >= MIN_BYTES) {
			log(`  ${date} 已有，跳过（${Math.round(size / 1024)}KB）`);
			picked.push({ date, src: `/images/wallpaper/bing/${file}`, title: item.title ?? "", copyright: item.copyright ?? "" });
			continue;
		}
	}

	try {
		const res = await fetchWithTimeout(url, { headers: { "user-agent": UA } });
		if (!res.ok) {
			log(`  ${date} 下载 ${res.status}，跳过`);
			continue;
		}
		const type = res.headers.get("content-type") || "";
		if (!/image\//i.test(type)) {
			log(`  ${date} 返回的不是图片（${type || "无 content-type"}），跳过`);
			continue;
		}
		const buf = Buffer.from(await res.arrayBuffer());
		if (buf.length < MIN_BYTES) {
			log(`  ${date} 只有 ${Math.round(buf.length / 1024)}KB，当失败处理`);
			continue;
		}
		writeFileSync(abs, buf);
		downloaded++;
		log(`  ${date} ✓ ${Math.round(buf.length / 1024)}KB`);
		picked.push({ date, src: `/images/wallpaper/bing/${file}`, title: item.title ?? "", copyright: item.copyright ?? "" });
	} catch (e) {
		log(`  ${date} 下载失败：${e?.message ?? e}`);
	}
}

const prev = readPrev();

// 一张都没成功 → 保留旧数据
if (!picked.length) {
	log(`\n一张也没抓到。${prev.images.length ? `保留已有的 ${prev.images.length} 条` : "本地也还没有可用数据"}。`);
	log("（退出码 0：抓不到壁纸不该让构建失败）");
	process.exit(0);
}

// 今天已经抓过（没有新下载，且旧数据齐）→ 不重写。
// 这条是为了「构建前跑一次也不把工作区弄脏」：重新写一遍 updatedAt 会让 git 天天有改动。
if (!downloaded && prev.images.length && !DRY) {
	log("\n没有新的壁纸（本地已有今天这张），保持原样不重写。");
	process.exit(0);
}

// 新的一天排在最前（Bing 的 idx=0 就是今天，但保险起见按日期倒序）
picked.sort((a, b) => (a.date < b.date ? 1 : -1));

// 与旧数据合并去重，保留最近的 KEEP 张
const merged = [...picked, ...prev.images]
	.filter((x, i, arr) => arr.findIndex((y) => y.date === x.date) === i)
	.slice(0, KEEP);

const out = {
	updatedAt: new Date().toISOString(),
	source: "bing",
	// 说明这是"降级用的本地图"，谁读这份文件都该先看 images[0]
	images: merged,
};

if (DRY) {
	log(`\n--dry：不写文件。会写成 ${merged.length} 条（最新 ${merged[0].date}）。`);
	process.exit(0);
}

writeFileSync(JSON_PATH, `${JSON.stringify(out, null, 2)}\n`, "utf8");
log(`\n已写入 ${JSON_PATH}（${merged.length} 条，最新 ${merged[0].date}）`);

// ── 3. 清掉不再引用的旧图，别让仓库一直长 ──
const keepFiles = new Set(merged.map((x) => x.src.split("/").pop()));
let removed = 0;
for (const f of readdirSync(IMG_DIR)) {
	if (keepFiles.has(f)) continue;
	try {
		unlinkSync(join(IMG_DIR, f));
		removed++;
	} catch {
		/* 删不掉就算了，留着不影响功能 */
	}
}
if (removed) log(`顺带清掉 ${removed} 张不再引用的旧图`);
