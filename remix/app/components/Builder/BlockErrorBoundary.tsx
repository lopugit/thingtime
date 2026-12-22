import React from 'react';

// One broken block never blanks the page: a block that throws while drawing
// is replaced by one inline error with a working retry, and the rest of the
// page keeps running (React's componentDidCatch / error boundary practice).
// A changed block definition (a save, a new page version) retries by itself.
export class BlockErrorBoundary extends React.Component<
	// `fallback`: drawn instead of the inline error (null draws nothing).
	{ name: string; resetKey: unknown; fallback?: React.ReactNode; children: React.ReactNode },
	{ error: Error | null; resetKey: unknown }
> {
	state = { error: null as Error | null, resetKey: this.props.resetKey };

	static getDerivedStateFromError(error: Error) {
		return { error };
	}

	static getDerivedStateFromProps(props: { resetKey: unknown }, state: { error: Error | null; resetKey: unknown }) {
		return props.resetKey === state.resetKey ? null : { error: null, resetKey: props.resetKey };
	}

	componentDidCatch(error: Error) {
		console.error(`[builder] block ${this.props.name} could not be drawn:`, error);
	}

	render() {
		if (!this.state.error) return this.props.children;
		if (this.props.fallback !== undefined) return this.props.fallback;
		return (
			<div
				role="alert"
				data-tt-block-error={this.props.name}
				style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', padding: '10px 12px', background: 'var(--tt-surface-alt, #f5f5f7)', borderRadius: 'var(--tt-radius-md, 12px)', color: 'var(--tt-text, #5a5a66)', fontSize: 14 }}
			>
				<span>This part of the page could not be shown.</span>
				<button type="button" onClick={() => this.setState({ error: null })} style={{ textDecoration: 'underline', background: 'none', border: 0, padding: 0, color: 'inherit', cursor: 'pointer', font: 'inherit' }}>
					Try again
				</button>
			</div>
		);
	}
}
