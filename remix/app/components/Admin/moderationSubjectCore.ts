import type {
	ModerationChildKind,
	ModerationRelatedGroup,
	ModerationSubject,
	ModerationThingSummary,
	ModerationUsage
} from '~/api/utils/moderation/moderationSubject';
import { THING_AUDIENCE_META, thingPath } from '~/components/Sharing/audienceCore';
import { adminModerationReviewPath } from './adminRoutesCore';

// Display scope for the moderation review page (/admin/moderation/<id>). The
// page is authored blocks; every value they bind is a plain string/boolean
// computed here, so links and labels have one source and stay testable.

export type ModerationRowView = {
	id: string;
	relationLabel: string;
	label: string;
	meta: string;
	href: string;
	thingHref: string;
	reviewHref: string;
	// Only flagged relatives have their own review page.
	hasReview: boolean;
	// The universal /thing page differs from the canonical page.
	hasPage: boolean;
};

export type ModerationGroupView = { id: string; heading: string; more: string; items: ModerationRowView[] };

export type ModerationReviewScope = {
	review: { busy: boolean; notice: string; hasFlag: boolean; hasThing: boolean; missing: boolean; actionsDisabled: boolean };
	subject: {
		eyebrow: string;
		title: string;
		meta: string;
		verdict: string;
		text: string;
		hasText: boolean;
		description: string;
		hasDescription: boolean;
		previewUrl: string;
		hasImage: boolean;
		// Why no content is shown: the Thing is not public or shared by link
		// (moderators only see those), or its preview failed to load.
		previewNote: string;
		hasPreviewNote: boolean;
		rawHref: string;
		hasRaw: boolean;
		pageHref: string;
		pageLabel: string;
		hasPage: boolean;
		thingHref: string;
	};
	usedIn: { count: string; summary: string; empty: string; items: ModerationRowView[] };
	related: { count: string; summary: string; empty: string; groups: ModerationGroupView[] };
};

const KIND_LABELS: Record<string, string> = {
	attachment: 'Media',
	post: 'Post',
	comment: 'Comment',
	share: 'Share',
	folder: 'Folder',
	file: 'File',
	webpage: 'Webpage',
	component: 'Component'
};

const capitalize = (value: string) => (value ? value[0].toUpperCase() + value.slice(1) : value);

export const moderationKindLabel = (kinds: readonly string[]): string => {
	for (const kind of kinds) if (KIND_LABELS[kind]) return KIND_LABELS[kind];
	return kinds[0] ? capitalize(kinds[0]) : 'Thing';
};

export const universalThingHref = (id: string): string => `/thing/${encodeURIComponent(id)}`;

// The page each kind already has (/media, /post, /things?folder=…) — the same
// resolver every other Thing link uses.
export const canonicalThingHref = (summary: Pick<ModerationThingSummary, 'id' | 'kinds'>): string => thingPath({ id: summary.id, thingtime: summary.kinds, crystal: {} });

const readableDate = (value: string | null): string => {
	if (!value) return '';
	const date = new Date(value);
	return Number.isFinite(date.getTime()) ? date.toLocaleDateString() : '';
};

const ownerLabel = (summary: Pick<ModerationThingSummary, 'ownerId' | 'ownerUsername'>): string =>
	summary.ownerUsername ? `@${summary.ownerUsername}` : summary.ownerId ? `owner ${summary.ownerId.slice(0, 8)}…` : 'no owner';

const statusLabel = (status: string | null): string => (status ? `moderation ${status}` : 'not moderated');

// Attached Things (media, comments) follow their target's audience.
export const moderationAudienceLabel = (summary: Pick<ModerationThingSummary, 'audience' | 'audienceInherited'>): string => {
	if (!summary.audience) return 'audience follows the Thing it’s attached to';
	const label = THING_AUDIENCE_META[summary.audience]?.label ?? summary.audience;
	return summary.audienceInherited ? `${label} (from the Thing it’s attached to)` : label;
};

