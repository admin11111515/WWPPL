import type { BackgroundWallpaperConfig } from "@/types/backgroundWallpaper";
// ⚠️ 用相对路径，别用 "@/data/..."：这个文件是被 astro.config 在 Vite 里先加载的，
// 那个阶段 @ 别名还没生效 —— 写成别名会报 "Cannot find module '@/data/wallpaper.json'"。
import wallpaperData from "../data/wallpaper.json";
import { appearance } from "./appearance";
import { siteInfo } from "./siteInfo";

/**
 * 壁纸降级链。
 *
 * 为什么需要：`src.desktop` 现在只有 `https://t.alcy.cc/pc` 这一个第三方随机图。
 * 那个服务挂了 / 慢了 / 改防盗链，首页第一屏就是一块空背景 —— 而这是访客看到的第一样东西，
 * 也是最没法解释的那种坏。所以在它后面排两级本地文件（不依赖任何网络）：
 *
 *   ① 最近抓到的 Bing 每日壁纸（`node scripts/prefetch-wallpaper.mjs` 存进仓库，取最新两张）
 *   ② 仓库自带的 d1 / m1（永远在，删不掉）
 *
 * ⚠️ 这两级必须是 public 下的绝对路径：降级发生在浏览器里（直接改 <img src>），
 * Astro 的图片优化在那时候已经跑完了，写成 `assets/images/...` 会 404。
 */
const bingFallbacks = (wallpaperData.images ?? [])
	.slice(0, 2)
	.map((item) => item.src)
	.filter(Boolean);

