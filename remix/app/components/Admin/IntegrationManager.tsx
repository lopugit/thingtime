import { SettingsSection } from '~/components/Settings/SettingsSection';
import React from 'react';
import { useCredentialAuthority } from '~/components/CredentialImport/CredentialImport';
import { Box, Button, Checkbox, Flex, Input, Select, Text } from '@chakra-ui/react';

import { useAdminIntegrations, type EndpointRow } from './useAdminIntegrations';

type VercelEnvironmentDraft = {
	endpointId: string;
	project: string;
	key: string;
	value: string;
	target: 'production' | 'preview' | 'development';
	teamId: string;
};

const MONO = 'var(--tt-font-mono, ui-monospace, Menlo, monospace)';

const eyebrow = {
	fontFamily: MONO,
	fontSize: '10px',
	fontWeight: 600,
	letterSpacing: '0.08em',
	textTransform: 'uppercase' as const,
	color: 'var(--tt-muted, #9a9aa6)'
};

// Status dot colors for the endpoint write-mode chip (house pattern: token
// dot + mono uppercase label).
const WRITE_MODE_DOT: Record<EndpointRow['writeMode'], string> = {
	none: 'var(--tt-faint, #b6b6c0)',
	'create-only': 'var(--tt-positive, #2f8f4f)',
	write: 'var(--tt-warning, #ffbc48)'
};

const emptyEndpoint = (): Omit<EndpointRow, 'id'> => ({
	label: '',
	provider: 'vercel',
	origin: 'https://api.vercel.com',
	secretId: '',
	allowedPathPrefixes: ['/v9/projects', '/v10/projects'],
	allowRead: true,
	writeMode: 'create-only'
});

// Which outside addresses a saved secret may call, and what was called. The
// secrets themselves are on the Environments tab.
export const IntegrationManager = () => {
	const authority = useCredentialAuthority();
	return authority.authorized ? <IntegrationManagerScope key={authority.key} /> : null;
};

