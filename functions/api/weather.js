/**
 * 自建天气接口：GET /api/weather
 * ============================================================
 * 完全跑在你自己的 Cloudflare Worker 上，告别 uapis.cn 的月度积分上限：
 *   1. 定位直接读 Cloudflare 原生 request.cf（0 次外部 IP 定位请求、永不 429）
 *   2. 天气数据源使用开源免费的 Open-Meteo（免 Key、非商用免费）
 *   3. 响应自带 30 分钟边缘缓存（Cache-Control: public, max-age=1800）
 */

const WMO = {
	0: ["晴", "100"],
	1: ["晴间多云", "103"],
	2: ["多云", "101"],
	3: ["阴", "104"],
	45: ["雾", "104"],
	48: ["雾凇", "104"],
	51: ["毛毛雨", "201"],
	53: ["毛毛雨", "201"],
	55: ["毛毛雨", "201"],
	56: ["冻雨", "204"],
	57: ["冻雨", "204"],
	61: ["小雨", "203"],
	63: ["中雨", "203"],
	65: ["大雨", "202"],
	66: ["冻雨", "204"],
	67: ["冻雨", "204"],
	71: ["小雪", "207"],
	73: ["中雪", "207"],
	75: ["大雪", "207"],
	77: ["米雪", "207"],
	80: ["阵雨", "205"],
	81: ["阵雨", "205"],
	82: ["强阵雨", "205"],
	85: ["阵雪", "207"],
	86: ["阵雪", "207"],
	95: ["雷阵雨", "206"],
	96: ["雷阵雨伴冰雹", "210"],
	99: ["雷阵雨伴冰雹", "210"],
};

function degToDir(deg) {
	const dirs = ["北", "东北", "东", "东南", "南", "西南", "西", "西北"];
	return dirs[Math.round(((Number(deg) || 0) % 360) / 45) % 8];
}

function windLevel(kmh) {
	const v = Number(kmh) || 0;
	const bounds = [1, 5, 11, 19, 28, 38, 49, 61, 74, 88, 102, 117];
	let lv = 0;
	while (lv < bounds.length && v > bounds[lv]) lv++;
	return `${lv}级`;
}

const hhmm = (iso) =>
	typeof iso === "string" && iso.length >= 16 ? iso.slice(11, 16) : "--:--";

export async function onRequest(context) {
	const { request } = context;
	const url = new URL(request.url);
	const cf = request.cf || {};

	// 优先取前端本地直连探测到的城市名（不走代理），再按城市名解析经纬度；
	// 其次取显式 lat/lon，最后退回 Cloudflare request.cf（默认北京兜底）。
	let lat = url.searchParams.get("lat") || "";
	let lon = url.searchParams.get("lon") || "";
	let city = (url.searchParams.get("city") || "").trim();
	let district = (url.searchParams.get("district") || "").trim();

	if (city && (!lat || !lon)) {
		const cleanCity = city.replace(/(市|区|县|省|自治区)$/, "");
		try {
			const gRes = await fetch(
				`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(cleanCity)}&count=1&language=zh&format=json`,
				{ cf: { cacheTtl: 86400, cacheEverything: true } },
			);
			if (gRes.ok) {
				const gData = await gRes.json();
				const hit = gData?.results?.[0];
				if (hit && hit.latitude != null && hit.longitude != null) {
					lat = String(hit.latitude);
					lon = String(hit.longitude);
					city = hit.name || city;
					if (!district && hit.admin1 && hit.admin1 !== city) district = hit.admin1;
				}
			}
		} catch {
			// 地理编码失败则继续走 cf 兜底
		}
	}

	if (!lat || !lon) {
		lat = cf.latitude || "39.9042";
		lon = cf.longitude || "116.4074";
	}
	if (!city) {
		city = cf.city || cf.region || "当前位置";
	}
	if (!district && cf.region && cf.region !== city) {
		district = cf.region;
	}

	const qs = new URLSearchParams({
		latitude: String(lat),
		longitude: String(lon),
		current:
			"temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,cloud_cover,surface_pressure,wind_speed_10m,wind_direction_10m,visibility",
		daily:
			"temperature_2m_max,temperature_2m_min,sunrise,sunset,precipitation_probability_max,uv_index_max",
		timezone: cf.timezone || "Asia/Shanghai",
		forecast_days: "1",
	});

	try {
		const res = await fetch(`https://api.open-meteo.com/v1/forecast?${qs.toString()}`, {
			cf: { cacheTtl: 1800, cacheEverything: true },
		});
		if (!res.ok) {
			return new Response(JSON.stringify({ error: `上游天气服务 HTTP ${res.status}` }), {
				status: 502,
				headers: { "Content-Type": "application/json", "X-Content-Type-Options": "nosniff" },
			});
		}
		const om = await res.json();
		const cur = om.current || {};
		const day = om.daily || {};
		const pick = (arr, i) => (Array.isArray(arr) ? arr[i] : undefined);
		const w = WMO[cur.weather_code] || ["多云", "101"];
		const visK =
			typeof cur.visibility === "number"
				? Math.round(cur.visibility / 100) / 10
				: null;

		const payload = {
			city,
			district,
			temperature: Math.round(Number(cur.temperature_2m)),
			weather: w[0],
			weather_icon: w[1],
			wind_direction: `${degToDir(cur.wind_direction_10m)}风`,
			wind_power: windLevel(cur.wind_speed_10m),
			humidity: cur.relative_humidity_2m,
			report_time: `自建接口 · ${hhmm(cur.time)}`,
			temp_max: pick(day.temperature_2m_max, 0),
			temp_min: pick(day.temperature_2m_min, 0),
			forecast: [
				{
					sunrise: hhmm(pick(day.sunrise, 0)),
					sunset: hhmm(pick(day.sunset, 0)),
					pop: pick(day.precipitation_probability_max, 0),
				},
			],
			feels_like:
				cur.apparent_temperature == null
					? null
					: Math.round(Number(cur.apparent_temperature)),
			visibility: visK,
			pressure:
				cur.surface_pressure == null
					? null
					: Math.round(Number(cur.surface_pressure)),
			uv: pick(day.uv_index_max, 0),
			precipitation: cur.precipitation,
			cloud: cur.cloud_cover,
			aqi: null,
			aqi_category: null,
			aqi_level: null,
			air_pollutants: null,
		};

		return new Response(JSON.stringify(payload), {
			status: 200,
			headers: {
				"Content-Type": "application/json",
				"Cache-Control": "public, max-age=1800",
				"X-Content-Type-Options": "nosniff",
			},
		});
	} catch (e) {
		return new Response(
			JSON.stringify({ error: e?.message || "天气获取失败" }),
			{
				status: 502,
				headers: { "Content-Type": "application/json", "X-Content-Type-Options": "nosniff" },
			},
		);
	}
}
