/**
 * 重新抓取歌单，生成 src/data/music.json。
 *
 *   node scripts/prefetch-music.mjs            # 真的抓、真的写
 *   node scripts/prefetch-music.mjs --dry      # 只抓歌单、只报告，不写文件
 *   node scripts/prefetch-music.mjs --reuse    # 复用旧 json 里已验过的歌，不重复测音频（快）
 *
 * 歌单清单只有一处：`src/data/musicPlaylists.json`（`siteConfig.music.playlists` 也读它）。
 * 2026-11-03 之前这里是拿正则从 `musicConfig.ts` 里抠 `server/type/id/api` 的 ——
 * 10-01 那段 meting 配置删掉后脚本就再也找不到 id，`pnpm prefetch:music` 一直报错退出。
 * 现在清单和接口模板都在明处，不再靠正则猜。
 *
 * 为什么要自己写这个脚本：
 *   歌单是「目录」，不是「能不能播」。Meting 接口会把没有音源的歌也照样返回，
 *   抓进来就是一首点了没声音的歌（返回 0 字节），或者只给 30 秒试听片段。
 *   所以每首都必须实测一下音频，不合格的直接剔掉，别让坏歌进仓库。
 *
 * 输出结构（music.ts 认识这三个字段）：
 *   { songs, playlists, playlistCounts, playlistSongs }
 *   · songs            全部（去重后）—— /music 页「全部音乐」用它
 *   · playlistCounts   { 歌单id: 首数 } —— 歌单按钮右边那个「28首」
 *   · playlistSongs    { 歌单id: [歌] } —— 点某个歌单时真正加载的那一份
 *   以前只写 songs，于是唯一配着的歌单在页面上显示「0首」、点进去是空的。
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const DRY = process.argv.includes("--dry");
const REUSE = process.argv.includes("--reuse");

const UA =
	"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36";
const HEADERS = { "user-agent": UA, referer: "https://wwppl.dpdns.org/" };

/**
 * Meting 接口模板，按顺序试，谁先用谁的（音频/封面/歌词都跟着落在这个主机上）。
 * ⚠️ 这份列表只在「构建前手动跑一次」时用，站点本身只读 music.json，不依赖运行时接口。
 * 2026-11-03 实测：injahow 可用；i-meto 要 auth（现算，写死会过期）；moeyao 回空。
 */
const METING_APIS = [
	"https://api.injahow.cn/meting/?server=:server&type=:type&id=:id",
	"https://api.i-meto.com/meting/api?server=:server&type=:type&id=:id&r=:r",
	"https://api.moeyao.cn/meting/?server=:server&type=:type&id=:id",
];

// ── 1. 读歌单清单（唯一数据源）──
const playlistsPath = join(root, "src/data/musicPlaylists.json");
if (!existsSync(playlistsPath)) {
	console.error("找不到 src/data/musicPlaylists.json");
	process.exit(1);
}

let playlists = [];
try {
	const raw = JSON.parse(readFileSync(playlistsPath, "utf8"));
	playlists = (Array.isArray(raw) ? raw : []).filter((p) => p && p.enable !== false);
} catch (e) {
	console.error(`musicPlaylists.json 解析失败：${e.message}`);
	process.exit(1);
}

if (!playlists.length) {
	console.error("musicPlaylists.json 里没有启用的歌单（enable 全是 false？）");
	process.exit(1);
}

for (const p of playlists) {
	if (!/^\d+$/.test(String(p.id ?? ""))) {
		console.error(`歌单「${p.name ?? "?"}」的 id 不是纯数字：${JSON.stringify(p.id)}`);
		process.exit(1);
	}
	if (p.server && !["netease", "tencent"].includes(p.server)) {
		console.error(`歌单「${p.name}」的 server 只能是 netease / tencent，现在是 ${p.server}`);
		process.exit(1);
	}
}

console.log(`歌单 ${playlists.length} 个：`);
for (const p of playlists) console.log(`  · ${p.name || p.id}（${p.server || "netease"} / ${p.id}）`);

// ── MP3 帧扫描：算出真实时长，不靠猜比特率 ──
const BPS = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const SR = [44100, 48000, 32000];

