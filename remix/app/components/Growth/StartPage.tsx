import { Box, Button, Flex, Input, Text } from '@chakra-ui/react';
import React from 'react';
import { Link as RouterLink, useNavigate, useSearchParams } from 'react-router';

import { useThingtime } from '~/components/Thingtime/useThingtime';
import { buildThingModeUrl } from '~/components/Thingtime/thingRoute';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { useLopu } from '~/components/Lopu/useLopu';

import { GROWTH_BORDER, GROWTH_CARD, GROWTH_FOCUS, GROWTH_INK, GROWTH_SURFACE, GROWTH_TEXT, GrowthSectionTitle, GrowthShell } from './GrowthChrome';
import {
	emptyStarterRow,
	GROWTH_PATHS,
	readStarterDrafts,
	sampleRows,
	STARTER_DRAFT_STORAGE_KEY,
	STARTER_ROW_MAX,
	STARTER_TEMPLATES,
	starterById,
	starterThingValue,
	writeStarterDrafts,
	type StarterDraftFile,
	type StarterId,
	type StarterRow
} from './growthContent';

const readFile = (): StarterDraftFile => {
	try {
		return readStarterDrafts(window.sessionStorage.getItem(STARTER_DRAFT_STORAGE_KEY));
	} catch {
		return { version: 1, lastId: null, drafts: {} };
	}
};

