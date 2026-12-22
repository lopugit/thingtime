import { ConnectorProtectionsSettings } from './ConnectorProtectionsSettings';
import { useDataPlane } from '~/hooks/useDataPlane';
import { CharactersSettings } from '~/components/Characters/CharactersSettings';
import { EmailSettings } from '~/components/Mail/EmailSettings';
import { LopuPromptSettings } from './LopuPromptSettings';
import { InvitePanel } from '~/components/Invites/InvitePanel';
import { SavedAiWaterfallsSettings } from './SavedAiWaterfallsSettings';
import { useMediaCacheRows } from './MediaCacheSettings';
import { useFilePreviewRows } from './FilePreviewSettings';
import { useMentionRows } from './MentionSettings';
import { useCommentRows } from './CommentSettings';
import { usePostWidthRows } from './PostWidthSettings';
import { useLinkPreviewRows } from './LinkPreviewSettings';
import { NavLogoSettings } from './NavLogoSettings';
import { useNavStyleRow } from './NavStyleSettings';
import { TierFeatureComparison } from '~/components/Subscriptions/TierFeatureComparison';
import React from 'react';
import { Badge, Box, Button, Flex, Input, Progress, Select, Switch, Text, Textarea } from '@chakra-ui/react';
import { VIEW_REPORTING_OPTIONS, normalizeViewReporting, viewReportingOption, type ViewReportingMode } from '~/utils/viewReporting';
import { useLocation, useNavigate } from 'react-router';

import { AlgorithmManager } from './AlgorithmManager';
import { LinkedDeployments } from './LinkedDeployments';
import { NotificationSettingsSection } from './NotificationSettings';
import { useSubspacePreferenceRows } from '~/components/Subspaces/SubspacePreferencesSection';
import { PasskeysManager } from './PasskeysManager';
import { SignInAliasesSettings } from './SignInAliasesSettings';
import { PasswordManagerSettings } from './PasswordManagerSettings';
import { TokenMinter } from './TokenMinter';
import { RainbowButton, SectionOpen, SettingRow, SettingRows, SettingRowsSection, SettingsSection } from './SettingsSection';
import { settingRowByKey, settingRowFields, toggleSettingRow, type SettingRowModel, type SettingsRowsSection } from './settingsRows';
import { SecureVault } from './SecureVault';
import { AccountSwitcher } from '~/components/Account/AccountSwitcher';
import { AdminPanel } from '~/components/Admin/AdminPanel';
import { ConnectedAppsSection } from '~/components/Apps/ConnectedAppsSection';
import { LopuCreditsPanel } from '~/components/Lopu/LopuCreditsPanel';
import { LopuPositionSelect } from '~/components/Lopu/LopuPositionSelect';
import { useLopu } from '~/components/Lopu/useLopu';
import { useLopuSettingRows } from '~/components/Lopu/LopuHost';
import { DRAWER_TOP_LEVEL_DEFAULT_LIMIT, useDrawer } from '~/components/Nav/Drawer/useDrawer';
import { ColorControl, ThingsBadgePaddingControl } from '~/components/ThemeSettings/controls';
import { useWorkspaceUser } from '~/hooks/useWorkspaceUser';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import type { CurrentUser } from '~/hooks/useCurrentUser';
import { readLocalCache, writeLocalCache } from '~/hooks/localCache';
import { useApi } from '~/hooks/useApi';
import { useTtTheme } from '~/hooks/useTtTheme';
import { SETTINGS_TABS, settingsTabHref, type SettingsTab } from './settingsTabs';
import { SETTINGS_FLAT_TABS, SETTINGS_PAGE_ITEMS, SETTINGS_SIGN_IN_TABS, SETTINGS_SPLIT_PARTS, settingRowsLayout, settingsHairlines, settingsPageItem, settingsSlotName } from './settingsPageItems';
import { isBuilderNavVariant, readNavVariantCache } from '~/components/Nav/navVariant';
import { useNavVariant } from '~/components/Nav/useNavVariant';
import { useElectronDesktop } from '~/components/Shell/ShellProvider';
import type { ShellSettingsScope } from '~/components/Shell/shellScope';
import { getElectronBridge, isElectronDesktop } from '~/utils/electronBridge';
import { DesktopSettings } from './DesktopSettings';
import { CustomDrawerItems } from '~/components/Nav/Drawer/CustomDrawerItems';
import { useDrawerCloseRows } from './DrawerItemSettings';
import { DrawerLayoutSettings } from './DrawerLayoutSettings';
import { useBuilderModeRows, useThisDeviceRows } from './ThingsSettings';
import { ProfileMediaField, type ProfileMediaFieldHandle } from '~/components/Profile/ProfileMediaField';
import {
	profileMediaUpdateFields,
	profileSaveErrorMessage,
	preservedProfileMediaSnapshot,
	type ProfileMediaFieldSnapshot
} from '~/components/Profile/profileMediaCore';
import { LOGIN_TO_CLAIM_LABEL, getUserMention } from '~/utils/userIdentity';

// Shared settings content for the dedicated page and drawer popup.

const BIO_MAX = 500;

const formatStorageBytes = (bytes: number): string => {
	if (bytes < 1024) return `${bytes} B`;
	const units = ['KiB', 'MiB', 'GiB', 'TiB'];
	let value = bytes;
	let unit = -1;
	while (value >= 1024 && unit < units.length - 1) {
		value /= 1024;
		unit += 1;
	}
	return `${value >= 10 ? value.toFixed(1) : value.toFixed(2)} ${units[unit]}`;
};

const AccountStorageSummary = (props: { user: NonNullable<CurrentUser> }) => {
	const { storage } = props.user;
	const percent =
		storage.status === 'unavailable' || storage.usedBytes === null || storage.allowanceBytes === null || storage.allowanceBytes <= 0
			? null
			: Math.min(100, (storage.usedBytes / storage.allowanceBytes) * 100);
	const statusLabel = storage.status === 'ready' ? 'Exact' : storage.status === 'reconciling' ? 'Reconciling' : 'Unavailable';
	const statusScheme = storage.status === 'ready' ? 'green' : storage.status === 'reconciling' ? 'orange' : 'gray';

	return (
		<Box
			width="100%"
			py={2}
		>
			<Flex alignItems="center" columnGap={2} rowGap={1} flexWrap="wrap">
				<Text fontSize="sm" fontWeight={700}>
					Account storage
				</Text>
				<Badge colorScheme={statusScheme} fontSize="9px">
					{statusLabel}
				</Badge>
				<Text marginLeft="auto" fontSize="sm" fontWeight={600}>
					{storage.status === 'unavailable' || storage.usedBytes === null
						? 'Not available yet'
						: `${formatStorageBytes(storage.usedBytes)} / ${
								storage.allowanceBytes === null ? 'Unlimited' : formatStorageBytes(storage.allowanceBytes)
						  }${storage.status === 'reconciling' ? ' · provisional' : ''}`}
				</Text>
			</Flex>
			{percent !== null && (
				<Progress value={percent} size="xs" colorScheme={(storage.overageBytes ?? 0) > 0 ? 'red' : 'purple'} borderRadius="full" mt={2} />
			)}
			<Text mt={2} fontSize="11px" color="var(--tt-muted, #777783)" lineHeight="1.45">
				{storage.status === 'reconciling'
					? 'The bytes shown are provisional. Content growth is briefly paused while Thingtime verifies every stored byte.'
					: 'Includes posts, comments, reactions, saves, schemas, themes, algorithms, and app data once.'}
			</Text>
			{storage.status === 'ready' && storage.usedBytes !== null && (
				<Text mt={1} fontSize="10px" color="var(--tt-muted, #9a9aa6)" wordBreak="break-word">
					Exact logical usage: {storage.usedBytes.toLocaleString()} bytes
					{storage.remainingBytes === null ? '' : ` · ${storage.remainingBytes.toLocaleString()} bytes remaining`}
					{(storage.overageBytes ?? 0) > 0 ? ` · ${storage.overageBytes!.toLocaleString()} bytes over allowance` : ''}
				</Text>
			)}
			{storage.status === 'reconciling' && storage.usedBytes !== null && (
				<Text mt={1} fontSize="10px" color="var(--tt-muted, #9a9aa6)" wordBreak="break-word">
					Provisional ledger reading: {storage.usedBytes.toLocaleString()} bytes
					{storage.remainingBytes === null ? '' : ` · approximately ${storage.remainingBytes.toLocaleString()} bytes remaining`}
				</Text>
			)}
		</Box>
	);
};