function measure(buf) {
	let o = 0;
	if (buf.length > 10 && buf.subarray(0, 3).toString("latin1") === "ID3") {
		const sz =
			((buf[6] & 0x7f) << 21) | ((buf[7] & 0x7f) << 14) | ((buf[8] & 0x7f) << 7) | (buf[9] & 0x7f);
		o = 10 + sz;
	}
	let bytes = 0, samples = 0, br = null, sr = null, i = o;
	while (i + 4 <= buf.length) {
		if (buf[i] === 0xff && (buf[i + 1] & 0xe0) === 0xe0) {
			const v = (buf[i + 1] >> 3) & 3;
			const l = (buf[i + 1] >> 1) & 3;
			const bi = (buf[i + 2] >> 4) & 0xf;
			const si = (buf[i + 2] >> 2) & 3;
			const pad = (buf[i + 2] >> 1) & 1;
			if (v !== 3 || l !== 1 || bi === 0 || bi === 15 || si === 3) {
				i++;
				continue;
			}
			const b = BPS[bi] * 1000;
			const s = SR[si];
			const len = Math.floor((144 * b) / s) + pad;
			if (len < 24) {
				i++;
				continue;
			}
			if (br === null) {
				br = b;
				sr = s;
			}
			bytes += len;
			samples += 1152;
			i += len;
		} else {
			i++;
		}
	}
	return { bytes, dur: sr ? samples / sr : null, br };
}

const timeoutFetch = async (url, opts = {}, ms = 30000) => {
	const ctl = new AbortController();
	const t = setTimeout(() => ctl.abort(), ms);
	try {
		const r = await fetch(url, { signal: ctl.signal, headers: HEADERS, ...opts });
		clearTimeout(t);
		return r;
	} catch (e) {
		clearTimeout(t);
		throw e;
	}
};

/** 把接口模板里的占位符换掉 */
const fill = (tpl, server, type, id) =>
	tpl
		.replace(/:server/g, server)
		.replace(/:type/g, type)
		.replace(/:id/g, id)
		.replace(/:r/g, String(Math.random()));

/** 拆成「主机 + 端点」，好让同一首歌的音频/封面/歌词都落在同一个主机上。
 *  为什么不直接用接口返回的完整 URL：i-meto 的 pic/lrc 必须带 auth 参数，
 *  不带就 401，而那个 auth 是每次现算的哈希，写死进文件迟早过期。 */
const apiParts = METING_APIS.map((tpl) => {
	const m = tpl.match(/^(https?:\/\/[^/]+)([^?]*)/);
	return { tpl, base: m ? m[1] : "", endpoint: m ? m[2] : "" };
});
const build = (p, kind, server, songId) =>
	`${p.base}${p.endpoint}?server=${server}&type=${kind}&id=${songId}`;

// 不同接口字段命名不一样：i-meto 是 title/author，injahow、moeyao 是 name/artist
const norm = (s) => ({
	title: s.title || s.name || "",
	artist: s.artist || s.author || "",
	picId: String(s.pic || s.cover || "").match(/id=(\d+)/)?.[1] || "",
	id: String(s.url || "").match(/id=(\d+)/)?.[1] || "",
});

/** 上一版产物：--reuse 时用来跳过重复验证 */
function readPrev() {
	try {
		const prev = JSON.parse(readFileSync(join(root, "src/data/music.json"), "utf8"));
		const list = Array.isArray(prev) ? prev : prev.songs || [];
		const map = new Map();
		for (const s of list) {
			const id = String(s.url || "").match(/id=(\d+)/)?.[1];
			if (id) map.set(id, s);
		}
		return map;
	} catch {
		return new Map();
	}
}
const prevById = REUSE ? readPrev() : new Map();

// ── 2. 逐个歌单抓目录 ──
const keep = []; // 通过验证的歌（全局去重）
const byId = new Map(); // 歌曲 id -> 已收录的对象
const drop = []; // { title, why, playlist }
const perPlaylist = []; // { p, entries }

