/**
 * 页面氛围动画（Canvas 2D 小场景）
 * ============================================================
 * 三个场景，源头是 `代码动画_341种风格提示词_免费` 里 A–G 那 26 个带参考实现的样片，
 * 改编了三处**必须改**的地方（原样贴进来是不能用的）：
 *
 *   ① 原实现是「整帧画面」，第一行就 `fillRect` 铺满底色 —— 那是视频的一帧。
 *      网页上必须是**透明**画布，否则就是一块盖住整页的色块。三个场景的铺底全删了。
 *   ② 颜色不再写死（原实现是深色底 + 浅色线）。这里一律取 canvas 自己的 `color`
 *      计算值，再配 `globalAlpha` 调透明度 —— 这样亮/暗主题、换色相都自动跟着走，
 *      也不用解析 oklch。
 *   ③ 加了「只在看得见的时候画」（IntersectionObserver）、DPR 封顶 2、
 *      `prefers-reduced-motion` 直接出一帧静帧。站上已经有樱花 + 看板娘两个 canvas 在跑，
 *      第三个不控制会掉帧。
 *
 * 场景：
 *   fireflies  萤火光尘（B2）——空态用。鼠标靠近时光点会被推开。
 *   oneline    一笔画（C2）——404 用。山、太阳、一个举着手的小人。鼠标移动有轻微视差。
 *   breath     呼吸的圆（B5）——音乐页用。播放时快而亮，暂停时慢而暗。
 *
 * ⚠️ swup 换页不会重跑脚本，所以入口挂在 Layout 里那句 mount()，
 *    并且自己监听 `swup:page:view` / `swup:content:replace` 重挂一次。
 * ⚠️ 每个 canvas 只挂一次（`data-ambient-ready`），否则换页后会叠出好几层 rAF。
 */

type SceneName = "fireflies" | "oneline" | "breath";

/**
 * ── 调参入口（2026-11-03 汇总）─────────────────────────────────
 * 觉得哪个场景"太淡 / 太吵"，先看这三处，不要东改一处西改一处：
 *
 *   1. 整体浓淡 → 组件上的 `opacity`（`<AmbientScene opacity={…} />`）。
 *      现在统一 0.85（404 一笔画 / 相册萤火）、0.8（音乐页呼吸）。
 *      改这里只影响那一处，最安全。
 *
 *   2. 画面本身的密度 → 各场景 init 里的数量：
 *        fireflies  n = clamp(面积/26000, 18, 30)
 *        oneline    路径数据写死（原作者的山、太阳、小人）
 *        breath     520 个点
 *      数量翻倍会明显变密，先小步加。
 *
 *   3. 快慢 → oneline 的 10 秒周期（0–6.5 画 / 6.5–8.8 停 / 8.8–10 淡出）、
 *      breath 的 3.2 秒（播放中）/ 8 秒（暂停）。
 *
 * 三条底线别动（动了就会出现"某台机器上烫、某台机器上卡"）：
 *   透明画布 · DPR 封顶 2 · 看不见时不画。
 */

/** 场景私有状态：每个场景用到的字段不一样，统一挂在这个袋子里 */
type SceneState = { init?: number } & Record<string, unknown>;

interface Firefly {
	x: number;
	y: number;
	z: number;
	ph: number;
	f: number;
	dx: number;
	dy: number;
}

interface Ctx {
	c: CanvasRenderingContext2D;
	w: number;
	h: number;
	t: number;
	s: SceneState;
	color: string;
}

const TAU = Math.PI * 2;
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const ss = (a: number, b: number, x: number) => {
	const t = clamp((x - a) / (b - a), 0, 1);
	return t * t * (3 - 2 * t);
};
const eOut = (t: number) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);

