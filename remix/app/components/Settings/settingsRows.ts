// A settings section's rows as plain data, so the native list
// (SettingsSection.tsx `SettingRows`) and a Builder settings page
// (schemas/thingtimeApp/settingsPageComponents.ts) draw the same rows in the
// same order. A row is a label, a hint and a switch (all blocks in the
// Builder), a label and hint with another control (the control stays native),
// or a whole native part with no label (a status line, a button). In a dense
// section (a list of switches) a row without a switch is the list's heading,
// and `level` 1 indents a row under the one before.

import type React from 'react';

export type SettingRowModel = {
	id: string;
	label?: string;
	hint?: string;
	// `label`: the switch's accessible name, when it differs from the row's label.
	switch?: { checked: boolean; disabled?: boolean; label?: string; onChange: (checked: boolean) => void };
	control?: React.ReactNode;
	node?: React.ReactNode;
	// The row's element id, for a deep link (`#view-reporting`).
	anchor?: string;
	level?: 0 | 1;
};

/** A section that draws its rows: its summary line (when it has one), its title when that changes with the device, and the rows. */
export type SettingsRowsSection = { summary?: string; title?: string; rows: SettingRowModel[] };

/** One row as a Builder settings page reads it (`shell.settings.rows.<section>`). */
export type ShellSettingsRow = {
	id: string;
	// `<section>~<row>`: the key of its native control or part.
	key: string;
	label: string;
	hint: string;
	switch: boolean;
	checked: boolean;
	disabled: boolean;
	switchLabel: string;
	control: boolean;
	native: boolean;
	anchor: string;
	level: number;
};

export const settingRowKey = (section: string, row: string) => `${section}~${row}`;

/** The row a `<section>~<row>` key names. */
export const settingRowByKey = (sections: Readonly<Record<string, { rows?: SettingRowModel[] } | undefined>>, key: string): SettingRowModel | undefined => {
	const split = key.indexOf('~');
	if (split < 0) return undefined;
	return sections[key.slice(0, split)]?.rows?.find((row) => row.id === key.slice(split + 1));
};

export const settingRowFields = (section: string, rows: readonly SettingRowModel[]): ShellSettingsRow[] =>
	rows.map((row) => ({
		id: row.id,
		key: settingRowKey(section, row.id),
		label: row.label || '',
		hint: row.hint || '',
		switch: !!row.switch,
		checked: !!row.switch?.checked,
		disabled: !!row.switch?.disabled,
		switchLabel: row.switch?.label || row.label || '',
		control: !row.switch && row.control !== undefined,
		native: row.label === undefined,
		anchor: row.anchor || '',
		level: row.level || 0
	}));

/** Flip a switch row, as its native Switch would; a missing, disabled or non-switch row is left alone. */
export const toggleSettingRow = (rows: readonly SettingRowModel[] | undefined, id: unknown): boolean => {
	const row = rows?.find((entry) => entry.id === id);
	if (!row?.switch || row.switch.disabled) return false;
	row.switch.onChange(!row.switch.checked);
	return true;
};
