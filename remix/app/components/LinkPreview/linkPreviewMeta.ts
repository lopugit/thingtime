import type { LinkPreview } from '~/api/utils/linkPreview/linkPreviewCore';

// Light, dependency-free block-metadata helpers shared by read views and the
// Editor.js tool (no network client in the read-view bundle).

export type LinkPreviewMeta = Omit<LinkPreview, 'url'>;

/** Stored block metadata → only the known, primitive preview fields. */
export const sanitizeLinkPreviewMeta = (value: unknown): Partial<LinkPreviewMeta> => {
	const record = value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
	const out: Record<string, unknown> = {};
	for (const key of ['title', 'description', 'siteName', 'author', 'image', 'imageAlt', 'favicon', 'kind', 'mediaType', 'provider', 'canonicalUrl'] as const)
		if (typeof record[key] === 'string' && record[key]) out[key] = record[key];
	for (const key of ['imageWidth', 'imageHeight'] as const) if (typeof record[key] === 'number' && Number.isFinite(record[key])) out[key] = record[key];
	return out as Partial<LinkPreviewMeta>;
};
