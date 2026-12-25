import React from 'react';

import { QuietButton, QuietRegion } from '~/components/Quiet';
import { quietStyle } from '~/theme/quiet';
import { plainText } from '~/utils/contentReview';
import { ReviewLayer, useShown } from './ReviewLayer';
import type { TtActionConfirmHandler } from './useTtActionClicks';

// The catalog-side confirmation (claude-todo/20-tester-runs-actions.md): on
// a surface the viewer did not compose — a component's own page, a demo, a
// stranger's thing rendered live — the first press of each control names
// exactly what will run before anything executes. The dialog is the source
// of truth, never the button label (author-controlled markup can say
// "Preview" and bind anything).
//
// Wording is deliberately honest about what the client can know: a
// delegated run resolves OWNER-ONLY on the server, so the program that runs
// is always one of the viewer's own — the dialog says so, shows the action
// reference and the inputs as JSON, and offers a per-action skip that lasts
// only for this page session (never persisted, never global). Surfaces that
// render the viewer's OWN authored thing may pass `skipForOwn` to bypass it.
//
// It is a ReviewLayer, so nothing that the surface draws can lie over it.

const MAX_INPUT_PREVIEW_CHARS = 600;

const describeInputs = (inputs: Record<string, unknown>): string => {
	try {
		const text = JSON.stringify(inputs, null, 1);
		return text.length > MAX_INPUT_PREVIEW_CHARS ? `${text.slice(0, MAX_INPUT_PREVIEW_CHARS)}…` : text;
	} catch {
		return '{}';
	}
};

type Pending = { action: string; inputs: Record<string, unknown>; resolve: (approved: boolean) => void };

export const useActionRunConfirm = (options?: { enabled?: boolean; resolveActionName?: (action: string) => string | null }): { confirm: TtActionConfirmHandler; dialog: React.ReactNode } => {
	const enabled = options?.enabled !== false;
	const [pending, setPending] = React.useState<Pending | null>(null);
	const [skipThis, setSkipThis] = React.useState(false);
	// per-action, per-page-session skips — a plain Set in a ref, so a reload
	// (or a different page) asks again
	const skippedRef = React.useRef<Set<string>>(new Set());
	const shown = useShown(pending);
	const resolveNameRef = React.useRef(options?.resolveActionName);
	resolveNameRef.current = options?.resolveActionName;

	const confirm = React.useCallback<TtActionConfirmHandler>(
		(request) => {
			if (!enabled) return true;
			// pseudo-actions run nothing on the server
			if (request.action.startsWith('$')) return true;
			if (skippedRef.current.has(request.action)) return true;
			return new Promise<boolean>((resolve) => {
				setSkipThis(false);
				setPending({ action: request.action, inputs: request.inputs, resolve });
			});
		},
		[enabled]
	);

	const settle = (approved: boolean) => {
		const current = pending;
		setPending(null);
		if (!current) return;
		if (approved && skipThis) skippedRef.current.add(current.action);
		current.resolve(approved);
	};

	const name = pending ? resolveNameRef.current?.(pending.action) || null : null;
	const code: Record<string, string> = { background: 'var(--tt-surface-alt)', color: 'var(--tt-ink)', 'font-family': 'var(--tt-font-mono)', 'overflow-wrap': 'anywhere' };
	const dialog = pending && (
		<ReviewLayer testId="action-run-confirm" title={`Run ${name ? `“${plainText(name)}”` : 'this program'}?`} onClose={() => settle(false)} actions={<>
			<QuietButton weight="buttonPlain" onClick={() => settle(false)} data-testid="action-run-cancel">Cancel</QuietButton>
			<QuietButton weight="buttonPrimary" disabled={!shown} onClick={() => settle(true)} data-testid="action-run-approve">Run</QuietButton>
		</>}>
			<QuietRegion>
				<p style={quietStyle('rowHint')}>
					This control runs <strong>your own</strong> Action <code style={code}>{plainText(pending.action)}</code> as you. It can only change your own Things, and the run is saved in your Action history. The text on the button can say anything; this is what runs.
				</p>
				<pre tabIndex={0} aria-label="What is sent to the Action" style={quietStyle('rowHint', { ...code, margin: '12px 0', padding: '12px', 'max-height': '160px', overflow: 'auto', 'white-space': 'pre-wrap', 'border-radius': 'var(--tt-radius-sm)' })}>{plainText(describeInputs(pending.inputs))}</pre>
				<label style={quietStyle('rowHint', { display: 'flex', gap: '8px', 'align-items': 'center' })}>
					<input type="checkbox" checked={skipThis} onChange={(event) => setSkipThis(event.target.checked)} style={{ width: 16, height: 16, margin: 0, accentColor: 'var(--tt-ink)' }} />
					Don’t ask again for this Action on this page
				</label>
			</QuietRegion>
		</ReviewLayer>
	);
	return { confirm, dialog };
};
