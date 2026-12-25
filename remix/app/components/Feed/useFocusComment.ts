import React from 'react';
import { useLocation } from 'react-router';

/** The comment that this address names (?comment=): a new object per navigation, so the same link scrolls to it again. */
export const useFocusComment = (): { id: string } | null => {
	const { search, key } = useLocation();
	return React.useMemo(() => {
		const id = new URLSearchParams(search).get('comment');
		return id ? { id } : null;
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [search, key]);
};
