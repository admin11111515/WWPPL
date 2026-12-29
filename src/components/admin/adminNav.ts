/**
 * 后台导航的**唯一一份数据源**。
 *
 * 精简设计：日常 90% 的操作只涉及「写文章、发朋友圈、传图片、改站点基础设置」。
 * 因此把最核心的 5 个入口放在顶部常驻，其余低频板块折叠在「更多板块与设置」里，
 * 既不破坏任何旧链接，又让后台清爽不杂乱。
 */
export interface AdminNavItem {
	/** 显示名（侧栏、命令面板、页面标题前缀都用它） */
	name: string;
	href: string;
	/** material-symbols 短名，如 "chat-bubble" */
	icon: string;
}

export interface AdminNavGroup {
	title: string;
	/** 是否默认折叠（位于该组内任意页面时会自动展开） */
	collapsed?: boolean;
	items: AdminNavItem[];
}

export const ADMIN_NAV_GROUPS: AdminNavGroup[] = [
	{
		title: "日常写作",
		items: [
			{ name: "文章", href: "/admin/posts/", icon: "article" },
			{ name: "朋友圈", href: "/admin/moments/", icon: "chat-bubble" },
			{ name: "图片库", href: "/admin/media/", icon: "image" },
		],
	},
	{
		title: "基础设置",
		items: [
			{ name: "站点信息", href: "/admin/site/", icon: "badge" },
			{ name: "站点外观", href: "/admin/appearance/", icon: "palette" },
		],
	},
	{
		title: "更多板块与设置",
		collapsed: true,
		items: [
			{ name: "相册", href: "/admin/gallery/", icon: "add-photo-alternate" },
			{ name: "笔记", href: "/admin/notebooks/", icon: "book-2" },
			{ name: "友链", href: "/admin/friends/", icon: "group" },
			{ name: "项目", href: "/admin/projects/", icon: "inventory-2" },
			{ name: "技能", href: "/admin/skills/", icon: "psychology" },
			{ name: "说明页", href: "/admin/pages/", icon: "description" },
			{ name: "公告", href: "/admin/announcement/", icon: "campaign" },
			{ name: "导航菜单", href: "/admin/nav/", icon: "list-alt" },
			{ name: "换头像", href: "/admin/?avatar=1", icon: "account-circle" },
			{ name: "留言", href: "/admin/guestbook/", icon: "chat" },
			{ name: "追番", href: "/admin/anime/", icon: "movie" },
			{ name: "音乐", href: "/admin/music/", icon: "music-note-rounded" },
			{ name: "打赏", href: "/admin/sponsor/", icon: "favorite" },
		],
	},
];

/** 摊平成一维，命令面板按它逐条列出 */
export const ADMIN_NAV_ITEMS: AdminNavItem[] = ADMIN_NAV_GROUPS.flatMap((g) => g.items);
