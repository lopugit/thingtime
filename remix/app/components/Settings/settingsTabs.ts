export const SETTINGS_TABS = [
	{ id: 'account', label: 'Account' },
	{ id: 'characters', label: 'Characters' },
	{ id: 'email', label: 'Email' },
	{ id: 'profile', label: 'Profile' },
	{ id: 'things', label: 'Things' },
	{ id: 'appearance', label: 'Appearance' },
	{ id: 'notifications', label: 'Notifications' },
	{ id: 'security', label: 'Security' },
	{ id: 'passwords', label: 'Password manager' },
	{ id: 'connections', label: 'Connections' },
	{ id: 'lopu', label: 'Lopu' },
	{ id: 'ai-waterfalls', label: 'AI waterfalls' },
	{ id: 'admin', label: 'Admin' }
] as const;
export type SettingsTab = (typeof SETTINGS_TABS)[number]['id'];
export function resolveSettingsTab(value?: string | null, hash = ''): SettingsTab {
	const knownTab = SETTINGS_TABS.some((tab) => tab.id === value);
	// Credits and invitations moved from Lopu to Account. Preserve both older
	// /settings#... bookmarks and /settings/lopu#... links.
	if ((hash === '#lopu-credits' || hash === '#gift-invites') && (!knownTab || value === 'lopu' || value === 'account')) return 'account';
	if (knownTab) return value as SettingsTab;
	if (hash === '#domains') return 'account';
	// Keep existing section bookmarks and links working after introducing tabs.
	if (hash === '#ai-waterfalls') return 'ai-waterfalls';
	if (hash === '#password-manager') return 'passwords';
	if (hash === '#connector-confirmations') return 'connections';
	if (hash === '#secure-vault' || hash === '#sign-in-aliases' || hash === '#account-passkeys') return 'security';
	if (hash === '#lopu' || hash === '#lopu-instructions') return 'lopu';
	if (hash === '#lopu-accounts' || hash === '#lopu-base-prompt') return 'admin';
	return 'profile';
}
// Admin is not a category of a person's settings: it is the settings page of
// the platform account, so its tab leads there.
export const settingsTabHref = (tab: SettingsTab) => (tab === 'admin' ? '/admin' : `/settings/${tab}`);
