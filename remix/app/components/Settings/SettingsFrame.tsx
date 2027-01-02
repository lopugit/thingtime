import React from 'react';
import { Box, Flex } from '@chakra-ui/react';

import { PageHeader, PageShell, type PageShellWidth } from '~/components/Layout/PageShell';
import { quietStyle, quietSx } from '~/theme/quiet';

// Every settings page is this frame: whose settings they are, a title, one tab
// bar and the chosen tab's sections. A person's own settings and the platform
// account's settings (Admin) differ only in the tabs they pass.

/** The page around a set of settings: the account they belong to and a title. */
export const SettingsFrame = (props: {
	/** Whose settings these are, such as `@ada`. */
	account: string;
	title: string;
	/** Content column width in px. */
	width?: PageShellWidth;
	/** Shown on the right of the title. */
	after?: React.ReactNode;
	children: React.ReactNode;
}) => (
	<PageShell width={props.width ?? 860}>
		<PageHeader eyebrow={props.account} title={props.title} variant="ink" after={props.after} />
		{props.children}
	</PageShell>
);

export type SettingsBarTab = { id: string; label: string; href: string };

/**
 * The tab bar of a settings page. Each tab is an address, so each is a link:
 * a plain click calls `onSelect`, and a modified click opens the address.
 */
export const SettingsTabBar = (props: { label: string; tabs: readonly SettingsBarTab[]; current: string; onSelect: (id: string) => void }) => (
	<Flex as="nav" aria-label={props.label} sx={quietStyle('segmented', { 'flex-wrap': 'wrap' })}>
		{props.tabs.map((tab) => (
			<Box
				as="a"
				key={tab.id}
				href={tab.href}
				aria-current={tab.id === props.current ? 'page' : undefined}
				sx={{
					...quietSx('segment', { 'white-space': 'nowrap', 'text-decoration': 'none' }),
					'&[aria-current="page"]': quietStyle('segmentOn')
				}}
				onClick={(event: React.MouseEvent) => {
					if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
					event.preventDefault();
					props.onSelect(tab.id);
				}}
			>
				{tab.label}
			</Box>
		))}
	</Flex>
);
