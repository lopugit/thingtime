import { targetId } from './reveal';
import { topLayerHeld } from './topLayer';

// $ui operations that drive the page's own elements, like a React ref would:
//
//   { op: 'blur', target?: 'search' }                         drop keyboard focus
//   { op: 'media', target: 'clip', action: 'play' | 'pause' | 'toggle' | 'restart' | 'seek' | 'mute' | 'unmute' | 'toggleMute', time?: seconds }
//   { op: 'dialog', target: 'filters', action: 'open' | 'close' | 'toggle' }
//   { op: 'download', filename: 'vans.csv', text: '…', type: 'text/csv' }
//
// Each one reaches only an element of the page by id (or the text the page
// already rendered). None reads data, runs an Action or loads a URL.

type Lookup = (id: string) => Element | null;
const byId: Lookup = (id) => (typeof document === 'undefined' ? null : document.getElementById(id));

type MediaLike = {
	paused: boolean;
	muted: boolean;
	currentTime: number;
	play: () => Promise<void> | void;
	pause: () => void;
};
const isMedia = (element: unknown): element is MediaLike =>
	!!element && typeof (element as MediaLike).play === 'function' && typeof (element as MediaLike).pause === 'function' && 'paused' in (element as object);

const play = (media: MediaLike) => {
	try {
		// Browsers refuse unmuted playback without a gesture; that is not an error
		// the page can fix, so the refusal is quiet.
		const started = media.play();
		if (started && typeof (started as Promise<void>).catch === 'function') (started as Promise<void>).catch(() => {});
	} catch {}
};

export const MEDIA_ACTIONS = ['play', 'pause', 'toggle', 'restart', 'seek', 'mute', 'unmute', 'toggleMute'] as const;

/** Play, pause, seek or mute an <audio>/<video> on the page. */
export const controlMedia = (input: Record<string, unknown>, lookup: Lookup = byId): boolean => {
	const id = targetId(input.target ?? input.id);
	const media = id ? lookup(id) : null;
	if (!isMedia(media)) return false;
	switch (input.action) {
		case 'play':
			play(media);
			break;
		case 'pause':
			media.pause();
			break;
		case 'toggle':
			if (media.paused) play(media);
			else media.pause();
			break;
		case 'restart':
			media.currentTime = 0;
			play(media);
			break;
		case 'seek':
			if (typeof input.time === 'number' && Number.isFinite(input.time) && input.time >= 0) media.currentTime = input.time;
			break;
		case 'mute':
			media.muted = true;
			break;
		case 'unmute':
			media.muted = false;
			break;
		case 'toggleMute':
			media.muted = !media.muted;
			break;
		default:
			return true;
	}
	return true;
};

type DialogLike = { open: boolean; showModal: () => void; show?: () => void; closest?: (selector: string) => unknown; setAttribute?: (name: string, value: string) => void; removeAttribute?: (name: string) => void; close: () => void; dispatchEvent: (event: Event) => boolean; tagName?: string };
const isDialog = (element: unknown): element is DialogLike =>
	!!element && typeof (element as DialogLike).showModal === 'function' && typeof (element as DialogLike).close === 'function';

const BESIDE_BUILDER = 'data-tt-beside-builder';
let openedBeside = 0;
/** Open a dialog of a page. A modal one makes everything else inert, also the
 * Builder's bar, Inspector and Save, so Edit opens it over the page only. */
export const openDialog = (dialog: DialogLike): void => {
	if (topLayerHeld()) return;
	if (dialog.closest?.('[data-builder-mode="edit"]')) {
		// The number is the order of opening: Escape closes the last one.
		dialog.setAttribute?.(BESIDE_BUILDER, String(++openedBeside));
		dialog.show?.();
	} else {
		dialog.removeAttribute?.(BESIDE_BUILDER);
		dialog.showModal();
	}
};

const closeDialog = (dialog: DialogLike) => {
	// A cancellable `cancel` lets a tt-dialog run its own dismissal (closeQuery,
	// focus return, closeDisabled) exactly as Escape would.
	const cancel = typeof Event === 'function' ? new Event('cancel', { cancelable: true }) : null;
	if (cancel && !dialog.dispatchEvent(cancel)) return;
	if (dialog.open) dialog.close();
};

