import React from 'react';
import { Box, Checkbox, Flex, Input, Modal, ModalBody, ModalCloseButton, ModalContent, ModalFooter, ModalHeader, ModalOverlay, Spinner, Text } from '@chakra-ui/react';
import { Check } from 'lucide-react';
import { Link } from 'react-router';

import { useApi } from '~/hooks/useApi';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { useDataPlane } from '~/hooks/useDataPlane';
import { quietSx } from '~/theme/quiet';
import { mergeBuilderThings, useBuilderThings, type BuilderThing } from '~/components/Builder/useBuilderThings';
import { sourceFailure } from '~/components/Builder/sourceFailure';
import type { ComponentArgSpec } from '~/components/ComponentsLibrary/componentTemplate';
import { DRAWER_MODAL_OVERLAY_Z, DRAWER_MODAL_Z } from '~/components/Nav/Drawer/useDrawer';
import { QuietButton, QuietCopy, QuietDisclosure, QuietRowAction, QuietSection } from '~/components/Quiet';
import type { PublicPost } from './feedTypes';
import { PostDesignPreview } from './PostDesignHost';
import { postDesignScope, type PostDesignScope, type PostPresentation } from './postDesign';
import {
	componentName,
	designArgSpecs,
	designCopy,
	designSource,
	isLinkedDesign,
	isPostDesign,
	presentationFields,
	presentationOf,
	presentationSummary,
	withRenderArg
} from './postDesignChoices';

// The Builder inspector's own argument fields, loaded only once a design has arguments.
const ArgField = React.lazy(() => import('~/components/Builder/BuilderDrawer').then((module) => ({ default: module.ArgField })));
const StructuredValue = React.lazy(() => import('~/components/Builder/BuilderDrawer').then((module) => ({ default: module.StructuredValue })));

const SEARCH_FROM = 8;

// The last list this tab loaded, for one account and database only: a reopened
// picker paints at once, and switching account drops it.
let cache: { key: string; rows: BuilderThing[] } | null = null;
const useAccountKey = () => {
	const user = useCurrentUser();
	const plane = useDataPlane();
	return user ? JSON.stringify([user.id, plane]) : '';
};

