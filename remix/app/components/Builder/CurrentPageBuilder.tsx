import React from 'react';
import { IconButton } from '@chakra-ui/react';
import { Blocks } from 'lucide-react';
import { useLocation } from 'react-router';
import { readLocalCache, writeLocalCache } from '~/hooks/localCache';

const CurrentPageBuilder = React.createContext({
  enabled: false,
  setEnabled: (_enabled: boolean) => {},
  active: false,
  toggle: () => {}
});

/** The root remounts this provider on account changes. Search and hash changes
 * belong to the same page and keep the active editing session. */
export function CurrentPageBuilderProvider({ accountId, children }: { accountId?: string; children: React.ReactNode }) {
  const { pathname } = useLocation();
  const preferenceKey = accountId ? `tt-builder-mode:${accountId}` : null;
  const [enabled, setEnabledState] = React.useState(() => !!preferenceKey && readLocalCache(preferenceKey) === true);
  const [page, setPage] = React.useState({ pathname, active: false });
  if (page.pathname !== pathname) setPage({ pathname, active: false });

  const applyEnabled = React.useCallback((next: boolean, resetPage = false) => {
    setEnabledState(next);
    if (!next || resetPage) setPage(current => ({ ...current, active: false }));
  }, []);
  const setEnabled = React.useCallback((next: boolean) => {
    if (!preferenceKey) return;
    writeLocalCache(preferenceKey, next);
    applyEnabled(next);
  }, [preferenceKey, applyEnabled]);

  React.useEffect(() => {
    if (!preferenceKey) return;
    const sync = (event: StorageEvent) => {
      if (event.storageArea === window.localStorage && (event.key === preferenceKey || event.key === null)) {
        applyEnabled(readLocalCache(preferenceKey) === true, event.newValue !== 'true');
      }
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, [preferenceKey, applyEnabled]);

  const active = enabled && page.pathname === pathname && page.active;
  const toggle = React.useCallback(() => {
    if (enabled) setPage(current => ({ pathname, active: !(current.pathname === pathname && current.active) }));
  }, [pathname, enabled]);
  const value = React.useMemo(() => ({ enabled, setEnabled, active, toggle }), [enabled, setEnabled, active, toggle]);
  return <CurrentPageBuilder.Provider value={value}>{children}</CurrentPageBuilder.Provider>;
}

export function useCurrentPageBuilder() {
  return React.useContext(CurrentPageBuilder);
}

export function CurrentPageBuilderToggle({ onToggle }: { onToggle?: () => void }) {
  const { enabled, active, toggle } = useCurrentPageBuilder();
  if (!enabled) return null;
  return <IconButton
    icon={<Blocks size={16} />}
    aria-label="Builder on current page"
    title="Builder on current page"
    aria-pressed={active}
    variant={active ? 'solid' : 'ghost'}
    size="sm"
    flexShrink={0}
    onClick={() => { toggle(); onToggle?.(); }}
  />;
}