const inputStyles = {
	background: 'var(--tt-surface-alt, #f5f5f7)',
	border: '0',
	borderRadius: 'var(--tt-radius-sm, 8px)'
} as const;

const FieldLabel = (props: { children: React.ReactNode }) => (
	<Text fontSize="xs" fontWeight={600} color="var(--tt-muted, #9a9aa6)">
		{props.children}
	</Text>
);

// Inline profile editor — mount keyed on user id so switching accounts
// reinitialises the form from the fresh user.
const ProfileSettingsForm = (props: { user: NonNullable<CurrentUser> }) => {
	const { user } = props;
	const api = useApi();
	const lopu = useLopu();

	const [displayName, setDisplayName] = React.useState(user.displayName || '');
	const [bio, setBio] = React.useState(user.bio || '');
	const [avatarMedia, setAvatarMedia] = React.useState<ProfileMediaFieldSnapshot>(() => preservedProfileMediaSnapshot(user.avatarUrl, user.avatarPresentation));
	const [bannerMedia, setBannerMedia] = React.useState<ProfileMediaFieldSnapshot>(() => preservedProfileMediaSnapshot(user.bannerUrl, user.bannerPresentation));
	const [birthday, setBirthday] = React.useState(user.birthday || '');
	const [saving, setSaving] = React.useState(false);
	const avatarMediaRef = React.useRef<ProfileMediaFieldHandle | null>(null);
	const bannerMediaRef = React.useRef<ProfileMediaFieldHandle | null>(null);

	const handleSave = async () => {
		if (bio.length > BIO_MAX) {
			lopu({
				title: 'Bio is a little long ✂️',
				description: `Keep it under ${BIO_MAX} characters.`,
				status: 'error'
			});
			return;
		}
		if (avatarMedia.blocking || bannerMedia.blocking) {
			lopu({
				title: 'Profile media is not ready yet',
				description: 'Finish or remove the avatar and banner drafts before saving.',
				status: 'info'
			});
			return;
		}
		setSaving(true);
		try {
			const response = await api.v1.profile.update({
				displayName: displayName.trim() || null,
				bio: bio.trim() || null,
				...profileMediaUpdateFields('avatar', avatarMedia.mutation, avatarMedia.presentationUpdate, avatarMedia.presentationSource),
				...profileMediaUpdateFields('banner', bannerMedia.mutation, bannerMedia.presentationUpdate, bannerMedia.presentationSource),
				birthday: birthday.trim() || null
			});
			if (!response?.user) throw new Error('invalid profile response');
			avatarMediaRef.current?.commit(response.user.avatarUrl ?? null, response.user.avatarLinkedUrl ?? null, response.user.avatarPresentation);
			bannerMediaRef.current?.commit(response.user.bannerUrl ?? null, response.user.bannerLinkedUrl ?? null, response.user.bannerPresentation);
			lopu({ title: 'Profile saved ✨', status: 'success', duration: 4000 });
		} catch (error: unknown) {
			lopu({
				title: 'Could not save profile 😔',
				description: profileSaveErrorMessage(error),
				status: 'error'
			});
		} finally {
			setSaving(false);
		}
	};

	return (
		<Flex flexDirection="column" rowGap={4}>
			<Flex flexDirection="column" rowGap={1}>
				<FieldLabel>Display name ✏️</FieldLabel>
				<Input
					size="sm"
					value={displayName}
					placeholder="How you appear across Thingtime"
					onChange={(e) => setDisplayName(e.target.value)}
					{...inputStyles}
				/>
			</Flex>

			<Flex flexDirection="column" rowGap={1}>
				<Flex alignItems="center">
					<FieldLabel>Bio 📝</FieldLabel>
					<Text marginLeft="auto" fontSize="11px" color="var(--tt-muted, #9a9aa6)">
						{bio.length}/{BIO_MAX}
					</Text>
				</Flex>
				<Textarea
					size="sm"
					rows={3}
					maxLength={BIO_MAX}
					value={bio}
					placeholder="A few lines about you…"
					onChange={(e) => setBio(e.target.value)}
					{...inputStyles}
				/>
			</Flex>

			<ProfileMediaField
				ref={avatarMediaRef}
				slot="avatar"
				ownerId={user.id}
				savedUrl={user.avatarUrl}
				savedLinkedUrl={user.avatarLinkedUrl}
				savedPresentation={user.avatarPresentation}
				privateUploadsEnabled={user.privateUploadsEnabled}
				disabled={saving}
				remainingBytes={user.storage.remainingBytes}
				storageStatus={user.storage.status}
				onChange={setAvatarMedia}
			/>

			<ProfileMediaField
				ref={bannerMediaRef}
				slot="banner"
				ownerId={user.id}
				savedUrl={user.bannerUrl}
				savedLinkedUrl={user.bannerLinkedUrl}
				savedPresentation={user.bannerPresentation}
				privateUploadsEnabled={user.privateUploadsEnabled}
				disabled={saving}
				remainingBytes={user.storage.remainingBytes}
				storageStatus={user.storage.status}
				onChange={setBannerMedia}
			/>

			<Flex flexDirection="column" rowGap={1}>
				<FieldLabel>Birthday 🎂</FieldLabel>
				<Input
					size="sm"
					type="date"
					value={birthday}
					min="1900-01-01"
					max={new Date().toISOString().slice(0, 10)}
					onChange={(e) => setBirthday(e.target.value)}
					{...inputStyles}
				/>
				<Text fontSize="11px" color="var(--tt-muted, #9a9aa6)">
					Private — never shown on your profile. Apps you log in to only see it if you approve the birthday permission on their consent screen.
				</Text>
			</Flex>

			<Box>
				<RainbowButton size="sm" isLoading={saving} isDisabled={avatarMedia.blocking || bannerMedia.blocking} onClick={handleSave}>
					Save changes ✨
				</RainbowButton>
			</Box>
		</Flex>
	);
};

// Builder Thingtime draws each category as a Builder page (Shell/ShellPageHost.tsx,
// schemas/thingtimeApp/settingsPageComponents.ts), loaded only in that mode.
const loadShellPageHost = () => import('~/components/Shell/ShellPageHost');
if (typeof window !== 'undefined' && isBuilderNavVariant(readNavVariantCache()) && !isElectronDesktop()) void loadShellPageHost();
const ShellPageHost = React.lazy(loadShellPageHost);

