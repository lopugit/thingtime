import React from 'react';
import { Text } from '@chakra-ui/react';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { MobileDeviceSetupCard } from '~/components/Devices/MobileDeviceSetupCard';
import { supportsMobileDevice } from '~/components/Devices/mobileDeviceBridge';
import { DesktopFolderAccess } from '~/components/Devices/DesktopFolderAccess';
import { LocalNodeSetupCard } from '~/components/Devices/LocalNodeSetupCard';
import { useLocalThingtimeNode } from '~/components/Devices/useLocalThingtimeNode';
import { useDeviceStore } from '~/components/Devices/useDeviceStore';
import { useNodePanelPreference } from '~/components/Devices/useNodePanelPreference';
import { getElectronBridge } from '~/utils/electronBridge';
import { useCurrentPageBuilder } from '~/components/Builder/CurrentPageBuilder';
import { SectionOpen } from './SettingsSection';
import type { SettingRowModel, SettingsRowsSection } from './settingsRows';

/** Settings, Things: the Builder section's row (Builder mode for this browser). */
export const useBuilderModeRows = (): SettingsRowsSection => {
	const { enabled, setEnabled } = useCurrentPageBuilder();
	return {
		summary: enabled ? 'On' : 'Off',
		rows: [{ id: 'builderMode', label: 'Builder mode', hint: 'Show layout editing controls throughout Thingtime in this browser.', switch: { checked: enabled, onChange: setEnabled } }]
	};
};

/**
 * Settings, Things: this device's section (This Mac in the desktop app, This
 * device on a phone). The node's cards stay native rows; the connection-panel
 * preference is a switch row. `active`: whether its tab shows, so the node's
 * status and the device list load only then.
 */
export const useThisDeviceRows = (active: boolean): SettingsRowsSection => {
	const user = useCurrentUser();
	const mobile = supportsMobileDevice();
	const available = mobile || Boolean(getElectronBridge()?.nodeGetStatus);
	const account = !!user && !user.temporary && user.accountKind === 'user';
	const devices = useDeviceStore({ userId: user?.id, enabled: active && available && account });
	const ids = React.useMemo(() => devices.devices.flatMap((device) => (device.summary?.id ? [device.summary.id] : [])), [devices.devices]);
	const node = useLocalThingtimeNode(null, devices.refreshList, devices.loading ? undefined : ids, active);
	const [dismissed, setDismissed] = useNodePanelPreference(user?.id);
	const rows: SettingRowModel[] = [];
	if (mobile && user && account) rows.push({ id: 'mobileSetup', node: <MobileDeviceSetupCard ownerId={user.id} onPaired={devices.refreshList} /> });
	if (node.available) {
		rows.push({ id: 'localNode', node: <LocalNodeSetupCard state={node} controlFor={node.controlFor} onAction={node.executeAction} onRefresh={node.refresh} /> });
		if (user?.id) {
			const ownerId = user.id;
			rows.push({
				id: 'folderAccess',
				node: <SectionOpen>{(open) => <DesktopFolderAccess active={open} ownerId={ownerId} pairedDeviceIds={node.pairedDeviceIds} ownedDeviceIds={ids} />}</SectionOpen>
			});
		}
		rows.push({
			id: 'connectionPanel',
			label: 'Show connection panel on Things',
			hint: 'When off, the panel returns whenever the node or its permissions need attention.',
			switch: { checked: !dismissed, onChange: (checked) => setDismissed(!checked) }
		});
	} else if (!mobile) {
		rows.push({ id: 'openDesktop', node: <Text fontSize="sm">Open Thingtime Desktop on your Mac to manage its local node and privacy access.</Text> });
	}
	return { title: mobile ? 'This device' : 'This Mac', rows };
};
