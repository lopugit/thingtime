import React from 'react';
import { getElectronBridge, selectedDesktopApiOrigin } from '~/utils/electronBridge';
import { releasedCapabilityForPage, type ReleasedBuilderApp } from './releasedBuilderApps';

const hosts = {
	'node.local-ai-proxy': React.lazy(() => import('~/components/Settings/LocalAIProxySettings').then(module => ({ default: module.LocalAIProxyCapability })))
} satisfies Record<ReleasedBuilderApp['capability'], React.ComponentType<{ children: React.ReactNode; enabled: boolean }>>;

/** The release admission belongs to the host, never the public blocks.
 * Unknown pages, copies and ephemeral previews cannot bind native context. */
export function ReleasedBuilderCapability({ page, enabled, children }: {
	page: Parameters<typeof releasedCapabilityForPage>[0];
	enabled: boolean;
	children: React.ReactNode;
}) {
	const authority = useBuilderAccountOrigin();
	const capability = releasedCapabilityForPage(page, authority);
	if (!capability) return <>{children}</>;
	const Host = hosts[capability];
	return <React.Suspense fallback={children}><Host enabled={enabled}>{children}</Host></React.Suspense>;
}

export function useBuilderAccountOrigin(): string | null {
	const bridge = getElectronBridge();
	const [authority, setAuthority] = React.useState<string | null>(null);
	React.useEffect(() => {
		const controller = new AbortController();
		if (!bridge?.getInfo) {
			setAuthority(window.location.origin);
			return () => controller.abort();
		}
		void bridge.getInfo().then(info => {
			if (!controller.signal.aborted) setAuthority(selectedDesktopApiOrigin(window.location.origin, info));
		}).catch(() => {});
		return () => controller.abort();
	}, [bridge]);

	return authority;
}
