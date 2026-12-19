import { createHostMediaPipeline } from './hostMediaPipeline';
import { mediaExport } from './mediaExport';
import React from 'react';
import { useWorkspaceScope } from '~/hooks/useWorkspaceScope';
import runtimeDocument from 'virtual:thingtime-platform-document';
import { validatePlatformProgram } from './compiler';
import { platformFieldValue, reconcilePlatformInputs, snapshotPlatformDraft, type PlatformInputEdits } from './draft';
import type { PlatformProgram } from './types';
import { programDraftFor, publishProgramEditor, rememberProgramDraft, retractProgramEditor } from './programEditors';

/** Generic builder primitive: the entire document, styles, program and input
 * descriptors come from the component Thing. No feature ID or app UI here. */
export default function WebPlatformSurface({ program: raw, name }: { program?: unknown; name?: unknown }) {
	const workspace = useWorkspaceScope();
	const serialized = JSON.stringify([workspace, raw ?? null]);
	const fieldName = typeof name === 'string' && /^[A-Za-z_][A-Za-z0-9_-]{0,39}$/.test(name) && !['constructor', 'prototype', '__proto__'].includes(name) ? name : undefined;
	return <PlatformInstance key={serialized} raw={raw} fieldName={fieldName} />;
}
function PlatformInstance({ raw, scope, fieldName }: { raw: unknown; scope: string; fieldName?: string }) {
	let initial: PlatformProgram | null = null;
	let invalid = '';
	try {
		initial = validatePlatformProgram(raw);
	} catch (e) {
		invalid = e instanceof Error ? e.message : 'Invalid program';
	}
	const [definition, setDefinition] = React.useState(() => JSON.stringify(initial, null, 2));
	const [inputs, setInputs] = React.useState<PlatformInputEdits>({});
	const current = React.useMemo(() => {
		try {
			return validatePlatformProgram(JSON.parse(definition));
		} catch {
			return null;
		}
	}, [definition]);
	const draft = React.useMemo(() => {
		try {
			return { value: snapshotPlatformDraft(definition, inputs), error: '' };
		} catch (error) {
			return { value: null, error: error instanceof Error ? error.message : 'Check the program and inputs' };
		}
	}, [definition, inputs]);
	const [job, setJob] = React.useState<{ program: PlatformProgram; input: Record<string, unknown>; id: string } | null>(() => {
		if (!initial?.media) return null;
		const saved = snapshotPlatformDraft(JSON.stringify(initial), {});
		return { ...saved, id: crypto.randomUUID() };
	});
	const liveDraft = React.useRef(draft);
	liveDraft.current = draft;
	// The program is edited from the Builder inspector, never inside the component.
	const editDefinition = React.useCallback((value: string) => {
		setDefinition(value);
		try {
			const next = validatePlatformProgram(JSON.parse(value));
			setInputs((previous) => reconcilePlatformInputs(next, previous));
		} catch {
			/* Keep edits while incomplete JSON is being typed. */
		}
	}, []);
	const editorId = React.useId();
	const sectionRef = React.useRef<HTMLElement>(null);
	const title = initial?.title;
	const restored = React.useRef(false);
	React.useEffect(() => {
		if (title === undefined) return;
		const blockId = sectionRef.current?.closest('[data-block-id]')?.getAttribute('data-block-id') ?? null;
		const key = blockId === null ? null : `${blockId}\n${scope}`;
		if (key && !restored.current) {
			// a remounted Builder block picks up the draft its previous mount held
			restored.current = true;
			const saved = programDraftFor(key);
			if (saved && (saved.definition !== definition || saved.inputs !== inputs)) {
				setDefinition(saved.definition);
				setInputs(saved.inputs as PlatformInputEdits);
				return;
			}
		}
		if (key) rememberProgramDraft(key, { definition, inputs });
		publishProgramEditor({ id: editorId, blockId, title, definition, saves: !!fieldName, edit: editDefinition });
	}, [editorId, title, scope, definition, inputs, fieldName, editDefinition]);
	React.useEffect(() => () => retractProgramEditor(editorId), [editorId]);
	const [frameHeight, setFrameHeight] = React.useState(560);
	const [result, setResult] = React.useState('');
	const [error, setError] = React.useState('');
	const [download, setDownload] = React.useState<{ url: string; name: string; runId: string } | null>(null);
	const frame = React.useRef<HTMLIFrameElement>(null);
	React.useLayoutEffect(() => {
		if (!job) return;
		const media = job.program.media
			? createHostMediaPipeline(
					job.program.media,
					() => {
						const current = liveDraft.current;
						if (!current.value) throw new Error(current.error);
						if (JSON.stringify(current.value.program.media) !== JSON.stringify(job.program.media)) throw new Error('Apply the edited program before starting.');
						return current.value.input;
					},
					() => new Worker(new URL('./mediaWorker.ts', import.meta.url), { type: 'module' }),
					(requestId, result) => {
						frame.current?.contentWindow?.postMessage({ type: 'tt-platform-media-result', runId: job.id, requestId, result }, '*');
					},
					async signal => (await import('./imageAssets')).loadImageWasmAssets(signal)
			  )
			: undefined;
		let ready = false;
		let outputUrl: string | undefined;
		const clearOutput = () => {
			if (outputUrl) URL.revokeObjectURL(outputUrl);
			outputUrl = undefined;
			setDownload(null);
		};
		const receive = (e: MessageEvent) => {
			if (e.origin !== 'null' || e.source !== frame.current?.contentWindow) return;
			if (
				e.data?.type === 'tt-platform-layout' &&
				e.data.runId === job.id &&
				job.program.media &&
				Number.isFinite(e.data.height) &&
				e.data.height > 0
			)
				setFrameHeight(Math.min(10000, e.data.height));
			if (e.data?.runId === job.id) media?.receive(e.data);
			if (e.data?.type === 'tt-platform-ready' && !ready) {
				ready = true;
				frame.current?.contentWindow?.postMessage({ type: 'tt-platform-start', program: job.program, input: job.input, runId: job.id }, '*');
			}
			if (e.data?.type === 'tt-platform-file' && e.data.runId === job.id && job.program.media) {
				try {
					const output = mediaExport(e.data.file);
					clearOutput();
					if (output) {
						outputUrl = URL.createObjectURL(output.blob);
						setDownload({ url: outputUrl, name: output.name, runId: job.id });
					}
				} catch {
					clearOutput();
					setError('The media runtime returned an invalid output.');
				}
			}
			if (e.data?.type === 'tt-platform-result' && e.data.runId === job.id && typeof e.data.text === 'string' && e.data.text.length <= 65536) {
				setResult(e.data.text);
				setError(e.data.ok ? '' : e.data.text);
			}
		};
		addEventListener('message', receive);
		const timeout = setTimeout(() => {
			if (!ready) setError('The isolated runtime did not load. Retry after the deployment finishes.');
		}, 10000);
		return () => {
			removeEventListener('message', receive);
			clearTimeout(timeout);
			media?.dispose();
			clearOutput();
		};
	}, [job]);
	if (!initial) return <p role="note">{invalid}</p>;
	const run = () => {
		try {
			if (!draft.value) throw new Error(draft.error);
			const { program, input } = draft.value;
			setJob({ program, input, id: crypto.randomUUID() });
			setError('');
			setResult('');
		} catch (e) {
			setError(e instanceof Error ? e.message : 'Check the program and inputs');
		}
	};
	const field: React.CSSProperties = {
		font: 'inherit',
		padding: '10px 12px',
		border: '1px solid #d4d4d8',
		borderRadius: 8,
		width: '100%',
		minWidth: 0,
		background: '#fff',
		color: '#18181b',
		boxSizing: 'border-box'
	};
	return (
		<section ref={sectionRef} aria-label={initial.title} style={{ display: 'grid', gap: 14, minWidth: 0 }}>
			{fieldName && (
				<input type="hidden" name={fieldName} data-tt-input-type="json" value={draft.value ? JSON.stringify(draft.value.program) : ''} readOnly />
			)}
			<div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,220px),1fr))', gap: 12 }}>
				{(current || initial).parameters?.map((p) => (
					<label key={p.name} style={{ display: 'grid', gap: 5, fontSize: 13 }}>
						{p.label}
						{p.type === 'boolean' ? (
							<input
								type="checkbox"
								checked={platformFieldValue(p, inputs) === true}
								onChange={(e) => setInputs({ ...inputs, [p.name]: { type: p.type, value: e.target.checked } })}
							/>
						) : (
							<input
								style={field}
								type={p.type === 'number' ? 'number' : 'text'}
								value={String(platformFieldValue(p, inputs) ?? '')}
								maxLength={4000}
								onChange={(e) => setInputs({ ...inputs, [p.name]: { type: p.type, value: e.target.value } })}
							/>
						)}
					</label>
				))}
			</div>
			<div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
				<button type="button" style={{ ...field, width: 'auto', background: '#18181b', color: '#fff', cursor: 'pointer' }} onClick={run}>
					{initial.media ? 'Reset selection / apply program' : 'Run example'}
				</button>
				{!initial.media && <button
					type="button"
					style={{ ...field, width: 'auto', cursor: 'pointer' }}
					onClick={() => {
						setJob(null);
						setResult('');
						setError('');
					}}
				>
					Stop / clear
				</button>}
			</div>
			{(error || draft.error) && (
				<p role="status" style={{ color: '#9f1239', overflowWrap: 'anywhere' }}>
					{draft.error || error}
				</p>
			)}
			{job && (
				<iframe
					ref={frame}
					key={job.id}
					title={`${initial.title} interactive preview`}
					srcDoc={runtimeDocument || undefined}
					src={runtimeDocument ? undefined : '/platform/runtime.html'}
					sandbox={job.program.allowFormEvents ? 'allow-scripts allow-forms' : 'allow-scripts'}
					referrerPolicy="no-referrer"
					style={{
						order: job.program.media ? -1 : undefined,
						width: '100%',
						height: job.program.document?.length ? (job.program.media ? frameHeight : 320) : 0,
						border: job.program.document?.length ? '1px solid #e4e4e7' : 0,
						borderRadius: 12,
						background: '#fff'
					}}
				/>
			)}
			{download && job?.id === download.runId && (
				<a href={download.url} download={download.name} style={{ ...field, width: 'fit-content', maxWidth: '100%', overflowWrap: 'anywhere' }}>
					Download output
				</a>
			)}
			{result && (
				<pre
					aria-label="Execution result"
					style={{
						margin: 0,
						padding: 16,
						background: '#f4f4f5',
						borderRadius: 12,
						whiteSpace: 'pre-wrap',
						overflowWrap: 'anywhere',
						maxHeight: 360,
						overflow: 'auto',
						fontSize: 12
					}}
				>
					{result}
				</pre>
			)}
		</section>
	);
}
