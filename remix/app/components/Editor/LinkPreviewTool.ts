import { findUrlsInText, normalizePreviewUrl, parseMediaEmbed, previewUrlHost, type MediaEmbed } from '../../utils/linkPreview/mediaProviders';
import { sanitizeLinkPreviewMeta, type LinkPreviewMeta } from '../LinkPreview/linkPreviewMeta';
import type { LinkPreviewResult } from '../LinkPreview/linkPreviewClient';
import type { LinkPreviewPreferences } from '../LinkPreview/linkPreviewPreferences';

// Editor.js block tool: `linkPreview` — a rich preview card for any link, and a
// click-to-play player for known media links (YouTube, Vimeo, TikTok, …).
//
// Stored data: { link, meta? } where meta is the unfurled, display-only
// metadata (title, description, siteName, author, https image, favicon, kind).
// The player URL is never stored; read views rebuild it from `link` through
// the shared provider registry. Plain DOM with inline styles, because Builder
// editors can run inside a separate document without the app's stylesheets.

export type LinkPreviewBlockData = { link?: string; meta?: Partial<LinkPreviewMeta> };

export type LinkPreviewToolConfig = {
	ownerDocument?: Document;
	fetchPreview?: (url: string) => Promise<LinkPreviewResult>;
	preferences?: () => LinkPreviewPreferences;
};

type ToolArgs = {
	data?: LinkPreviewBlockData;
	config?: LinkPreviewToolConfig;
	api: any;
	readOnly?: boolean;
	block?: { id: string; dispatchChange?: () => void };
};

const SANDBOX = 'allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox';
const ALLOW = 'autoplay; encrypted-media; picture-in-picture; fullscreen; clipboard-write; web-share';
const ICON =
	'<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="m10 9.5 5 2.5-5 2.5z" fill="currentColor"/></svg>';
const REFRESH_ICON =
	'<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/></svg>';
const TEXT_ICON =
	'<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></svg>';

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const httpsImage = (value: unknown) => (typeof value === 'string' && /^https:\/\//i.test(value) ? value : undefined);

/** First http(s) link inside text/inline html (paragraph → preview conversion). */
export const firstLinkInText = (value: unknown): string | null => {
	const source = typeof value === 'string' ? value : '';
	const href = /href\s*=\s*"([^"]+)"/i.exec(source)?.[1];
	return normalizePreviewUrl(href?.replace(/&amp;/g, '&')) ?? normalizePreviewUrl(findUrlsInText(source.replace(/<[^>]*>/g, ' '))[0]?.url ?? '');
};

export class LinkPreviewTool {
	static get toolbox() {
		return { title: 'Link preview', icon: ICON };
	}

	static get isReadOnlySupported() {
		return true;
	}

