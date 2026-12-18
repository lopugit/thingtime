import React from 'react';
import { componentStyleRules } from './componentStyleRules';
import { useFeatureLimits } from './featureLimitsContext';

/**
 * tt-style: scoped CSS for one instance. `keyframes` adds named animations
 * only this instance can use; `container: true` makes the wrapper a size
 * container so rules with `containerMinWidth`/`containerMaxWidth` follow the
 * space the component actually has (a sidebar card vs a full-width one).
 */
export function ComponentStyle({ rules, keyframes, container, children }: { rules?: unknown; keyframes?: unknown; container?: unknown; children: React.ReactNode }) {
	const id = React.useId().replace(/[^a-zA-Z0-9_-]/g, '');
	const limits = useFeatureLimits();
	const css = React.useMemo(() => componentStyleRules(rules, id, limits, keyframes), [rules, id, limits, keyframes]);
	return (
		<div data-tt-style={id} style={container === true ? { minWidth: 0, containerType: 'inline-size' } : { minWidth: 0 }}>
			<style>{css}</style>
			{children}
		</div>
	);
}
