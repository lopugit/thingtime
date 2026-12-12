import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Box } from '@chakra-ui/react';

import { normalizeSignInAlias } from '~/api/utils/auth/signInAliasNames';
import { useLopu } from '~/components/Lopu/useLopu';
import { useApi } from '~/hooks/useApi';
import { readLocalCache, writeLocalCache } from '~/hooks/localCache';
import { passkeyRelabelSupported, relabelSavedPasskeys, type PasskeyLabelSignal } from '~/hooks/passkeySignals';
import { parseSignInAliasesView, signInAliasesScope, type SignInAliasesView } from './signInAliasesScope';
import { SettingsDocumentHost } from './SettingsDocumentHost';
import { SIGN_IN_ALIAS_BLOCKS } from './signInAliasBlocks';
import { TransientBlockHost } from '../Builder/TransientBlockHost';
import { WebpageBlocksRenderer } from '../Builder/WebpageBlocksRenderer';

type ChangeBody =
	| { operation: 'create'; alias: string }
	| { operation: 'rename'; id: string; alias: string }
	| { operation: 'delete'; id: string }
	| { operation: 'passkey-name'; id: string | null };

const cacheKeyFor = (userId: string) =>
	`tt-sign-in-aliases:${typeof window === 'undefined' ? '' : window.location.origin}:${userId}`;

const errorMessage = (error: unknown, fallback: string) =>
	error instanceof Error && error.message ? error.message : fallback;

