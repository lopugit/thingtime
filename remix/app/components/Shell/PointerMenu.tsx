import React from 'react';
import { Box, Portal } from '@chakra-ui/react';

export type PointerMenuItem = { id: string; label: string };
export type PointerMenuState = { x: number; y: number; items: PointerMenuItem[]; onSelect: (id: string) => void };

/** A small menu where the pointer was right-clicked; a click outside closes it. */
export const PointerMenu = ({ menu, onClose }: { menu: PointerMenuState | null; onClose: () => void }) =>
	menu && menu.items.length ? (
		<Portal>
			<Box position="fixed" inset={0} zIndex={10259} onClick={onClose} onContextMenu={(event) => event.preventDefault()}>
				<Box
					position="fixed"
					left={`${Math.min(menu.x, (typeof window !== 'undefined' ? window.innerWidth : 999) - 180)}px`}
					top={`${menu.y}px`}
					zIndex={10260}
					background="var(--tt-card, #ffffff)"
					borderRadius="var(--tt-radius-md, 10px)"
					boxShadow="var(--tt-shadow-popover, 0 8px 30px rgba(0,0,0,0.12))"
					paddingY={1}
					minWidth="160px"
				>
					{menu.items.map((item) => (
						<Box
							key={item.id}
							as="button"
							display="block"
							width="100%"
							textAlign="left"
							paddingX={3}
							paddingY="6px"
							fontSize="13px"
							_hover={{ background: 'var(--tt-surface-hover, #f7f7f9)' }}
							onClick={() => {
								onClose();
								menu.onSelect(item.id);
							}}
						>
							{item.label}
						</Box>
					))}
				</Box>
			</Box>
		</Portal>
	) : null;