export const StartPage = () => {
	const [params, setParams] = useSearchParams();
	const navigate = useNavigate();
	const user = useCurrentUser();
	const lopu = useLopu();
	const { setThingtime } = useThingtime();
	const requested = starterById(params.get('template'));
	const template = requested ?? STARTER_TEMPLATES[0];
	const [file, setFile] = React.useState<StarterDraftFile>({ version: 1, lastId: null, drafts: {} });
	const [ready, setReady] = React.useState(false);

	const templateOnLoad = params.get('template');
	React.useEffect(() => {
		const stored = readFile();
		setFile((current) => (current.lastId || Object.keys(current.drafts).length ? current : stored));
		setReady(true);
		if (!templateOnLoad && stored.lastId) {
			setParams({ template: stored.lastId }, { replace: true });
		}
		// Read the browser draft once. Later edits stay in React state.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	React.useEffect(() => {
		if (!ready) return;
		try {
			window.sessionStorage.setItem(STARTER_DRAFT_STORAGE_KEY, writeStarterDrafts(file));
		} catch {
			// The draft still lives in this page if the browser refuses storage.
		}
	}, [file, ready]);

	const rows = file.drafts[template.id] ?? sampleRows(template);

	const updateFile = (nextRows: StarterRow[], lastId: StarterId = template.id) => {
		setFile((current) => ({
			version: 1,
			lastId,
			drafts: { ...current.drafts, [template.id]: nextRows }
		}));
	};

	const choose = (id: StarterId) => {
		const next = starterById(id);
		setParams({ template: id });
		setFile((current) => ({
			version: 1,
			lastId: id,
			drafts: next && !current.drafts[id] ? { ...current.drafts, [id]: sampleRows(next) } : current.drafts
		}));
	};

	const editCell = (index: number, key: string, value: string) => {
		const next = rows.map((row, rowIndex) => (rowIndex === index ? { ...row, [key]: value } : row));
		updateFile(next);
	};

	const addRow = () => {
		if (rows.length >= STARTER_ROW_MAX) {
			lopu({ title: 'This browser draft is full', description: 'Open it in Thingtime to keep going. The cap is only for this tab’s draft.', status: 'info' });
			return;
		}
		updateFile([...rows, emptyStarterRow(template)]);
	};

	const removeRow = (index: number) => {
		updateFile(rows.filter((_, rowIndex) => rowIndex !== index));
	};

	const openInApp = () => {
		const next: StarterDraftFile = {
			version: 1,
			lastId: template.id,
			drafts: { ...file.drafts, [template.id]: rows }
		};
		setFile(next);
		try {
			window.sessionStorage.setItem(STARTER_DRAFT_STORAGE_KEY, writeStarterDrafts(next));
		} catch {
			// Opening the tree still works when this tab cannot store the draft.
		}
		try {
			setThingtime(template.thingPath, starterThingValue(template, rows), { namespace: 'user' });
			navigate(buildThingModeUrl('view', template.thingPath));
		} catch {
			lopu({ title: 'Could not open the starter', description: 'Your edits are still on this page. Try again in a moment.', status: 'error' });
		}
	};

	const signedIn = !!user && !user.temporary;

	return (
		<GrowthShell
			eyebrow="Try it before you sign up"
			title="Make a thing in a minute."
			lede="Pick a starter, change a line, and open it in Thingtime. No account yet. This draft stays in this browser until you put it in the app."
		>
			<Box as="section" aria-label="Starter templates" display="grid" gridTemplateColumns={['1fr', '1fr 1fr']} gap={3}>
				{STARTER_TEMPLATES.map((item) => {
					const selected = item.id === template.id;
					return (
						<Box
							key={item.id}
							as="button"
							type="button"
							onClick={() => choose(item.id)}
							aria-pressed={selected}
							textAlign="left"
							background={selected ? GROWTH_INK : GROWTH_CARD}
							color={selected ? GROWTH_CARD : GROWTH_INK}
							border={`1px solid ${selected ? GROWTH_INK : GROWTH_BORDER}`}
							borderRadius="16px"
							padding={[4, 5]}
							_hover={{ borderColor: GROWTH_INK }}
							_focusVisible={GROWTH_FOCUS}
						>
							<Text fontSize="20px" lineHeight="1">{item.emoji}</Text>
							<Text as="span" display="block" marginTop={3} fontSize="18px" fontWeight={700} letterSpacing="-0.03em">{item.title}</Text>
							<Text as="span" display="block" marginTop={2} fontSize="14px" lineHeight="1.55" color={selected ? 'rgba(255,255,255,0.82)' : GROWTH_TEXT}>{item.summary}</Text>
						</Box>
					);
				})}
			</Box>

			<Box as="section" aria-labelledby="starter-editor-title" marginTop={[8, 10]} background={GROWTH_CARD} border={`1px solid ${GROWTH_BORDER}`} borderRadius="16px" padding={[4, 6]}>
				<Flex justifyContent="space-between" alignItems="flex-start" gap={4} flexWrap="wrap">
					<Box>
						<GrowthSectionTitle id="starter-editor-title">{template.emoji} {template.title}</GrowthSectionTitle>
						<Text color={GROWTH_TEXT} fontSize="14px" lineHeight="1.6" marginTop={2} maxWidth="560px">{template.shareLine}</Text>
					</Box>
					<Button onClick={() => updateFile(sampleRows(template))} variant="outline" minHeight="40px" fontSize="13px" color={GROWTH_INK} borderColor={GROWTH_BORDER} _hover={{ background: GROWTH_SURFACE }} _focusVisible={GROWTH_FOCUS}>
						Reset sample
					</Button>
				</Flex>

				<Flex direction="column" gap={4} marginTop={6}>
					{rows.length === 0 ? (
						<Text color={GROWTH_TEXT} fontSize="14px">Nothing here yet. Add an entry, or reset the sample.</Text>
					) : null}
					{rows.map((row, index) => (
						<Box key={`${template.id}-${index}`} border={`1px solid ${GROWTH_BORDER}`} borderRadius="12px" padding={4} background={GROWTH_SURFACE}>
							<Flex justifyContent="space-between" alignItems="center" marginBottom={3}>
								<Text fontFamily="mono" fontSize="11px" color={GROWTH_TEXT}>Entry {index + 1}</Text>
								<Button onClick={() => removeRow(index)} variant="ghost" size="sm" minHeight="36px" color={GROWTH_TEXT} _focusVisible={GROWTH_FOCUS}>
									Remove
								</Button>
							</Flex>
							<Box display="grid" gridTemplateColumns={['1fr', template.fields.length > 2 ? '1fr 1fr' : '1fr']} gap={3}>
								{template.fields.map((field) => {
									const inputId = `${template.id}-${index}-${field.key}`;
									return (
										<Box key={field.key}>
											<Text as="label" htmlFor={inputId} display="block" fontSize="12px" fontWeight={600} color={GROWTH_INK} marginBottom={1}>{field.label}</Text>
											<Input
												id={inputId}
												value={row[field.key] ?? ''}
												placeholder={field.placeholder}
												onChange={(event) => editCell(index, field.key, event.target.value)}
												color={GROWTH_INK}
												background={GROWTH_CARD}
												borderColor={GROWTH_BORDER}
												fontSize="14px"
												_focusVisible={GROWTH_FOCUS}
											/>
										</Box>
									);
								})}
							</Box>
						</Box>
					))}
				</Flex>

				<Flex gap={3} flexWrap="wrap" marginTop={5}>
					<Button onClick={addRow} minHeight="44px" fontSize="14px" background={GROWTH_SURFACE} color={GROWTH_INK} border={`1px solid ${GROWTH_BORDER}`} _hover={{ borderColor: GROWTH_INK }} _focusVisible={GROWTH_FOCUS}>
						Add an entry
					</Button>
					<Button onClick={openInApp} minHeight="44px" fontSize="14px" background={GROWTH_INK} color={GROWTH_CARD} _hover={{ opacity: 0.85 }} _focusVisible={GROWTH_FOCUS}>
						Open in Thingtime
					</Button>
					{signedIn ? (
						<Button as={RouterLink} to="/things" minHeight="44px" fontSize="14px" variant="outline" color={GROWTH_INK} borderColor={GROWTH_BORDER} _focusVisible={GROWTH_FOCUS}>
							Your saved things
						</Button>
					) : (
						<Button as={RouterLink} to="/register" minHeight="44px" fontSize="14px" variant="outline" color={GROWTH_INK} borderColor={GROWTH_BORDER} _focusVisible={GROWTH_FOCUS}>
							Create a free account
						</Button>
					)}
				</Flex>
				<Text color={GROWTH_TEXT} fontSize="13px" lineHeight="1.65" marginTop={4}>
					Open in Thingtime copies this into the tree in this browser. Creating an account keeps you signed in. It does not, by itself, upload this starter. Come back to {GROWTH_PATHS.start} after you register if you want the same draft.
				</Text>
			</Box>
		</GrowthShell>
	);
};

export default StartPage;