for (const p of playlists) {
	const server = p.server || "netease";
	console.log(`\n取歌单「${p.name || p.id}」…`);

	let list = null;
	let usedTpl = "";
	for (const tpl of METING_APIS) {
		try {
			const r = await timeoutFetch(fill(tpl, server, "playlist", p.id));
			if (!r.ok) {
				console.log(`  接口 ${r.status}  ${tpl.slice(0, 46)}…`);
				continue;
			}
			const j = await r.json();
			if (Array.isArray(j) && j.length) {
				list = j;
				usedTpl = tpl;
				console.log(`  取到 ${j.length} 首（用 ${new URL(tpl).host}）`);
				break;
			}
			console.log(`  返回不是数组  ${tpl.slice(0, 46)}…`);
		} catch (e) {
			console.log(`  接口失败：${String(e.message).slice(0, 40)}`);
		}
	}

	if (!list) {
		console.error(`  ⚠️「${p.name || p.id}」取不到，这个歌单跳过（其余歌单照常处理）`);
		perPlaylist.push({ p, entries: [] });
		continue;
	}

	// 目录来自哪个主机，就先在那个主机上试音频
	const m = usedTpl.match(/^(https?:\/\/[^/]+)([^?]*)/);
	const hostPart = { base: m ? m[1] : "", endpoint: m ? m[2] : "" };

	const entries = [];
	console.log("  逐首实测（少于 60 秒或拿不到音频的会被剔掉）：");

	for (let i = 0; i < list.length; i++) {
		const s = norm(list[i]);

		// 同一轮里重复出现、或另一个歌单里已经验过的，直接复用，不重复下载
		if (s.id && byId.has(s.id)) {
			entries.push(byId.get(s.id));
			continue;
		}

		// --reuse：上一版已经有这一首，就不再下载验证
		if (s.id && prevById.has(s.id)) {
			const reused = { ...prevById.get(s.id) };
			byId.set(s.id, reused);
			keep.push(reused);
			entries.push(reused);
			console.log(`  ${String(i + 1).padStart(3)} ↺ ${(s.title || "").slice(0, 24).padEnd(26)} 复用旧文件`);
			continue;
		}

		if (!s.id) {
			drop.push({ title: s.title, why: "没有歌曲 id", playlist: p.name });
			continue;
		}

		let picked = null;
		for (const q of [hostPart, ...apiParts]) {
			const url = build(q, "url", server, s.id);
			try {
				const r = await timeoutFetch(url, { headers: { ...HEADERS, range: "bytes=0-307199" } }, 25000);
				const buf = Buffer.from(await r.arrayBuffer());
				const total = Number(
					r.headers.get("content-range")?.split("/")[1] || r.headers.get("content-length") || buf.length,
				);
				const mm = measure(buf);
				if (!mm.dur || !mm.bytes) continue;
				const dur = total > buf.length ? mm.dur * (total / mm.bytes) : mm.dur;
				if (dur >= 60) {
					picked = { part: q, url, dur, size: total, br: mm.br };
					break;
				}
				if (!picked) picked = { tooShort: Math.round(dur), size: total };
			} catch {
				/* 换下一个接口 */
			}
		}

		if (picked && picked.url) {
			const cover = s.picId ? build(picked.part, "pic", server, s.picId) : "";
			let coverOk = false;
			if (cover) {
				try {
					const cr = await timeoutFetch(cover, {}, 15000);
					coverOk = cr.ok && /image/i.test(cr.headers.get("content-type") || "");
				} catch {
					coverOk = false;
				}
			}
			const song = {
				title: s.title,
				artist: s.artist,
				cover: coverOk ? cover : "",
				url: picked.url,
				lrc: build(picked.part, "lrc", server, s.id),
			};
			byId.set(s.id, song);
			keep.push(song);
			entries.push(song);
			console.log(
				`  ${String(i + 1).padStart(3)} ✓ ${(s.title || "").slice(0, 24).padEnd(26)} ` +
					`${Math.floor(picked.dur / 60)}:${String(Math.round(picked.dur % 60)).padStart(2, "0")}  ` +
					`${String(Math.round(picked.size / 1024)).padStart(6)}KB  ${coverOk ? "" : "封面拿不到"}`,
			);
		} else {
			const why = picked?.tooShort ? `只有 ${picked.tooShort} 秒` : "拿不到音频";
			drop.push({ title: s.title, why, playlist: p.name });
			console.log(`  ${String(i + 1).padStart(3)} ✗ ${(s.title || "").slice(0, 24).padEnd(26)} ${why}`);
		}
	}

	perPlaylist.push({ p, entries });
}

// ── 3. 汇总 ──
const playlistCounts = {};
const playlistSongs = {};
for (const { p, entries } of perPlaylist) {
	playlistCounts[p.id] = entries.length;
	playlistSongs[p.id] = entries;
}

console.log(`\n合计：留下 ${keep.length} 首（去重后），剔掉 ${drop.length} 首`);
for (const d of drop) console.log(`  ✗ [${d.playlist || "?"}] ${d.title} —— ${d.why}`);
for (const { p, entries } of perPlaylist) console.log(`  · ${p.name || p.id}：${entries.length} 首`);

if (!keep.length) {
	console.error("\n一首都没留下，先别改文件");
	process.exit(1);
}

const out = {
	songs: keep,
	playlists: playlists.map((p) => ({ id: p.id, name: p.name, server: p.server || "netease" })),
	playlistCounts,
	playlistSongs,
};
const json = `${JSON.stringify(out, null, 2)}\n`;

if (DRY) {
	console.log(`\n--dry：不写文件。会写成 ${keep.length} 首（约 ${Math.round(json.length / 1024)}KB）`);
	process.exit(0);
}

const target = join(root, "src/data/music.json");
let beforeCount = 0;
try {
	const before = JSON.parse(readFileSync(target, "utf8"));
	beforeCount = (Array.isArray(before) ? before : before.songs || []).length;
} catch {
	beforeCount = 0;
}
writeFileSync(target, json, "utf8");
console.log(`\n已写入 ${target}`);
console.log(`  ${beforeCount} 首 → ${keep.length} 首，${playlists.length} 个歌单分组`);