export const backgroundWallpaper: BackgroundWallpaperConfig = {
	// 壁纸模式："banner" 横幅壁纸，"fullscreen" 全屏壁纸，"overlay" 全屏透明，"none" 纯色背景无壁纸
	// 后台「站点外观」页（/admin/appearance/）可改，值存在 src/data/appearance.json
	mode: appearance.wallpaperMode,
	// 是否允许用户通过导航栏切换壁纸模式
	// 且同时维护多种壁纸模式过于复杂（已经屎山代码），在切换时有时候可能会出现一些奇怪的过渡效果或者bug
	// 推荐只选择自己喜欢的模式并关闭切换功能
	// 后台「站点外观」页可改
	switchable: appearance.wallpaperSwitchable,
	// 是否启用背景视频播放，配置后将在导航栏显示视频播放按钮
	// 后台「站点外观」页可改
	playerEnable: appearance.wallpaperPlayer,
	/**
	 * 背景图片配置
	 * 图片路径支持三种格式：
	 * 1. public 目录（以 "/" 开头，不优化）："/assets/images/banner.avif"
	 * 2. src 目录（不以 "/" 开头，自动优化但会增加构建时间，推荐）："assets/images/banner.avif"
	 * 3. 远程 URL："https://example.com/banner.jpg"
	 * 注意：远程URL和public目录的图片不会被优化，请确保图片体积足够小以免影响加载速度
	 *
	 * 建议不要替换d1-d6，m1-m6这些默认示例图片，但你可以删除掉节省空间
	 * 因为以后可能会更换示例图片，导致你自定义的图片被覆盖
	 * 所以建议使用自己的图片的时候命名为其他名称，不要使用d1-d6，m1-m6这些名称
	 *
	 * 如果只使用一张图片或者使用随机图API，推荐直接使用字符串格式：
	 * desktop: "https://t.alcy.cc/pc",   // 随机图API
	 * desktop: "assets/images/DesktopWallpaper/d1.avif", // 单张图片
	 *
	 * mobile: "https://t.alcy.cc/mp", // 随机图API
	 * mobile: "assets/images/MobileWallpaper/m1.avif", // 单张图片
	 *
	 * 支持配置多张图片（数组），每次刷新页面随机显示一张：
	 * desktop: [
	 * "assets/images/DesktopWallpaper/d1.avif",
	 * "assets/images/DesktopWallpaper/d2.avif",
	 * ],
	 *
	 * mobile:[
	 *   "assets/images/MobileWallpaper/m1.avif",
	 *   "assets/images/MobileWallpaper/m2.avif",
	 * ],
	 */
	src: {
		// 桌面背景图片（支持单张或多张随机）
		// desktop: "assets/images/DesktopWallpaper/d1.avif",
		desktop: [
			"https://t.alcy.cc/pc",
			// "assets/images/DesktopWallpaper/d1.avif",
			// "assets/images/DesktopWallpaper/d2.avif",
			// "assets/images/DesktopWallpaper/d3.avif",
			// "assets/images/DesktopWallpaper/d4.avif",
			// "assets/images/DesktopWallpaper/d5.avif",
			// "assets/images/DesktopWallpaper/d6.avif",
		],
		// 移动背景图片（支持单张或多张随机）
		// mobile: "assets/images/MobileWallpaper/m1.avif",
		mobile: ["https://t.alcy.cc/mp"],
		// 背景视频播放地址
		// 支持单个视频路径（字符串）或多个视频循环（数组）
		// 支持远程视频URL，本地视频请放在 public/assets/videos/ 目录下
		// playerUrl: "/assets/videos/firefly.mp4",
		playerUrl: "/assets/videos/telephone.mp4",
	},
	// 主图加载失败时的降级链（三级：随机图 → Bing 每日壁纸 → 仓库自带图），
	// 具体说明见文件顶部。正常运行完全看不到它，只有 <img> 报 error 才会往下走。
	fallback: {
		desktop: [...bingFallbacks, "/images/wallpaper/fallback-desktop.avif"],
		mobile: [...bingFallbacks, "/images/wallpaper/fallback-mobile.avif"],
	},
	// 横幅壁纸和全屏壁纸共享配置
	common: {
		// 横幅文字遮罩暗度，0-1之间，值越大越暗
		dimOpacity: 0.2,
		// 多视频播放模式："order" 顺序循环，"random" 随机切换（仅当 playerUrl 为数组时生效）
		playerMode: "random",
		// 主页横幅文字
		homeText: {
			// 是否启用主页横幅文字（后台「站点外观」页可改）
			enable: appearance.bannerText,
			// 是否允许用户通过控制面板切换横幅标题显示
			switchable: true,
			// 主页横幅主标题
			title: "WWPPL Blog",
			// 主页横幅主标题字体大小
			titleSize: "3.8rem",
			// 主页横幅句子（手写，会与下面 sources 里的内容一起轮播）
			// 后台「站点信息」页（/admin/site/）可改，值存在 src/data/siteInfo.json，
			// 那边一行一句。这里展开一份副本，避免别处不慎改到源数组。
			subtitle: [...siteInfo.bannerLines],
			// 主页横幅副标题字体大小
			subtitleSize: "1.5rem",
			// 轮播内容来源：除上面的手写句子外，混入本站自己的数据，全部自动生成、不用手动维护
			sources: {
				// 从已有文章正文里抽句子：构建时随机抽一批，写一篇自动多一批候选
				quotes: { enable: true, limit: 48 },
				// 站点实况：建站第几天、多少篇、多少字、更新节奏
				stats: { enable: true },
				// 此刻状态：按访客本地时间实时生成（现在几点、今天过了多少）
				now: { enable: true },
			},
			typewriter: {
				// 是否启用打字机效果
				// 打字机开启 → 循环显示所有副标题
				// 打字机关闭 → 每次刷新随机显示一条副标题
				enable: true,
				// 打字速度（毫秒）
				speed: 100,
				// 删除速度（毫秒）
				deleteSpeed: 50,
				// 完全显示后的暂停时间（毫秒）
				pauseTime: 2000,
			},
		},
		// 导航栏配置
		navbar: {
			// 横幅导航栏透明模式："semi" 半透明，"full" 完全透明，"semifull" 动态透明
			transparentMode: "semi",
			// 是否开启毛玻璃模糊效果，开启可能会影响页面性能，如果不开启则是半透明，请根据自己的喜好开启
			enableBlur: true,
			// 毛玻璃模糊度
			blur: 5,
		},
		// 水波纹动画效果配置，开启会影响页面性能，请根据自己的喜好开启
		waves: {
			enable: {
				// 桌面端是否启用水波纹动画效果
				desktop: true,
				// 移动端是否启用水波纹动画效果
				mobile: true,
			},
			// 是否允许用户通过控制面板切换水波纹动画
			switchable: true,
		},
		// 渐变过渡效果配置，当水波纹关闭时自动启用，提供壁纸底部到背景色的平滑过渡
		gradient: {
			enable: {
				// 桌面端是否启用渐变过渡
				desktop: true,
				// 移动端是否启用渐变过渡
				mobile: true,
			},
			// 渐变高度
			height: "15vh",
			// 是否允许用户通过控制面板切换渐变过渡
			switchable: true,
		},
	},
	// Banner模式特有配置
	banner: {
		// 图片位置
		// 支持所有CSS object-position值，如: 'top', 'center', 'bottom', 'left top', 'right bottom', '25% 75%', '10px 20px'..
		// 如果不知道怎么配置百分百之类的配置，推荐直接使用：'center'居中，'top'顶部居中，'bottom' 底部居中，'left'左侧居中，'right'右侧居中
		position: "0% 20%",
		// 横幅图片轮播配置，仅在当配置多张图片时生效
		carousel: {
			// 是否启用横幅图片轮播；关闭时保持每次刷新随机显示一张
			// 开启轮播可能会有点奇怪，为了让图片之间的切换自然，图片会在下一张加载完成后，当前图片才会消失，所以会导致过渡有重影，可能会影响观感
			// 目前还没有找到更好的过渡效果方案，所以如果你觉得轮播切换时的过渡效果不好，可以考虑关闭轮播，保持每次刷新随机显示一张图片
			// 反正我目前不是很满意这个过渡效果，所以默认关闭了，如果你有更好的过渡效果方案，欢迎提交PR改进这个功能
			enable: true,
			// 轮播切换间隔（毫秒）
			interval: 5000,
			// 是否允许用户通过控制面板切换横幅轮播
			switchable: true,
		},
	},
	// 全屏透明覆盖模式特有配置
	overlay: {
		// 是否允许用户通过控制面板调整全屏透明模式参数
		switchable: {
			opacity: true,
			blur: true,
			cardOpacity: true,
		},
		// 层级，确保壁纸在背景层
		zIndex: -1,
		// 壁纸透明度
		opacity: 0.82,
		// 背景模糊度
		blur: 6,
		// 卡片透明度，0-1之间，值越小越透明
		cardOpacity: 0.82,
	},
	// 全屏壁纸模式特有配置
	fullscreen: {
		// 图片位置
		position: "center",
		// 全屏壁纸轮播配置，仅在当配置多张图片时生效
		carousel: {
			// 是否启全屏图片轮播；关闭时保持每次刷新随机显示一张
			// 开启轮播可能会有点奇怪，为了让图片之间的切换自然，图片会在下一张加载完成后，当前图片才会消失，所以会导致过渡有重影，可能会影响观感
			// 目前还没有找到更好的过渡效果方案，所以如果你觉得轮播切换时的过渡效果不好，可以考虑关闭轮播，保持每次刷新随机显示一张图片
			// 反正我目前不是很满意这个过渡效果，所以默认关闭了，如果你有更好的过渡效果方案，欢迎提交PR改进这个功能
			enable: true,
			// 轮播切换间隔（毫秒）
			interval: 5000,
			// 是否允许用户通过控制面板切换全屏轮播
			switchable: true,
		},
	},
};
