import React from 'react';
import { useLocation, useParams } from 'react-router';
import { addressReferences, parseThingAddress, thingReferenceOf } from '~/api/utils/things/urlNameRules';
import { noteShownPath } from '~/components/Shell/scrollRestorationKey';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { URL_NAMES_CHANGED, type UrlNamesChange } from './urlNames.client';

type OpenThing = { id: string; urlName?: string; author?: { id?: string } | null };
type Open = {
	id: string;
	viewer?: string;
	/** What the page reads. */
	reference: string;
	/** Every reference that means this Thing while its page is open. */
	same: readonly string[];
	/** The reference to show, when the address has to change. */
	address?: string;
	/** Another Thing has the name in the router's address now. */
	moved?: boolean;
	unsaved?: boolean;
};

/**
 * The reference that a page of one Thing reads: an id, `<name>` or
 * `<username>/<name>` from its address. The owner's address bar changes to the
 * form that opens the same Thing for everybody, `<username>/<name>`. That is no
 * navigation: the router does not hear of it, so page state, a running setup,
 * reads and history entries stay as they are. `own` is a page that takes its
 * Thing from somewhere else and keeps its address.
 *
 * When another Thing takes the name that opened this page, the router's address
 * means that one, and a changed query cannot be told from a link to it. Then the
 * page loads again by its id, as soon as it has no unsaved edits.
 */
export function useThingAddress(own: string | undefined, onNamesChanged: () => void) {
	const params = useParams();
	const location = useLocation();
	const user = useCurrentUser();
	const given = own ?? thingReferenceOf(params);
	const open = React.useRef<Open | null>(null);
	const reference = given && open.current?.same.includes(given) ? open.current.reference : given;

	const latest = React.useRef({ own, given, reference, path: location.pathname, onNamesChanged, username: user?.username });
	latest.current = { own, given, reference, path: location.pathname, onNamesChanged, username: user?.username };
	const written = React.useRef<string | null>(null);
	const show = React.useCallback(() => {
		const { own, given, path } = latest.current;
		const now = open.current;
		if (own || !given || !now?.address || !now.same.includes(given)) return;
		const { pathname, search, hash } = window.location;
		const shown = parseThingAddress(pathname);
		// Another address is a navigation that is on its way.
		if (!shown || shown.reference === now.address || ![given, written.current, ...now.same].includes(shown.reference)) return;
		written.current = now.address;
		// A router navigation would start the page state again and drop the result of a running setup.
		const next = `/${shown.base}/${now.address.split('/').map(encodeURIComponent).join('/')}`;
		window.history.replaceState(window.history.state, '', `${next}${search}${hash}`);
		noteShownPath(path, next);
	}, []);

	const reopen = React.useCallback(() => {
		const { given } = latest.current;
		const now = open.current;
		if (!now?.moved || now.unsaved || !given || !now.same.includes(given)) return;
		show();
		if (parseThingAddress(window.location.pathname)?.reference === now.address) window.location.reload();
	}, [show]);

	/** Call from an effect with the Thing that the reference opened, and whether the page has unsaved edits. */
	const onOpen = React.useCallback((thing: OpenThing | null | undefined, unsaved = false) => {
		const now = latest.current;
		if (!thing || !now.reference || !now.given) return;
		const mine = !!user?.id && thing.author?.id === user.id;
		const before = open.current?.id === thing.id && open.current.viewer === user?.id ? open.current : null;
		// Only for its owner does the bare name surely open this Thing.
		const names = mine ? addressReferences(thing.id, thing.urlName, now.username) : [thing.id];
		open.current = {
			...before, id: thing.id, viewer: user?.id, reference: now.reference, unsaved,
			same: [...new Set([...names, ...(before ? before.same : [now.given])])],
			...(mine && thing.urlName && !before?.moved && !now.given.includes('/') ? { address: names[0] } : {})
		};
		show();
		reopen();
	}, [show, reopen, user?.id]);

	// The router still has the address that was opened, and writes it again when
	// a control changes the query.
	React.useEffect(show, [show, location]);

	React.useEffect(() => {
		const changed = (event: Event) => {
			const { id, urlName } = (event as CustomEvent<UrlNamesChange>).detail;
			const before = open.current;
			if (!before) return;
			const mine = before.id === id;
			const taken = (reference: string) => reference !== before.id && !!urlName && reference.split('/').pop() === urlName;
			if (!mine && !before.same.some(taken)) return;
			if (!mine && latest.current.given && taken(latest.current.given)) {
				open.current = { ...before, reference: before.id, address: before.id, moved: true };
				show();
				reopen();
				return;
			}
			const names = addressReferences(before.id, mine ? urlName : undefined, latest.current.username);
			// A freed name goes on meaning this Thing here; one that another Thing has now does not.
			const kept = mine ? before.same : before.same.filter((reference) => !taken(reference));
			// The name in the address may be the one that was freed: read by id.
			open.current = { ...before, reference: before.id, same: [...new Set([...names, ...kept])], address: names[0] };
			show();
			latest.current.onNamesChanged();
		};
		window.addEventListener(URL_NAMES_CHANGED, changed);
		return () => window.removeEventListener(URL_NAMES_CHANGED, changed);
	}, [show, reopen]);

	return { reference, onOpen };
}
