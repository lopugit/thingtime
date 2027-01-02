import React from 'react';
import { Box, Button, Flex, FormControl, FormLabel, Input, Spinner, Text } from '@chakra-ui/react';

import { CredentialImport, useCredentialAuthority } from '~/components/CredentialImport/CredentialImport';
import { SettingsSection } from '~/components/Settings/SettingsSection';
import { VaultReveal } from '~/components/Settings/VaultReveal';

import { ADMIN_SECRET_USES, adminSecretIsBundle, adminSecretUse } from './adminSecretUses';
import { useAdminIntegrations } from './useAdminIntegrations';

const NAMES_ID = 'admin-secret-names';

export const EnvironmentSecrets = () => {
	const authority = useCredentialAuthority();
	return authority.authorized ? <Secrets key={authority.key} environment={authority.environment} /> : null;
};

const Secrets = ({ environment }: { environment: string }) => {
	const { metadata, refreshing, failed, busy, refresh, changed, act } = useAdminIntegrations();
	const [name, setName] = React.useState('');
	const [value, setValue] = React.useState('');
	const [replacing, setReplacing] = React.useState<string | null>(null);
	const [replacement, setReplacement] = React.useState('');
	const secrets = [...(metadata?.secrets ?? [])].sort((a, b) => a.label.localeCompare(b.label));
	const label = name.trim();
	const use = adminSecretUse(label);
	const taken = secrets.some((secret) => secret.label === label);
	const ready = metadata?.vaultConfigured === true;

	return (
		<SettingsSection
			eyebrow="Secrets"
			description="Keys and tokens the server uses. A change works straight away. Showing a value asks for your password or passkey."
			summary={metadata ? `${ready ? `${secrets.length} saved` : 'Vault not set up'}${environment ? ` · ${environment}` : ''}` : undefined}
		>
			{metadata && !ready ? (
				<Text fontSize="sm" role="alert">
					Set <code>THINGTIME_ADMIN_VAULT_KEY</code> on this server to save secrets. Use its own random 32-byte base64url key.
				</Text>
			) : null}
			{refreshing && !metadata ? <Spinner size="xs" role="status" aria-label="Loading secrets" /> : null}
			{failed ? (
				<Flex alignItems="center" gap={2} flexWrap="wrap">
					<Text fontSize="sm" role="alert">
						Secrets could not be loaded.
					</Text>
					<Button variant="outline" onClick={() => void refresh()}>
						Try again
					</Button>
				</Flex>
			) : null}

			<Flex
				as="form"
				autoComplete="off"
				gap={3}
				align={{ base: 'stretch', md: 'flex-end' }}
				direction={{ base: 'column', md: 'row' }}
				onSubmit={async (event: React.FormEvent) => {
					event.preventDefault();
					if (!ready || !label || !value || taken || busy) return;
					if (await act('create', { action: 'create-secret', label, value }, 'Secret saved')) {
						setName('');
						setValue('');
					}
				}}
			>
				<FormControl flex="1">
					<FormLabel fontSize="xs">Name</FormLabel>
					<Input list={NAMES_ID} value={name} maxLength={96} spellCheck={false} onChange={(event) => setName(event.target.value)} />
					<datalist id={NAMES_ID}>
						{[...ADMIN_SECRET_USES]
							.filter(([known]) => !secrets.some((secret) => secret.label === known))
							.map(([known, purpose]) => (
								<option key={known} value={known}>
									{purpose}
								</option>
							))}
					</datalist>
				</FormControl>
				<FormControl flex="1">
					<FormLabel fontSize="xs">Value</FormLabel>
					<Input type="password" autoComplete="new-password" value={value} onChange={(event) => setValue(event.target.value)} />
				</FormControl>
				<Button type="submit" flexShrink={0} my="2px" isLoading={busy === 'create'} isDisabled={!ready || !label || !value || taken || !!busy}>
					Add secret
				</Button>
			</Flex>
			<Text fontSize="xs" color="var(--tt-text, #5a5a66)" role="status">
				{taken
					? 'That name is already saved. Use Replace on its row.'
					: use
					? `Used by ${use}.`
					: 'For a file, or a value with line breaks, use Import a file below.'}
			</Text>

			<Box>
				{secrets.map((secret) => (
					<Box key={secret.id} py={3} _notFirst={{ borderTop: '1px solid var(--tt-border-light, #f0f0f2)' }}>
						<Flex gap={2} align="center" wrap="wrap">
							<Box flex={{ base: '1 0 100%', md: '1' }} minW={0} overflowWrap="anywhere">
								<Text fontWeight={600} fontSize="sm">
									{secret.label}
								</Text>
								<Text fontSize="xs" color="var(--tt-text, #5a5a66)">
									{[adminSecretUse(secret.label), `updated ${new Date(secret.updatedAt).toLocaleDateString()}`].filter(Boolean).join(' · ')}
								</Text>
							</Box>
							<Flex gap={1} wrap="wrap" ml={{ base: -3, md: 0 }}>
								<VaultReveal vault="admin" id={secret.id} label={secret.label} />
								{adminSecretIsBundle(secret.label) ? null : (
									<Button
										variant="ghost"
										aria-label={`Replace ${secret.label}`}
										aria-expanded={replacing === secret.id}
										isDisabled={!!busy}
										onClick={() => {
											setReplacing(replacing === secret.id ? null : secret.id);
											setReplacement('');
										}}
									>
										Replace
									</Button>
								)}
								<Button
									variant="ghost"
									aria-label={`Delete ${secret.label}`}
									isLoading={busy === `delete:${secret.id}`}
									isDisabled={!!busy}
									onClick={() => {
										const uses = adminSecretUse(secret.label);
										if (window.confirm(`Delete ${secret.label}?${uses ? ` ${uses} stops working until it is saved again.` : ''} This cannot be undone.`))
											void act(`delete:${secret.id}`, { action: 'delete-secret', id: secret.id }, 'Secret deleted');
									}}
								>
									Delete
								</Button>
							</Flex>
						</Flex>
						{replacing === secret.id ? (
							<Flex
								as="form"
								mt={3}
								gap={2}
								wrap="wrap"
								onSubmit={async (event: React.FormEvent) => {
									event.preventDefault();
									if (!replacement || busy) return;
									if (await act(`replace:${secret.id}`, { action: 'replace-secret', id: secret.id, value: replacement }, 'Secret replaced')) {
										setReplacing(null);
										setReplacement('');
									}
								}}
							>
								<Input
									flex="1"
									minW="160px"
									type="password"
									autoComplete="new-password"
									aria-label={`New value for ${secret.label}`}
									placeholder="New value"
									value={replacement}
									onChange={(event) => setReplacement(event.target.value)}
								/>
								<Button type="submit" variant="outline" my="2px" isLoading={busy === `replace:${secret.id}`} isDisabled={!replacement || !!busy}>
									Save new value
								</Button>
							</Flex>
						) : null}
					</Box>
				))}
				{ready && !secrets.length ? <Text fontSize="sm">No secrets saved yet.</Text> : null}
			</Box>

			{metadata ? (
				<SettingsSection eyebrow="Import a file" description="Save a provider's sign-in file or a longer key. You check the details before it is saved.">
					<CredentialImport vaultConfigured={metadata.vaultConfigured} onImported={changed} />
				</SettingsSection>
			) : null}
		</SettingsSection>
	);
};
