// Each mounted Web Platform surface publishes its editable program here so the
// Builder inspector can edit it as chrome, outside the component's own UI.
// Edits go straight back into the surface's draft, so its hidden program
// field and the "Save edited component" Action keep working unchanged.

export interface ProgramEditor {
	// stable for the life of one mounted surface
	id: string;
	// the closest Builder block around the surface, or null outside the Builder
	blockId: string | null;
	title: string;
	// the current program draft as JSON text
	definition: string;
	// true when the surface feeds a named field a save Action reads
	saves: boolean;
	edit: (definition: string) => void;
}

let editors: readonly ProgramEditor[] = [];
const listeners = new Set<() => void>();
const emit = () => {
	for (const listener of listeners) listener();
};

/** Add or replace an editor in place, so the inspector keeps its local state. */
export const publishProgramEditor = (editor: ProgramEditor) => {
	const index = editors.findIndex((entry) => entry.id === editor.id);
	editors = index === -1 ? [...editors, editor] : editors.map((entry, i) => (i === index ? editor : entry));
	emit();
};

export const retractProgramEditor = (id: string) => {
	if (!editors.some((entry) => entry.id === id)) return;
	editors = editors.filter((entry) => entry.id !== id);
	emit();
};

export const subscribeProgramEditors = (listener: () => void) => {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
};

export const programEditorsSnapshot = () => editors;

// The Builder can remount a block (switching Edit to View, or a data refresh).
// Drafts are kept per block, viewer and loaded program so an edit made in the
// inspector survives that remount. Nothing here is saved; Save edited component
// still does that through its Action.
// shortcut: drafts live for the tab's lifetime, move to draft history if they must survive a reload
const drafts = new Map<string, { definition: string; inputs: unknown }>();

export const programDraftFor = (key: string) => drafts.get(key);
export const rememberProgramDraft = (key: string, draft: { definition: string; inputs: unknown }) => {
	drafts.set(key, draft);
};
