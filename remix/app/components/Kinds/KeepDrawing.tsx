import React from 'react';
import { WorkGuardError } from '../../utils/workGuard';

/** Shown when data that must be worked out in one go has held the tab for a few
 * seconds. Nothing is refused: continuing finishes it, however long it takes. */
export function KeepDrawing({ onContinue }: { onContinue: () => void }) {
	return (
		<div role="note" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', padding: '10px 0' }}>
			<span>This part is taking a while to work out.</span>
			<button type="button" onClick={(event) => { event.stopPropagation(); onContinue(); }} style={{ minHeight: 44, padding: '0 14px', border: '1px solid var(--tt-border, #ddd)', borderRadius: 10 }}>Keep drawing</button>
		</div>
	);
}

export const HEAVY = Symbol('heavy drawing');
/** Run one drawing step; a runaway guard becomes HEAVY instead of an error. */
export const drawn = <T,>(work: () => T): T | typeof HEAVY => {
	try {
		return work();
	} catch (error) {
		if (error instanceof WorkGuardError) return HEAVY;
		throw error;
	}
};
