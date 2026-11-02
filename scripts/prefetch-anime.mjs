/**
 * 抓 B 站「追番 / 追剧」清单，存成 public/anime-bilibili.json 快照。
 *
 *   node scripts/prefetch-anime.mjs          # 真的抓、真的写
 *   node scripts/prefetch-anime.mjs --dry    # 只报告，不写
 *
 * 为什么要这份快照
 * ----------------
 * `/anime/` 现在是**每次构建**都去请求 B 站接口拿清单。B 站那边一旦风控、限流、
 * 换字段、或者只是那天在维护，构建出来的追番页就是一片空白 —— 而构建本身不会失败，
 * 所以你不会收到任何提醒，只会在某天打开站点时发现页面空了。
 * TMDB 那条路早就有一份 `public/anime-list.json` 做同样的事，B 站这条一直没有。
 *
 * 快照进仓库（不是写进 dist），因为 CI 每次都是干净 checkout：
 * 构建时写到 public/ 下的文件传不进产物，下次构建就没了。
 *
 * 保底约定
 *   - 抓不到 / 解析失败 / 一条都没有 → **不碰已有文件**，退出码 0；
 *   - 页面上会标出「这是 X 日的快照」，别把读不到说成正常（这条是硬规矩）。
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const DRY = process.argv.includes("--dry");

const OUT = join(root, "public/anime-bilibili.json");
const PS = 30;
const UA =
	"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36";
const HEADERS = { "user-agent": UA, referer: "https://www.bilibili.com/" };

const log = (...a) => console.log(...a);

/** UID 仍然从 siteConfig.ts 里取，避免两个地方各写一份 */
const cfg = readFileSync(join(root, "src/config/siteConfig.ts"), "utf8");
const uid = cfg.match(/bilibili:\s*\{\s*\/\/[^\n]*\n\s*uid:\s*"(\d+)"/)?.[1] ?? cfg.match(/uid:\s*"(\d+)"/)?.[1] ?? "";
if (!uid) {
	log("没能从 siteConfig.ts 里读到 B 站 uid，先检查一下文件");
	process.exit(0);
}

async function getJson(url, timeout = 15000) {
	const ctl = new AbortController();
	const timer = setTimeout(() => ctl.abort(), timeout);
	try {
		const res = await fetch(url, { headers: HEADERS, signal: ctl.signal });
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		return await res.json();
	} finally {
		clearTimeout(timer);
	}
}

/** 只留页面真正用得到的字段，别把整个 B 站响应塞进仓库 */
const pick = (x) => ({
	media_id: x.media_id,
	title: x.title,
	cover: x.cover,
	season_type: x.season_type,
	season_type_name: x.season_type_name,
	rating: x.rating ? { score: x.rating.score } : undefined,
	evaluate: x.evaluate,
	brief: x.brief,
	season_id: x.season_id,
	new_ep: x.new_ep ? { index_show: x.new_ep.index_show } : undefined,
});

async function fetchByType(type) {
	const first = await getJson(
		`https://api.bilibili.com/x/space/bangumi/follow/list?type=${type}&vmid=${uid}&pn=1&ps=${PS}`,
	);
	if (first?.code !== 0) throw new Error(`code=${first?.code} ${first?.message ?? ""}`.trim());
	const items = [...(first.data?.list ?? [])];
	const total = first.data?.total ?? items.length;
	const pages = Math.ceil(total / PS);
	log(`  type=${type} 第一页 ${items.length} 条，共 ${total} 条 / ${pages} 页`);

	for (let pn = 2; pn <= pages; pn++) {
		const j = await getJson(
			`https://api.bilibili.com/x/space/bangumi/follow/list?type=${type}&vmid=${uid}&pn=${pn}&ps=${PS}`,
		);
		if (j?.code !== 0) {
			log(`  第 ${pn} 页 code=${j?.code}，跳过`);
			continue;
		}
		items.push(...(j.data?.list ?? []));
	}
	return items;
}

log(`B 站追番快照（uid ${uid}）…`);
let items = [];
try {
	const [anime, drama] = await Promise.all([fetchByType(1), fetchByType(2)]);
	items = [...anime, ...drama];
	log(`  合计 ${items.length} 条（追番 ${anime.length} / 追剧 ${drama.length}）`);
} catch (e) {
	log(`  抓取失败：${e?.message ?? e}`);
}

if (!items.length) {
	const prev = existsSync(OUT) ? JSON.parse(readFileSync(OUT, "utf8")) : null;
	log(
		`\n一条也没抓到。${prev?.items?.length ? `保留已有的 ${prev.items.length} 条（${prev.updatedAt?.slice(0, 10)}）` : "本地也还没有快照"}。`,
	);
	log("（退出码 0：B 站抽风不该让构建失败，页面会用上一份快照）");
	process.exit(0);
}

const out = {
	updatedAt: new Date().toISOString(),
	uid,
	count: items.length,
	items: items.map(pick).filter((x) => x.media_id && x.title),
};

const json = `${JSON.stringify(out, null, 2)}\n`;

if (DRY) {
	log(`\n--dry：不写文件。会写成 ${out.items.length} 条（约 ${Math.round(json.length / 1024)}KB）`);
	process.exit(0);
}

writeFileSync(OUT, json, "utf8");
const before = existsSync(OUT) ? out.items.length : 0;
log(`\n已写入 ${OUT}`);
log(`  ${out.items.length} 条 / ${Math.round(json.length / 1024)}KB${before ? "" : "（首次建立快照）"}`);