/** Escape for dialogs opened by Edit, which the browser gives only to modal ones. */
export const escapeDialogBesideBuilder = (page: ParentNode): boolean => {
	const [last] = [...page.querySelectorAll<HTMLDialogElement>(`dialog[open][${BESIDE_BUILDER}]`)]
		.sort((a, b) => Number(b.getAttribute(BESIDE_BUILDER)) - Number(a.getAttribute(BESIDE_BUILDER)));
	if (last) closeDialog(last);
	return !!last;
};

/** Open, close or toggle a <dialog> (or tt-dialog with an id) on the page. */
export const controlDialog = (input: Record<string, unknown>, lookup: Lookup = byId): boolean => {
	const id = targetId(input.target ?? input.id);
	const dialog = id ? lookup(id) : null;
	if (!isDialog(dialog)) return false;
	const action = input.action === 'close' ? 'close' : input.action === 'toggle' ? (dialog.open ? 'close' : 'open') : 'open';
	if (action === 'close') {
		if (dialog.open) closeDialog(dialog);
		return true;
	}
	if (!dialog.open)
		try {
			openDialog(dialog);
		} catch {}
	return true;
};

/** Drop keyboard focus from an element, or from whatever has it. */
export const blurTarget = (input: Record<string, unknown>, lookup: Lookup = byId): boolean => {
	const id = input.target === undefined && input.id === undefined ? null : targetId(input.target ?? input.id);
	if (input.target !== undefined && !id) return true;
	const element = id ? lookup(id) : typeof document === 'undefined' ? null : document.activeElement;
	if (id && !element) return false;
	if (element && typeof (element as HTMLElement).blur === 'function') (element as HTMLElement).blur();
	return true;
};

export const DOWNLOAD_TYPES = new Set(['text/plain', 'text/csv', 'text/tab-separated-values', 'text/markdown', 'text/calendar', 'application/json']);
const EXTENSIONS: Record<string, string> = {
	'text/plain': 'txt',
	'text/csv': 'csv',
	'text/tab-separated-values': 'tsv',
	'text/markdown': 'md',
	'text/calendar': 'ics',
	'application/json': 'json'
};

/** A safe file name: no folders, control characters or reserved punctuation. */
export const downloadName = (value: unknown, type: string): string => {
	const extension = EXTENSIONS[type] ?? 'txt';
	const base = typeof value === 'string' ? Array.from(value, (char) => (char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127 ? '-' : char)).join('').replace(/[/\\:*?"<>|]+/g, '-').replace(/-{2,}/g, '-').replace(/^[.\s-]+/, '').trim().slice(0, 180) : '';
	if (!base) return `download.${extension}`;
	return /\.[A-Za-z0-9]{1,8}$/.test(base) ? base : `${base}.${extension}`;
};

/** The file a download step makes, or null when the step is incomplete. */
export const downloadFile = (input: Record<string, unknown>): { name: string; type: string; text: string } | null => {
	if (typeof input.text !== 'string') return null;
	const type = typeof input.type === 'string' && DOWNLOAD_TYPES.has(input.type) ? input.type : 'text/plain';
	return { name: downloadName(input.filename, type), type, text: input.text };
};

/** Save text the page already shows as a file on the visitor's device. */
export const saveDownload = (input: Record<string, unknown>): boolean => {
	const file = downloadFile(input);
	if (!file || typeof document === 'undefined' || typeof URL?.createObjectURL !== 'function') return true;
	const url = URL.createObjectURL(new Blob([file.text], { type: `${file.type};charset=utf-8` }));
	const link = document.createElement('a');
	link.href = url;
	link.download = file.name;
	link.rel = 'noopener';
	link.style.display = 'none';
	document.body.appendChild(link);
	link.click();
	link.remove();
	setTimeout(() => URL.revokeObjectURL(url), 30_000);
	return true;
};