const IntegrationManagerScope = () => {
	const { metadata, failed, busy, refresh, act: action } = useAdminIntegrations();
	const secrets = metadata?.secrets ?? [];
	const endpoints = metadata?.endpoints ?? [];
	const audit = metadata?.audit ?? [];
	const [draft, setDraft] = React.useState<Omit<EndpointRow, 'id'>>(emptyEndpoint);
	const [editingId, setEditingId] = React.useState<string | null>(null);
	const [vercelEnvironment, setVercelEnvironment] = React.useState<VercelEnvironmentDraft>({
		endpointId: '',
		project: '',
		key: '',
		value: '',
		target: 'production',
		teamId: ''
	});

	const saveEndpoint = async () => {
		const response = await action(
			'endpoint',
			{ action: 'save-endpoint', endpoint: editingId ? { ...draft, id: editingId } : draft },
			editingId ? 'Endpoint policy updated ✨' : 'Endpoint policy saved ✨'
		);
		if (response) {
			setDraft(emptyEndpoint());
			setEditingId(null);
		}
	};

	const editEndpoint = (endpoint: EndpointRow) => {
		setEditingId(endpoint.id);
		setDraft({
			label: endpoint.label,
			provider: endpoint.provider,
			origin: endpoint.origin,
			secretId: endpoint.secretId,
			allowedPathPrefixes: endpoint.allowedPathPrefixes,
			allowRead: endpoint.allowRead,
			writeMode: endpoint.writeMode
		});
	};

	const createVercelEnvironment = async () => {
		const endpoint = endpoints.find((item) => item.id === vercelEnvironment.endpointId);
		if (!endpoint || endpoint.provider !== 'vercel' || endpoint.writeMode !== 'create-only') return;
		const query = vercelEnvironment.teamId ? { teamId: vercelEnvironment.teamId } : undefined;
		const response = await action(
			'vercel-create',
			{
				action: 'proxy',
				endpointId: endpoint.id,
				operation: 'create',
				path: `/v10/projects/${encodeURIComponent(vercelEnvironment.project)}/env`,
				query,
				body: {
					key: vercelEnvironment.key,
					value: vercelEnvironment.value,
					target: [vercelEnvironment.target],
					type: 'sensitive'
				}
			},
			'New Vercel environment variable created ✨'
		);
		if (response) setVercelEnvironment((previous) => ({ ...previous, key: '', value: '' }));
	};

	const createOnlyVercelEndpoints = endpoints.filter((endpoint) => endpoint.provider === 'vercel' && endpoint.writeMode === 'create-only');

	return (
		<Flex flexDirection="column" rowGap={3}>
			{failed ? (
				<Flex alignItems="center" gap={2} flexWrap="wrap">
					<Text fontSize="sm" role="alert">
						Integrations could not be loaded.
					</Text>
					<Button variant="outline" onClick={() => void refresh()}>
						Try again
					</Button>
				</Flex>
			) : null}
			<SettingsSection
				eyebrow="Allowed endpoints"
				description="The outside addresses a secret from the Environments tab may call, and whether it may read or write there."
				summary={metadata ? `${endpoints.length} allowed` : undefined}
			>
				<Flex flexDirection="column" rowGap={2} padding={3} borderRadius="var(--tt-radius-sm, 8px)" background="var(--tt-surface-alt, #f5f5f7)">
					<Flex columnGap={2} rowGap={2} flexWrap="wrap">
						<Input
							size="sm"
							flex="1 1 190px"
							value={draft.label}
							onChange={(event) => setDraft((previous) => ({ ...previous, label: event.target.value }))}
							placeholder="Endpoint label"
							aria-label="Endpoint label"
						/>
						<Select
							size="sm"
							width="150px"
							value={draft.provider}
							onChange={(event) =>
								setDraft((previous) => ({
									...previous,
									provider: event.target.value as EndpointRow['provider'],
									origin: event.target.value === 'vercel' ? 'https://api.vercel.com' : previous.origin,
									writeMode: event.target.value === 'vercel' ? previous.writeMode : 'none'
								}))
							}
							aria-label="Endpoint provider"
						>
							<option value="vercel">Vercel</option>
							<option value="generic">Generic read / full write</option>
						</Select>
						<Select
							size="sm"
							flex="1 1 190px"
							value={draft.secretId}
							onChange={(event) => setDraft((previous) => ({ ...previous, secretId: event.target.value }))}
							aria-label="Endpoint secret"
						>
							<option value="">Choose a secret…</option>
							{secrets.map((secret) => (
								<option value={secret.id} key={secret.id}>
									{secret.label}
								</option>
							))}
						</Select>
					</Flex>
					<Input
						size="sm"
						value={draft.origin}
						onChange={(event) => setDraft((previous) => ({ ...previous, origin: event.target.value }))}
						isReadOnly={draft.provider === 'vercel'}
						placeholder="https://allowed-provider.example"
						aria-label="Endpoint origin"
					/>
					<Input
						size="sm"
						value={draft.allowedPathPrefixes.join(', ')}
						onChange={(event) =>
							setDraft((previous) => ({
								...previous,
								allowedPathPrefixes: event.target.value
									.split(',')
									.map((value) => value.trim())
									.filter(Boolean)
							}))
						}
						placeholder="/v9/projects, /v10/projects"
						aria-label="Allowed path prefixes"
					/>
					<Flex alignItems="center" columnGap={3} rowGap={2} flexWrap="wrap">
						<Checkbox
							size="sm"
							isChecked={draft.allowRead}
							onChange={(event) => setDraft((previous) => ({ ...previous, allowRead: event.target.checked }))}
						>
							Read through proxy
						</Checkbox>
						<Select
							size="sm"
							width="210px"
							value={draft.writeMode}
							onChange={(event) => setDraft((previous) => ({ ...previous, writeMode: event.target.value as EndpointRow['writeMode'] }))}
							aria-label="Endpoint write permission"
						>
							<option value="none">No writes</option>
							<option value="create-only" disabled={draft.provider !== 'vercel'}>
								Create new items only (Vercel)
							</option>
							<option value="write">Full writes (PATCH only)</option>
						</Select>
						<Button
							marginLeft="auto"
							size="sm"
							isLoading={busy === 'endpoint'}
							isDisabled={!metadata?.vaultConfigured || !draft.label || !draft.secretId}
							onClick={saveEndpoint}
						>
							{editingId ? 'Update endpoint' : 'Save endpoint'}
						</Button>
						{editingId ? (
							<Button
								size="sm"
								variant="ghost"
								onClick={() => {
									setEditingId(null);
									setDraft(emptyEndpoint());
								}}
							>
								Cancel edit
							</Button>
						) : null}
					</Flex>
					<Text fontSize="xs" color="var(--tt-muted, #9a9aa6)">
						Create-only checks the current Vercel project env list and never issues PATCH. Generic create-only is refused because the proxy cannot
						honestly promise conditional creation for an arbitrary provider.
					</Text>
				</Flex>
				<Flex flexDirection="column" rowGap={1}>
					{endpoints.length ? (
						endpoints.map((endpoint) => (
							<Flex
								key={endpoint.id}
								alignItems="center"
								padding={2}
								columnGap={2}
								borderRadius="var(--tt-radius-sm, 8px)"
								background="var(--tt-surface-alt, #f5f5f7)"
							>
								<Box minWidth={0} flex="1">
									<Text fontSize="sm" fontWeight={600} color="var(--tt-ink, #16161a)" noOfLines={1}>
										{endpoint.label}
									</Text>
									<Text fontFamily={MONO} fontSize="xs" color="var(--tt-muted, #9a9aa6)" noOfLines={1}>
										{endpoint.origin} · {endpoint.allowRead ? 'read' : 'no read'} · {endpoint.writeMode}
									</Text>
								</Box>
								<Flex alignItems="center" columnGap={1.5} flexShrink={0}>
									<Box width="7px" height="7px" borderRadius="2px" background={WRITE_MODE_DOT[endpoint.writeMode]} />
									<Text
										fontFamily={MONO}
										fontSize="10px"
										fontWeight={600}
										letterSpacing="0.06em"
										textTransform="uppercase"
										color="var(--tt-muted, #9a9aa6)"
									>
										{endpoint.writeMode}
									</Text>
								</Flex>
								<Button size="xs" variant="outline" onClick={() => editEndpoint(endpoint)}>
									Edit
								</Button>
								<Button
									size="xs"
									variant="outline"
									isLoading={busy === endpoint.id}
									onClick={() => action(endpoint.id, { action: 'delete-endpoint', id: endpoint.id }, 'Endpoint deleted')}
								>
									Delete
								</Button>
							</Flex>
						))
					) : (
						<Text fontSize="xs" color="var(--tt-muted, #9a9aa6)">
							No endpoints allowed yet.
						</Text>
					)}
				</Flex>
			</SettingsSection>

			{createOnlyVercelEndpoints.length ? (
				<SettingsSection eyebrow="Add a variable to another Vercel project" description="Uses an allowed Vercel endpoint. Variables for this server are on the Environments tab.">
					<Flex
						flexDirection="column"
						rowGap={2}
						padding={3}
						borderRadius="var(--tt-radius-sm, 8px)"
						background="var(--tt-positive-soft, rgba(88, 202, 112, 0.14))"
					>
						<Text fontSize="xs" color="var(--tt-text, #5a5a66)">
							This is intentionally create-only: Thingtime checks the remote project first and never sends PATCH or an upsert request. The value
							is sent once to Vercel and is not kept in this form.
						</Text>
						<Flex columnGap={2} rowGap={2} flexWrap="wrap">
							<Select
								size="sm"
								flex="1 1 200px"
								value={vercelEnvironment.endpointId}
								onChange={(event) => setVercelEnvironment((previous) => ({ ...previous, endpointId: event.target.value }))}
								aria-label="Vercel create-only endpoint"
							>
								<option value="">Select endpoint…</option>
								{createOnlyVercelEndpoints.map((endpoint) => (
									<option value={endpoint.id} key={endpoint.id}>
										{endpoint.label}
									</option>
								))}
							</Select>
							<Input
								size="sm"
								flex="1 1 180px"
								value={vercelEnvironment.project}
								onChange={(event) => setVercelEnvironment((previous) => ({ ...previous, project: event.target.value }))}
								placeholder="Vercel project ID or name"
								aria-label="Vercel project"
							/>
						</Flex>
						<Flex columnGap={2} rowGap={2} flexWrap="wrap">
							<Input
								size="sm"
								flex="1 1 180px"
								value={vercelEnvironment.key}
								onChange={(event) => setVercelEnvironment((previous) => ({ ...previous, key: event.target.value }))}
								placeholder="Environment variable name"
								aria-label="Vercel environment variable name"
							/>
							<Input
								size="sm"
								flex="1 1 200px"
								type="password"
								value={vercelEnvironment.value}
								onChange={(event) => setVercelEnvironment((previous) => ({ ...previous, value: event.target.value }))}
								placeholder="New sensitive value"
								aria-label="Vercel environment variable value"
								autoComplete="off"
							/>
						</Flex>
						<Flex columnGap={2} rowGap={2} flexWrap="wrap" alignItems="center">
							<Select
								size="sm"
								width="170px"
								value={vercelEnvironment.target}
								onChange={(event) =>
									setVercelEnvironment((previous) => ({ ...previous, target: event.target.value as VercelEnvironmentDraft['target'] }))
								}
								aria-label="Vercel environment target"
							>
								<option value="production">Production</option>
								<option value="preview">Preview</option>
								<option value="development">Development</option>
							</Select>
							<Input
								size="sm"
								flex="1 1 150px"
								value={vercelEnvironment.teamId}
								onChange={(event) => setVercelEnvironment((previous) => ({ ...previous, teamId: event.target.value }))}
								placeholder="Optional Vercel team ID"
								aria-label="Vercel team ID"
							/>
							<Button
								size="sm"
								marginLeft="auto"
								isLoading={busy === 'vercel-create'}
								isDisabled={
									!metadata?.vaultConfigured ||
									!vercelEnvironment.endpointId ||
									!vercelEnvironment.project ||
									!vercelEnvironment.key ||
									!vercelEnvironment.value
								}
								onClick={createVercelEnvironment}
							>
								Create new sensitive variable
							</Button>
						</Flex>
					</Flex>
				</SettingsSection>
			) : null}

			<SettingsSection
				eyebrow="Recent calls"
				description="The latest calls made through the allowed endpoints."
				summary={metadata ? `${audit.length} calls` : undefined}
			>
				{audit.length ? (
					<Flex flexDirection="column" rowGap={1}>
						{audit.slice(0, 12).map((row) => (
							<Text key={row.id} fontFamily={MONO} fontSize="xs" color="var(--tt-text, #5a5a66)">
								{new Date(row.createdAt).toLocaleString()} · {row.operation.toUpperCase()} {row.path} · {row.status} · {row.outcome}
							</Text>
						))}
					</Flex>
				) : (
					<Text fontSize="xs" color="var(--tt-muted, #9a9aa6)">
						No calls yet.
					</Text>
				)}
			</SettingsSection>
		</Flex>
	);
};
