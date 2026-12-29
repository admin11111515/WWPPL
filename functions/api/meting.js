/**
 * 自建网易云音乐 Meting 接口：GET /api/meting
 * ============================================================
 * 直接由你自己的 Cloudflare Worker 对接网易云官方接口，彻底摆脱第三方公共节点
 * （api.injahow.cn 等）的限流与不稳定。
 *
 * 兼容标准 Meting 参数：
 *   - ?type=url&id=<songId>      → 302 跳转到真实音频流地址
 *   - ?type=lrc&id=<songId>      → 返回 text/plain 歌词
 *   - ?type=playlist&id=<listId> → 返回歌单 JSON 数组（[{ name, artist, url, pic, lrc }]）
 *   - ?type=song&id=<songId>     → 返回单曲 JSON 数组
 */

const NETEASE_HEADERS = {
	"User-Agent":
		"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
	Referer: "https://music.163.com/",
	Origin: "https://music.163.com",
	Cookie: "os=pc; appver=2.9.7;",
	"X-Real-IP": "116.25.146.177",
	"X-Forwarded-For": "116.25.146.177",
};

function jsonRes(data, status = 200, maxAge = 1800) {
	return new Response(JSON.stringify(data), {
		status,
		headers: {
			"Content-Type": "application/json; charset=utf-8",
			"Cache-Control": `public, max-age=${maxAge}`,
			"Access-Control-Allow-Origin": "*",
			"X-Content-Type-Options": "nosniff",
		},
	});
}