/** 确定性伪随机：同一个种子每次构建出同样的构图，不会每次刷新都变样 */
function rng(seed: number) {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/** 一团柔光。颜色靠 color + globalAlpha，不拼 rgba 字符串（方便吃 oklch） */
function glowDot(
	c: CanvasRenderingContext2D,
	x: number,
	y: number,
	r: number,
	color: string,
	alpha: number,
) {
	if (r <= 0 || alpha <= 0) return;
	const g = c.createRadialGradient(x, y, 0, x, y, r);
	g.addColorStop(0, color);
	g.addColorStop(1, "transparent");
	c.save();
	c.globalAlpha = clamp(alpha, 0, 1);
	c.fillStyle = g;
	c.beginPath();
	c.arc(x, y, r, 0, TAU);
	c.fill();
	c.restore();
}

/** 指针位置（相对 canvas），用来做"靠近就推开 / 轻微视差" */
interface Pointer {
	x: number;
	y: number;
	active: boolean;
}

// ─────────────────────────────────────────────
// B2 萤火光尘
// ─────────────────────────────────────────────
function fireflies({ c, w, h, t, s, pointer }: Ctx & { pointer: Pointer }) {
	// ⚠️ 这一个场景**不跟主题色走**，固定暖色。
	// 原因：主题主色是粉的，而整站到处在飘樱花花瓣（SakuraEffect），
	// 粉色的光点混进去就和花瓣糊成一片 —— 实测截图上几乎看不出来是两层东西。
	// 「萤火」本来就是暖光，用暖色反而和樱花分得开。
	const WARM_FAR = "rgb(255,182,100)";
	const WARM_NEAR = "rgb(255,215,154)";

	if (!s.init) {
		s.init = 1;
		const r = rng(7);
		// 少而大：原来是 40~78 个小点，在浅色底上全成了灰噪点。实测 20~30 个、
		// 半径放大一档之后才看得出是「光点往上飘」。
		const n = clamp(Math.round((w * h) / 26000), 18, 30);
		const parts: Firefly[] = [];
		for (let i = 0; i < n; i++) {
			parts.push({
				x: r() * w,
				y: r() * h,
				z: r(),
				ph: r() * TAU,
				f: 0.5 + r() * 1.5,
				dx: 0,
				dy: 0,
			});
		}
		s.p = parts;
	}

	// ⚠️ 尺子要有下限：原稿按整屏（min 边长 ~600）算 m=2，塞进 160px 的小方块就只剩 0.26，
	// 光点缩成 1px 灰星，等于没画。下限 0.9 让它在小盒子里也站得住。
	const m = Math.max(0.9, Math.min(w, h) / 300);
	const parts = s.p as Firefly[];
	const R = 110; // 指针影响半径

	c.globalCompositeOperation = "lighter";
	for (const p of parts) {
		const z = p.z;
		const size = (1.6 + z * z * 10) * m;
		const vy = (5 + z * 16) * m;
		let x = p.x + Math.sin(t * 0.4 * p.f + p.ph) * 18 * m;
		let y = (((p.y - t * vy) % (h + 60)) + h + 60) % (h + 60) - 30;

		// 指针靠近 → 往外推开，松开后慢慢回位（dx/dy 平滑回零）
		if (pointer.active) {
			const ddx = x - pointer.x;
			const ddy = y - pointer.y;
			const d = Math.hypot(ddx, ddy);
			if (d < R && d > 0.001) {
				const push = (1 - d / R) * 26;
				p.dx = lerp(p.dx, (ddx / d) * push, 0.12);
				p.dy = lerp(p.dy, (ddy / d) * push, 0.12);
			} else {
				p.dx = lerp(p.dx, 0, 0.05);
				p.dy = lerp(p.dy, 0, 0.05);
			}
		} else {
			p.dx = lerp(p.dx, 0, 0.05);
			p.dy = lerp(p.dy, 0, 0.05);
		}
		x += p.dx;
		y += p.dy;

		const fl = 0.55 + 0.45 * Math.sin(t * p.f * 2.2 + p.ph);
		// 远的一层：只有一团很淡的雾，负责纵深；近的一层：光晕 + 一颗实心核，
		// 才看得出是「萤火」而不是屏幕上的脏点。
		const tint = z > 0.5 ? WARM_FAR : WARM_NEAR;
		glowDot(c, x, y, size * (z > 0.8 ? 1.6 : 2.6), tint, (z > 0.8 ? 0.1 : 0.34) * fl);
		if (z < 0.8) {
			c.save();
			c.globalAlpha = clamp(0.85 * fl, 0, 1);
			c.fillStyle = tint;
			c.beginPath();
			c.arc(x, y, Math.max(1, size * 0.42), 0, TAU);
			c.fill();
			c.restore();
		}
	}
	c.globalCompositeOperation = "source-over";
}

// ─────────────────────────────────────────────
// C2 一笔画（山、太阳、一个举着手的小人）
// ─────────────────────────────────────────────
function oneline({ c, w, h, t, s, color, pointer }: Ctx & { pointer: Pointer }) {
	if (!s.init) {
		s.init = 1;
		const m = Math.min(w, h);
		const P = (x: number, y: number) => [x * w, y * h] as [number, number];
		const circ = (cx: number, cy: number, r: number, n: number) =>
			Array.from({ length: n + 1 }, (_, i) => [
				cx * w + Math.cos(-Math.PI / 2 + (i / n) * TAU) * r * m,
				cy * h + Math.sin(-Math.PI / 2 + (i / n) * TAU) * r * m,
			] as [number, number]);

		const s1 = [[0.04, 0.74], [0.96, 0.74]].map((p) => P(p[0], p[1]));
		const s2 = [
			[0.06, 0.74], [0.18, 0.52], [0.27, 0.62], [0.42, 0.38],
			[0.55, 0.58], [0.66, 0.49], [0.79, 0.63], [0.94, 0.54],
		].map((p) => P(p[0], p[1]));
		const s3 = circ(0.76, 0.29, 0.07, 48);
		const s4 = circ(0.3, 0.63, 0.02, 20);
		const s5 = [[0.3, 0.652], [0.3, 0.70], [0.29, 0.74]].map((p) => P(p[0], p[1]));
		const s6 = [[0.3, 0.70], [0.31, 0.74]].map((p) => P(p[0], p[1]));
		const s7 = [[0.288, 0.685], [0.3, 0.665], [0.312, 0.685]].map((p) => P(p[0], p[1]));

		const all = [s1, s2, s3, s4, s5, s6, s7];
		let total = 0;
		const lens: number[] = [];
		for (const st of all) {
			let len = 0;
			for (let i = 1; i < st.length; i++) {
				len += Math.hypot(st[i][0] - st[i - 1][0], st[i][1] - st[i - 1][1]);
			}
			lens.push(len);
			total += len;
		}
		s.strokes = all;
		s.lens = lens;
		s.total = total;
	}

	const strokes = s.strokes as [number, number][][];
	const lens = s.lens as number[];
	const total = s.total as number;

	// 10 秒一轮：0–6.5 画，6.5–8.8 停着，8.8–10 淡出
	const tm = t % 10;
	const p = eOut(clamp(tm / 6.5, 0, 1)) * total;
	const fade = 1 - ss(8.8, 10, tm);

	// 鼠标带来的轻微视差：整幅画最多挪 6px，多了会像在抖
	const px = pointer.active ? (pointer.x / w - 0.5) * 12 : 0;
	const py = pointer.active ? (pointer.y / h - 0.5) * 8 : 0;

	c.save();
	c.strokeStyle = color;
	c.globalAlpha = clamp(0.55 * fade, 0, 1);
	c.lineWidth = Math.max(1.8, Math.min(w, h) / 90);
	c.lineCap = "round";
	c.lineJoin = "round";

	let left = p;
	let tip: [number, number] | null = null;
	for (let k = 0; k < strokes.length; k++) {
		if (left <= 0) break;
		const st = strokes[k];
		c.beginPath();
		c.moveTo(st[0][0] + px, st[0][1] + py);
		for (let i = 1; i < st.length; i++) {
			const sl = Math.hypot(st[i][0] - st[i - 1][0], st[i][1] - st[i - 1][1]);
			if (left >= sl) {
				c.lineTo(st[i][0] + px, st[i][1] + py);
				left -= sl;
				tip = st[i];
			} else {
				const kk = left / sl;
				tip = [lerp(st[i - 1][0], st[i][0], kk), lerp(st[i - 1][1], st[i][1], kk)];
				c.lineTo(tip[0] + px, tip[1] + py);
				left = 0;
				break;
			}
		}
		c.stroke();
	}
	c.restore();

	// 笔尖那一点暖光
	if (tip && tm < 6.6) {
		glowDot(c, tip[0] + px, tip[1] + py, 12, color, 0.5 * fade);
	}
}

// ─────────────────────────────────────────────
// B5 呼吸的圆（跟播放状态联动）
// ─────────────────────────────────────────────
function breath({ c, w, h, t, s, color }: Ctx) {
	if (!s.init) {
		s.init = 1;
		const r = rng(17);
		s.p = Array.from({ length: 520 }, () => [r() * TAU, Math.sqrt(r()), r()]);
	}

	// 播放中：周期 3.2 秒、幅度大；暂停：8 秒、幅度小。读的是全局播放器，不碰音频图。
	const audio = document.getElementById("global-audio-player") as HTMLAudioElement | null;
	const playing = !!audio && !audio.paused && audio.readyState > 2;
	const period = playing ? 3.2 : 8;
	const amp = playing ? 0.45 : 0.22;

	const b = 0.5 - 0.5 * Math.cos((TAU * t) / period);
	const base = Math.min(w, h) * 0.33;
	const R = base * (0.55 + amp * b) * (playing ? 1 : 0.82);

	glowDot(c, w / 2, h / 2, R * 1.5, color, (playing ? 0.1 : 0.06) + 0.07 * b);

	c.save();
	c.fillStyle = color;
	c.globalAlpha = clamp(0.25 + 0.35 * b, 0, 1);
	const parts = s.p as [number, number, number][];
	for (const p of parts) {
		const a = p[0] + t * 0.05 * (p[2] - 0.5);
		const rr = p[1] * R + Math.sin(t * 1.3 + p[2] * 50) * 2;
		c.fillRect(w / 2 + Math.cos(a) * rr, h / 2 + Math.sin(a) * rr, 1.4, 1.4);
	}
	c.restore();
}

const SCENES: Record<SceneName, (ctx: Ctx & { pointer: Pointer }) => void> = {
	fireflies,
	oneline,
	breath,
};

interface Mounted {
	io: IntersectionObserver;
	ro: ResizeObserver;
	stop: () => void;
}

const mounted = new WeakMap<HTMLCanvasElement, Mounted>();

function mountOne(canvas: HTMLCanvasElement) {
	if (mounted.has(canvas)) return;
	const name = (canvas.dataset.ambient || "") as SceneName;
	const draw = SCENES[name];
	if (!draw) return;

	const ctx = canvas.getContext("2d");
	if (!ctx) return;

	const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
	const state: SceneState = {};
	const pointer: Pointer = { x: 0, y: 0, active: false };

	let w = 0;
	let h = 0;
	let dpr = 1;
	let raf = 0;
	let visible = false;
	let start = performance.now();

	const resize = () => {
		const rect = canvas.getBoundingClientRect();
		if (rect.width < 2 || rect.height < 2) return;
		dpr = Math.min(window.devicePixelRatio || 1, 2);
		w = rect.width;
		h = rect.height;
		canvas.width = Math.round(w * dpr);
		canvas.height = Math.round(h * dpr);
		ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
		state.init = 0; // 尺寸变了要重新布点
		// 静帧模式下重画一帧，别让旋转屏幕后只剩空白
		if (reduce.matches) frame(3.4);
	};

	/**
	 * 取 canvas 自己的 `color`（CSS 里写成 var(--primary)），再让 canvas 归一化一遍。
	 * 为什么要归一化：主题变量是 oklch(...)，而 `addColorStop` 对部分浏览器/旧引擎
	 * 只认 rgb/hex。赋给 fillStyle 再读回来，拿到的就是浏览器已经解析过的值，
	 * 顺带也避开了手写 oklch → rgb 的转换。
	 */
	const readColor = () => {
		const raw = getComputedStyle(canvas).color;
		ctx.save();
		ctx.fillStyle = raw;
		const normalized = String(ctx.fillStyle);
		ctx.restore();
		return normalized || raw;
	};

	function frame(t: number) {
		if (!w || !h) return;
		ctx.clearRect(0, 0, w, h);
		draw({ c: ctx, w, h, t, s: state, color: readColor(), pointer });
	}

	const loop = () => {
		raf = 0;
		if (!visible) return;
		if (reduce.matches) return;
		frame((performance.now() - start) / 1000);
		raf = requestAnimationFrame(loop);
	};

	const kick = () => {
		if (raf || reduce.matches) return;
		raf = requestAnimationFrame(loop);
	};

	const io = new IntersectionObserver(
		(entries) => {
			visible = entries.some((e) => e.isIntersecting);
			if (visible) kick();
			else if (raf) {
				cancelAnimationFrame(raf);
				raf = 0;
			}
		},
		{ rootMargin: "120px" },
	);
	io.observe(canvas);

	const ro = new ResizeObserver(resize);
	ro.observe(canvas);

	// 指针：只在这个 canvas 上算，别挂 document（会跟别处冲突）
	const onMove = (e: PointerEvent) => {
		const r = canvas.getBoundingClientRect();
		pointer.x = e.clientX - r.left;
		pointer.y = e.clientY - r.top;
		pointer.active = true;
	};
	const onLeave = () => {
		pointer.active = false;
	};
	if (name === "fireflies" || name === "oneline") {
		canvas.addEventListener("pointermove", onMove, { passive: true });
		canvas.addEventListener("pointerleave", onLeave, { passive: true });
	}

	// 屏幕旋转 / 窗口缩放：交给 ResizeObserver，但它对 dpr 变化的响应不总是及时
	window.addEventListener("resize", resize, { passive: true });

	resize();
	if (reduce.matches) frame(3.4);
	else kick();

	// 主题切换（亮/暗）后颜色要重取一次 —— 静止时不重画就看不出变化
	const mo = new MutationObserver(() => {
		if (!visible || reduce.matches) frame((performance.now() - start) / 1000);
	});
	mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-theme"] });

	mounted.set(canvas, {
		io,
		ro,
		stop: () => {
			if (raf) cancelAnimationFrame(raf);
			io.disconnect();
			ro.disconnect();
			mo.disconnect();
			canvas.removeEventListener("pointermove", onMove);
			canvas.removeEventListener("pointerleave", onLeave);
			window.removeEventListener("resize", resize);
		},
	});
}

/** 扫一遍页面上所有的 [data-ambient] 画布并挂起来（幂等，可反复调） */
export function mountAmbientScenes() {
	const list = document.querySelectorAll<HTMLCanvasElement>("canvas[data-ambient]");
	for (const el of list) {
		if (el.dataset.ambientReady === "1") continue;
		el.dataset.ambientReady = "1";
		mountOne(el);
	}
}