export const moderationSummaryMeta = (summary: ModerationThingSummary): string =>
	[
		moderationKindLabel(summary.kinds),
		ownerLabel(summary),
		moderationAudienceLabel(summary),
		statusLabel(summary.moderationStatus),
		summary.flagged ? 'flagged' : '',
		summary.contentHidden ? 'content hidden' : '',
		readableDate(summary.createdAt)
	]
		.filter(Boolean)
		.join(' · ');

const levels = (depth: number) => (depth <= 1 ? '' : ` · ${depth - 1} level${depth === 2 ? '' : 's'} up`);

export const usageRelationLabel = (usage: Pick<ModerationUsage, 'relation' | 'depth'>): string => {
	switch (usage.relation) {
		case 'target':
			return `${usage.depth <= 1 ? 'Used in' : 'Inside'}${levels(usage.depth)}`;
		case 'folder':
			return `In folder${levels(usage.depth)}`;
		case 'parent':
			return `Parent${levels(usage.depth)}`;
		case 'file':
			return 'File in the owner’s library';
	}
};

const rowView = (summary: ModerationThingSummary, relationLabel: string): ModerationRowView => {
	const href = canonicalThingHref(summary);
	const thingHref = universalThingHref(summary.id);
	return {
		id: summary.id,
		relationLabel,
		label: summary.label,
		meta: moderationSummaryMeta(summary),
		href,
		thingHref,
		reviewHref: summary.flagged ? adminModerationReviewPath(summary.id) : '',
		hasReview: summary.flagged,
		// When the kind has no page of its own the label already opens /thing.
		hasPage: href !== thingHref
	};
};

const GROUP_NOUNS: Record<ModerationChildKind, [string, string]> = {
	attachment: ['Media', 'Other media'],
	comment: ['Comments', 'Comments'],
	share: ['Shares', 'Shares']
};

export const relatedGroupHeading = (group: Pick<ModerationRelatedGroup, 'kind' | 'contextId' | 'total'>, subjectId: string): string => {
	const own = group.contextId === subjectId;
	const [ownNoun, contextNoun] = GROUP_NOUNS[group.kind];
	return `${own ? ownNoun : contextNoun} ${own ? 'on this Thing' : 'on the Thing it’s used in'} · ${group.total}`;
};

export const moderationMediaHref = (thingId: string): string => `/api/v1/attachments/content?id=${encodeURIComponent(thingId)}`;

// The evidence image the review page shows, when the flagged Thing is one
// whose content moderators may see.
export const moderationPreviewHref = (subject: ModerationSubject | null): string =>
	subject?.thing?.attachment?.mediaKind === 'image' && !subject.thing.contentHidden ? moderationMediaHref(subject.thing.id) : '';

export const MODERATION_PREVIEW_UNAVAILABLE = 'The preview didn’t load, so judge it from the flag details above.';

// Moderators only see public and link-shared content (owner decision,
// 13 December 2026); everything else stays private, admins included.
export const moderationHiddenNote = (summary: Pick<ModerationThingSummary, 'audience' | 'audienceInherited'>): string => {
	const audience = summary.audience ? (THING_AUDIENCE_META[summary.audience]?.label ?? summary.audience) : '';
	const why = audience ? `Its audience is ${audience}${summary.audienceInherited ? ' (from the Thing it’s attached to)' : ''}` : 'Its audience can’t be confirmed';
	return `Moderators only see public and link-shared content. ${why}, so its content stays private: judge it from the flag details above.`;
};