	/** Pasting a bare link creates this block (Editor.js pattern paste). */
	static get pasteConfig() {
		return { patterns: { link: /^https?:\/\/[^\s<>"']+$/i } };
	}

	/** Plain-text fields: keep `&` in links instead of HTML-escaping them. */
	static get sanitize() {
		return { link: true, meta: true };
	}

	static get conversionConfig() {
		return {
			import: (text: string) => ({ link: firstLinkInText(text) ?? '' }),
			export: (data: LinkPreviewBlockData) => data.link ?? ''
		};
	}

	private data: LinkPreviewBlockData;
	private readonly config: LinkPreviewToolConfig;
	private readonly api: any;
	private readonly readOnly: boolean;
	private readonly block?: ToolArgs['block'];
	private readonly doc: Document;
	private wrapper: HTMLElement | null = null;
	private generation = 0;
	private status: 'idle' | 'loading' | 'ready' | 'error' = 'idle';
	private error = '';
	private playing = false;

	constructor({ data, config, api, readOnly, block }: ToolArgs) {
		this.config = config ?? {};
		this.api = api;
		this.readOnly = Boolean(readOnly);
		this.block = block;
		this.doc = this.config.ownerDocument ?? document;
		const link = normalizePreviewUrl(data?.link) ?? '';
		this.data = { link, ...(data?.meta ? { meta: sanitizeLinkPreviewMeta(data.meta) } : {}) };
	}

	render(): HTMLElement {
		this.wrapper = this.el('div', { class: 'tt-link-preview-block', 'data-tt-link-preview': 'block' });
		this.wrapper.style.cssText = 'margin:6px 0;min-width:0;max-width:100%;';
		if (this.data.link && !this.data.meta && !this.readOnly) void this.load();
		else this.paint();
		return this.wrapper;
	}

	save(): LinkPreviewBlockData {
		return { link: this.data.link ?? '', ...(this.data.meta && Object.keys(this.data.meta).length ? { meta: this.data.meta } : {}) };
	}

	validate(data: LinkPreviewBlockData): boolean {
		return Boolean(normalizePreviewUrl(data.link));
	}

	onPaste(event: CustomEvent) {
		const link = normalizePreviewUrl(event.detail?.data);
		if (!link) return;
		this.data = { link };
		void this.load();
	}

	renderSettings() {
		if (!this.data.link) return [];
		return [
			{ icon: REFRESH_ICON, title: 'Refresh preview', closeOnActivate: true, onActivate: () => void this.load(true) },
			{ icon: TEXT_ICON, title: 'Show as plain link', closeOnActivate: true, onActivate: () => this.convertToLink() }
		];
	}

	destroy() {
		this.generation += 1;
		this.wrapper = null;
	}

	// ————— state —————

	private async load(force = false) {
		const link = this.data.link;
		if (!link || !this.config.fetchPreview) return this.paint();
		const generation = ++this.generation;
		this.status = 'loading';
		this.playing = false;
		this.paint();
		const result = await this.config.fetchPreview(link);
		if (generation !== this.generation) return;
		if (result.ok) {
			const { url: _url, ...meta } = result.preview;
			this.data = { link, meta: sanitizeLinkPreviewMeta(meta) };
			this.status = 'ready';
		} else {
			// A failed refresh keeps the last good preview.
			this.status = force && this.data.meta ? 'ready' : 'error';
			this.error = 'error' in result ? result.error : 'Preview unavailable.';
		}
		this.paint();
		this.block?.dispatchChange?.();
	}

	private convertToLink() {
		const link = this.data.link;
		if (!link || !this.block) return;
		const index = this.api.blocks.getBlockIndex?.(this.block.id) ?? this.api.blocks.getCurrentBlockIndex();
		const safe = escapeHtml(link);
		this.api.blocks.insert('paragraph', { text: `<a href="${safe}">${safe}</a>` }, undefined, index, true, true);
	}

	private submit(value: string) {
		const link = normalizePreviewUrl(value) ?? firstLinkInText(value);
		if (!link) {
			this.status = 'error';
			this.error = 'Paste a web link that starts with http:// or https://';
			this.paint();
			return;
		}
		this.data = { link };
		void this.load();
	}

	// ————— DOM —————

	private el(tag: string, attributes: Record<string, string> = {}, text?: string): HTMLElement {
		const node = this.doc.createElement(tag);
		for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
		if (text !== undefined) node.textContent = text;
		return node;
	}

	private paint() {
		const wrapper = this.wrapper;
		if (!wrapper) return;
		wrapper.replaceChildren();
		// Lets link auto-detection see which links already have a preview.
		wrapper.dataset.link = this.data.link ?? '';
		if (!this.data.link) {
			if (!this.readOnly) wrapper.append(this.inputRow());
			return;
		}
		const media = parseMediaEmbed(this.data.link, { parentHost: this.doc.defaultView?.location.hostname }) ?? parseMediaEmbed(this.data.meta?.canonicalUrl);
		const players = this.config.preferences?.().inlinePlayers !== false;
		if (media && players && this.playing) wrapper.append(this.player(media));
		else if (media && players && media.kind === 'video') wrapper.append(this.videoFacade(media));
		else wrapper.append(this.card(media));
	}

	private shell(): HTMLElement {
		const shell = this.el('div');
		shell.style.cssText =
			'background:var(--tt-surface,#fafafb);border:1px solid var(--tt-border-light,#f0f0f2);border-radius:var(--tt-radius-md,12px);overflow:hidden;min-width:0;max-width:100%;';
		return shell;
	}

	private inputRow(): HTMLElement {
		const shell = this.shell();
		shell.style.padding = '10px 12px';
		const input = this.el('input', { type: 'url', placeholder: 'Paste a link to preview — YouTube, Vimeo, Instagram, any website…', 'aria-label': 'Link to preview' }) as HTMLInputElement;
		input.style.cssText = 'width:100%;border:0;outline:none;background:transparent;font:inherit;font-size:14px;color:var(--tt-ink,#16161a);';
		// Keep typing inside the field: Editor.js must not split or delete the block.
		input.addEventListener('keydown', (event) => {
			event.stopPropagation();
			if (event.key === 'Enter') {
				event.preventDefault();
				this.submit(input.value);
			}
		});
		input.addEventListener('paste', (event) => {
			event.stopPropagation();
			const text = event.clipboardData?.getData('text/plain');
			if (text && (normalizePreviewUrl(text) || firstLinkInText(text))) {
				event.preventDefault();
				this.submit(text);
			}
		});
		shell.append(input);
		if (this.status === 'error' && this.error) shell.append(this.note(this.error));
		this.doc.defaultView?.setTimeout(() => input.isConnected && input.focus({ preventScroll: true }), 0);
		return shell;
	}

	private note(text: string): HTMLElement {
		const note = this.el('div', { role: 'status' }, text);
		note.style.cssText = 'font-size:12px;color:var(--tt-muted,#9a9aa6);margin-top:4px;';
		return note;
	}

	private spinner(): HTMLElement {
		const reduce = this.doc.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
		const holder = this.el('span', { role: 'status', 'aria-label': 'Loading link preview' });
		holder.style.cssText = 'display:inline-flex;width:14px;height:14px;flex-shrink:0;color:var(--tt-muted,#9a9aa6);';
		holder.innerHTML = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M12 3a9 9 0 1 1-9 9" >${
			reduce ? '' : '<animateTransform attributeName="transform" type="rotate" from="0 12 12" to="360 12 12" dur="0.8s" repeatCount="indefinite"/>'
		}</path></svg>`;
		return holder;
	}

	private siteLine(media: MediaEmbed | null): HTMLElement {
		const meta = this.data.meta ?? {};
		const row = this.el('div');
		row.style.cssText = 'display:flex;align-items:center;gap:6px;min-width:0;';
		const favicon = httpsImage(meta.favicon);
		if (favicon) {
			const icon = this.el('img', { src: favicon, alt: '', referrerpolicy: 'no-referrer', loading: 'lazy' }) as HTMLImageElement;
			icon.style.cssText = 'width:14px;height:14px;border-radius:3px;flex-shrink:0;';
			icon.addEventListener('error', () => icon.remove());
			row.append(icon);
		}
		const label = this.el('span', {}, [meta.siteName || media?.providerName || previewUrlHost(this.data.link), meta.author].filter(Boolean).join(' · '));
		label.style.cssText = 'font-size:12px;color:var(--tt-muted,#9a9aa6);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0;';
		row.append(label);
		if (this.status === 'loading') row.append(this.spinner());
		return row;
	}

	private clamp(node: HTMLElement, lines: number) {
		node.style.cssText += `display:-webkit-box;-webkit-line-clamp:${lines};-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere;`;
		return node;
	}

	private footer(media: MediaEmbed | null): HTMLElement {
		const row = this.el('div');
		row.style.cssText = 'display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-top:8px;';
		if (this.status === 'error') {
			row.append(this.note(this.error || 'Preview unavailable.'));
			if (!this.readOnly && this.config.fetchPreview) {
				const retry = this.el('button', { type: 'button' }, 'Retry');
				retry.style.cssText = 'font:inherit;font-size:12px;font-weight:700;color:var(--tt-link,#2f8fd6);background:none;border:0;padding:0;cursor:pointer;';
				retry.addEventListener('click', () => void this.load(true));
				row.append(retry);
			}
		}
		if (media && media.kind !== 'video' && this.config.preferences?.().inlinePlayers !== false) {
			const show = this.el('button', { type: 'button' }, media.kind === 'audio' ? '▶ Play here' : 'Show post here');
			show.style.cssText = 'font:inherit;font-size:12px;font-weight:700;color:var(--tt-surface,#fff);background:var(--tt-ink,#16161a);border:0;border-radius:999px;padding:4px 12px;cursor:pointer;';
			show.addEventListener('click', () => {
				this.playing = true;
				this.paint();
			});
			row.append(show);
		}
		const open = this.el('a', { href: this.data.link!, target: '_blank', rel: 'noopener noreferrer nofollow ugc' }, `Open${media ? ` on ${media.providerName}` : ''} ↗`);
		open.style.cssText = 'font-size:12px;font-weight:700;color:var(--tt-link,#2f8fd6);text-decoration:none;';
		row.append(open);
		return row;
	}

	private card(media: MediaEmbed | null): HTMLElement {
		const meta = this.data.meta ?? {};
		const shell = this.shell();
		const row = this.el('div');
		row.style.cssText = 'display:flex;align-items:stretch;min-width:0;';
		const text = this.el('div');
		text.style.cssText = 'flex:1;min-width:0;padding:12px 14px;';
		text.append(this.siteLine(media));
		const title = this.clamp(this.el('div', {}, meta.title || (this.status === 'loading' ? previewUrlHost(this.data.link) : this.data.link!)), 2);
		title.style.cssText += 'font-size:14px;font-weight:750;line-height:1.35;color:var(--tt-ink,#16161a);margin-top:4px;';
		text.append(title);
		if (meta.description) {
			const description = this.clamp(this.el('div', {}, meta.description), 3);
			description.style.cssText += 'font-size:12px;line-height:1.45;color:var(--tt-text,#5a5a66);margin-top:4px;';
			text.append(description);
		}
		text.append(this.footer(media));
		row.append(text);
		const image = httpsImage(meta.image) ?? media?.thumbnail;
		if (image) {
			const img = this.el('img', { src: image, alt: meta.imageAlt || '', referrerpolicy: 'no-referrer', loading: 'lazy' }) as HTMLImageElement;
			img.style.cssText = 'width:120px;flex-shrink:0;object-fit:cover;';
			img.addEventListener('error', () => img.remove());
			row.append(img);
		}
		shell.append(row);
		return shell;
	}

	private videoFacade(media: MediaEmbed): HTMLElement {
		const meta = this.data.meta ?? {};
		const vertical = media.aspectRatio < 1;
		const outer = this.el('div');
		outer.style.cssText = `width:100%;max-width:${vertical ? '300px' : '100%'};`;
		const button = this.el('button', { type: 'button', 'aria-label': `Play ${meta.title || 'video'} from ${media.providerName}` });
		button.style.cssText = `position:relative;display:block;width:100%;padding:0;border:0;border-radius:var(--tt-radius-md,12px);overflow:hidden;background:#101014;cursor:pointer;aspect-ratio:${vertical ? media.aspectRatio : 16 / 9};`;
		const thumbnail = httpsImage(meta.image) ?? media.thumbnail;
		if (thumbnail) {
			const img = this.el('img', { src: thumbnail, alt: '', referrerpolicy: 'no-referrer', loading: 'lazy' }) as HTMLImageElement;
			img.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:cover;';
			img.addEventListener('error', () => img.remove());
			button.append(img);
		}
		const shade = this.el('span');
		shade.style.cssText = 'position:absolute;inset:0;background:linear-gradient(180deg,rgba(0,0,0,0) 45%,rgba(0,0,0,.72) 100%);';
		const play = this.el('span');
		play.style.cssText =
			'position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);width:56px;height:56px;border-radius:999px;background:rgba(0,0,0,.62);color:#fff;display:flex;align-items:center;justify-content:center;';
		play.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" style="margin-left:2px"><path d="M8 5.5v13a1 1 0 0 0 1.52.85l10.4-6.5a1 1 0 0 0 0-1.7L9.52 4.65A1 1 0 0 0 8 5.5Z"/></svg>';
		const caption = this.el('span');
		caption.style.cssText = 'position:absolute;left:12px;right:12px;bottom:10px;color:#fff;text-align:left;';
		const site = this.el('span', {}, [meta.siteName || media.providerName, meta.author].filter(Boolean).join(' · '));
		site.style.cssText = 'display:block;font-size:12px;font-weight:700;opacity:.85;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
		const title = this.clamp(this.el('span', {}, meta.title || (this.status === 'loading' ? 'Loading preview…' : `${media.providerName} video`)), 2);
		title.style.cssText += 'font-size:14px;font-weight:750;line-height:1.3;';
		caption.append(site, title);
		button.append(shade, play, caption);
		button.addEventListener('click', () => {
			this.playing = true;
			this.paint();
		});
		outer.append(button);
		if (this.status === 'loading' || this.status === 'error') {
			const status = this.el('div');
			status.style.cssText = 'display:flex;align-items:center;gap:8px;margin-top:6px;';
			if (this.status === 'loading') status.append(this.spinner());
			else status.append(this.footer(media));
			outer.append(status);
		}
		return outer;
	}

	private player(media: MediaEmbed): HTMLElement {
		const meta = this.data.meta ?? {};
		const outer = this.el('div');
		const vertical = !media.height && media.aspectRatio < 1;
		outer.style.cssText = `width:100%;max-width:${vertical ? '300px' : '100%'};`;
		const frameBox = this.el('div');
		frameBox.style.cssText = `position:relative;width:100%;border-radius:var(--tt-radius-md,12px);overflow:hidden;background:${media.kind === 'video' ? '#000' : 'transparent'};${
			media.height ? `height:${media.height}px;` : `aspect-ratio:${media.aspectRatio};`
		}`;
		const frame = this.el('iframe', {
			src: media.embedUrl,
			title: meta.title || `${media.providerName} player`,
			allow: ALLOW,
			allowfullscreen: '',
			sandbox: SANDBOX,
			referrerpolicy: 'strict-origin-when-cross-origin'
		});
		frame.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;border:0;';
		frameBox.append(frame);
		outer.append(frameBox);
		const open = this.el('a', { href: this.data.link!, target: '_blank', rel: 'noopener noreferrer nofollow ugc' }, `Open on ${media.providerName} ↗`);
		open.style.cssText = 'display:inline-block;margin-top:6px;font-size:12px;font-weight:700;color:var(--tt-link,#2f8fd6);text-decoration:none;';
		outer.append(open);
		return outer;
	}
}
