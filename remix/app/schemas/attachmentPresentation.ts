// Gallery styling is post-scoped. These values are shared by the form,
// persistence validator and renderer so saved input never becomes arbitrary CSS.
export const ATTACHMENT_PRESENTATION_OPTIONS = {
	fit: ['cover', 'contain', 'fill', 'none', 'scale-down'],
	horizontal: ['left', 'center', 'right'],
	vertical: ['top', 'center', 'bottom'],
	width: ['100%', '75%', '50%', '25%'],
	height: ['auto', '100%', '75%', '50%', '25%'],
	frame: ['layout', 'natural', '1 / 1', '4 / 3', '16 / 9', '3 / 4', '9 / 16']
} as const;

export type AttachmentPresentation = {
	[K in keyof typeof ATTACHMENT_PRESENTATION_OPTIONS]?: (typeof ATTACHMENT_PRESENTATION_OPTIONS)[K][number];
};

export type GalleryPresentation = {
	mediaDefaults?: AttachmentPresentation;
	mediaStyles?: Record<string, AttachmentPresentation>;
};

export function parseAttachmentPresentation(value: unknown): AttachmentPresentation | null {
	if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
	const entries = Object.entries(value);
	for (const [key, choice] of entries) {
		const allowed = Object.prototype.hasOwnProperty.call(ATTACHMENT_PRESENTATION_OPTIONS, key)
			? ATTACHMENT_PRESENTATION_OPTIONS[key as keyof AttachmentPresentation]
			: null;
		if (!(allowed as readonly unknown[] | null)?.includes(choice)) return null;
	}
	return Object.fromEntries(entries);
}

export function attachmentFrame(style: AttachmentPresentation | undefined, layoutRatio?: string) {
	const frame = style?.frame ?? (style?.fit === 'contain' || style?.fit === 'scale-down' ? 'natural' : 'layout');
	return frame === 'layout' ? layoutRatio : frame === 'natural' ? undefined : frame;
}

export function attachmentPresentationProps(style: AttachmentPresentation | undefined, framed: boolean) {
	return {
		width: style?.width ?? '100%',
		height: style?.height ?? (framed ? '100%' : 'auto'),
		objectFit: style?.fit ?? 'cover',
		objectPosition: `${style?.horizontal ?? 'center'} ${style?.vertical ?? 'center'}`,
		marginInline: 'auto',
		...(framed ? { position: 'absolute' as const, inset: 0, margin: 'auto' } : {})
	};
}

export const POST_MEDIA_STYLE_REQUIREMENTS = {
	'api.things': '1.71.0',
	'api.things-update': '1.31.0',
	'api.things-comment': '1.15.0'
} as const;

export function hasPostMediaStyling(value: unknown): boolean {
	if (!value || typeof value !== 'object') return false;
	const { mediaDefaults, mediaStyles } = value as GalleryPresentation;
	return mediaDefaults != null || mediaStyles != null;
}
