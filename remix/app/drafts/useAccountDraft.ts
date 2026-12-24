import React from 'react';
import { clearLocalCache, readLocalCache, setItemMakingRoom } from '~/hooks/localCache';
import { draftRequest, listAccountDrafts } from './draftClient';
import { createDraftSession, type LocalDraft, type DraftSaveState } from './draftSession';
import type { AccountDraft, DraftContent, DraftSurface } from './draftCore';

export function useAccountDraft({
	actor,
	context,
	surface,
	onRestore,
	resumeRemote = true
}: {
	actor?: string | null;
	context: string;
	surface: DraftSurface;
	onRestore: (draft: AccountDraft) => void;
	resumeRemote?: boolean;
}) {
	const key = `tt-account-draft:${typeof location === 'undefined' ? '' : location.origin}:${actor || 'guest'}:${context}`;
	const [resumeComplete, setResumeComplete] = React.useState(false);
	const [status, setStatus] = React.useState<DraftSaveState>('idle');
	const [error, setError] = React.useState('');
	const [deviceError, setDeviceError] = React.useState('');
	const scope = React.useMemo(() => ({ key, active: true, touched: false, restoring: false, baseline: null as string | null }), [key]);
	const restore = React.useRef(onRestore);
	restore.current = onRestore;
	const session = React.useMemo(
		() =>
			createDraftSession({
				seed: actor ? readLocalCache<LocalDraft>(key) : null,
				uuid: () => crypto.randomUUID(),
				save: async (input) => (await draftRequest(actor!, { operation: 'save', ...input })).draft,
				copy: async (input) => (await draftRequest(actor!, { operation: 'recover', ...input })).draft,
				recovered: (value) => {
					if (scope.active) {
						scope.baseline = value.content.snapshot;
						restore.current({ ...value.content, id: value.id, revision: value.revision, mode: 'draft', createdAt: '', updatedAt: '' });
					}
				},
				persist: (value) => {
					if (!actor) return;
					if (!value) {
						clearLocalCache(key);
						// Retirement/clear leaves no draft to recover, so a stale device
						// warning would only offer a retry that can never do anything.
						// A still-failing retirement re-reports once its cleanup settles.
						if (scope.active) setDeviceError('');
						return;
					}
					try {
						setItemMakingRoom(window.localStorage, key, JSON.stringify(value));
						if (scope.active) setDeviceError('');
					} catch {
						if (scope.active) setDeviceError('Device recovery storage is unavailable; keep this page open until posting or account saving finishes.');
					}
				},
				changed: (next, message) => {
					if (scope.active) {
						setStatus(next);
						setError(message || '');
					}
				}
			}),
		[actor, key, scope]
	);
	const accept = React.useCallback(
		async (draft: AccountDraft) => {
			await session.load(draft);
			if (!scope.active) return;
			const saved = session.current();
			const selected = saved ? { ...draft, ...saved.content, id: saved.id, revision: saved.revision } : draft;
			scope.baseline = selected.snapshot;
			scope.touched = true;
			restore.current(selected);
		},
		[session, scope]
	);
	React.useEffect(() => {
		scope.active = true;
		setResumeComplete(false);
		let cancelled = false;
		const retryRetired = async () => {
			const prefix = `${key}:retired:`;
			for (const savedKey of Object.keys(localStorage).filter((entry) => entry.startsWith(prefix))) {
				const retired = readLocalCache<{ id: string; revision: number; completed?: boolean; conflicted?: boolean }>(savedKey);
				// A conflicted completion is already settled: the marker only has to keep
				// suppressing resume, so stop re-sending a delete that can never apply.
				if (!retired || !actor || retired.conflicted) continue;
				try {
					await draftRequest(actor, { operation: 'delete', id: retired.id, revision: retired.revision });
					localStorage.removeItem(savedKey);
				} catch (failure) {
					const status = (failure as any)?.status;
					if ([404, 410].includes(status)) localStorage.removeItem(savedKey);
					// 409 means a newer remote revision exists. Never delete that newer
					// work; for a completed post, retain the marker so the published draft
					// still cannot auto-resume, but retire the doomed retry.
					else if (status === 409) {
						if (!retired.completed) localStorage.removeItem(savedKey);
						else
							try {
								setItemMakingRoom(localStorage, savedKey, JSON.stringify({ ...retired, conflicted: true }));
							} catch {
								/* Resume suppression already relies on the marker that is present. */
							}
					}
				}
			}
		};
		void retryRetired();
		const local = session.current();
		if (local) {
			scope.restoring = true;
			queueMicrotask(() => {
				scope.restoring = false;
			});
			scope.baseline = local.content.snapshot;
			scope.touched = true;
			restore.current({ ...local.content, id: local.id, revision: local.revision, mode: 'draft', createdAt: '', updatedAt: '' });
			if (local.dirty !== false || local.pending || local.pendingCopy) void session.retry().catch(() => {});
			else setStatus('saved');
			setResumeComplete(true);
		} else if (actor && resumeRemote && localStorage.getItem(`tt-draft-resume:${location.origin}:${actor}`) !== 'false') {
			void listAccountDrafts(actor, { context, surface })
				.then(async (result) => {
					const found = result.drafts.find((entry) => entry.mode === 'draft' && !localStorage.getItem(`${key}:retired:${entry.id}`));
					if (!found || cancelled || scope.touched) return;
					const response = await draftRequest(actor, undefined, { id: found.id });
					if (!cancelled && !scope.touched) await accept(response.draft);
				})
				.catch((failure) => {
					if (!cancelled) setError(failure.message || 'Could not check account drafts');
				}).finally(() => { if (!cancelled) setResumeComplete(true); });
		} else setResumeComplete(true);
		const flush = () => {
			void session.flush().catch(() => {});
		};
		const retry = () => {
			void retryRetired();
			void session.retry().catch(() => {});
		};
		window.addEventListener('pagehide', flush);
		window.addEventListener('online', retry);
		document.addEventListener('visibilitychange', flush);
		return () => {
			cancelled = true;
			scope.active = false;
			window.removeEventListener('pagehide', flush);
			window.removeEventListener('online', retry);
			document.removeEventListener('visibilitychange', flush);
			// Do not cancel the last keystroke's network save on navigation.
			queueMicrotask(() => {
				if (!scope.active) session.dispose();
			});
		};
	}, [actor, context, key, surface, session, accept, scope, resumeRemote]);
	const capture = React.useCallback(
		(content: DraftContent, hasContent = true, force = false) => {
			if (!actor || scope.restoring) return;
			if (scope.baseline === null && !force) {
				scope.baseline = content.snapshot;
				return;
			}
			if (scope.baseline === content.snapshot) return;
			scope.baseline = content.snapshot;
			scope.touched = true;
			if (hasContent || session.current()) session.capture(content);
		},
		[actor, session, scope]
	);
	const clear = React.useCallback(async () => {
		await session.clear(async (id, revision) => {
			// Retire locally before the request: a lost cleanup response must never
			// reopen an already-published post as unfinished work.
			const retiredKey = `${key}:retired:${id}`;
			clearLocalCache(key);
			try {
				setItemMakingRoom(localStorage, retiredKey, JSON.stringify({ id, revision }));
			} catch {
				/* Account cleanup still proceeds when device storage is unavailable. */
			}
			try {
				await draftRequest(actor!, { operation: 'delete', id, revision });
				localStorage.removeItem(retiredKey);
			} catch (failure) {
				if ([404, 409, 410].includes((failure as any)?.status)) localStorage.removeItem(retiredKey);
			}
		});
		scope.baseline = null;
	}, [actor, key, session, scope]);
	const retire = React.useCallback(async () => {
		scope.baseline = null;
		return session.retire(async (id, revision) => {
			await draftRequest(actor!, { operation: 'delete', id, revision });
			localStorage.removeItem(`${key}:retired:${id}`);
		}, draft => {
			try {
				setItemMakingRoom(localStorage, `${key}:retired:${draft.id}`, JSON.stringify({ id: draft.id, revision: draft.revision, completed: true }));
			} catch {
				if (scope.active) setDeviceError('Posted successfully, but device storage could not record draft cleanup.');
			}
		});
	}, [actor, key, session, scope]);
	return {
		resumeComplete,
		retire,
		forget: async (id: string) => {
			if (session.current()?.id === id) {
				await session.clear(async () => {});
				scope.baseline = null;
			}
		},
		status,
		error: deviceError || error,
		capture,
		load: accept,
		clear,
		flush: session.flush,
		retry: status === 'conflict' ? session.saveCopy : session.retry,
		current: session.current
	};
}
