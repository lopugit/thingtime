import React from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import { addressReferences, thingReferenceOf } from '~/api/utils/things/urlNameRules';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { URL_NAMES_CHANGED, type UrlNamesChange } from './urlNames.client';

type OpenThing = { id: string; urlName?: string; author?: { id?: string } | null };

/**
 * The reference that a page of one Thing reads: an id, `<name>` or
 * `<username>/<name>` from its address. The owner's address bar changes to the
 * form that opens the same Thing for everybody, `<username>/<name>`. All of these
 * are one Thing, so the change keeps the reference and nothing is read again. `own` is a page that takes its
 * Thing from somewhere else and keeps its address.
 */
export function useThingAddress(own: string | undefined, onNamesChanged: () => void) {
	const params = useParams();
	const location = useLocation();
	const navigate = useNavigate();
	const user = useCurrentUser();
	const given = own ?? thingReferenceOf(params);
	const open = React.useRef<{ reference: string; same: readonly string[] } | null>(null);
	const reference = given && open.current?.same.includes(given) ? open.current.reference : given;

	const latest = React.useRef({ own, given, reference, location, navigate, onNamesChanged, username: user?.username });
	latest.current = { own, given, reference, location, navigate, onNamesChanged, username: user?.username };
	const show = React.useCallback((next: string) => {
		const { location: at, navigate: go } = latest.current;
		const base = at.pathname.split('/')[1];
		void go({ pathname: `/${base}/${next.split('/').map(encodeURIComponent).join('/')}`, search: at.search, hash: at.hash }, { replace: true, preventScrollReset: true, state: at.state });
	}, []);

	/** Call from an effect with the Thing that the reference opened. */
	const onOpen = React.useCallback((thing: OpenThing | null | undefined) => {
		const now = latest.current;
		if (!thing || !now.reference) return;
		const mine = !!user?.id && thing.author?.id === user.id;
		// Only for its owner does the bare name surely open this Thing.
		const same = mine ? addressReferences(thing.id, thing.urlName, now.username) : [thing.id];
		open.current = { reference: now.reference, same };
		if (!now.own && mine && now.given && same.includes(now.given) && now.given !== same[0]) show(same[0]);
	}, [show, user?.id]);

	React.useEffect(() => {
		const changed = (event: Event) => {
			const { id, urlName } = (event as CustomEvent<UrlNamesChange>).detail;
			if (!open.current?.same.includes(id)) return;
			const now = latest.current;
			// The name in the address may be the one that was freed: read by id.
			const same = addressReferences(id, urlName, now.username);
			open.current = { reference: id, same };
			if (!now.own && now.given !== same[0]) show(same[0]);
			now.onNamesChanged();
		};
		window.addEventListener(URL_NAMES_CHANGED, changed);
		return () => window.removeEventListener(URL_NAMES_CHANGED, changed);
	}, [show]);

	return { reference, onOpen };
}
