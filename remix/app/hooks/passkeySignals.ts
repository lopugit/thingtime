// WebAuthn Signal API: ask the password manager to rename the passkeys it
// already holds for this account, so existing passkeys pick up the sign-in
// alias chosen in Settings → Security (e.g. `lopu-dev`).
//
// Only signalCurrentUserDetails is used. It renames credentials matching this
// exact rpId AND user handle, and each Thingtime environment has its own
// account ids, so another environment's passkeys are never touched.
// signalUnknownCredential / signalAllAcceptedCredentials are deliberately NOT
// used: every *.thingtime.com environment shares rpId 'thingtime.com', so
// "this environment doesn't know that credential" would make a password
// manager hide or delete a passkey that is valid on production or dev.

export type PasskeyLabelSignal = { rpId: string; userHandle: string; name: string; displayName: string };

type SignalApi = { signalCurrentUserDetails?: (details: { rpId: string; userId: string; name: string; displayName: string }) => Promise<void> };

const signalApi = (): SignalApi | null => {
	try {
		return typeof window !== 'undefined' && window.isSecureContext && typeof PublicKeyCredential !== 'undefined'
			? (PublicKeyCredential as unknown as SignalApi)
			: null;
	} catch {
		return null;
	}
};

export const passkeyRelabelSupported = (): boolean => typeof signalApi()?.signalCurrentUserDetails === 'function';

const validLabel = (label: unknown): label is PasskeyLabelSignal => {
	const value = label as PasskeyLabelSignal | null;
	return Boolean(value) && ['rpId', 'userHandle', 'name', 'displayName'].every((key) => typeof (value as any)[key] === 'string' && (value as any)[key]);
};

/** 'sent' once the browser accepted the request; it cannot report what the
 * password manager did with it. 'unsupported' leaves saved passkeys as they are. */
export const relabelSavedPasskeys = async (label: unknown): Promise<'sent' | 'unsupported'> => {
	const signal = signalApi()?.signalCurrentUserDetails;
	if (typeof signal !== 'function' || !validLabel(label)) return 'unsupported';
	await signal.call(PublicKeyCredential, { rpId: label.rpId, userId: label.userHandle, name: label.name, displayName: label.displayName });
	return 'sent';
};
