import { checkFeatureLimits, type FeatureLimits } from '../api/utils/subscriptions/featureLimits';

/** Shared account-draft transport. Drafts never carry executable runtime state.
 * How large a draft may be, how many files it holds and how long its name is
 * are tier settings (draftBytes, draftAttachments, draftNameChars), unlimited
 * on every tier. The one fixed bound is the platform's: a draft is one MongoDB
 * document, and MongoDB stores at most 16 MB per document. */
export const MONGO_DOCUMENT_BYTES = 16 * 1024 * 1024;
/** A published draft becomes a saved Thing, and MongoDB stores at most 100
 * levels per document; 64 leaves room for the records that wrap it. */
export const DRAFT_MAX_DEPTH = 64;
export class DraftLimitError extends Error {}
export const DRAFT_SURFACES = ['post', 'comment', 'thing', 'definition', 'schema'] as const;
export type DraftSurface = (typeof DRAFT_SURFACES)[number];
export type DraftContent = {
	name: string;
	surface: DraftSurface;
	context: string;
	snapshot: string;
	attachmentIds: string[];
};
export type AccountDraft = DraftContent & {
	id: string;
	mode: 'draft' | 'template';
	revision: number;
	updatedAt: string;
	createdAt: string;
};
export type DraftSummary = Omit<AccountDraft, 'snapshot' | 'attachmentIds'>;
export const validDraftId = (value: unknown): value is string => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value);
/** Check a draft's shape. With `limits` (the saving account's tier settings),
 * also apply its draft size settings; a refusal is a DraftLimitError. Restoring
 * a backup passes no limits: it returns the account's own saved drafts. */
export function validateDraftContent(value: unknown, limits?: FeatureLimits): DraftContent {
	const input = value as Partial<DraftContent> | null;
	if (
		!input ||
		typeof input !== 'object' ||
		!DRAFT_SURFACES.includes(input.surface as DraftSurface) ||
		typeof input.name !== 'string' ||
		typeof input.context !== 'string' ||
		typeof input.snapshot !== 'string' ||
		!Array.isArray(input.attachmentIds) ||
		input.attachmentIds.some((id) => !validDraftId(id)) ||
		new Set(input.attachmentIds).size !== input.attachmentIds.length
	) {
		throw new Error('Invalid draft');
	}
	const snapshot = input.snapshot;
	const attachmentIds = input.attachmentIds;
	const name = input.name;
	const refusal =
		limits &&
		checkFeatureLimits(limits, {
			draftBytes: () => new TextEncoder().encode(snapshot).length,
			draftAttachments: () => attachmentIds.length,
			draftNameChars: () => name.length
		});
	if (refusal) throw new DraftLimitError(refusal.error);
	let parsed: unknown;
	try {
		parsed = JSON.parse(input.snapshot);
	} catch {
		throw new Error('Draft snapshot must be valid JSON');
	}
	if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Draft snapshot must be an object');
	const pending: { value: unknown; depth: number }[] = [{ value: parsed, depth: 0 }];
	while (pending.length) {
		const { value: entry, depth } = pending.pop()!;
		if (depth > DRAFT_MAX_DEPTH) throw new Error('Draft is too deeply nested');
		if (entry && typeof entry === 'object')
			for (const [key, child] of Object.entries(entry)) {
				if (['__proto__', 'prototype', 'constructor'].includes(key)) throw new Error('Unsafe draft field');
				pending.push({ value: child, depth: depth + 1 });
			}
	}
	return {
		name: input.name,
		surface: input.surface as DraftSurface,
		context: input.context,
		snapshot: input.snapshot,
		attachmentIds: [...input.attachmentIds]
	};
}
export function draftConflict(current: number, expected: unknown, lastWrite: unknown, writeId: string): 'retry' | 'write' | 'conflict' {
	if (lastWrite === writeId) return 'retry';
	return Number.isSafeInteger(expected) && expected === current ? 'write' : 'conflict';
}