export const SettingsContent = ({
	tab,
	onTabChange,
	onNavigate
}: {
	tab: SettingsTab;
	onTabChange: (tab: SettingsTab) => void;
	onNavigate?: () => void;
}) => {
	const contentRef = React.useRef<HTMLDivElement>(null);
	const user = useCurrentUser();
	const workspaceUser = useWorkspaceUser();
	const dataPlane = useDataPlane();
	const api = useApi();
	const lopu = useLopu();
	const routerNavigate = useNavigate();
	const navigate = (to: string) => {
		onNavigate?.();
		routerNavigate(to);
	};
	const { hash } = useLocation();
	const { mode: interfaceMode } = useNavVariant();
	const electron = useElectronDesktop();
	const signedIn = !!user && !user.temporary;

	// deep links (#secure-vault, #lopu, #lopu-credits — the drawer's Lopu rows
	// and Lopu's own "Credits & usage" links) land on their section: the router
	// does not scroll to fragments on its own, and the anchored sections mount
	// only once the viewer is known.
	//
	// One frame is not enough: a section near the bottom (#lopu-credits) only
	// mounts once its own fetch resolves, and everything above it keeps changing
	// height while panels and images settle — a single scroll lands short, or on
	// nothing at all, dumping the viewer at the top of a very long page. Re-aim
	// on a slow bounded poll until the target exists AND its offset has stopped
	// moving, and give up the moment the viewer scrolls for themselves.
	React.useEffect(() => {
		const id = hash.replace(/^#/, '');
		if (!id) return;
		const TICK_MS = 120;
		const deadline = Date.now() + 10_000;
		let timer = 0;
		let settledTicks = 0;
		let lastTop: number | null = null;
		let cancelled = false;
		const stop = () => {
			cancelled = true;
			window.clearTimeout(timer);
		};
		// the viewer's own scroll always wins over a late correction
		window.addEventListener('wheel', stop, { passive: true, once: true });
		window.addEventListener('touchstart', stop, { passive: true, once: true });
		window.addEventListener('keydown', stop, { once: true });
		let opened = false;
		const aim = () => {
			if (cancelled) return;
			const target = contentRef.current?.querySelector<HTMLElement>(`[id="${CSS.escape(id)}"]`);
			if (target) {
				// A Builder settings page's sections are plain <details>
				// (settingsPageComponents.ts): open the one holding the target, or held
				// by it, as SettingsSection does for its own. Once, so a viewer can close it.
				if (!opened) {
					opened = true;
					for (const section of [target.closest('details.ttsp-section'), target.querySelector(':scope > details.ttsp-section')]) {
						if (section instanceof HTMLDetailsElement) section.open = true;
					}
				}
				const top = Math.round(target.getBoundingClientRect().top + window.scrollY);
				// two consecutive ticks at the same offset means the layout settled
				settledTicks = lastTop === top ? settledTicks + 1 : 0;
				lastTop = top;
				target.scrollIntoView({ block: 'start' });
				if (settledTicks >= 2) return;
			}
			if (Date.now() > deadline) return;
			timer = window.setTimeout(aim, TICK_MS);
		};
		timer = window.setTimeout(aim, 0);
		return () => {
			cancelled = true;
			window.clearTimeout(timer);
			window.removeEventListener('wheel', stop);
			window.removeEventListener('touchstart', stop);
			window.removeEventListener('keydown', stop);
		};
	}, [hash, user?.id, tab]);

	const {
		direction,
		setDirection,
		searchClosesDrawer,
		setSearchClosesDrawer,
		topLevelLimit,
		topLevelLimitIsUnlimited,
		setTopLevelLimit,
		setTopLevelLimitUnlimited,
		resetOrdering
	} = useDrawer();

	const { theme, preset, overrides, hasOverrides, appliedThemeShareId, builtinThemes, setPreset, setColor, setGeneral, resetOverrides } =
		useTtTheme();
	const thingsBadgeCustomPadding =
		typeof overrides.general?.thingsBadgeCustomPadding === 'string'
			? overrides.general.thingsBadgeCustomPadding
			: theme.general.thingsBadgeCustomPadding;

	const [loggingOut, setLoggingOut] = React.useState(false);
	const topLevelLimitValue = typeof topLevelLimit === 'number' ? topLevelLimit : DRAWER_TOP_LEVEL_DEFAULT_LIMIT;

	const lowerTopLevelLimit = () => {
		setTopLevelLimit(topLevelLimitIsUnlimited ? DRAWER_TOP_LEVEL_DEFAULT_LIMIT : topLevelLimitValue - 1);
	};

	const raiseTopLevelLimit = () => {
		setTopLevelLimit(topLevelLimitIsUnlimited ? DRAWER_TOP_LEVEL_DEFAULT_LIMIT : topLevelLimitValue + 1);
	};

	const handleLogout = async () => {
		setLoggingOut(true);
		let resp;
		try {
			resp = await api.v1.auth.logout();
		} catch (err: any) {
			lopu({
				title: 'Logout failed',
				description: err?.error || 'Please try again in a moment.',
				status: 'error'
			});
			setLoggingOut(false);
			return;
		}
		setLoggingOut(false);
		// Switcher semantics: other signed-in accounts stay — the next one takes
		// over and settings re-renders on it. Only a fully signed-out browser
		// leaves for /login.
		if (resp?.user) {
			lopu({ title: `Logged out — switched to ${getUserMention(resp.user)} ✨`, status: 'success', duration: 6000 });
			return;
		}
		lopu({ title: 'Logged out', status: 'success', duration: 6000 });
		navigate('/login');
	};

	// Email 2FA — optimistic per the house rule: first paint comes from the
	// synchronous local cache (last-known value per user), the server state
	// reconciles in the background, and the toggle flips instantly + reverts on
	// failure. Cache key is per-user so the account switcher can't bleed states.
	const twoFactorCacheKey = user ? `tt-two-factor-${user.id}` : null;
	const [twoFactorEnabled, setTwoFactorEnabled] = React.useState<boolean>(() =>
		twoFactorCacheKey ? readLocalCache<boolean>(twoFactorCacheKey) === true : false
	);
	const [twoFactorSaving, setTwoFactorSaving] = React.useState(false);
	const [hideEmailOnProfile, setHideEmailOnProfile] = React.useState(() => user?.hideEmailOnProfile !== false);
	const [emailVisibilitySaving, setEmailVisibilitySaving] = React.useState(false);
	// View reporting privacy (utils/viewReporting): default 'standard' = off
	const [viewReporting, setViewReporting] = React.useState<ViewReportingMode>(() => normalizeViewReporting(user?.viewReporting));
	const [viewReportingSaving, setViewReportingSaving] = React.useState(false);

	React.useEffect(() => {
		if (!user) return;
		const cacheKey = `tt-two-factor-${user.id}`;
		setTwoFactorEnabled(readLocalCache<boolean>(cacheKey) === true);
		let cancelled = false;
		api.v1.auth.twoFactor
			.get()
			.then((resp: any) => {
				if (cancelled || typeof resp?.enabled !== 'boolean') return;
				setTwoFactorEnabled(resp.enabled);
				writeLocalCache(cacheKey, resp.enabled);
			})
			.catch(() => {});
		return () => {
			cancelled = true;
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [user?.id]);

	React.useEffect(() => {
		setHideEmailOnProfile(user?.hideEmailOnProfile !== false);
	}, [user?.id, user?.hideEmailOnProfile]);

	React.useEffect(() => {
		setViewReporting(normalizeViewReporting(user?.viewReporting));
	}, [user?.id, user?.viewReporting]);

	const handleTwoFactorToggle = async (enabled: boolean) => {
		if (!user || twoFactorSaving) return;
		const previous = twoFactorEnabled;
		setTwoFactorEnabled(enabled); // optimistic — revert on failure
		setTwoFactorSaving(true);
		try {
			const resp = await api.v1.auth.twoFactor.set({ enabled });
			if (resp?.ok) {
				setTwoFactorEnabled(!!resp.enabled);
				if (twoFactorCacheKey) writeLocalCache(twoFactorCacheKey, !!resp.enabled);
				lopu({
					title: resp.enabled ? 'Email 2FA is on 🔐' : 'Email 2FA is off',
					description: resp.enabled ? 'Logins now need a 6-digit code from your inbox.' : 'Logins go back to password only.',
					status: 'success',
					duration: 6000
				});
			} else {
				setTwoFactorEnabled(previous);
				lopu({ title: 'Could not update 2FA', description: resp?.error, status: 'error', duration: 6000 });
			}
		} catch (err: any) {
			setTwoFactorEnabled(previous);
			lopu({
				title: 'Could not update 2FA',
				description: err?.error || 'Please try again in a moment.',
				status: 'error',
				duration: 6000
			});
		} finally {
			setTwoFactorSaving(false);
		}
	};

	const handleHideEmailOnProfileToggle = async (enabled: boolean) => {
		if (!user || emailVisibilitySaving) return;
		const previous = hideEmailOnProfile;
		setHideEmailOnProfile(enabled);
		setEmailVisibilitySaving(true);
		try {
			const resp = await api.v1.profile.update({ hideEmailOnProfile: enabled });
			if (!resp?.ok) throw new Error(resp?.error || 'Please try again in a moment.');
			lopu({
				title: enabled ? 'Email hidden on your profile 🔒' : 'Email shown on your profile ✉️',
				status: 'success',
				duration: 6000
			});
		} catch (err: any) {
			setHideEmailOnProfile(previous);
			lopu({ title: 'Could not update email visibility', description: err?.message || err?.error, status: 'error', duration: 6000 });
		} finally {
			setEmailVisibilitySaving(false);
		}
	};

	const handleViewReportingChange = async (next: ViewReportingMode) => {
		if (!user || viewReportingSaving || next === viewReporting) return;
		const previous = viewReporting;
		const accountId = user.id;
		setViewReporting(next); // optimistic — revert on failure
		setViewReportingSaving(true);
		try {
			const resp: any = await api.v1.profile.update({ viewReporting: next });
			if (!resp?.ok) throw new Error(resp?.error || 'Please try again in a moment.');
			const pending = resp?.viewHistory?.status === 'pending';
			lopu({
				title:
					next === 'standard'
						? 'Your views show your name again 👀'
						: next === 'anonymous'
							? 'You now view anonymously 🕶️'
							: "Your views aren't reported any more 🙈",
				description:
					next === 'standard'
						? 'Authors can see when you view their posts. Views you made anonymously stay anonymous.'
						: pending
							? 'Saved. Authors already cannot see your name; your earlier views will finish anonymising on your next change.'
							: 'Saved. Views you already reported are now anonymous too.',
				status: 'success',
				duration: 6000
			});
		} catch (err: any) {
			if (user?.id === accountId) setViewReporting(previous);
			lopu({ title: 'Could not update view reporting', description: err?.message || err?.error, status: 'error', duration: 6000 });
		} finally {
			setViewReportingSaving(false);
		}
	};

	const handleResendVerification = async () => {
		if (!user) return;
		try {
			const resp = await api.v1.auth.resendVerification({ email: user.email });
			lopu({
				title: 'Verification email sent 📬',
				description: 'Check your inbox to verify your account.',
				status: 'success',
				link: resp?.verificationLink ? { label: '🔗 Verify now (dev)', href: resp.verificationLink } : undefined
			});
		} catch (err: any) {
			lopu({
				title: 'Could not send verification 😔',
				description: err?.error || 'Please try again in a moment.',
				status: 'error'
			});
		}
	};

	const handleResetOrdering = () => {
		resetOrdering();
		lopu({ title: 'Menu order reset ✨', status: 'success', duration: 6000 });
	};

	// Match ThemeStudio.applyPreset: picking a preset also clears the
	// server-side active theme so cross-device pickup doesn't resurrect it.
	const handlePreset = (name: string) => {
		setPreset(name);
		if (user) {
			api.v1.themes.setActive({ themeId: null }).catch(() => {});
		}
	};

	const navStyleRow = useNavStyleRow(onNavigate);
	const lopuRows = useLopuSettingRows();
	// Sections whose rows come from their own hooks (settingsRows.ts).
	const rowSections: Record<string, SettingsRowsSection> = {
		mentions: useMentionRows(),
		comments: useCommentRows(),
		postWidth: usePostWidthRows(),
		subspaces: useSubspacePreferenceRows(),
		mediaCache: useMediaCacheRows(),
		filePreviews: useFilePreviewRows(),
		linkPreviews: useLinkPreviewRows(),
		drawerClose: { rows: useDrawerCloseRows() },
		builderMode: useBuilderModeRows(),
		// Lopu works signed out too (local-first).
		lopu: {
			rows: [
				...lopuRows,
				{
					id: 'talk',
					label: 'Talk to Lopu',
					hint: 'The full chat page with every conversation',
					control: (
						<Button size="xs" variant="outline" onClick={() => navigate('/lopu')}>
							Open 🦄
						</Button>
					)
				},
				{
					id: 'voice',
					label: 'Voice mode',
					hint: 'Talk to Lopu hands-free — spoken replies and transcribe mode live here too',
					control: (
						<Button size="xs" variant="outline" onClick={() => navigate('/lopu/voice')}>
							Open 🎙️
						</Button>
					)
				}
			]
		},
		thisDevice: useThisDeviceRows(tab === 'things')
	};
	// A section whose rows are data: the native list draws them (SettingRows), and a Builder page draws each as blocks.
	const rowsEntry = (id: string, has: boolean, section: SettingsRowsSection = rowSections[id]): SettingsEntry => ({
		has,
		summary: section.summary,
		title: section.title,
		rows: section.rows,
		body: <SettingRows rows={section.rows} layout={settingRowsLayout(id)} />
	});

	// Each section's controls, and each part a component draws whole, by its id
	// in settingsPageItems.ts: whether it shows, and the short summary under its
	// title. The native list and the Builder page both draw from this.
	const entries: Record<string, SettingsEntry> = {
		account: {
			has: true,
			summary: user?.displayName || user?.username || 'Not signed in',
			body: (
				<>
					<AccountSwitcher onNavigate={onNavigate} />
					{user && (
						<Flex flexDirection="column" rowGap={3} width="100%">
							<AccountStorageSummary user={user} />
							<Flex columnGap={2} rowGap={2} flexWrap="wrap">
								{user.temporary ? (
									<Button size="xs" variant="outline" onClick={() => navigate('/login')}>
										{LOGIN_TO_CLAIM_LABEL}
									</Button>
								) : (
									<>
										<Button size="xs" variant="outline" onClick={() => navigate('/profile')}>
											Profile 👤
										</Button>
										<Button size="xs" variant="outline" isLoading={loggingOut} onClick={handleLogout}>
											Log out 🗝️
										</Button>
										{user.email && !user.emailVerified && (
											<Button size="xs" variant="outline" onClick={handleResendVerification}>
												Resend verification 📬
											</Button>
										)}
									</>
								)}
							</Flex>
						</Flex>
					)}
				</>
			)
		},
		invitations: { has: signedIn, body: user && <InvitePanel key={`invites-${user.id}`} /> },
		// Lopu credits & usage: the verified status, the balance, this month /
		// lifetime, history and the request form. Anchored (#lopu-credits): the
		// balance chip and the locked state deep-link it.
		lopuCredits: { has: signedIn, body: user && <LopuCreditsPanel key={user.id} admin={user.isAdmin} /> },
		plan: { has: true, body: <TierFeatureComparison /> },
		privacy: rowsEntry('privacy', signedIn, {
			summary: `${hideEmailOnProfile ? 'Email hidden' : 'Email visible to you'} · ${viewReportingOption(viewReporting).summary}`,
			rows: [
				{
					id: 'viewReporting',
					anchor: 'view-reporting',
					label: 'Private views',
					hint: `Off by default. ${viewReportingOption(viewReporting).description}`,
					control: (
						<Select
							size="sm"
							aria-label="How your post views are reported"
							value={viewReporting}
							isDisabled={viewReportingSaving}
							onChange={(event) => void handleViewReportingChange(normalizeViewReporting(event.target.value))}
							width="auto"
							minWidth="190px"
							maxWidth="100%"
							background="var(--tt-surface-alt, #f5f5f7)"
							border="0"
							borderRadius="var(--tt-radius-sm, 8px)"
							iconColor="var(--tt-muted, #9a9aa6)"
							data-testid="view-reporting-select"
						>
							{VIEW_REPORTING_OPTIONS.map((option) => (
								<option key={option.value} value={option.value}>
									{option.label}
								</option>
							))}
						</Select>
					)
				},
				{
					id: 'hideEmail',
					label: 'Hide email on profile',
					hint: 'On by default. Your email always stays private from other people; this controls whether you see it on your own profile page.',
					switch: { checked: hideEmailOnProfile, disabled: emailVisibilitySaving, onChange: (checked) => void handleHideEmailOnProfileToggle(checked) }
				}
			]
		}),
		profile: { has: !!user, body: user && <ProfileSettingsForm key={user.id} user={user} /> },
		builderMode: rowsEntry('builderMode', !!user),
		thisDevice: rowsEntry('thisDevice', true),
		// @mention suggestions in every text field (per-browser preferences)
		mentions: rowsEntry('mentions', !!user),
		// post conversations open by default + first page size (per-browser)
		comments: rowsEntry('comments', true),
		// full-width posts — let a post span the page (per-browser)
		postWidth: rowsEntry('postWidth', true),
		// subspaces — vote pills + default sort (per-browser preferences)
		subspaces: rowsEntry('subspaces', true),
		algorithms: { has: !!user, body: user && <AlgorithmManager key={user.id} /> },
		// The desktop app's own settings: only Electron has its bridge.
		desktop: { has: !!getElectronBridge(), body: <DesktopSettings /> },
		mediaCache: rowsEntry('mediaCache', true),
		filePreviews: rowsEntry('filePreviews', true),
		linkPreviews: rowsEntry('linkPreviews', true),
		navLogo: { has: true, body: <NavLogoSettings /> },
		appearance: rowsEntry('appearance', true, {
			summary: theme.name || preset,
			rows: [
				{
					id: 'theme',
					label: 'Theme',
					hint: appliedThemeShareId ? `Custom theme applied: ${theme.name}` : 'Pick a base look',
					control: (
						<Flex columnGap={1} flexWrap="wrap" justifyContent="flex-end">
							{builtinThemes.map((builtin) => {
								const active = preset === builtin.name && !hasOverrides && !appliedThemeShareId;
								return (
									<Button key={builtin.name} size="xs" variant={active ? 'solid' : 'ghost'} onClick={() => handlePreset(builtin.name)}>
										{builtin.name}
									</Button>
								);
							})}
						</Flex>
					)
				},
				navStyleRow,
				{ id: 'accent', label: 'Accent colour', hint: 'CTAs and highlights', control: <ColorControl value={theme.colors.accent} onChange={(v) => setColor('accent', v)} /> },
				{
					id: 'shadows',
					label: 'Shadows',
					hint: 'Soft blur or hard offset',
					control: (
						<Flex columnGap={1}>
							<Button size="xs" variant={theme.general.shadow === 'soft' ? 'solid' : 'ghost'} onClick={() => setGeneral('shadow', 'soft')}>
								Soft
							</Button>
							<Button size="xs" variant={theme.general.shadow === 'hard' ? 'solid' : 'ghost'} onClick={() => setGeneral('shadow', 'hard')}>
								Hard 🧱
							</Button>
						</Flex>
					)
				},
				{
					id: 'badgePadding',
					label: 'Things badge padding',
					hint: 'View / Show / Arrange / Kind controls',
					control: (
						<ThingsBadgePaddingControl
							value={theme.general.thingsBadgePadding}
							customValue={thingsBadgeCustomPadding}
							onValueChange={(value) => setGeneral('thingsBadgePadding', value)}
							onCustomValueChange={(value) => setGeneral('thingsBadgeCustomPadding', value)}
						/>
					)
				},
				{ id: 'motion', label: 'Motion', hint: 'Rainbow + decorative animation', switch: { checked: theme.general.motion, onChange: (checked) => setGeneral('motion', checked) } },
				{ id: 'lopuMessages', label: 'Lopu messages 🦄', hint: 'Where notifications pop up on screen', control: <LopuPositionSelect /> },
				{
					id: 'themeStudio',
					label: 'Theme Studio',
					hint: 'Full editor: colours, fonts, save + share themes',
					control: (
						<Button size="xs" variant="outline" onClick={() => navigate('/themes')}>
							Open 🎨
						</Button>
					)
				},
				...(hasOverrides
					? [
							{
								id: 'customisations',
								label: 'Customisations',
								hint: 'Back to the selected preset',
								control: (
									<Button size="xs" variant="outline" onClick={() => resetOverrides()}>
										Reset
									</Button>
								)
							}
						]
					: [])
			]
		}),
		drawerLayouts: { has: true, body: <DrawerLayoutsBody /> },
		drawer: rowsEntry('drawer', true, {
			rows: [
				{
					id: 'opensFrom',
					label: 'Opens from',
					hint: 'Which edge the drawer slides out from',
					control: (
						<Flex columnGap={1}>
							<Button size="xs" variant={direction === 'left' ? 'solid' : 'ghost'} onClick={() => setDirection('left')}>
								Left
							</Button>
							<Button size="xs" variant={direction === 'right' ? 'solid' : 'ghost'} onClick={() => setDirection('right')}>
								Right
							</Button>
						</Flex>
					)
				},
				{ id: 'searchCloses', label: 'Search closes drawer', hint: 'Close the drawer when opening search', switch: { checked: searchClosesDrawer, onChange: setSearchClosesDrawer } },
				{
					id: 'topLevel',
					label: 'Top-level items',
					hint: 'How many items show before “More”',
					control: (
						<Flex alignItems="center" columnGap={2} rowGap={2} flexWrap="wrap" justifyContent="flex-end">
							<Button size="xs" variant="outline" onClick={lowerTopLevelLimit} isDisabled={!topLevelLimitIsUnlimited && topLevelLimitValue <= 1}>
								−
							</Button>
							<Text minWidth="74px" textAlign="center" fontSize="sm">
								{topLevelLimitIsUnlimited ? 'Unlimited' : topLevelLimit}
							</Text>
							<Button size="xs" variant="outline" onClick={raiseTopLevelLimit}>
								+
							</Button>
							<Button size="xs" variant={topLevelLimitIsUnlimited ? 'solid' : 'outline'} onClick={setTopLevelLimitUnlimited}>
								Unlimited
							</Button>
						</Flex>
					)
				},
				{
					id: 'menuOrdering',
					label: 'Menu ordering',
					hint: 'Restore the default drag-reordered menu layout',
					control: (
						<Button size="xs" variant="outline" onClick={handleResetOrdering}>
							Reset
						</Button>
					)
				}
			]
		}),
		drawerItems: { has: true, body: <CustomDrawerItems settings /> },
		drawerClose: rowsEntry('drawerClose', true),
		// per-type switches for the bell
		notifications: { has: !!user, body: user && <NotificationSettingsSection user={user} /> },
		recordings: { has: !!user, body: <Button onClick={() => navigate('/lopu/recordings')}>Manage recording automation</Button> },
		passwords: { has: signedIn, body: user && <PasswordManagerSettings key={user.id} ownerId={user.id} onNavigate={onNavigate} /> },
		// email 2FA + the reset flow's home
		security: rowsEntry('security', signedIn, {
			summary: twoFactorEnabled ? 'Email 2FA enabled' : 'Email 2FA off',
			rows: user
				? [
						{
							id: 'emailTwoFactor',
							label: 'Email 2FA 🔐',
							hint: user.emailVerified ? 'Logins also need a 6-digit code emailed to you' : 'Verify your email first — codes are delivered there',
							switch: { checked: twoFactorEnabled, disabled: !user.emailVerified || twoFactorSaving, onChange: (checked) => void handleTwoFactorToggle(checked) }
						},
						{
							id: 'password',
							label: 'Password',
							hint: 'Rotate it via an emailed single-use link',
							control: (
								<Button size="xs" variant="outline" onClick={() => navigate('/reset-password')}>
									Reset 🔑
								</Button>
							)
						},
						{
							id: 'passkeys',
							node: (
								<Box id="account-passkeys" paddingY={2} scrollMarginTop="calc(var(--tt-nav-clearance, 54px) + 16px)">
									<PasskeysManager key={user.id} />
								</Box>
							)
						}
					]
				: []
		}),
		// Private extra sign-in names (`<username>-<alias>`), so password managers
		// can label each Thingtime environment's entries and passkeys.
		signInAliases: {
			has: signedIn && user?.accountKind !== 'service',
			body: user && <SignInAliasesSettings key={user.id} userId={user.id} username={user.username} />
		},
		// scoped API tokens for AIs & scripts
		tokens: { has: !!user, body: user && <TokenMinter key={user.id} userId={user.id} /> },
		// Every account gets the same write-only encrypted key/value store as the
		// admin integration console, scoped to that account's private Things.
		// Anchored: the drawer's Lopu → Secure Vault row deep-links #secure-vault.
		secureVault: { has: signedIn, body: user && <SecureVault key={user.id} /> },
		// connected apps — grants + everything each app stores
		apps: { has: !!user, body: user && <ConnectedAppsSection userId={user.id} /> },
		protections: {
			has: signedIn && user?.accountKind !== 'service',
			body: user && <ConnectorProtectionsSettings key={`${user.id}:${dataPlane}`} accountId={user.id} />
		},
		deployments: { has: !!user, body: user && <LinkedDeployments key={user.id} userId={user.id} /> },
		characters: { has: !!user, body: user && <CharactersSettings key={user.id} /> },
		// Lopu is local-first, so it works logged out too. Anchored: the drawer's
		// Lopu → Settings row deep-links #lopu.
		lopu: rowsEntry('lopu', true),
		lopuPrompt: { has: true, body: <LopuPromptSettings key={user?.id ?? 'anonymous'} userId={user?.accountKind !== 'service' ? user?.id : undefined} /> },
		aiWaterfalls: {
			has: true,
			body: user && !user.temporary ? <SavedAiWaterfallsSettings key={user.id} userId={user.id} /> : <Text>Sign in to save and manage AI waterfalls.</Text>
		},
		admin: { has: !!user?.isAdmin, body: user && <AdminPanel key={user.id} /> },
		email: { has: true, body: <EmailSettings /> }
	};
	const signIn = (!user || (tab === 'passwords' && user.temporary)) && SETTINGS_SIGN_IN_TABS.has(tab);
	const adminOnly = tab === 'admin' && !user?.isAdmin;
	const tabs = SETTINGS_TABS.filter((item) => item.id !== 'admin' || user?.isAdmin);
	const label = SETTINGS_TABS.find((item) => item.id === tab)?.label;

	const nav = (
		<Flex as="nav" aria-label="Settings categories" gap={2} wrap="wrap">
			{tabs.map((item) => (
				<Button
					as="a"
					href={settingsTabHref(item.id)}
					key={item.id}
					size="sm"
					variant={tab === item.id ? 'solid' : 'outline'}
					aria-current={tab === item.id ? 'page' : undefined}
					onClick={(event) => {
						if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
							event.preventDefault();
							onTabChange(item.id);
						}
					}}
				>
					{item.label}
				</Button>
			))}
		</Flex>
	);
	const list = SETTINGS_PAGE_ITEMS[tab].map((item) => {
		const entry = entries[item.id];
		if (!entry?.has) return null;
		if ('part' in item) return <React.Fragment key={item.id}>{entry.body}</React.Fragment>;
		const section = (
			<SettingsSection key={item.id} eyebrow={entry.title ?? item.eyebrow} description={item.description} summary={item.summary ? entry.summary : undefined} open={item.open}>
				{entry.body}
			</SettingsSection>
		);
		return item.anchor ? (
			<Box key={item.id} id={item.anchor} width="100%" scrollMarginTop="calc(var(--tt-nav-clearance, 54px) + 16px)">
				{section}
			</Box>
		) : (
			section
		);
	});
	const native = (
		<>
			{nav}
			<Box as="section" aria-label={`${label} settings`} minW={0}>
				{SETTINGS_FLAT_TABS.has(tab) ? (
					list
				) : (
					<Flex direction="column" gap={4} minW={0}>
						{list}
					</Flex>
				)}
				{signIn && (
					<SettingsSection eyebrow={tab} description="Sign in to manage these account settings.">
						<Button onClick={() => navigate('/login')}>Log in</Button>
					</SettingsSection>
				)}
				{adminOnly && <Text>Admin settings are available to administrators.</Text>}
			</Box>
		</>
	);

	return (
		<Flex
			direction="column"
			gap={4}
			width="100%"
			minW={0}
			whiteSpace="normal"
			data-settings-content
			ref={contentRef}
			sx={{ '&, & *': { boxSizing: 'border-box' } }}
		>
			<Flex as="nav" aria-label="Settings categories" gap={2} wrap="wrap">
				{SETTINGS_TABS.filter((item) => item.id !== 'admin' || user?.isAdmin).map((item) => (
					<Button
						as="a"
						href={settingsTabHref(item.id)}
						key={item.id}
						size="sm"
						variant={tab === item.id ? 'solid' : 'outline'}
						aria-current={tab === item.id ? 'page' : undefined}
						onClick={(event) => {
							if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
								event.preventDefault();
								onTabChange(item.id);
							}
						}}
					>
						{item.label}
					</Button>
				))}
			</Flex>
			<Box as="section" aria-label={`${SETTINGS_TABS.find((item) => item.id === tab)?.label} settings`} minW={0}>
				{tab === 'email' && <EmailSettings />}
				{tab === 'account' && (
					<Flex direction="column" gap={4} minW={0}>
						{/* 1 · account — the switcher lists every signed-in account and hosts
            the add / register-new inline forms */}
						<SettingsSection
							eyebrow="Account"
							description="Your signed-in accounts, storage, and session."
							summary={user?.displayName || user?.username || 'Not signed in'}
						>
							<AccountSwitcher onNavigate={onNavigate} />
							{user && (
								<Flex flexDirection="column" rowGap={3} width="100%">
									<AccountStorageSummary user={user} />
									<Flex columnGap={2} rowGap={2} flexWrap="wrap">
										{user.temporary ? (
											<Button size="xs" variant="outline" onClick={() => navigate('/login')}>
												{LOGIN_TO_CLAIM_LABEL}
											</Button>
										) : (
											<>
												<Button size="xs" variant="outline" onClick={() => navigate('/profile')}>
													Profile 👤
												</Button>
												<Button size="xs" variant="outline" isLoading={loggingOut} onClick={handleLogout}>
													Log out 🗝️
												</Button>
												{user.email && !user.emailVerified && (
													<Button size="xs" variant="outline" onClick={handleResendVerification}>
														Resend verification 📬
													</Button>
												)}
											</>
										)}
									</Flex>
								</Flex>
							)}
						</SettingsSection>
						{user && !user.temporary && (
							<SettingsSection eyebrow="Invitations" description="Invite someone to Thingtime and manage your invitations.">
								<InvitePanel key={`invites-${user.id}`} />
							</SettingsSection>
						)}
						{/* 7 · Lopu credits & usage (auth only) — the verified status, the
            balance, this month / lifetime, history and the request form.
            Anchored: the balance chip and the locked state deep-link
            #lopu-credits. */}
						{user && !user.temporary && (
							<Box id={LOPU_CREDITS_ANCHOR_ID} width="100%" scrollMarginTop="calc(var(--tt-nav-clearance, 54px) + 16px)">
								<SettingsSection
									eyebrow="Lopu credits & usage 🦄"
									description="What Lopu's turns on Thingtime's own models cost you, in credits (1 credit = 1 USD of list price). Turns on your own Secure Vault providers are free here."
								>
									<LopuCreditsPanel key={user.id} admin={user.isAdmin} />
								</SettingsSection>
							</Box>
						)}
						<SettingsSection eyebrow="Plan & features" description="Compare account plans, storage, and available features.">
							<TierFeatureComparison />
						</SettingsSection>
					</Flex>
				)}
				{tab === 'profile' && (
					<Flex direction="column" gap={4} minW={0}>
						{user && !user.temporary && (
							<SettingsSection
								eyebrow="Privacy"
								description="Choose what other people can see on your public profile."
								summary={hideEmailOnProfile ? 'Email hidden' : 'Email visible to you'}
							>
								<Flex flexDirection="column">
									<SettingRow
										label="Hide email on profile"
										hint="On by default. Your email always stays private from other people; this controls whether you see it on your own profile page."
									>
										<Switch
											isChecked={hideEmailOnProfile}
											isDisabled={emailVisibilitySaving}
											onChange={(e) => handleHideEmailOnProfileToggle(e.target.checked)}
										/>
									</SettingRow>
								</Flex>
							</SettingsSection>
						)}
						{/* 2 · profile (auth only) */}
						{user && (
							<SettingsSection eyebrow="Profile" description="How you show up on your profile page and in the feed.">
								<ProfileSettingsForm key={user.id} user={user} />
							</SettingsSection>
						)}
					</Flex>
				)}
				{tab === 'things' && (
					<Flex direction="column" gap={4} minW={0}>
						<ThingsSettings />
						{/* subspaces — vote pills + default sort (per-browser preferences) */}
						<SubspacePreferencesSection />
						{/* Feed algorithms use workspace content identity. */}
						{workspaceUser && (
							<SettingsSection
								eyebrow="Feed algorithms"
								description="Algorithms learn from what you linger on in the feed — the active one trains as you scroll. Keep a few for different moods, branch the ones you like, and switch anytime."
							>
								<AlgorithmManager key={workspaceUser.id} />
							</SettingsSection>
						)}
						<DesktopSettings />
					</Flex>
				)}
				{tab === 'history' && (
					<Flex direction="column" gap={4} minW={0}>
						{/* history (full accounts only) — messages toggle, the account sync
            hold, stored retention choice, paused Things and the client export.
            Temporary and service accounts never reach the settings API. */}
						{user && fullHistoryAccount(user) && <HistorySettings key={user.id} user={user} />}
						{user && !fullHistoryAccount(user) && (
							<SettingsSection eyebrow="History" description="History settings need a full account.">
								<Text fontSize="sm">Sign in with a full account to manage how your Timeline syncs and records.</Text>
							</SettingsSection>
						)}
					</Flex>
				)}
				{tab === 'appearance' && (
					<Flex direction="column" gap={4} minW={0}>
						<MediaCacheSettings />
						{/* 4 · appearance — mirrors UserSettingsModal's theming section */}
						<SettingsSection eyebrow="Appearance" description="Colours, type, shadows, and the look of Thingtime." summary={theme.name || preset}>
							<Flex flexDirection="column">
								<SettingRow label="Theme" hint={appliedThemeShareId ? `Custom theme applied: ${theme.name}` : 'Pick a base look'}>
									<Flex columnGap={1} flexWrap="wrap" justifyContent="flex-end">
										{builtinThemes.map((builtin) => {
											const active = preset === builtin.name && !hasOverrides && !appliedThemeShareId;
											return (
												<Button key={builtin.name} size="xs" variant={active ? 'solid' : 'ghost'} onClick={() => handlePreset(builtin.name)}>
													{builtin.name}
												</Button>
											);
										})}
									</Flex>
								</SettingRow>

								<SettingRow label="Accent colour" hint="CTAs and highlights">
									<ColorControl value={theme.colors.accent} onChange={(v) => setColor('accent', v)} />
								</SettingRow>

								<SettingRow label="Shadows" hint="Soft blur or hard offset">
									<Flex columnGap={1}>
										<Button size="xs" variant={theme.general.shadow === 'soft' ? 'solid' : 'ghost'} onClick={() => setGeneral('shadow', 'soft')}>
											Soft
										</Button>
										<Button size="xs" variant={theme.general.shadow === 'hard' ? 'solid' : 'ghost'} onClick={() => setGeneral('shadow', 'hard')}>
											Hard 🧱
										</Button>
									</Flex>
								</SettingRow>

								<SettingRow label="Things badge padding" hint="View / Show / Arrange / Kind controls">
									<ThingsBadgePaddingControl
										value={theme.general.thingsBadgePadding}
										customValue={thingsBadgeCustomPadding}
										onValueChange={(value) => setGeneral('thingsBadgePadding', value)}
										onCustomValueChange={(value) => setGeneral('thingsBadgeCustomPadding', value)}
									/>
								</SettingRow>

								<SettingRow label="Motion" hint="Rainbow + decorative animation">
									<Switch isChecked={theme.general.motion} onChange={(e) => setGeneral('motion', e.target.checked)}></Switch>
								</SettingRow>

								<SettingRow label="Lopu messages 🦄" hint="Where notifications pop up on screen">
									<LopuPositionSelect />
								</SettingRow>

								<SettingRow label="Theme Studio" hint="Full editor: colours, fonts, save + share themes">
									<Button size="xs" variant="outline" onClick={() => navigate('/themes')}>
										Open 🎨
									</Button>
								</SettingRow>

								{hasOverrides && (
									<SettingRow label="Customisations" hint="Back to the selected preset">
										<Button size="xs" variant="outline" onClick={() => resetOverrides()}>
											Reset
										</Button>
									</SettingRow>
								)}
							</Flex>
						</SettingsSection>
						{/* 5 · drawer — mirrors UserSettingsModal's drawer section */}
						<SettingsSection eyebrow="Drawer" description="Choose how the navigation menu looks and behaves.">
							<Flex flexDirection="column">
								<SettingRow label="Opens from" hint="Which edge the drawer slides out from">
									<Flex columnGap={1}>
										<Button size="xs" variant={direction === 'left' ? 'solid' : 'ghost'} onClick={() => setDirection('left')}>
											Left
										</Button>
										<Button size="xs" variant={direction === 'right' ? 'solid' : 'ghost'} onClick={() => setDirection('right')}>
											Right
										</Button>
									</Flex>
								</SettingRow>

								<SettingRow label="Search closes drawer" hint="Close the drawer when opening search">
									<Switch isChecked={searchClosesDrawer} onChange={(e) => setSearchClosesDrawer(e.target.checked)}></Switch>
								</SettingRow>

								<SettingRow label="Top-level items" hint="How many items show before “More”">
									<Flex alignItems="center" columnGap={2} rowGap={2} flexWrap="wrap" justifyContent="flex-end">
										<Button
											size="xs"
											variant="outline"
											onClick={lowerTopLevelLimit}
											isDisabled={!topLevelLimitIsUnlimited && topLevelLimitValue <= 1}
										>
											−
										</Button>
										<Text minWidth="74px" textAlign="center" fontSize="sm">
											{topLevelLimitIsUnlimited ? 'Unlimited' : topLevelLimit}
										</Text>
										<Button size="xs" variant="outline" onClick={raiseTopLevelLimit}>
											+
										</Button>
										<Button size="xs" variant={topLevelLimitIsUnlimited ? 'solid' : 'outline'} onClick={setTopLevelLimitUnlimited}>
											Unlimited
										</Button>
									</Flex>
								</SettingRow>

								<SettingRow label="Menu ordering" hint="Restore the default drag-reordered menu layout">
									<Button size="xs" variant="outline" onClick={handleResetOrdering}>
										Reset
									</Button>
								</SettingRow>
							</Flex>
						</SettingsSection>
						<SettingsSection eyebrow="Close menu after click" description="Choose which navigation items close the drawer on desktop and mobile.">
							<DrawerItemSettings />
						</SettingsSection>
					</Flex>
				)}
				{tab === 'notifications' && (
					<Flex direction="column" gap={4} minW={0}>
						{/* notifications (auth only) — per-type switches for the bell */}
						{user && <NotificationSettingsSection user={user} />}
						{user && (
							<SettingsSection
								eyebrow="Watch recordings 🦄"
								description="Turn private Watch recordings into transcripts, notes and todos, with daily reminders you can pause or complete."
							>
								<Button onClick={() => navigate('/lopu/recordings')}>Manage recording automation</Button>
							</SettingsSection>
						)}
					</Flex>
				)}
				{tab === 'security' && (
					<Flex direction="column" gap={4} minW={0}>
            {workspaceUser?.localOnly && <SettingsSection eyebrow="Device passwords" description="Encrypted passwords and authenticator entries on this device, available offline.">
              <Button as="a" href="/passwords">Open device password manager</Button>
              <Text fontSize="sm">Unlock with a separate device passphrase. Anonymous entries are never uploaded.</Text>
            </SettingsSection>}
						{/* security (auth only) — email 2FA + the reset flow's home */}
						{user && !user.temporary && (
							<SettingsSection
								eyebrow="Security"
								description="Extra checks between a password and a session."
								summary={twoFactorEnabled ? 'Email 2FA enabled' : 'Email 2FA off'}
							>
								<Flex flexDirection="column">
									<SettingRow
										label="Email 2FA 🔐"
										hint={
											user.emailVerified ? 'Logins also need a 6-digit code emailed to you' : 'Verify your email first — codes are delivered there'
										}
									>
										<Switch
											isChecked={twoFactorEnabled}
											isDisabled={!user.emailVerified || twoFactorSaving}
											onChange={(e) => handleTwoFactorToggle(e.target.checked)}
										></Switch>
									</SettingRow>
									<SettingRow label="Password" hint="Rotate it via an emailed single-use link">
										<Button size="xs" variant="outline" onClick={() => navigate('/reset-password')}>
											Reset 🔑
										</Button>
									</SettingRow>
									<Box paddingY={2}>
										<PasskeysManager />
									</Box>
								</Flex>
							</SettingsSection>
						)}
						{/* token minter (auth only) — scoped API tokens for AIs & scripts */}
						{user && (
							<SettingsSection
								eyebrow="Token minter 🪙"
								description="Mint revocable tokens with separate permissions for Things, private agent reporting, or stateless AI text answers. Set an expiry and number of uses before sharing one."
							>
								<TokenMinter key={user.id} userId={user.id} />
							</SettingsSection>
						)}
						{/* Every account gets the same write-only encrypted key/value store as
		    the admin integration console, scoped to that account's private Things.
		    Anchored: the drawer's Lopu → Secure Vault row deep-links #secure-vault. */}
						{(
							<Box id="secure-vault" width="100%" scrollMarginTop="calc(var(--tt-nav-clearance, 54px) + 16px)">
								<SettingsSection
									eyebrow="Secure Vault 🔐"
									description="Encrypted keys, environments and AI provider connections, with a private device vault available without an account."
								>
									<SecureVault />
								</SettingsSection>
							</Box>
						)}
					</Flex>
				)}
				{tab === 'connections' && (
					<Flex direction="column" gap={4} minW={0}>
                <SettingsSection eyebrow="Third-party services" description="Connect multiple accounts and reuse private authorizations across Thingtime.">
                  <Button size="sm" variant="outline" onClick={() => navigate('/connections')}>Manage service accounts</Button>
                </SettingsSection>
						{/* connected apps — grants + everything each app stores */}
						{user && <ConnectedAppsSection userId={user.id} />}
						{/* 3b · linked deployments (auth only) */}
						{user && (
							<SettingsSection
								eyebrow="Linked deployments"
								description="Link your account on another Thingtime deployment (production, develop, a fork…) and keep your data in sync — push, pull, two-way, or per-path rules."
							>
								<LinkedDeployments key={user.id} userId={user.id} />
							</SettingsSection>
						)}
					</Flex>
				)}
				{tab === 'characters' && user && <SettingsSection open eyebrow="Characters" description="Private identities for you and your agents."><CharactersSettings key={user.id} /></SettingsSection>}
				{tab === 'lopu' && (
					<Flex direction="column" gap={4} minW={0}>
						{/* 6 · Lopu — local-first,
            so it works logged out too. Anchored: the drawer's Lopu → Settings
            row deep-links #lopu. */}
						<Box id="lopu" width="100%" scrollMarginTop="calc(var(--tt-nav-clearance, 54px) + 16px)">
							<SettingsSection
								eyebrow="Lopu 🦄"
								description="Your Thingtime assistant: the floating bubble, how its chat window sits, whether its builder edits paint live, its voice, and the model it thinks with."
							>
								<Flex flexDirection="column">
									<LopuSettingsRows
										renderRow={(label, control, hint) => (
											<SettingRow key={label} label={label} hint={hint}>
												{control}
											</SettingRow>
										)}
									/>
									<SettingRow label="Talk to Lopu" hint="The full chat page with every conversation">
										<Button size="xs" variant="outline" onClick={() => navigate('/lopu')}>
											Open 🦄
										</Button>
									</SettingRow>
									<SettingRow label="Voice mode" hint="Talk to Lopu hands-free — spoken replies and transcribe mode live here too">
										<Button size="xs" variant="outline" onClick={() => navigate('/lopu/voice')}>
											Open 🎙️
										</Button>
									</SettingRow>
								</Flex>
							</SettingsSection>
						</Box>
						<SettingsSection eyebrow="Lopu prompt" description="Shared guidance and your personal instructions.">
							<LopuPromptSettings key={user?.id ?? 'anonymous'} userId={user?.accountKind !== 'service' ? user?.id : undefined} />
						</SettingsSection>
					</Flex>
				)}
				{tab === 'ai-waterfalls' && (
					<SettingsSection eyebrow="Saved AI waterfalls" description="Private, reusable AI model and endpoint configurations.">
						{user && !user.temporary ? (
							<SavedAiWaterfallsSettings key={user.id} userId={user.id} />
						) : (
							<Text>Sign in to save and manage AI waterfalls.</Text>
						)}
					</SettingsSection>
				)}
				{tab === 'admin' && (
					<Flex direction="column" gap={4} minW={0}>
						{/* admin (admins only) */}
						{user?.isAdmin && (
							<SettingsSection eyebrow="Admin" description="Global controls — AI conflict resolution, rate limits, and admin access.">
								<AdminPanel />
							</SettingsSection>
						)}
					</Flex>
				)}
				{!user && ['profile', 'history', 'notifications', 'security', 'connections'].includes(tab) && (
					<SettingsSection eyebrow={tab} description="Sign in to manage these account settings.">
						<Button onClick={() => navigate('/login')}>Log in</Button>
					</SettingsSection>
				)}
				{tab === 'admin' && !user?.isAdmin && <Text>Admin settings are available to administrators.</Text>}
			</Box>
		</Flex>
	);
};

type SettingsEntry = { has: boolean; body: React.ReactNode; summary?: string; title?: string; rows?: SettingRowModel[] };

// Builder Thingtime: this category's Builder page (schemas/thingtimeApp/
// settingsPageComponents.ts, or the viewer's own copy) in place of the native
// list, with each section's native controls in its slot.
function SettingsBuilderPage(props: {
	tab: SettingsTab;
	tabs: readonly { id: SettingsTab; label: string }[];
	entries: Record<string, SettingsEntry>;
	signIn: boolean;
	adminOnly: boolean;
	onTabChange: (tab: SettingsTab) => void;
	onLogin: () => void;
}) {
	const { tab, tabs, entries, signIn, adminOnly, onTabChange, onLogin } = props;
	const has = Object.fromEntries(Object.entries(entries).map(([id, entry]) => [id, entry.has]));
	// A part since split into sections shows (in a page saved before) while any of them does.
	for (const [id, split] of Object.entries(SETTINGS_SPLIT_PARTS)) has[id] = split.sections.some((section) => !!entries[section]?.has);
	// Every category's, so the Builder canvas can show any settings page with this viewer's data.
	const scope: ShellSettingsScope = {
		tabs: tabs.map(({ id, label }) => ({ id, label, href: settingsTabHref(id) })),
		has: { ...has, signIn, adminOnly },
		line: Object.assign({}, ...SETTINGS_TABS.map(({ id }) => settingsHairlines(id, has))),
		summary: Object.fromEntries(Object.entries(entries).flatMap(([id, entry]) => (entry.summary === undefined ? [] : [[id, entry.summary]]))),
		title: Object.fromEntries(Object.entries(entries).flatMap(([id, entry]) => (entry.title === undefined ? [] : [[id, entry.title]]))),
		rows: Object.fromEntries(Object.entries(entries).flatMap(([id, entry]) => (entry.rows ? [[id, settingRowFields(id, entry.rows)]] : [])))
	};
	// A rows section's own slot is for a page saved before its row templates:
	// that page draws the whole native section there (only its rows when it
	// was a section, whose title the page already draws). So does the slot of
	// a part since split into sections (Builder and this device).
	const whole = (id: string) => {
		const entry = entries[id];
		const item = settingsPageItem(id);
		if (!entry?.rows || (item && 'bodySlot' in item)) return entry?.body;
		return <SettingRowsSection key={id} id={id} section={{ summary: entry.summary, title: entry.title, rows: entry.rows }} />;
	};
	const parts = Object.fromEntries([
		...SETTINGS_PAGE_ITEMS[tab].map(({ id }) => [settingsSlotName(id), whole(id)]),
		...Object.entries(SETTINGS_SPLIT_PARTS)
			.filter(([, split]) => split.tab === tab)
			.map(([id, split]) => [settingsSlotName(id), <>{split.sections.map((section) => (entries[section]?.has ? whole(section) : null))}</>])
	]);
	return (
		<ShellPageHost
			key={tab}
			page={`settings-${tab}`}
			scope={{ settings: scope }}
			parts={parts}
			keyedParts={{
				'settings-row': (key) => settingRowByKey(entries, key)?.node,
				'settings-row-control': (key) => settingRowByKey(entries, key)?.control
			}}
			handlers={{
				'settings.switch': ({ input }) => {
					if (typeof input.section === 'string') toggleSettingRow(entries[input.section]?.rows, input.id);
				},
				'settings.tab': ({ input }) => {
					const next = SETTINGS_TABS.find((item) => item.id === input.id);
					if (next) onTabChange(next.id);
				},
				'settings.login': () => onLogin()
			}}
		/>
	);
}

// Collapsed by default; opening its section lists the account's layouts (a
// user action, not a background refresh).
function DrawerLayoutsBody() {
	return <SectionOpen>{(open) => <DrawerLayoutSettings open={open} />}</SectionOpen>;
}