function toHttps(u) {
	if (!u) return "";
	return String(u).replace(/^http:\/\//i, "https://");
}

function formatTrack(track) {
	const id = track.id;
	const artists = (track.ar || track.artists || [])
		.map((a) => a.name)
		.filter(Boolean)
		.join(" / ");
	const pic = toHttps(track.al?.picUrl || track.album?.picUrl || "");
	return {
		id,
		name: track.name || "",
		artist: artists || "未知歌手",
		url: `/api/meting?server=netease&type=url&id=${id}`,
		pic: pic ? `${pic}?param=300y300` : "",
		lrc: `/api/meting?server=netease&type=lrc&id=${id}`,
	};
}

async function handleUrl(id) {
	// 1. 优先带国内 IP 请求头直连网易云官方接口（320k -> 128k）
	for (const br of [320000, 128000]) {
		try {
			const res = await fetch(
				`https://music.163.com/api/song/enhance/player/url?ids=[${encodeURIComponent(id)}]&br=${br}`,
				{ headers: NETEASE_HEADERS },
			);
			if (res.ok) {
				const data = await res.json();
				const audioUrl = toHttps(data?.data?.[0]?.url || "");
				if (audioUrl) {
					return new Response(null, {
						status: 302,
						headers: {
							Location: audioUrl,
							"Cache-Control": "public, max-age=600",
							"Access-Control-Allow-Origin": "*",
						},
					});
				}
			}
		} catch {
			// 继续尝试下一档码率或国内映射兜底
		}
	}

	// 2. 若 Cloudflare 海外节点被网易云地区风控，自动走国内 Meting 映射节点解析出国内 CDN 直链
	const cnMirrors = [
		`https://api.injahow.cn/meting/?server=netease&type=url&id=${encodeURIComponent(id)}`,
		`https://api.qijieya.cn/meting/?server=netease&type=url&id=${encodeURIComponent(id)}`,
	];
	for (const mirror of cnMirrors) {
		try {
			const mRes = await fetch(mirror, {
				redirect: "manual",
				headers: { "User-Agent": NETEASE_HEADERS["User-Agent"] },
			});
			const loc = toHttps(mRes.headers.get("Location") || "");
			if (loc && !loc.includes("404") && /^https?:\/\//i.test(loc)) {
				return new Response(null, {
					status: 302,
					headers: {
						Location: loc,
						"Cache-Control": "public, max-age=600",
						"Access-Control-Allow-Origin": "*",
					},
				});
			}
		} catch {
			// 尝试下一个国内映射节点
		}
	}

	// 3. 官方外链最终兜底
	return new Response(null, {
		status: 302,
		headers: {
			Location: `https://music.163.com/song/media/outer/url?id=${encodeURIComponent(id)}.mp3`,
			"Cache-Control": "public, max-age=300",
			"Access-Control-Allow-Origin": "*",
		},
	});
}

async function handleLrc(id) {
	try {
		const res = await fetch(
			`https://music.163.com/api/song/lyric?id=${encodeURIComponent(id)}&lv=1&kv=1&tv=-1`,
			{
				headers: NETEASE_HEADERS,
				cf: { cacheTtl: 86400, cacheEverything: true },
			},
		);
		if (res.ok) {
			const data = await res.json();
			const lrc = data?.lrc?.lyric || "";
			return new Response(lrc, {
				status: 200,
				headers: {
					"Content-Type": "text/plain; charset=utf-8",
					"Cache-Control": "public, max-age=86400",
					"X-Content-Type-Options": "nosniff",
				},
			});
		}
	} catch {
		// 忽略并返回空歌词
	}
	return new Response("", {
		status: 200,
		headers: {
			"Content-Type": "text/plain; charset=utf-8",
			"Cache-Control": "public, max-age=300",
		},
	});
}

async function handlePlaylist(id) {
	try {
		const res = await fetch(
			`https://music.163.com/api/v6/playlist/detail?id=${encodeURIComponent(id)}&n=1000`,
			{
				headers: NETEASE_HEADERS,
				cf: { cacheTtl: 1800, cacheEverything: true },
			},
		);
		if (!res.ok) return jsonRes({ error: `HTTP ${res.status}` }, 502, 60);
		const data = await res.json();
		const tracks = data?.playlist?.tracks || [];
		return jsonRes(tracks.map(formatTrack), 200, 1800);
	} catch (e) {
		return jsonRes({ error: e?.message || "歌单获取失败" }, 502, 60);
	}
}

async function handleSong(id) {
	try {
		const res = await fetch(
			`https://music.163.com/api/song/detail/?ids=[${encodeURIComponent(id)}]`,
			{
				headers: NETEASE_HEADERS,
				cf: { cacheTtl: 3600, cacheEverything: true },
			},
		);
		if (!res.ok) return jsonRes({ error: `HTTP ${res.status}` }, 502, 60);
		const data = await res.json();
		const songs = data?.songs || [];
		return jsonRes(songs.map(formatTrack), 200, 3600);
	} catch (e) {
		return jsonRes({ error: e?.message || "歌曲获取失败" }, 502, 60);
	}
}

async function handlePic(id) {
	// 通过国内映射或网易云封面直链返回 302（30 天长缓存）
	const mirrors = [
		`https://api.injahow.cn/meting/?server=netease&type=pic&id=${encodeURIComponent(id)}`,
		`https://api.qijieya.cn/meting/?server=netease&type=pic&id=${encodeURIComponent(id)}`,
	];
	for (const m of mirrors) {
		try {
			const res = await fetch(m, {
				redirect: "manual",
				headers: { "User-Agent": NETEASE_HEADERS["User-Agent"] },
			});
			const loc = toHttps(res.headers.get("Location") || "");
			if (loc && /^https?:\/\//i.test(loc)) {
				return new Response(null, {
					status: 302,
					headers: {
						Location: loc,
						"Cache-Control": "public, max-age=2592000",
						"Access-Control-Allow-Origin": "*",
					},
				});
			}
		} catch {}
	}
	return new Response(null, {
		status: 302,
		headers: {
			Location: "/favicon/favicon-light-128.png",
			"Cache-Control": "public, max-age=3600",
		},
	});
}

export async function onRequest(context) {
	const { request } = context;
	const url = new URL(request.url);
	const type = (url.searchParams.get("type") || "").toLowerCase();
	const id = (url.searchParams.get("id") || "").trim();

	if (!id || !/^\d+$/.test(id)) {
		return jsonRes({ error: "缺少合法的数字 id 参数" }, 400, 60);
	}

	switch (type) {
		case "url":
			return handleUrl(id);
		case "lrc":
			return handleLrc(id);
		case "pic":
			return handlePic(id);
		case "playlist":
			return handlePlaylist(id);
		case "song":
			return handleSong(id);
		default:
			return jsonRes({ error: "不支持的 type 参数（仅支持 url/lrc/pic/playlist/song）" }, 400, 60);
	}
}
