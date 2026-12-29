// 默认只允许代理当前博客仓库，避免后台 GitHub Token 被用来读写账号下其他仓库
const DEFAULT_OWNER = "admin11111515";
const DEFAULT_REPO = "WWPPL";

export async function onRequest(context) {
	const { request, env } = context;
	const url = new URL(request.url);
	const rawPath = url.pathname.replace(/^\/api\/github\/?/, "");
	const segments = rawPath.split("/").filter(Boolean);
	if (segments.some((s) => s === "." || s === "..")) {
		return Response.json(
			{ error: "非法路径" },
			{ status: 400, headers: { "X-Content-Type-Options": "nosniff" } },
		);
	}
	const decodedSegments = segments.map((segment) => decodeURIComponent(segment));
	const first = (decodedSegments[0] || "").toLowerCase();
	const allowedOwner = (env.GITHUB_USERNAME || DEFAULT_OWNER).toLowerCase();
	const allowedRepo = (env.GITHUB_REPO || DEFAULT_REPO).toLowerCase();
	const isAllowedRepoPath =
		decodedSegments.length >= 3 &&
		first === "repos" &&
		decodedSegments[1].toLowerCase() === allowedOwner &&
		decodedSegments[2].toLowerCase() === allowedRepo;
	const isAllowedGistPath =
		first === "gists" && decodedSegments.length <= 2;
	const isAllowedGraphql =
		first === "graphql" && decodedSegments.length === 1;
	if (!isAllowedRepoPath && !isAllowedGistPath && !isAllowedGraphql) {
		return Response.json(
			{ error: "仅允许访问当前博客仓库、Gist 与 GraphQL 接口" },
			{ status: 403, headers: { "X-Content-Type-Options": "nosniff" } },
		);
	}

	const path = decodedSegments
		.map((segment) => encodeURIComponent(segment))
		.join("/");

	if (!env.GITHUB_TOKEN) {
		return Response.json(
			{ error: "服务端未配置 GITHUB_TOKEN" },
			{ status: 503, headers: { "X-Content-Type-Options": "nosniff" } },
		);
	}

	const headers = new Headers({
		Authorization: `Bearer ${env.GITHUB_TOKEN}`,
		Accept: "application/vnd.github+json",
		"User-Agent": "ppl-blog-admin",
		"X-GitHub-Api-Version": "2022-11-28",
	});

	const contentType = request.headers.get("content-type");
	if (contentType) headers.set("Content-Type", contentType);

	const body =
		request.method === "GET" || request.method === "HEAD"
			? undefined
			: await request.text();

	const upstream = await fetch(`https://api.github.com/${path}${url.search}`, {
		method: request.method,
		headers,
		body,
	});

	return new Response(upstream.body, {
		status: upstream.status,
		headers: {
			"Content-Type": upstream.headers.get("content-type") || "application/json",
			"Cache-Control": "no-store",
			"X-Content-Type-Options": "nosniff",
		},
	});
}