const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? '' : 's'}`;

export const moderationReviewScope = (
	subject: ModerationSubject | null,
	state: { busy: boolean; notice: string; previewUnavailable?: boolean }
): ModerationReviewScope => {
	const thing = subject?.thing ?? null;
	const flag = subject?.flag ?? null;
	const attachment = thing?.attachment ?? null;
	const hidden = !!thing?.contentHidden;
	const rawHref = thing && attachment && !hidden ? moderationMediaHref(thing.id) : '';
	const previewFailed = !hidden && attachment?.mediaKind === 'image' && !!state.previewUnavailable;
	const previewNote = hidden && thing ? moderationHiddenNote(thing) : previewFailed ? MODERATION_PREVIEW_UNAVAILABLE : '';
	const pageHref = thing ? canonicalThingHref(thing) : '';
	const thingHref = thing ? universalThingHref(thing.id) : '';
	const usedIn = subject?.usedIn ?? [];
	const groups = subject?.related ?? [];
	const relatedTotal = groups.reduce((total, group) => total + group.total, 0);
	const verdict = flag
		? [
				`Flag: ${flag.status.toUpperCase()}`,
				flag.categories.join(', '),
				flag.reason || '',
				flag.provider ? `by ${flag.provider}` : '',
				flag.reviewedAt ? `reviewed ${readableDate(flag.reviewedAt)}` : 'not reviewed yet'
		  ]
				.filter(Boolean)
				.join(' · ')
		: '';
	return {
		review: {
			busy: state.busy,
			notice: state.notice,
			hasFlag: !!flag,
			hasThing: !!thing,
			missing: !!subject && !thing,
			actionsDisabled: state.busy || !flag
		},
		subject: {
			eyebrow: thing
				? [moderationKindLabel(thing.kinds), attachment?.contentType || '', attachment?.purpose ? `for ${attachment.purpose}` : '', attachment?.profileSlot ? `profile ${attachment.profileSlot}` : '']
						.filter(Boolean)
						.join(' · ')
				: flag
					? `${flag.targetKind === 'text' ? 'Text' : 'Media'} · no longer exists`
					: '',
			title: thing ? (hidden ? thing.label : thing.attachment?.title || thing.attachment?.name || thing.label) : flag?.excerpt || flag?.attachmentName || flag?.attachmentId || '',
			meta: thing ? moderationSummaryMeta(thing) : '',
			verdict,
			text: thing?.text ?? '',
			hasText: !!thing?.text,
			description: attachment?.description ?? '',
			hasDescription: !!attachment?.description,
			previewUrl: moderationPreviewHref(subject),
			hasImage: !hidden && attachment?.mediaKind === 'image' && !state.previewUnavailable,
			previewNote,
			hasPreviewNote: !!previewNote,
			rawHref: state.previewUnavailable ? '' : rawHref,
			hasRaw: !!rawHref && !state.previewUnavailable,
			pageHref,
			pageLabel: thing ? `Open ${moderationKindLabel(thing.kinds).toLowerCase()} page` : '',
			hasPage: !!pageHref && pageHref !== thingHref,
			thingHref
		},
		usedIn: {
			count: String(usedIn.length),
			summary: subject && !subject.usedInComplete ? 'Showing the nearest references; the scan stopped before it reached every one.' : '',
			empty: !subject ? '' : thing ? 'It isn’t attached to, filed in or wrapped by another Thing.' : 'Unknown: the Thing no longer exists.',
			items: usedIn.map((usage) => rowView(usage, usageRelationLabel(usage)))
		},
		related: {
			count: String(relatedTotal),
			summary: relatedTotal ? plural(relatedTotal, 'related Thing') + ' across attachments, comments and shares.' : '',
			empty: !subject ? '' : thing ? 'No attachments, comments or shares.' : 'Unknown: the Thing no longer exists.',
			groups: groups.map((group) => ({
				id: `${group.contextId}:${group.kind}`,
				heading: relatedGroupHeading(group, thing?.id ?? ''),
				more: group.total > group.items.length ? `Showing ${group.items.length} of ${group.total}. Open the Thing page for the rest.` : '',
				items: group.items.map((item) => rowView(item, moderationKindLabel(item.kinds)))
			}))
		}
	};
};
