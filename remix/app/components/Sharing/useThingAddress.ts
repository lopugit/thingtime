import React from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import { thingReferenceOf } from '~/api/utils/things/urlNameRules';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { URL_NAMES_CHANGED, type UrlNamesChange } from './urlNames.client';

type OpenThing = { id: string; urlName?: string; author?: { id?: string } | null };

/**
 * The reference that a page of one Thing reads: an id, `<name>` or
 * `<username>/<name>` from its address. The owner's address bar changes from the
 * id to the primary URL name; the id and that name are one Thing, so the change
 * keeps the reference and nothing is read again. `own` is a page that takes its
 * Thing from somewhere else and keeps its address.
 */
export function useThingAddress(own: string | undefined, onNamesChanged: () => void) {
	const params = useParams();
	const location = useLocation();
	const navigate = useNavigate();
	const user = useCurrentUser();
	const given = own ?? thingReferenceOf(params);
	const open = React.useRef<{ reference: string; id: string; urlName?: string } | null>(null);
	const reference = given && open.current && (given === open.current.id || given === open.current.urlName) ? open.current.reference : given;

	const latest = React.useRef({ own, given, reference, location, navigate, onNamesChanged });
	latest.current = { own, given, reference, location, navigate, onNamesChanged };
	const show = React.useCallback((segment: string) => {
		const { location: at, navigate: go } = latest.current;
		const base = at.pathname.split('/')[1];
		void go({ pathname: `/${base}/${encodeURIComponent(segment)}`, search: at.search, hash: at.hash }, { replace: true, preventScrollReset: true, state: at.state });
	}, []);

	/** Call from an effect with the Thing that the reference opened. */
	const onOpen = React.useCallback((thing: OpenThing | null | undefined) => {
		const now = latest.current;
		if (!thing || !now.reference) return;
		const mine = !!user?.id && thing.author?.id === user.id;
		// Only for its owner does the bare name surely open this Thing.
		open.current = { reference: now.reference, id: thing.id, ...(mine && thing.urlName ? { urlName: thing.urlName } : {}) };
		if (!now.own && mine && thing.urlName && now.given === thing.id) show(thing.urlName);
	}, [show, user?.id]);

	React.useEffect(() => {
		const changed = (event: Event) => {
			const { id, urlName } = (event as CustomEvent<UrlNamesChange>).detail;
			if (open.current?.id !== id) return;
			const now = latest.current;
			// The name in the address may be the one that was freed: read by id.
			open.current = { reference: id, id, ...(urlName ? { urlName } : {}) };
			if (!now.own && now.given !== (urlName ?? id)) show(urlName ?? id);
			now.onNamesChanged();
		};
		window.addEventListener(URL_NAMES_CHANGED, changed);
		return () => window.removeEventListener(URL_NAMES_CHANGED, changed);
	}, [show]);

	return { reference, onOpen };
}
