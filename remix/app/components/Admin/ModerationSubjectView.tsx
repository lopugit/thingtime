import React from 'react';
import { useNavigate } from 'react-router';

import type { ModerationSubject } from '~/api/utils/moderation/moderationSubject';
import { useLopu } from '~/components/Lopu/useLopu';
import { apiErrorMessage } from '~/hooks/apiFailure';
import { useApi } from '~/hooks/useApi';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { isPlainLinkClick } from '~/utils/linkNavigation';
import { rootIdentity } from '~/utils/rootIdentity';
import { TransientBlockHost, type TransientBlockActions } from '../Builder/TransientBlockHost';
import { WebpageBlocksRenderer } from '../Builder/WebpageBlocksRenderer';
import { SettingsDocumentHost } from '../Settings/SettingsDocumentHost';
import { moderationPreviewHref, moderationReviewScope } from './moderationSubjectCore';
import { MODERATION_SUBJECT_BLOCKS } from './moderationSubjectBlocks';

// /admin/moderation/<thingId> — one flagged Thing, where it is used and its
// related Things, with the same Clear / NSFW / Block review as the queue.
//
// Moderation evidence is never written to device storage. A session-only map
// repaints a review the admin already opened (back from a related Thing)
// while it reloads; it is keyed by the admin account and cleared on any
// account or server change.
const sessionReviews = new Map<string, ModerationSubject>();
let sessionGeneration = -1;

const reviewKey = (userId: string, id: string) => `${userId}\u0000${id}`;

export function ModerationSubjectView({ id, onReviewed }: { id: string; onReviewed?: () => void }) {
	const user = useCurrentUser();
	const identity = React.useSyncExternalStore(rootIdentity.subscribe, rootIdentity.read, rootIdentity.read);
	if (!user?.isAdmin || identity.pending) return null;
	if (identity.generation !== sessionGeneration) {
		sessionReviews.clear();
		sessionGeneration = identity.generation;
	}
	const scope = JSON.stringify([user.id, identity.generation]);
	return <ReviewSession key={`${scope}:${id}`} id={id} userId={user.id} scopeKey={scope} onReviewed={onReviewed} />;
}

function ReviewSession({ id, userId, scopeKey, onReviewed }: { id: string; userId: string; scopeKey: string; onReviewed?: () => void }) {
	const api = useApi();
	const apiRef = React.useRef(api);
	apiRef.current = api;
	const lopu = useLopu();
	const navigate = useNavigate();
	const cacheKey = reviewKey(userId, id);
	const [subject, setSubject] = React.useState<ModerationSubject | null>(() => sessionReviews.get(cacheKey) ?? null);
	const [busy, setBusy] = React.useState(true);
	const [notice, setNotice] = React.useState('');
	const active = React.useRef<AbortController | null>(null);

	const load = React.useCallback(async () => {
		active.current?.abort();
		const controller = new AbortController();
		active.current = controller;
		setBusy(true);
		try {
			const response: any = await apiRef.current.v1.admin.moderationSubject({ id }, { signal: controller.signal, expectedActor: userId });
			controller.signal.throwIfAborted();
			if (!response?.ok || !response.subject) throw new Error(response?.error || 'Could not load this moderation review.');
			sessionReviews.set(cacheKey, response.subject);
			setSubject(response.subject);
			setNotice('');
		} catch (error) {
			if (controller.signal.aborted) return;
			// Keep a review already on screen through a failed refresh; a missing
			// flag or lost access clears it.
			const status = (error as { status?: number })?.status;
			if (status === 401 || status === 403 || status === 404) {
				sessionReviews.delete(cacheKey);
				setSubject(null);
			}
			setNotice(apiErrorMessage(error, 'Could not load this moderation review.'));
		} finally {
			if (active.current === controller) {
				active.current = null;
				setBusy(false);
			}
		}
	}, [cacheKey, id, userId]);

	React.useEffect(() => {
		void load();
		return () => active.current?.abort();
	}, [load]);

	const review = async (verdict: 'clear' | 'nsfw' | 'block') => {
		if (!subject || busy) return;
		setBusy(true);
		try {
			const response: any = await apiRef.current.v1.admin.moderationReview({ attachmentId: id, verdict, targetKind: subject.flag.targetKind });
			if (!response?.ok) throw new Error(response?.error || 'Review failed');
			lopu({ title: `“${subject.thing?.label || subject.flag.attachmentName || id}” marked ${response.moderationStatus}`, status: 'success' });
			onReviewed?.();
		} catch (error) {
			lopu({ title: apiErrorMessage(error, 'Review failed'), status: 'error' });
		}
		await load();
	};

	const actions: TransientBlockActions = {
		clear: () => review('clear'),
		nsfw: () => review('nsfw'),
		block: () => review('block')
	};
	// Probe the evidence preview once per URL: an image the admin cannot load
	// (another account's private media) shows an explanation instead of a
	// broken image.
	const previewUrl = moderationPreviewHref(subject);
	const [failedPreview, setFailedPreview] = React.useState('');
	React.useEffect(() => {
		if (!previewUrl || typeof Image === 'undefined') return;
		const probe = new Image();
		probe.onload = () => setFailedPreview((current) => (current === previewUrl ? '' : current));
		probe.onerror = () => setFailedPreview(previewUrl);
		probe.src = previewUrl;
		return () => {
			probe.onload = null;
			probe.onerror = null;
		};
	}, [previewUrl]);
	const scope = moderationReviewScope(subject, { busy, notice, previewUnavailable: !!previewUrl && failedPreview === previewUrl });

	return (
		<SettingsDocumentHost documentKey="admin-moderation-review" title="Moderation review layout" scopeKey={scopeKey} defaultDocument={MODERATION_SUBJECT_BLOCKS}>
			{({ blocks, chrome, editing }) => (
				<div
					// Same-app links in the authored blocks stay in-app, so the queue
					// and earlier reviews remain mounted; new-tab gestures and
					// target=_blank links keep the browser's behavior.
					onClickCapture={(event) => {
						if (editing) return;
						const anchor = (event.target as Element).closest?.('a[href]') as HTMLAnchorElement | null;
						const href = anchor?.getAttribute('href') || '';
						if (!anchor || !href.startsWith('/') || href.startsWith('//') || href.startsWith('/api/') || anchor.target || !isPlainLinkClick(event)) return;
						event.preventDefault();
						event.stopPropagation();
						navigate(href);
					}}
				>
					<TransientBlockHost scopeKey={`${scopeKey}:${id}`} scope={scope} enabled={!editing} actions={actions}>
						<WebpageBlocksRenderer blocks={blocks} componentsByRef={{}} chrome={chrome} interactive={!editing} bare />
					</TransientBlockHost>
				</div>
			)}
		</SettingsDocumentHost>
	);
}
