import { findUrlsInText, normalizePreviewUrl, previewUrlKey } from '../../utils/linkPreview/mediaProviders';

// Auto-add `linkPreview` blocks for links typed or pasted into text blocks.
//
// - A link counts once it is finished: followed by whitespace while typing, or
//   on Enter / Tab / paste / leaving the block.
// - The preview block is inserted right after the block that holds the link,
//   without moving the caret; the link text itself is left untouched.
// - Each link is previewed at most once per editing session. Links already in
//   the document when the editor opens are never re-previewed, so opening an
//   old post does not sprout cards, and deleting a preview is respected.
// - A bare pasted link is handled by the tool's own paste pattern; the
//   existing block's `data-link` stops this watcher adding a duplicate.

const TEXT_BLOCKS = new Set(['paragraph', 'header', 'list', 'quote', 'checklist']);
const TYPING_SETTLE_MS = 700;

/** Links in a block's text that are finished (see above). */
export const finishedLinks = (text: string, final: boolean): string[] =>
	findUrlsInText(text)
		.filter((match) => final || /\s/.test(text.charAt(match.end)))
		.map((match) => normalizePreviewUrl(match.url))
		.filter((url): url is string => Boolean(url));

export type LinkPreviewAutoDetectOptions = {
	/** Re-read on every trigger (Settings → Link previews → Auto-add). */
	enabled: () => boolean;
	toolName?: string;
};

export function watchEditorLinkPreviewAutoDetect(holder: HTMLElement, getEditor: () => any, options: LinkPreviewAutoDetectOptions): () => void {
	const toolName = options.toolName ?? 'linkPreview';
	const view = holder.ownerDocument.defaultView;
	const handled = new Set<string>();
	let disposed = false;
	let seeded = false;
	let typingTimer: ReturnType<typeof setTimeout> | undefined;

	const keysInDom = () => {
		const keys = new Set<string>();
		holder.querySelectorAll<HTMLElement>('[data-tt-link-preview="block"][data-link]').forEach((node) => {
			const key = previewUrlKey(node.dataset.link);
			if (key) keys.add(key);
		});
		return keys;
	};

	// Everything already in the document is "seen": never auto-previewed again.
	const seed = async () => {
		try {
			const editor = getEditor();
			const saved = await editor?.save?.();
			for (const block of saved?.blocks ?? []) {
				const data = block?.data ?? {};
				const sources = [data.link, data.source, data.embed].filter((value) => typeof value === 'string');
				const text = JSON.stringify(data);
				for (const match of findUrlsInText(text.replace(/\\"/g, ' '))) sources.push(match.url);
				for (const source of sources) {
					const key = previewUrlKey(source);
					if (key) handled.add(key);
				}
			}
		} catch {
			// The first trigger re-seeds from the DOM below.
		} finally {
			seeded = true;
		}
	};
	void seed();

	const blockOf = (node: EventTarget | Node | null | undefined): HTMLElement | null =>
		node instanceof (view?.Node ?? Node) ? ((node as Node).nodeType === 1 ? (node as Element) : (node as Node).parentElement)?.closest<HTMLElement>('.ce-block') ?? null : null;

	const check = (blockElement: HTMLElement | null, final: boolean) => {
		if (disposed || !seeded || !blockElement?.isConnected || !options.enabled()) return;
		const editor = getEditor();
		if (!editor?.blocks || editor.readOnly?.isEnabled) return;
		const id = blockElement.dataset.id;
		const block = id ? editor.blocks.getById?.(id) : null;
		if (!block || !TEXT_BLOCKS.has(block.name)) return;
		const content = blockElement.querySelector<HTMLElement>('.ce-block__content') ?? blockElement;
		const links = finishedLinks(content.textContent ?? '', final);
		if (final) content.querySelectorAll<HTMLAnchorElement>('a[href]').forEach((anchor) => {
			const url = normalizePreviewUrl(anchor.getAttribute('href'));
			if (url) links.push(url);
		});
		const present = keysInDom();
		let index = editor.blocks.getBlockIndex?.(id) ?? -1;
		if (index < 0) return;
		for (const link of links) {
			const key = previewUrlKey(link);
			if (!key || handled.has(key) || present.has(key)) continue;
			handled.add(key);
			present.add(key);
			index += 1;
			try {
				editor.blocks.insert(toolName, { link }, undefined, index, false);
			} catch {
				// A tool missing from this field's configuration simply skips.
				return;
			}
		}
	};

	const settleLater = (blockElement: HTMLElement | null) => {
		if (typingTimer) clearTimeout(typingTimer);
		typingTimer = setTimeout(() => check(blockElement, false), TYPING_SETTLE_MS);
	};

	const onInput = (event: Event) => settleLater(blockOf(event.target));
	const onKeyDown = (event: KeyboardEvent) => {
		if (event.isComposing || (event.key !== 'Enter' && event.key !== 'Tab')) return;
		const blockElement = blockOf(event.target);
		setTimeout(() => check(blockElement, true), 0);
	};
	const onPaste = (event: ClipboardEvent) => {
		const blockElement = blockOf(event.target);
		// Editor.js processes the paste asynchronously.
		setTimeout(() => check(blockElement, true), 60);
	};
	const onFocusOut = (event: FocusEvent) => {
		const from = blockOf(event.target);
		if (from && from !== blockOf(event.relatedTarget as Node | null)) check(from, true);
	};

	holder.addEventListener('input', onInput);
	holder.addEventListener('keydown', onKeyDown);
	holder.addEventListener('paste', onPaste);
	holder.addEventListener('focusout', onFocusOut);
	return () => {
		disposed = true;
		if (typingTimer) clearTimeout(typingTimer);
		holder.removeEventListener('input', onInput);
		holder.removeEventListener('keydown', onKeyDown);
		holder.removeEventListener('paste', onPaste);
		holder.removeEventListener('focusout', onFocusOut);
	};
}
