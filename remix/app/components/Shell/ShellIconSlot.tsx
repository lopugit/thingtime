import React from 'react';

import { Icon, UNKNOWN_ICON, iconEmoji } from '../Icon/Icon';

/** The `icon` slot: the app's Icon for the element's data-user-icon (an icon name
 * or an emoji) at data-user-icon-size px, so the theme's icon style (emoji or the
 * Lucide twin) applies as in the native app. An unknown or missing name keeps
 * the element's own children. */
export const shellIconSlot = (element: Readonly<Record<string, unknown>>): React.ReactNode => {
	const name = element['data-user-icon'];
	if (typeof name !== 'string' || !name || (iconEmoji(name) === UNKNOWN_ICON && name !== UNKNOWN_ICON)) return undefined;
	const size = Number(element['data-user-icon-size']);
	return <Icon name={name} size={size > 0 ? `${size}px` : undefined} />;
};
