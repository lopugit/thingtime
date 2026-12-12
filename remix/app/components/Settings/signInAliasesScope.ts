import { normalizeSignInAlias, type PublicSignInAlias } from '~/api/utils/auth/signInAliasNames';
import type { PasskeyLabelSignal } from '~/hooks/passkeySignals';

// Pure display state for Settings → Security → Sign-in aliases. The block
// document binds to these fields; nothing here writes or reads storage.

export type SignInAliasesView = {
	username: string;
	environment: string;
	aliases: PublicSignInAlias[];
	passkeys: PasskeyLabelSignal;
};

/** Accepts only a complete view for this exact account; anything else is a
 * cache miss or an invalid server reply. */
export const parseSignInAliasesView = (value: unknown, username: string): SignInAliasesView | null => {
	const view = value as Partial<SignInAliasesView> | null;
	if (!view || typeof view !== 'object' || view.username !== username || typeof view.environment !== 'string') return null;
	if (!Array.isArray(view.aliases) || !view.passkeys || typeof view.passkeys !== 'object') return null;
	const aliases = view.aliases.filter((alias): alias is PublicSignInAlias =>
		!!alias && typeof alias.id === 'string' && typeof alias.signInName === 'string' && typeof alias.alias === 'string');
	return { username, environment: view.environment, aliases, passkeys: view.passkeys as PasskeyLabelSignal };
};

const dateLabel = (iso: string | null) => {
	if (!iso) return null;
	const date = new Date(iso);
	return Number.isNaN(date.getTime()) ? null : date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
};

const ALIAS_RULE = 'Use letters, numbers, dots, underscores or hyphens, starting and ending with a letter or number.';

/** Validation and wording for renaming one alias. */
const renameState = (username: string, alias: PublicSignInAlias, draft: string, aliases: PublicSignInAlias[]) => {
	const typed = draft.trim();
	const normalized = typed ? normalizeSignInAlias(typed) : null;
	const next = `${username.toLowerCase()}-${normalized || typed.toLowerCase()}`;
	if (!typed) return { valid: false, hint: 'Type the new alias.' };
	if (!normalized) return { valid: false, hint: ALIAS_RULE };
	if (normalized === alias.alias) return { valid: false, hint: `That’s the current name. Type a new alias to replace ${alias.signInName}.` };
	if (aliases.some((other) => other.id !== alias.id && other.alias === normalized)) return { valid: false, hint: `${next} is already one of your aliases.` };
	return {
		valid: true,
		hint: `You’ll sign in as ${next}. ${alias.signInName} stops working right away, so update password manager entries saved under it.` +
			(alias.passkeyName ? ' New passkeys will use the new name too.' : '')
	};
};

/** The display state the block document binds to. Pure, so it is testable. */
export const signInAliasesScope = (input: {
	username: string;
	view: SignInAliasesView | null;
	draft: string;
	busy: boolean;
	loading: boolean;
	error: string | null;
	confirmingId: string | null;
	/** The alias being renamed, and what is typed in its field. */
	renamingId?: string | null;
	renameDraft?: string;
	relabelSupported: boolean;
	relabelStatus: string;
}) => {
	const { view, username } = input;
	const typed = input.draft.trim();
	const normalized = typed ? normalizeSignInAlias(typed) : null;
	const duplicate = !!normalized && !!view?.aliases.some((alias) => alias.alias === normalized);
	const preview = `${username.toLowerCase()}-${normalized || typed.toLowerCase() || 'dev'}`;
	const draftHint = !typed
		? 'Letters, numbers, dots, underscores or hyphens, starting and ending with a letter or number.'
		: !normalized
			? ALIAS_RULE
			: duplicate
				? `${preview} is already one of your aliases.`
				: `You’ll sign in as ${preview} with your normal password.`;
	const renameDraft = input.renameDraft ?? '';
	const rows = (view?.aliases || []).map((alias) => {
		const lastUsed = dateLabel(alias.lastUsedAt);
		const added = dateLabel(alias.createdAt);
		const confirming = input.confirmingId === alias.id;
		const renaming = !confirming && input.renamingId === alias.id;
		const rename = renaming ? renameState(username, alias, renameDraft, view?.aliases || []) : null;
		return {
			id: alias.id,
			alias: alias.alias,
			signInName: alias.signInName,
			passkeyName: alias.passkeyName,
			confirming,
			renaming,
			idle: !confirming && !renaming,
			renameDraft: renaming ? renameDraft : alias.alias,
			renameHint: rename?.hint || '',
			renameDisabled: input.busy || !rename?.valid,
			usage: [lastUsed ? `Last used ${lastUsed}` : 'Not used to sign in yet', added ? `added ${added}` : null].filter(Boolean).join(' · ')
		};
	});
	const passkeyAlias = view?.aliases.find((alias) => alias.passkeyName);
	return {
		busy: input.busy || input.loading,
		coldLoading: input.loading && !view,
		ready: !!view,
		error: input.error,
		empty: !!view && rows.length === 0,
		rows,
		draft: input.draft,
		draftHint,
		namePrefix: `${username.toLowerCase()}-`,
		addDisabled: input.busy || !view || !normalized || duplicate,
		example: `${username.toLowerCase()}-dev`,
		environment: view?.environment || (typeof window === 'undefined' ? 'this environment' : window.location.host),
		passkeyName: view?.passkeys?.name || passkeyAlias?.signInName || username,
		passkeyUsesAlias: !!passkeyAlias,
		relabelSupported: input.relabelSupported,
		relabelStatus: input.relabelStatus
	};
};
