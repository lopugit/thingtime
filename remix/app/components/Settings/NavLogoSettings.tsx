import React from 'react';
import { Box, Button, Flex, Text } from '@chakra-ui/react';

import { useCurrentPageBuilder } from '../Builder/CurrentPageBuilder';
import { WebpageBlocksRenderer } from '../Builder/WebpageBlocksRenderer';
import { NAV_LOGO_DOCUMENT_KEY, NAV_LOGO_SQUARES, NAV_LOGO_THEME_FILL, navLogoBlocks, navLogoSquareFill, setNavLogoSquareFill } from '../Nav/navLogoBlocks';
import { settingsDocumentBlocks } from './settingsDocument';
import { SettingsDocumentHost } from './SettingsDocumentHost';
import { SettingRow, SettingsSection } from './SettingsSection';

// Saved documents are in the sanitizer's shape, so compare against that.
const DEFAULT_LOGO = JSON.stringify(settingsDocumentBlocks(navLogoBlocks));

/** A colour input needs #rrggbb; the browser resolves theme variables and names for us. */
const toHex = (fill: string, probe: HTMLElement | null): string => {
	if (!probe) return '#ff69b4';
	probe.style.color = '';
	probe.style.color = fill;
	const [r, g, b] = (getComputedStyle(probe).color.match(/[\d.]+/g) || ['255', '105', '180']).map(Number);
	return `#${[r, g, b].map((value) => Math.round(value).toString(16).padStart(2, '0')).join('')}`;
};

// Settings → Appearance → Navigation logo. The logo is one private Builder
// document (an <svg> and its four <rect> squares): the swatches recolour a
// square, and Builder mode edits every block, attribute and style in place.
export function NavLogoSettings() {
	const builder = useCurrentPageBuilder();
	const probe = React.useRef<HTMLSpanElement>(null);
	const [, repaint] = React.useReducer((count: number) => count + 1, 0);
	// The probe exists after the first commit; draw the swatches again with real colours.
	React.useEffect(() => repaint(), []);

	// Builder mode is a saved preference: switch it on first, then enter this page.
	const enterBuilder = React.useRef(false);
	React.useEffect(() => {
		if (enterBuilder.current && builder.enabled) {
			enterBuilder.current = false;
			if (!builder.active) builder.toggle();
		}
	}, [builder]);
	const openBuilder = () => {
		if (builder.enabled) builder.toggle();
		else {
			enterBuilder.current = true;
			builder.setEnabled(true);
		}
	};

	return (
		<SettingsSection eyebrow="Navigation logo" description="The Thingtime mark at the right of the navigation bar. It follows your theme colour until you recolour it." summary="Colours and styles of the four squares">
			<Box id="nav-logo" minW={0}>
				<Box ref={probe} as="span" display="none" aria-hidden="true" />
				<SettingsDocumentHost documentKey={NAV_LOGO_DOCUMENT_KEY} defaultDocument={navLogoBlocks} scopeKey="settings" title="Navigation logo" editLayoutLabel="Edit logo blocks" previewRuntimeLayoutDraft>
					{({ blocks, chrome, editing, setBlocks, save, canSave, saving, dirty }) => (
						<Flex direction="column" gap={3} minW={0}>
							<Flex align="center" gap={4} flexWrap="wrap">
								<Box
									data-testid="nav-logo-preview"
									padding="14px"
									borderRadius="var(--tt-radius-md, 12px)"
									border="1px solid var(--tt-border-light, #f0f0f2)"
									background="var(--tt-card, #ffffff)"
									sx={{ '& svg': { width: '56px !important', height: '56px !important' } }}
								>
									<WebpageBlocksRenderer blocks={blocks} componentsByRef={{}} chrome={chrome} bare />
								</Box>
								<Text flex="1 1 220px" fontSize="xs" color="var(--tt-muted, #9a9aa6)">
									{editing
										? 'Click the logo or a square to edit its attributes and styles in the Builder inspector, then save the layout.'
										: builder.active
										? 'Choose "Edit logo blocks" above to select the logo or a single square.'
										: 'Recolour a square below, or open the Builder to change any attribute or style of the logo and each square.'}
								</Text>
							</Flex>
							{!editing &&
								NAV_LOGO_SQUARES.map((square) => {
									const fill = navLogoSquareFill(blocks, square.id);
									if (fill === null) return null; // removed in the Builder
									return (
										<SettingRow key={square.id} label={square.label} hint={fill === NAV_LOGO_THEME_FILL ? 'Follows your theme colour' : fill}>
											<Flex align="center" gap={2}>
												<input
													type="color"
													aria-label={`${square.label} colour`}
													value={toHex(fill, probe.current)}
													disabled={saving}
													style={{ width: 36, height: 28, padding: 0, border: 0, background: 'none', cursor: 'pointer' }}
													onChange={(event) => setBlocks(setNavLogoSquareFill(blocks, square.id, event.target.value))}
												/>
												<Button size="xs" variant="ghost" isDisabled={saving || fill === NAV_LOGO_THEME_FILL} onClick={() => setBlocks(setNavLogoSquareFill(blocks, square.id, NAV_LOGO_THEME_FILL))}>
													Use theme colour
												</Button>
											</Flex>
										</SettingRow>
									);
								})}
							{!editing && (
								<Flex gap={2} flexWrap="wrap" align="center">
									<Button size="sm" isDisabled={!dirty || !canSave} isLoading={saving} onClick={() => void save()}>
										Save logo
									</Button>
									<Button size="sm" variant="ghost" isDisabled={saving || JSON.stringify(blocks) === DEFAULT_LOGO} onClick={() => setBlocks(navLogoBlocks)}>
										Reset to default
									</Button>
									<Button size="sm" variant="ghost" aria-pressed={builder.active} onClick={openBuilder}>
										{builder.active ? 'Close the Builder' : 'Edit in the Builder'}
									</Button>
									{dirty && (
										<Text fontSize="xs" color="var(--tt-muted, #9a9aa6)" role="status">
											Unsaved changes
										</Text>
									)}
								</Flex>
							)}
						</Flex>
					)}
				</SettingsDocumentHost>
			</Box>
		</SettingsSection>
	);
}
