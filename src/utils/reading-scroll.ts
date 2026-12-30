/** The desktop article viewport; other pages and mobile use the document. */
export function getReadingScrollContainer(): HTMLElement | null {
	return window.matchMedia("(min-width: 1024px)").matches &&
		document.body.classList.contains("article-reader-page")
		? document.getElementById("swup-container")
		: null;
}

export function scrollToReadingTarget(
	target: HTMLElement,
	behavior: ScrollBehavior = "smooth",
	fallbackOffset = 80,
): void {
	const reader = getReadingScrollContainer();
	if (reader?.contains(target)) {
		reader.scrollTo({
			top:
				reader.scrollTop +
				target.getBoundingClientRect().top -
				reader.getBoundingClientRect().top -
				16,
			behavior,
		});
	} else {
		const margin = Number.parseFloat(getComputedStyle(target).scrollMarginTop);
		window.scrollTo({
			top:
				window.scrollY +
				target.getBoundingClientRect().top -
				(margin || fallbackOffset),
			behavior,
		});
	}
}

let initialized = false;

export function initArticleReader(): void {
	if (initialized) return;
	initialized = true;
	const desktop = window.matchMedia("(min-width: 1024px)");
	// Keep the original static footer node/listeners when Swup replaces <main>.
	const footer = document.getElementById("site-footer");
	let currentReader: HTMLElement | null = null;
	let active = false;

	function restoreFooter() {
		if (footer) document.getElementById("main-grid")?.append(footer);
	}

	function sync() {
		const main = document.getElementById("swup-container");
		const nextActive = desktop.matches && main?.dataset.postPage === "true";
		document.body.classList.toggle("article-reader-page", !!nextActive);
		const nextReader = nextActive ? main : null;
		if (footer) {
			// A cached Swup snapshot must never leave a second footer behind.
			document.querySelectorAll('[id="site-footer"]').forEach((node) => {
				if (node !== footer) node.remove();
			});
			if (nextReader) nextReader.append(footer);
			else restoreFooter();
		}
		if (nextReader !== currentReader || !!nextActive !== active) {
			if (nextReader) {
				nextReader.scrollTop = 0;
				window.scrollTo({ top: 0, behavior: "instant" });
			}
			currentReader = nextReader;
			active = !!nextActive;
			document.dispatchEvent(new Event("reading:scroll-root-change"));
			if (nextReader && location.hash) {
				requestAnimationFrame(() => {
					const target = document.getElementById(
						decodeURIComponent(location.hash.slice(1)),
					);
					if (target) scrollToReadingTarget(target, "instant");
				});
			}
		}
	}

	desktop.addEventListener("change", sync);
	document.addEventListener("swup:visit:start", restoreFooter);
	document.addEventListener("swup:content:replace", sync);
	document.addEventListener("swup:page:view", sync);
	document.addEventListener("astro:page-load", sync);
	window.addEventListener("hashchange", () => {
		if (!getReadingScrollContainer() || !location.hash) return;
		const target = document.getElementById(
			decodeURIComponent(location.hash.slice(1)),
		);
		if (target) scrollToReadingTarget(target);
	});
	sync();
}
