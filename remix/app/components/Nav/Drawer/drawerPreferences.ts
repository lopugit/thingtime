// Pure drawer preference bounds and normalizers. Kept free of React and the
// thingtime provider so the synced layout core (drawerLayoutConfig.ts) and its
// node tests share exactly the clamps useDrawer applies on render.

export const DRAWER_MIN_WIDTH = 220;
export const DRAWER_MAX_WIDTH = 520;
export const DRAWER_DEFAULT_WIDTH = 300;
export const DRAWER_TOP_LEVEL_DEFAULT_LIMIT = 5;
export const DRAWER_TOP_LEVEL_UNLIMITED = 'unlimited' as const;
export type DrawerTopLevelLimit = number | typeof DRAWER_TOP_LEVEL_UNLIMITED;
export type DrawerDirection = 'left' | 'right';

export const clampDrawerWidth = (width: any): number => {
	const numeric = Number(width);

	if (!Number.isFinite(numeric) || numeric <= 0) {
		return DRAWER_DEFAULT_WIDTH;
	}

	return Math.min(DRAWER_MAX_WIDTH, Math.max(DRAWER_MIN_WIDTH, Math.round(numeric)));
};

export const normalizeDrawerTopLevelLimit = (limit: any): DrawerTopLevelLimit => {
	if (limit === DRAWER_TOP_LEVEL_UNLIMITED || limit === null || typeof limit === 'undefined' || limit === '') {
		return DRAWER_TOP_LEVEL_UNLIMITED;
	}

	const numeric = Number(limit);

	if (!Number.isFinite(numeric) || numeric <= 0) {
		return DRAWER_TOP_LEVEL_UNLIMITED;
	}

	return Math.max(1, Math.round(numeric));
};
