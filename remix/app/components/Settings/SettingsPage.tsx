import React from 'react';
import { Box } from '@chakra-ui/react';
import { Navigate, useLocation, useNavigate, useParams } from 'react-router';
import { SettingsContent } from './SettingsContent';
import { SettingsFrame } from './SettingsFrame';
import { resolveSettingsTab, settingsTabHref } from './settingsTabs';
import { useCurrentUser } from '~/hooks/useCurrentUser';

// The platform account's settings are Admin. Its panels load only on that page.
const PlatformSettings = React.lazy(() => import('~/components/Admin/AdminDashboard').then((module) => ({ default: module.AdminDashboard })));

/**
 * The one settings page. `account` (the default) is the signed-in person's own
 * settings; `platform` is the settings of the platform account, which
 * administrators read and change.
 */
export const SettingsPage = ({ scope = 'account' }: { scope?: 'account' | 'platform' }) => {
	const location = useLocation();
	const { tab: routeTab } = useParams();
	const navigate = useNavigate();
	const user = useCurrentUser();
	if (scope === 'platform') {
		return (
			// empty fallback, never a spinner: the page paints as soon as its code arrives
			<React.Suspense fallback={<Box minHeight="100vh" />}>
				<PlatformSettings />
			</React.Suspense>
		);
	}
	const tab = resolveSettingsTab(routeTab || new URLSearchParams(location.search).get('tab'), location.hash);
	// Older links to the Admin category open the platform account's settings.
	if (tab === 'admin') return <Navigate replace to={location.hash.startsWith('#lopu-') ? `/admin/ai${location.hash}` : settingsTabHref(tab)} />;
	return (
		<SettingsFrame account={user && !user.temporary ? `@${user.username}` : 'Thingtime'} title="Settings">
			<SettingsContent tab={tab} onTabChange={(next) => navigate(settingsTabHref(next))} />
		</SettingsFrame>
	);
};
