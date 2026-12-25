import React from 'react';
import { createPortal } from 'react-dom';
import { CacheProvider } from '@emotion/react';

import { createEmotionCache } from '~/Providers/Chakra/createEmotionCache';
import { focusPage, holdTopLayer } from '~/components/Kinds/topLayer';
import { THINGTIME_THEME, themeToCssVars } from '~/theme/tokens';

// A dialog that looks and behaves the same over every page. It lives in a shadow
// root of its own under <body>, in the browser's top layer, and takes nothing from
// the page around it: its rules, its tokens and its fonts are set in here.

const HOST = 'all: initial !important; display: block !important; direction: ltr !important; unicode-bidi: normal !important;';
// Named families can be defined by a page. These two are the system's own.
const FONT = 'system-ui, sans-serif', MONO = 'ui-monospace, monospace';
const RULES = `
*, *::before, *::after { box-sizing: border-box; }
dialog { position: fixed; inset: 0; margin: auto; width: min(512px, calc(100vw - 32px)); max-width: none; height: fit-content; max-height: calc(100dvh - 48px); padding: 0; border: 0; overflow: hidden;
	visibility: visible; background: var(--tt-card); color: var(--tt-ink); border-radius: var(--tt-radius-lg); box-shadow: var(--tt-shadow-popover); font: 400 15px/22px ${FONT}; }
dialog[open] { display: flex; flex-direction: column; }
dialog::backdrop { background: rgba(0, 0, 0, 0.48); }
p { margin: 0; }
h2 { margin: 0; padding: 16px 16px 8px; font-size: 16px; font-weight: 600; line-height: 24px; overflow-wrap: anywhere; outline: none; }
.body { flex: 1 1 auto; min-height: 0; overflow: auto; overscroll-behavior: contain; padding-block: 0 8px; }
.actions { display: flex; justify-content: flex-end; gap: 8px; padding: 12px 16px; }
`;
// The page's own listeners hear nothing of what happens in here.
const EVENTS = ['keydown', 'keyup', 'keypress', 'click', 'dblclick', 'contextmenu', 'pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'touchmove', 'touchend', 'wheel', 'focusin', 'focusout'];
const stop = (event: Event | React.SyntheticEvent) => event.stopPropagation();

/** The app's tokens as ThemeHost set them on <html>, not as they are inherited here. */
export const appTokens = (style: Pick<CSSStyleDeclaration, 'getPropertyValue'>): Record<string, string> => ({
	...Object.fromEntries(Object.entries(themeToCssVars(THINGTIME_THEME)).map(([name, value]) => [name, style.getPropertyValue(name).trim() || value])),
	'--tt-font-heading': FONT, '--tt-font-body': FONT, '--tt-font-display': FONT, '--tt-font-mono': MONO
});

/** An agreeing press counts only once what it agrees to has been on screen for this long. */
const SHOWN_MS = 700;
export const useShown = (what: unknown): boolean => {
	const [shown, setShown] = React.useState<{ what: unknown } | null>(null);
	React.useEffect(() => { const timer = setTimeout(() => setShown({ what }), SHOWN_MS); return () => clearTimeout(timer); }, [what]);
	// Compared here, so that what is new counts as not shown in its first frame too.
	return !!shown && shown.what === what;
};

export const ReviewLayer = ({ title, testId = 'content-review', busy = false, pressed, onClose, actions, children }: {
	testId?: string;
	/** The control whose press brought the review, for when its opener is gone after it. */
	pressed?: React.RefObject<Element | null>;
	title: string; busy?: boolean; onClose: () => void; actions: React.ReactNode; children: React.ReactNode;
}) => {
	const [root, setRoot] = React.useState<ShadowRoot | null>(null);
	const cache = React.useMemo(() => root && createEmotionCache(root), [root]);
	React.useLayoutEffect(() => {
		const host = document.createElement('div');
		host.style.cssText = HOST;
		host.setAttribute('data-testid', testId);
		for (const name of EVENTS) host.addEventListener(name, stop);
		document.body.append(host);
		setRoot(host.attachShadow({ mode: 'open' }));
		return () => host.remove();
	}, [testId]);
	const dialog = React.useRef<HTMLDialogElement>(null), heading = React.useRef<HTMLHeadingElement>(null);
	const titleId = React.useId();
	React.useLayoutEffect(() => {
		if (!root) return;
		const from = document.activeElement, release = holdTopLayer(dialog.current!);
		// Not on a button: a key that is still down when this opens does nothing.
		heading.current?.focus();
		// Once this commit is done: what opened the review may go away with it.
		return () => { release(); setTimeout(() => focusPage([from, pressed?.current])); };
	}, [root, pressed]);
	const tokens = React.useMemo(() => appTokens(document.documentElement.style) as React.CSSProperties, []);
	return root && cache && createPortal(
		<CacheProvider value={cache}>
			<style>{RULES}</style>
			<dialog ref={dialog} aria-labelledby={titleId} style={tokens} onKeyDown={stop} onKeyUp={stop} onClick={stop} onDoubleClick={stop} onContextMenu={stop} onPointerDown={stop} onPointerUp={stop} onMouseDown={stop} onMouseUp={stop}
				onTouchStart={stop} onTouchMove={stop} onTouchEnd={stop} onWheel={stop} onFocus={stop} onBlur={stop} onToggle={stop}
				onCancel={(event) => { event.stopPropagation(); event.preventDefault(); if (!busy) onClose(); }}
				onClose={(event) => { event.stopPropagation(); onClose(); }}>
				<h2 ref={heading} id={titleId} tabIndex={-1}>{title}</h2>
				<div className="body">{children}</div>
				<div className="actions">{actions}</div>
			</dialog>
		</CacheProvider>,
		root as unknown as Element
	);
};
