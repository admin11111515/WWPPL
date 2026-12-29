import type { SiteConfig } from "@/types/siteConfig";
import musicPlaylistsJson from "../data/musicPlaylists.json";
import { appearance } from "./appearance";
import { siteInfo } from "./siteInfo";

// 定义站点语言
// 语言代码，例如：'zh_CN', 'zh_TW', 'en', 'ja', 'ru'。
const SITE_LANG = "zh_CN";

export const siteConfig: SiteConfig = {
	// 站点标题
	// 后台「站点信息」页（/admin/site/）可改，值存在 src/data/siteInfo.json
	title: siteInfo.siteTitle,

	// 站点副标题
	// 后台「站点信息」页可改。
	// ⚠️ 它**不再进浏览器标签页标题**（站长 2026-09-29 要求去掉，见 Layout.astro），
	//    现在只供搜索引擎结构化数据与 RSS 描述使用。
	subtitle: siteInfo.siteSubtitle,

	// 站点 URL
	// 后台「站点信息」页可改。⚠️ 它进的是 astro.config.mjs 的 site，
	// sitemap / canonical / RSS 的绝对链接全靠它拼 —— 填错整站链接全错，
	// 所以 siteInfo.ts 里对它做了严格校验（不合法就退回默认值，不跟着错）
	site_url: siteInfo.siteUrl,

	// 站点描述
	// 后台「站点信息」页可改。没单独写描述的页面用它当搜索引擎摘要
	description: siteInfo.siteDescription,

	// 站点关键词
	keywords: ["WWPPL", "个人博客", "生活记录", "随笔", "感悟", "技术心得"],

	// 主题色
	// 后台「站点外观」页（/admin/appearance/）可改，值存在 src/data/appearance.json。
	// 写坏（色相越界、枚举不是允许值）会退回默认值，细节见 appearance.ts。
	themeColor: {
		// 主题色的默认色相，范围从 0 到 360。例如：红色：0，青色：200，蓝绿色：250，粉色：345
		hue: appearance.themeHue,
		// 是否对访问者隐藏主题色选择器
		// ⚠️ 后台那一项是「让访客自己换主题色」，与这里的 fixed 正好相反
		fixed: !appearance.visitorCanChangeHue,
		// 默认模式："light" 亮色，"dark" 暗色，"system" 跟随系统
		defaultMode: appearance.defaultMode,
	},

	// 页面整体宽度（单位：rem）
	// 数值越大可以让页面内容区域更宽
	// 在使用单侧栏边栏时，建议调低一些宽度以获得更好的视觉效果。
	pageWidth: 105,

	// 网站Card样式配置（后台「站点外观」页可改）
	card: {
		// 是否开启卡片边框和阴影，开启后让网站更有立体感
		border: appearance.cardBorder,
		// 是否让卡片风格跟随主题色相
		followTheme: appearance.cardFollowTheme,
	},

	// Favicon 配置
	favicon: [
		{
			// 图标文件路径
			src: "/favicon/favicon.ico",
			// 可选，指定主题 'light' | 'dark'
			// theme: "light",
			// 可选，图标大小
			// sizes: "32x32",
		},
	],

	// 导航栏配置
	navbar: {
		// 导航栏Logo
		// 支持三种类型：
		// 1. Astro图标库: { type: "icon", value: "material-symbols:home-pin-outline" }
		// 2. 本地图片（public目录，不优化）: { type: "image", value: "/assets/images/logo.webp", alt: "Logo" }
		// 3. 本地图片（src目录，自动优化但会增加构建时间）: { type: "image", value: "assets/images/logo.webp", alt: "Logo" }
		// 4. 网络图片: { type: "url", value: "https://example.com/logo.png", alt: "Logo" }
		logo: {
			type: "image",
			value: "assets/images/logo.webp",
			// alt 是给读屏和图片加载失败时用的，写清楚是什么，
			// 不要拿 emoji 或装饰符号顶替
			alt: "WWPPL 站标",
		},
		// 导航栏标题
		title: "WWPPL",
		// 全宽导航栏，导航栏是否占满屏幕宽度
		widthFull: true,
		// 导航菜单对齐方式，left：左对齐，center：居中
		menuAlign: "center",
		// 导航栏图标和标题是否跟随主题色
		followTheme: false,
		// 导航栏是否固定在顶部并始终可见
		stickyNavbar: true,
	},

	// 站点开始日期，用于统计运行天数
	siteStartDate: "2026-04-27",

	// 站点时区（IANA 时区字符串），用于格式化bangumi、rss里的构建日期时间等等..
	// 示例："Asia/Shanghai", "UTC", 如果为空，则按照构建服务器的时区进行时区转换
	timezone: "Asia/Shanghai",

	// 页面开关配置 - 控制特定页面的访问权限，设为false会返回404并自动隐藏对应的导航栏菜单项
	//
	// ⚠️ 「前台能看到的板块」在这里**一一对应、不多不少**（顺序同前台导航）。
	//    这套键名三处必须是同一套：这里 / 后台「站点外观」的开关清单（pageSwitches）/
	//    `src/data/navLinks.json` 各条的 pageKey —— 少一处就会"关了开关但导航里还在、
	//    或后台根本看不到这个开关"。逐条断言见 `_gen/_前后台板块对照.mjs`。
	//    唯一的例外是**主页**：它是站点根，关掉等于没有首页，所以不给开关。
	//    值存在 src/data/appearance.json（后台可改）。
	// ⚠️ 下面几个**不进后台**：/bangumi/ /devices/ /timeline/ 这三个页面根本没做出来
	// （src/pages 下没有），谁打开谁得到 404 —— 恒为 false，别改成 true。
	pages: {
		// 文章 › 归档
		archive: appearance.pages.archive,
		// 文章 › 分类
		categories: appearance.pages.categories,
		// 文章 › 标签
		tags: appearance.pages.tags,
		// 动态 › 朋友圈（/moments/）。模板原来那个 /diary/ 页面已删，键名一并清掉
		moments: appearance.pages.moments,
		// 动态 › 相册
		gallery: appearance.pages.gallery,
		// 动态 › 留言（需要配置评论系统）
		guestbook: appearance.pages.guestbook,
		// 动态 › 笔记（/life/notebooks/）
		notebooks: appearance.pages.notebooks,
		// 兴趣 › 追番
		anime: appearance.pages.anime,
		// 兴趣 › 音乐
		music: appearance.pages.music,
		// 兴趣 › 友链
		friends: appearance.pages.friends,
		// 作品 › 项目
		projects: appearance.pages.projects,
		// 作品 › 技能
		skills: appearance.pages.skills,
		// 关于 › 关于我
		about: appearance.pages.about,
		// 关于 › 打赏
		sponsor: appearance.pages.sponsor,
		// 番组计划页面开关，含追番、游戏、书籍和音乐
		// ⚠️ /bangumi/ 页面尚未实现，开关只能保持 false，打开会 404
		bangumi: false,
		// 设备页面开关
		// ⚠️ /devices/ 页面尚未实现，开关只能保持 false，打开会 404
		devices: false,
		// 时间线页面开关
		// ⚠️ /timeline/ 页面尚未实现，开关只能保持 false，打开会 404
		timeline: false,
	},
	// 日记页面配置
	diary: {
		// 默认头像
		defaultAvatar: "/assets/avatar.png",
	},

	// 说说页面封面配置（微信朋友圈风格）
	// 外部依赖：封面图取自第三方图床 t.alcy.cc（浏览器直连，访客 IP 会到对方那里）。
	// 它限流、改版或下线时，封面位置会空着，说说的正文、列表、翻页都不受影响
	// —— 这是有意的降级，不是故障。要彻底不受制于人，就把图下到 public/assets/ 里，
	// 把 image 换成 "/assets/xxx.jpg"。
	momentsCover: {
		enable: true,
		image: "/images/about-hero.webp",
	},

	// 分类导航栏开关，在首页和归档页顶部显示分类快捷导航
	categoryBar: true,

	// 归档页是否折叠非最新年份文章，禁用后默认展开全部年份
	foldArticle: true,

	// 文章列表布局配置
	postListLayout: {
		// 默认布局模式："list" 列表模式（单列布局），"grid" 网格模式（多列布局）
		defaultMode: "grid",
		// 移动端默认布局模式，不设置则跟随 defaultMode
		mobileDefaultMode: "grid",
		// 是否在文章列表中显示标签
		showTags: true,
		// 文章简介显示行数，设为 0 则不截断
		descriptionLines: 2,
		// 是否允许用户切换布局
		allowSwitch: true,
		// 是否允许用户切换文章封面图显示
		allowCoverSwitch: true,
		// 默认是否显示文章封面图
		showCover: true,
		// 网格布局配置，仅在 defaultMode 为 "grid" 或允许切换布局时生效
		grid: {
			// 是否开启瀑布流布局，同时有封面图和无封面图的混合文章推荐开启
			masonry: false,
			// 网格模式卡片最小宽度(px)，浏览器根据容器宽度自动计算列数
			columnWidth: 320,
		},
	},

	// 文章内容页配置
	post: {
		// 提醒框（Admonitions）配置，修改后需要重启开发服务器才能生效
		// 主题：'github' | 'obsidian' | 'vitepress' | 'docusaurus'，每个主题风格和语法不同，可根据喜好选择
		rehypeCallouts: {
			theme: "vitepress",
			// 是否启用兼容 Python-Markdown 风格的 admonition 语法（!!!和???语法）
			// 注意：只有 theme 配置成 obsidian 主题才能基本支持这些语法，其他主题会有样式问题或不兼容的情况
			enablePythonMarkdownAdmonitions: false,
		},
		// 文章页底部的"上次编辑时间"卡片开关
		showLastModified: true,
		// 文章过期阈值（天数），超过此天数才显示"上次编辑"卡片
		outdatedThreshold: 30,
		// 是否开启分享海报生成功能
		sharePoster: true,
		// OpenGraph图片功能，注意开启后要渲染很长时间，不建议本地调试的时候开启
		// 开启后每篇文章构建时用 satori 生成一张分享卡片图，社交平台转发时显示配图。
		// 构建耗时随文章数线性增长：文章很少时影响可忽略，文章上百篇后需重新评估。
		generateOgImages: true,
	},

	// bangumi配置
	bangumi: {
		// Bangumi用户ID
		userId: "1143164",
		// 数据模式：static=构建时获取，dynamic=客户端实时获取
		// static 模式在构建时获取数据并静态渲染，部署后数据不更新
		// dynamic 模式在浏览器中实时请求 API，始终显示最新数据
		mode: "dynamic",
		// Bangumi API 地址
		apiUrl: "https://api.bangumi.one",
		// 详情页地址
		subjectBaseUrl: "https://bangumi.one/subject/",
		// 条目类型排序，数组中的类型将按顺序优先展示
		// 可选值: "anime" | "book" | "music" | "game" | "real" (暂不支持"real"类型)
		// 未列出的类型将按默认顺序排在后面
		categoryOrder: ["anime", "book", "music", "game"],
	},

	// 追番配置
	anime: {
		// Bilibili 配置
		bilibili: {
			// 你的 Bilibili 用户 UID
			uid: "76627534",
		},
		// TMDB 配置（可选）：追番页读的就是下面这两个字段，
		// 两个都填上才会去 TMDB 取数据，并与 Bilibili 的数据合并展示；
		// 留空则只显示 Bilibili 的追番。
		tmdb: {
			// TMDB API Key（在 themoviedb.org 申请）
			apiKey: "",
			// TMDB 列表 ID
			listId: "",
		},
	},

	// 分页配置
	pagination: {
		// 每页显示的文章数量
		postsPerPage: 12,
	},

	// 图像优化及响应式配置
	// 图像优化压缩只保留avif或webp
	// 响应式图像是为在不同设备上提高性能而调整的图像。这些图像可以调整大小以适应其容器，并且可以根据访问者的屏幕尺寸和分辨率以不同的大小提供。
	// Astro 仅能对 src 目录下的图像进行优化，src 目录下的图像越多，构建时间会越长
	// Astro 图像文档 https://docs.astro.build/zh-cn/guides/images/
	imageOptimization: {
		// 输出图片格式
		// - "avif": 仅输出 AVIF 格式（最新技术，最小体积，目前兼容性较低）
		// - "webp": 仅输出 WebP 格式（体积适中，兼容性好）
		// - "both": 同时输出 AVIF 和 WebP（推荐，浏览器自动选择最佳格式）
		formats: "webp",
		// 图片压缩质量 (1-100)，值越低体积越小但质量越差，推荐 70-85
		quality: 85,
		// 为特定域名的图片添加 referrerpolicy="no-referrer" 属性
		// 支持通配符 *，例如：["i0.hdslb.com", "*.bilibili.com"]
		// 可解决指定域名图片加载时的 403 问题（如防盗链图片）
		noReferrerDomains: [],
	},

	// 站点语言，在本配置文件顶部SITE_LANG定义
	lang: SITE_LANG,

	// 音乐配置
	music: {
		// 歌单配置
		// ⚠️ 唯一数据源是 `src/data/musicPlaylists.json`（2026-11-03 收敛过来的）。
		// 以前这份清单只写在这里，而 `scripts/prefetch-music.mjs` 却去 `musicConfig.ts` 里
		// 用正则抠歌单 id —— 2026-10-01 那段 meting 配置被删掉之后，脚本就再也找不到 id，
		// `pnpm prefetch:music` 直接报「没能从 musicConfig.ts 里读到歌单 id」退出。
		// 现在两边都读同一个 JSON：改歌单只改一个地方，脚本也读得到。
		//
		// 字段：id=歌单 ID（歌单链接里那串数字）· name=显示名 · server=netease/tencent
		//      enable=false 只是不显示/不抓取，不删条目。
		playlists: musicPlaylistsJson
			.filter((p) => p.enable !== false)
			.map((p) => ({ id: p.id, name: p.name, server: p.server })),
	},
};
