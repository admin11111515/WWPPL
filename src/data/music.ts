export interface MusicItem {
	title: string;
	artist: string;
	cover: string;
	url: string;
	lrc?: string;
	duration?: string;
}

/**
 * 此时歌曲数据源于 Meting API 自动生成的 './music.json' 以及配置中的自定义歌单.
 * 运行 `pnpm prefetch:music` 即可自动更新 Meting 歌单数据及自定义音乐时长。
 */
import musicData from "./music.json";

// music.json 由 prefetch:music 生成，有两种形状：
//   · 旧版：直接是一个歌曲数组
//   · 现版：{ songs: [...], playlistCounts: {...}, playlistSongs: {...} }
// 用 unknown 收窄而不是 any —— 保留类型检查，字段名写错时构建就能发现
// （2026-09-28 改成精确类型后，正是靠它确认了下面两个歌单字段的真实形状）。
interface MusicDataFile {
	songs?: MusicItem[];
	playlistCounts?: Record<string, number>;
	playlistSongs?: Record<string, MusicItem[]>;
}

const raw = musicData as unknown as MusicItem[] | MusicDataFile;
const isArrayForm = Array.isArray(raw);

// 将第三方公共 Meting 节点（如 api.injahow.cn）自动切到本站自建的 Cloudflare Worker /api/meting，
// 彻底摆脱公共节点限流与不稳定。
const PUBLIC_METING_RE = /^https?:\/\/[^/]+\/meting\/?\?/i;
function toSelfHostedMeting(u?: string): string | undefined {
	if (!u) return u;
	return PUBLIC_METING_RE.test(u) ? u.replace(PUBLIC_METING_RE, "/api/meting?") : u;
}
function normalizeItem(item: MusicItem): MusicItem {
	return {
		...item,
		cover: toSelfHostedMeting(item.cover) || item.cover,
		url: toSelfHostedMeting(item.url) || item.url,
		lrc: toSelfHostedMeting(item.lrc),
	};
}

const rawList: MusicItem[] = isArrayForm
	? (raw as MusicItem[])
	: (raw as MusicDataFile).songs || [];

const musicList: MusicItem[] = rawList.map(normalizeItem);

export { musicList };

export const playlistCounts: Record<string, number> = isArrayForm
	? {}
	: (raw as MusicDataFile).playlistCounts || {};

const rawPlaylistSongs: Record<string, MusicItem[]> = isArrayForm
	? {}
	: (raw as MusicDataFile).playlistSongs || {};

export const playlistSongs: Record<string, MusicItem[]> = Object.fromEntries(
	Object.entries(rawPlaylistSongs).map(([k, list]) => [k, (list || []).map(normalizeItem)]),
);
