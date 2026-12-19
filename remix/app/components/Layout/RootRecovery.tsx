import { useEffect } from 'react';
import { useLocation, useRevalidator, useRouteError } from 'react-router';
import { subscribeBackgroundRefresh } from '../../hooks/backgroundRefresh';
import { startSessionRecovery } from '../../utils/sessionRecovery';
import { isStaleChunkLoadError } from '../../utils/staleChunkRecovery';
import { DesktopConnectionRecovery } from '../Settings/DesktopConnectionRecovery';

/** Deliberately outside account/theme providers: no old user content, error
 * payload, stack trace, URL query, or cached profile belongs on this screen. */
export const RootRecovery = ({ refreshing = false }: { refreshing?: boolean }) => {
	const revalidator = useRevalidator();
	const { pathname, search, hash } = useLocation();
	// A screen's code was replaced by a deploy and the one guarded reload did
	// not fix it: the session is fine, so say what happened and offer a reload.
	// The session back-off below still runs.
	const routeError = useRouteError();
	const newVersion = !refreshing && isStaleChunkLoadError(routeError);
	useEffect(() => {
		if (refreshing) return;
		return startSessionRecovery({
			search,
			storage: () => window.sessionStorage,
			reload: () => window.location.reload(),
			subscribe: subscribeBackgroundRefresh
		});
	}, [refreshing, pathname, search, hash]);
	const busy = refreshing || revalidator.state !== 'idle';
	return (
		<main
			style={{
				minHeight: '100dvh',
				boxSizing: 'border-box',
				display: 'grid',
				placeItems: 'center',
				padding: '24px',
				background: '#fafafa',
				color: '#202020',
				fontFamily: 'system-ui, sans-serif'
			}}
		>
			<style>{'body { margin: 0; }'}</style>
			<section aria-labelledby="root-recovery-title" style={{ width: '100%', maxWidth: 440, overflowWrap: 'anywhere' }}>
				<p style={{ fontSize: 14 }}>Thingtime</p>
				<h1 id="root-recovery-title" style={{ fontSize: 26, lineHeight: 1.25 }}>
					{refreshing ? 'Refreshing your session' : newVersion ? 'A newer version of Thingtime is available' : 'We couldn’t load your session'}
				</h1>
				<p role="status" style={{ lineHeight: 1.6 }}>
					{refreshing
						? 'Your previous view is hidden while we check your current session.'
						: newVersion
						? 'Part of this page changed in an update. Reload to get the newest version.'
						: 'We’ll check your connection in the background and reload this page when your session is available. Your changes haven’t been repeated.'}
				</p>
				{newVersion && (
					<div style={{ marginTop: 24 }}>
						<button
							type="button"
							onClick={() => window.location.reload()}
							style={{
								font: 'inherit',
								minHeight: 44,
								padding: '10px 20px',
								borderRadius: 'var(--tt-radius-sm, 8px)',
								border: 0,
								background: '#202020',
								color: '#fff',
								cursor: 'pointer'
							}}
						>
							Reload
						</button>
					</div>
				)}
				{!refreshing && !newVersion && (
					<div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'center', marginTop: 24 }}>
						<button
							type="button"
							disabled={busy}
							onClick={() => {
								void revalidator.revalidate();
							}}
							style={{
								font: 'inherit',
								minHeight: 44,
								padding: '10px 20px',
								borderRadius: 'var(--tt-radius-sm, 8px)',
								border: 0,
								background: '#202020',
								color: '#fff',
								cursor: busy ? 'wait' : 'pointer'
							}}
						>
							{busy ? 'Trying again…' : 'Try again'}
						</button>
						<button
							type="button"
							onClick={() => window.location.reload()}
							style={{
								font: 'inherit',
								minHeight: 44,
								padding: '10px',
								border: 0,
								background: 'none',
								textDecoration: 'underline',
								cursor: 'pointer'
							}}
						>
							Reload page
						</button>
					</div>
				)}
				{!refreshing && !newVersion && <DesktopConnectionRecovery />}
			</section>
		</main>
	);
};
