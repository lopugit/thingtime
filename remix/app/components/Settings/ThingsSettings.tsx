import React from 'react';
import { Switch, Text } from '@chakra-ui/react';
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
import { SettingsSection, SettingRow } from './SettingsSection';
export function ThingsSettings() {
	const user = useCurrentUser();
	const { enabled: builderEnabled, setEnabled: setBuilderEnabled } = useCurrentPageBuilder();
	const mobile = supportsMobileDevice();
	const available = mobile || Boolean(getElectronBridge()?.nodeGetStatus);
	const devices = useDeviceStore({ userId: user?.id, enabled: available && !!user && !user.temporary && user.accountKind === 'user' });
	const ids = React.useMemo(() => devices.devices.flatMap((device) => (device.summary?.id ? [device.summary.id] : [])), [devices.devices]);
	const node = useLocalThingtimeNode(null, devices.refreshList, devices.loading ? undefined : ids);
	const [localOpen, setLocalOpen] = React.useState(false);
	const [dismissed, setDismissed] = useNodePanelPreference(user?.id);
	return (
		<>
			{user && (
				<SettingsSection eyebrow="Builder" summary={builderEnabled ? 'On' : 'Off'}>
					<SettingRow label="Builder mode" hint="Show layout editing controls throughout Thingtime in this browser.">
						<Switch aria-label="Builder mode" isChecked={builderEnabled} onChange={event => setBuilderEnabled(event.target.checked)} />
					</SettingRow>
				</SettingsSection>
			)}
			<SettingsSection eyebrow={mobile ? "This device" : "This Mac"} description="Local connection, folder access and privacy settings." open={localOpen} onToggle={setLocalOpen} summary={node.available ? node.pairedToCurrentAccount ? "Paired to this account" : "Connection settings available" : "Desktop connection unavailable"}>
                {mobile && user?.id && !user.temporary && user.accountKind === 'user' ? <MobileDeviceSetupCard ownerId={user.id} onPaired={devices.refreshList} /> : null}
				{node.available ? (
					<>
						<LocalNodeSetupCard state={node} controlFor={node.controlFor} onAction={node.executeAction} onRefresh={node.refresh} />
                        {user?.id ? <DesktopFolderAccess active={localOpen} ownerId={user.id} pairedDeviceIds={node.pairedDeviceIds} ownedDeviceIds={ids} /> : null}
						<SettingRow
							label="Show connection panel on Things"
							hint="When off, the panel returns whenever the node or its permissions need attention."
						>
							<Switch aria-label="Show connection panel on Things" isChecked={!dismissed} onChange={(event) => setDismissed(!event.target.checked)} />
						</SettingRow>
					</>
				) : mobile ? null : (
					<Text fontSize="sm">Open Thingtime Desktop on your Mac to manage its local node and privacy access.</Text>
				)}
			</SettingsSection>
		</>
	);
}
