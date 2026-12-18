import React from 'react';

/** An image with a `preload` option. A number loads that many neighbouring
 * images on each side in the same list; addresses load exactly those images.
 * Both start once this image is on screen, so the rest of a page stays lazy. */
export type ImagePreload = number | string[];

const imageIn = (element: Element | null): HTMLImageElement | null => (element instanceof HTMLImageElement ? element : element?.querySelector('img') ?? null);

export const neighbourImages = (image: HTMLElement, each: number): HTMLImageElement[] => {
	// Climb from the image to its row: the first ancestor with an image beside it.
	let row: Element = image;
	while (row.parentElement && ![row.previousElementSibling, row.nextElementSibling].some(imageIn)) row = row.parentElement;
	const found: HTMLImageElement[] = [];
	for (const side of ['nextElementSibling', 'previousElementSibling'] as const) {
		let next = row[side];
		for (let step = 0; step < each && next; step++, next = next[side]) {
			const neighbour = imageIn(next);
			if (neighbour) found.push(neighbour);
		}
	}
	return found;
};

export function PreloadingImage({ preload, ref, ...props }: { preload: ImagePreload; ref?: React.Ref<HTMLImageElement> } & Record<string, any>) {
	const image = React.useRef<HTMLImageElement | null>(null);
	const key = JSON.stringify(preload);
	React.useEffect(() => {
		const element = image.current;
		if (!element || typeof IntersectionObserver === 'undefined') return;
		const observer = new IntersectionObserver((entries) => {
			if (!entries.some((entry) => entry.isIntersecting)) return;
			observer.disconnect();
			const wanted = JSON.parse(key) as ImagePreload;
			if (typeof wanted === 'number') for (const neighbour of neighbourImages(element, wanted)) neighbour.loading = 'eager';
			else for (const src of wanted) { const next = new Image(); next.fetchPriority = 'low'; next.src = src; }
		});
		observer.observe(element);
		return () => observer.disconnect();
	}, [key, props.src]);
	return <img alt="" {...props} ref={(element) => { image.current = element; if (typeof ref === 'function') ref(element); else if (ref) ref.current = element; }} />;
}