export function SignInAliasesSettings({ userId, username }: { userId: string; username: string }) {
	const api = useApi().v1.auth.signInAliases;
	const lopu = useLopu();
	const cacheKey = cacheKeyFor(userId);
	const [view, setView] = useState<SignInAliasesView | null>(() => parseSignInAliasesView(readLocalCache(cacheKey), username));
	const [loading, setLoading] = useState(true);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [draft, setDraft] = useState('');
	const [confirmingId, setConfirmingId] = useState<string | null>(null);
	const [renamingId, setRenamingId] = useState<string | null>(null);
	const [renameDraft, setRenameDraft] = useState('');
	const [relabelSupported] = useState(() => passkeyRelabelSupported());
	const [relabelStatus, setRelabelStatus] = useState('');
	const request = useRef<AbortController | null>(null);
	const changing = useRef(false);
	const refs = useRef({ api, lopu });
	refs.current = { api, lopu };

	const accept = useCallback((value: unknown) => {
		const next = parseSignInAliasesView(value, username);
		if (!next) throw new Error('Thingtime returned an unexpected reply.');
		setView(next);
		writeLocalCache(cacheKey, next);
		return next;
	}, [cacheKey, username]);

	const load = useCallback(async () => {
		if (changing.current) return;
		request.current?.abort();
		const controller = new AbortController();
		request.current = controller;
		setLoading(true);
		try {
			const result = await refs.current.api.list({ signal: controller.signal });
			if (controller.signal.aborted) return;
			accept(result);
			setError(null);
		} catch (cause) {
			// Keep the last-known aliases on screen; say why they may be stale.
			if (!controller.signal.aborted) setError(errorMessage(cause, 'Could not load your sign-in aliases.'));
		} finally {
			if (request.current === controller) {
				request.current = null;
				setLoading(false);
			}
		}
	}, [accept]);

	useEffect(() => {
		void load();
		return () => {
			request.current?.abort();
			request.current = null;
		};
	}, [load]);

	const relabel = useCallback(async (label: PasskeyLabelSignal, announce: boolean) => {
		try {
			const outcome = await relabelSavedPasskeys(label);
			if (outcome === 'sent') {
				setRelabelStatus(`Asked your password manager to show this account’s ${label.rpId} passkeys as ${label.name}. Some password managers update the name the next time they open.`);
			} else if (announce) {
				setRelabelStatus('This browser can’t rename saved passkeys. New passkeys use the new name.');
			}
		} catch {
			if (announce) setRelabelStatus('Your password manager didn’t accept the rename. New passkeys still use the new name.');
		}
	}, []);

	const change = useCallback(async (body: ChangeBody) => {
		if (changing.current) return null;
		// A change returns the fresh list, so it supersedes a background load.
		request.current?.abort();
		const controller = new AbortController();
		request.current = controller;
		changing.current = true;
		setBusy(true);
		setLoading(false);
		const previousName = view?.passkeys?.name;
		try {
			const result = await refs.current.api.change(body, { signal: controller.signal });
			if (controller.signal.aborted) return null;
			const next = accept(result);
			setError(null);
			// The name new passkeys use changed: offer the same name to the
			// passkeys already saved for this account in this environment.
			if (next.passkeys.name !== previousName) void relabel(next.passkeys, false);
			return next;
		} catch (cause) {
			if (!controller.signal.aborted) {
				refs.current.lopu({ title: 'Sign-in alias not changed', description: errorMessage(cause, 'Please try again.'), status: 'error', duration: 6000 });
			}
			return null;
		} finally {
			changing.current = false;
			if (request.current === controller) request.current = null;
			setBusy(false);
		}
	}, [accept, relabel, view?.passkeys?.name]);

	const scope = useMemo(() => ({
		aliases: signInAliasesScope({ username, view, draft, busy, loading, error, confirmingId, renamingId, renameDraft, relabelSupported, relabelStatus })
	}), [username, view, draft, busy, loading, error, confirmingId, renamingId, renameDraft, relabelSupported, relabelStatus]);

	return (
		<Box id="sign-in-aliases" width="100%" scrollMarginTop="calc(var(--tt-nav-clearance, 54px) + 16px)">
			<SettingsDocumentHost
				documentKey="sign-in-aliases"
				defaultDocument={SIGN_IN_ALIAS_BLOCKS}
				scopeKey={userId}
				title="Sign-in aliases layout"
				layoutEditingDisabled={busy}
				clearMobileLaunchers
			>
				{({ blocks, chrome, editing }) => (
					<TransientBlockHost scopeKey={userId} scope={scope} enabled={!editing} actions={{
						'aliases.draft': ({ value }) => { if (typeof value === 'string') setDraft(value); },
						'aliases.create': async () => {
							const alias = normalizeSignInAlias(draft);
							if (!alias) return;
							const next = await change({ operation: 'create', alias });
							if (!next) return;
							setDraft('');
							const created = next.aliases.find((entry) => entry.alias === alias);
							refs.current.lopu({
								title: 'Sign-in alias added ✨',
								description: `Sign in as ${created?.signInName || `${username.toLowerCase()}-${alias}`} with your normal password.`,
								status: 'success',
								duration: 5000
							});
						},
						'aliases.rename-ask': ({ inputs }) => {
							const target = view?.aliases.find((entry) => entry.id === inputs.id);
							if (!target) return;
							setConfirmingId(null);
							setRenameDraft(target.alias);
							setRenamingId(target.id);
							// Move focus into the field that just appeared, with the old name selected.
							requestAnimationFrame(() => {
								const field = document.getElementById(`sign-in-alias-rename-${target.id}`);
								if (field instanceof HTMLInputElement) { field.focus(); field.select(); }
							});
						},
						'aliases.rename-draft': ({ value }) => { if (typeof value === 'string') setRenameDraft(value); },
						'aliases.rename-cancel': () => { setRenamingId(null); setRenameDraft(''); },
						'aliases.rename': async ({ inputs }) => {
							if (typeof inputs.id !== 'string') return;
							const before = view?.aliases.find((entry) => entry.id === inputs.id);
							const alias = normalizeSignInAlias(renameDraft);
							if (!before || !alias || alias === before.alias) return;
							const next = await change({ operation: 'rename', id: inputs.id, alias });
							if (!next) return;
							setRenamingId(null);
							setRenameDraft('');
							const renamed = next.aliases.find((entry) => entry.id === inputs.id);
							refs.current.lopu({
								title: 'Sign-in alias renamed ✏️',
								description: `${before.signInName} is now ${renamed?.signInName || `${username.toLowerCase()}-${alias}`}. Update password manager entries saved under the old name.`,
								status: 'success',
								duration: 6000
							});
						},
						'aliases.delete-ask': ({ inputs }) => {
							if (typeof inputs.id !== 'string') return;
							setRenamingId(null);
							setConfirmingId(inputs.id);
						},
						'aliases.delete-cancel': () => setConfirmingId(null),
						'aliases.delete': async ({ inputs }) => {
							if (typeof inputs.id !== 'string') return;
							const removed = view?.aliases.find((entry) => entry.id === inputs.id);
							const next = await change({ operation: 'delete', id: inputs.id });
							if (!next) return;
							setConfirmingId(null);
							refs.current.lopu({ title: 'Sign-in alias deleted', description: removed ? `${removed.signInName} no longer signs in.` : undefined, status: 'success', duration: 4000 });
						},
						'aliases.passkey-name': async ({ inputs }) => {
							const id = typeof inputs.id === 'string' && inputs.id ? inputs.id : null;
							const next = await change({ operation: 'passkey-name', id });
							if (next) refs.current.lopu({ title: 'Passkey name updated 🔑', description: `New passkeys are saved as ${next.passkeys.name}.`, status: 'success', duration: 4000 });
						},
						'aliases.relabel': () => { if (view?.passkeys) return relabel(view.passkeys, true); },
						'aliases.reload': () => { if (!busy) return load(); }
					}}>
						<WebpageBlocksRenderer blocks={blocks} componentsByRef={{}} chrome={chrome} interactive={!editing} bare />
					</TransientBlockHost>
				)}
			</SettingsDocumentHost>
		</Box>
	);
}