const useAccountComponents = (key: string) => {
	const api = useApi();
	const [cold] = React.useState(cache?.key !== key);
	const list = useBuilderThings(
		(args, options) =>
			api.v1.things.list(args, options).catch((error: unknown) => {
				if (sourceFailure(error).clear) cache = null;
				throw error;
			}),
		'component',
		0,
		!!key
	);
	const { loaded, loading, error, nextCursor, loadMore } = list;
	const complete = loaded && !nextCursor;
	const cached = cache?.key === key ? cache.rows : null;
	const rows = React.useMemo(() => (complete || !cached ? list.rows : mergeBuilderThings(cached, list.rows)), [complete, cached, list.rows]);
	React.useEffect(() => {
		if (loaded) cache = { key, rows };
	}, [key, loaded, rows]);
	// Designs are listed first, so every page is read; the list stays usable meanwhile.
	React.useEffect(() => {
		if (nextCursor && !loading && !error) loadMore();
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [nextCursor, loading, error]);
	return { rows, complete, error, retry: list.retry, coldLoading: loading && cold };
};

const Tick = (props: { title: string; hint?: string; checked: boolean; disabled?: boolean; onChange: (checked: boolean) => void }) => (
	<Checkbox
		alignItems="flex-start"
		width="100%"
		paddingY={2}
		isChecked={props.checked}
		isDisabled={props.disabled}
		onChange={(event) => props.onChange(event.target.checked)}
		sx={{ '& .chakra-checkbox__control': { marginTop: '3px' }, '& .chakra-checkbox__label': { minWidth: 0 } }}
	>
		<QuietCopy title={props.title} hint={props.hint} />
	</Checkbox>
);

const Choice = (props: { first?: boolean; name: string; hint?: string; selected: boolean; onPick: () => void }) => (
	<QuietRowAction first={props.first} aria-pressed={props.selected} onClick={props.onPick}>
		<QuietCopy title={props.name} hint={props.hint} />
		{props.selected ? <Check size={16} aria-hidden="true" style={{ flexShrink: 0 }} /> : null}
	</QuietRowAction>
);

const DesignArgument = ({ spec, args, onChange }: { spec: ComponentArgSpec; args: PostPresentation['renderArgs']; onChange: (value: unknown) => void }) => {
	const stored = args?.[spec.name];
	const value: any = stored === undefined ? spec.default : stored;
	const label = spec.label || spec.name;
	if (spec.type === 'boolean') return <Tick title={label} hint={spec.description} checked={value === true || value === 'true'} onChange={onChange} />;
	if (!['string', 'text', 'number', 'enum', 'color'].includes(spec.type) || (value !== null && typeof value === 'object'))
		return (
			<Box>
				<Text fontSize="xs" fontWeight={600} color="var(--tt-text, #5a5a66)">
					{label}
				</Text>
				<StructuredValue label={label} value={value} onChange={onChange} />
			</Box>
		);
	// A cleared number or line goes back to the default, so the default is shown
	// beside the field instead of being typed back into it.
	const usesDefault = spec.type === 'number' || spec.type === 'string' || spec.type === 'color';
	return (
		<Box as="label" display="block">
			<ArgField
				spec={spec.type === 'number' && spec.default !== undefined ? { ...spec, label: `${label} (default ${spec.default})` } : spec}
				value={usesDefault ? (stored as any) : value}
				onChange={onChange}
			/>
		</Box>
	);
};

type PickerProps = { value: PostPresentation; onChange: (next: PostPresentation) => void; preview: PostDesignScope };

const AccountDesignPicker = ({ accountKey, value, onChange, preview }: PickerProps & { accountKey: string }) => {
	const { rows, complete, error, retry, coldLoading } = useAccountComponents(accountKey);
	const [search, setSearch] = React.useState('');
	const [otherOpen, setOtherOpen] = React.useState(false);
	const [pickedId, setPickedId] = React.useState<string | null>(null);
	const design = value.renderComponent || null;
	const linked = isLinkedDesign(design);
	const source = React.useMemo(() => designSource(design, rows, pickedId), [design, rows, pickedId]);
	const crystal: Record<string, any> | null = linked ? source?.crystal || null : (design as Record<string, any> | null);
	const specs = React.useMemo(() => designArgSpecs(crystal), [crystal]);
	const [designs, others] = React.useMemo(() => {
		const post = new Set(rows.filter((row) => isPostDesign(row.crystal)).map((row) => row.id));
		return [rows.filter((row) => post.has(row.id)), rows.filter((row) => !post.has(row.id))];
	}, [rows]);

	const needle = search.trim().toLowerCase();
	const found = (list: BuilderThing[]) => (needle ? list.filter((row) => componentName(row.crystal).toLowerCase().includes(needle)) : list);
	const pick = (row: BuilderThing) => {
		if (row.id === source?.id) return;
		setPickedId(row.id);
		onChange({ ...value, renderComponent: linked ? { id: row.id } : designCopy(row.crystal), renderArgs: null });
	};
	const choices = (list: BuilderThing[], firstRow = true) =>
		list.map((row, index) => (
			<Choice key={row.id} first={firstRow && index === 0} name={componentName(row.crystal)} selected={row.id === source?.id} onPick={() => pick(row)} />
		));
	const foundOthers = found(others);
	const showOthers = otherOpen || !!needle;

	return (
		<Flex direction="column" gap={4} minWidth={0} data-testid="post-design-picker">
			<QuietSection
				label={
					<Flex as="span" alignItems="center" gap={2}>
						Design
						{coldLoading ? <Spinner size="xs" role="status" aria-label="Loading your Components" /> : null}
					</Flex>
				}
			>
				{rows.length > SEARCH_FROM ? (
					<Input
						variant="unstyled"
						type="search"
						aria-label="Search Components"
						placeholder="Search Components"
						value={search}
						onChange={(event) => setSearch(event.target.value)}
						sx={quietSx('field')}
					/>
				) : null}
				{/* the 8px inline padding leaves room for the rows' hover wash */}
				<Box role="group" aria-label="Design" aria-busy={coldLoading} maxHeight="320px" overflowY="auto" marginX="-8px" paddingX="8px">
					<Choice first name="Standard" selected={!design} onPick={() => onChange({ ...value, renderComponent: null, renderArgs: null })} />
					{design && !source ? (
						<Choice
							name={linked ? 'Linked Component' : componentName(design as Record<string, any>)}
							hint={linked ? 'Not one of your Components' : 'Copy kept in this post'}
							selected
							onPick={() => {}}
						/>
					) : null}
					{found(designs).length ? (
						<Box paddingTop={3}>
							<QuietSection label="Post designs">{choices(found(designs))}</QuietSection>
						</Box>
					) : null}
					{foundOthers.length ? (
						<QuietDisclosure
							title="Other Components"
							hint={source && others.includes(source) ? componentName(source.crystal) : String(foundOthers.length)}
							open={showOthers}
							onToggle={setOtherOpen}
						>
							{showOthers ? <div>{choices(foundOthers)}</div> : null}
						</QuietDisclosure>
					) : null}
				</Box>
				{needle && !found(rows).length ? <Text fontSize="sm">No Components match “{search.trim()}”.</Text> : null}
				{error ? (
					<Flex role="alert" alignItems="center" gap={3} fontSize="sm">
						<Text minWidth={0} flex={1}>
							{error}
						</Text>
						<QuietButton weight="buttonQuiet" onClick={() => void retry()}>
							Retry
						</QuietButton>
					</Flex>
				) : null}
				{(complete || !accountKey) && !designs.length ? (
					<Text fontSize="sm" color="var(--tt-text, #5a5a66)">
						Any saved Component can be a post design.{' '}
						<Box as={Link} to="/docs/builder/post-designs" target="_blank" color="var(--tt-link, #2f8fd6)" textDecoration="underline">
							How post designs work
						</Box>
					</Text>
				) : null}
			</QuietSection>

			{design && specs.length ? (
				<QuietSection label="Arguments" css={{ gap: '12px' }}>
					<React.Suspense fallback={<Spinner size="xs" role="status" aria-label="Loading argument fields" />}>
						{specs.map((spec) => (
							<DesignArgument
								key={`${source?.id || 'copy'}:${spec.name}`}
								spec={spec}
								args={value.renderArgs}
								onChange={(next) => onChange({ ...value, renderArgs: withRenderArg(value.renderArgs, spec, next) })}
							/>
						))}
					</React.Suspense>
				</QuietSection>
			) : null}

			<Box>
				{design ? (
					<Tick
						title="Keep a copy in this post"
						hint={linked ? 'Viewers need access to this Component. Later edits to it change this post.' : 'Everyone who sees the post sees this design.'}
						checked={!linked}
						// without the saved Component there is nothing to copy or link to
						disabled={!source}
						onChange={(copy) => source && onChange({ ...value, renderComponent: copy ? designCopy(source.crystal) : { id: source.id } })}
					/>
				) : null}
				<Tick
					title="Full width"
					hint="Spans the page. Never wider or taller than the window."
					checked={value.width === 'full'}
					onChange={(full) => onChange({ ...value, width: full ? 'full' : null })}
				/>
				<Tick
					title="Borderless attached Things"
					hint="Attached Things are drawn with no frame and no padding."
					checked={value.thingFrame === 'bare'}
					onChange={(bare) => onChange({ ...value, thingFrame: bare ? 'bare' : null })}
				/>
			</Box>

			{design ? (
				<QuietSection label="Preview">
					<Box maxHeight="360px" overflow="auto" data-testid="post-design-preview">
						<PostDesignPreview renderComponent={design} renderArgs={value.renderArgs} post={preview} />
					</Box>
				</QuietSection>
			) : null}
		</Flex>
	);
};

export const PostDesignPicker = (props: PickerProps) => {
	const accountKey = useAccountKey();
	return <AccountDesignPicker key={accountKey} accountKey={accountKey} {...props} />;
};

/** The composer's collapsed "Appearance" row. The picker mounts on first open. */
export const PostAppearanceRow = ({ value, onChange, preview }: PickerProps) => {
	const [open, setOpen] = React.useState(false);
	const accountKey = useAccountKey();
	const linkedRow = cache?.key === accountKey ? designSource(isLinkedDesign(value.renderComponent) ? value.renderComponent : null, cache.rows) : null;
	// typing in the post keeps its own urgent render; the preview follows
	const deferredPreview = React.useDeferredValue(preview);
	return (
		<QuietDisclosure first title="Appearance" hint={presentationSummary(value, linkedRow && componentName(linkedRow.crystal))} open={open} onToggle={setOpen}>
			{open ? <PostDesignPicker value={value} onChange={onChange} preview={deferredPreview} /> : null}
		</QuietDisclosure>
	);
};

const PostDesignDialogContent = ({ post, onClose, onSave }: Omit<Parameters<typeof PostDesignDialog>[0], 'isOpen'>) => {
	const [value, setValue] = React.useState(() => presentationOf(post));
	const [saving, setSaving] = React.useState(false);
	const preview = React.useMemo(() => postDesignScope(post, `/post/${post.id}`), [post]);
	const save = async () => {
		setSaving(true);
		try {
			// only what changes: a choice made, or null for one taken away
			const next = presentationFields(value, post);
			if (Object.keys(next).length) await onSave(next);
			onClose();
		} catch {
			// onSave reports the failure; the choices stay here for another try
			setSaving(false);
		}
	};
	return (
		<ModalContent containerProps={{ zIndex: DRAWER_MODAL_Z }} borderRadius="var(--tt-radius-md, 12px)" marginX={3}>
			<ModalHeader fontSize="md" paddingX={4} paddingRight={12}>
				Appearance
			</ModalHeader>
			<ModalCloseButton isDisabled={saving} />
			<ModalBody paddingX={4} paddingY={0}>
				<Box as="fieldset" disabled={saving} border={0} margin={0} padding={0} minWidth={0}>
					<PostDesignPicker value={value} onChange={setValue} preview={preview} />
				</Box>
			</ModalBody>
			<ModalFooter paddingX={4} columnGap={2}>
				<QuietButton weight="buttonPlain" disabled={saving} onClick={onClose}>
					Cancel
				</QuietButton>
				<QuietButton weight="buttonPrimary" disabled={saving} aria-busy={saving} onClick={() => void save()}>
					{saving ? <Spinner size="xs" role="status" aria-label="Saving" /> : null}
					Save
				</QuietButton>
			</ModalFooter>
		</ModalContent>
	);
};

/** The owner's "Appearance…" dialog. The content mounts on open, so it always starts from the saved post. */
export function PostDesignDialog({ post, isOpen, onClose, onSave }: { post: PublicPost; isOpen: boolean; onClose: () => void; onSave: (next: PostPresentation) => Promise<void> }) {
	return (
		<Modal isOpen={isOpen} onClose={onClose} size="lg" scrollBehavior="inside">
			<ModalOverlay zIndex={DRAWER_MODAL_OVERLAY_Z} />
			<PostDesignDialogContent post={post} onClose={onClose} onSave={onSave} />
		</Modal>
	);
}
