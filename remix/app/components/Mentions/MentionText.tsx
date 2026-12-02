import React from 'react';
import { Box, Text } from '@chakra-ui/react';
import { Link, useInRouterContext, useNavigate } from 'react-router';

import { profileMentionHref, splitMentionSegments } from '~/utils/mentions';

// Shared @mention rendering for plain-text surfaces (messenger rows, profile
// bios, post text via PostCard's hashtag pass). Rich-text blocks get the same
// links from the inline HTML sanitizer (components/Editor/inlineHtmlText.ts,
// linkMentions) and the same look from MENTION_LINK_SX.
//
// Mentions link on grammar alone — no client-side existence check (the render
// must stay cheap; the profile page handles names nobody holds) — and the
// literal `@Name` text is kept, only wrapped.

export const MENTION_COLOR = 'var(--tt-accent, #7c5cff)';

// rich-text (dangerouslySetInnerHTML) styling for sanitizer-emitted mention
// anchors, matching MentionLink
export const MENTION_LINK_SX = {
	'a[data-tt-mention]': { color: MENTION_COLOR, fontWeight: 600, textDecoration: 'none' },
	'a[data-tt-mention]:hover': { textDecoration: 'underline' }
} as const;

// `tone="inherit"` is for text on a coloured surface (your own accent chat
// bubble), where the accent link colour would vanish: the link keeps the
// surrounding colour and is marked by weight and an underline instead.
export type MentionTone = 'accent' | 'inherit';

export const MentionLink = ({ username, children, tone = 'accent' }: { username: string; children: React.ReactNode; tone?: MentionTone }) => (
	<Link to={profileMentionHref(username)} data-tt-mention={username}>
		{tone === 'inherit' ? (
			<Text as="span" color="inherit" fontWeight={700} textDecoration="underline" textUnderlineOffset="2px" _hover={{ opacity: 0.85 }}>
				{children}
			</Text>
		) : (
			<Text as="span" color={MENTION_COLOR} fontWeight={600} _hover={{ textDecoration: 'underline' }}>
				{children}
			</Text>
		)}
	</Link>
);

// Plain text with every @mention linked. `renderText` lets a caller keep its
// own inline token pass (for example custom emoji) on the non-mention text;
// the grammars must stay disjoint, which `:emoji:` and `@name` are.
// The output is ONE inline <span>, so a flex/grid parent lays the whole text
// out as a single item instead of stacking every link on its own row.
export const MentionText = ({
	text,
	renderText,
	tone = 'accent'
}: {
	text: string;
	renderText?: (text: string, key: string) => React.ReactNode;
	tone?: MentionTone;
}) => {
	const segments = React.useMemo(() => splitMentionSegments(text), [text]);
	if (!segments.some((segment) => segment.kind === 'mention')) return <span>{renderText ? renderText(text, 'all') : text}</span>;
	return (
		<span>
			{segments.map((segment, index) =>
				segment.kind === 'mention' ? (
					<MentionLink key={`m${index}`} username={segment.username} tone={tone}>
						{segment.text}
					</MentionLink>
				) : (
					<React.Fragment key={`t${index}`}>{renderText ? renderText(segment.text, `t${index}`) : segment.text}</React.Fragment>
				)
			)}
		</span>
	);
};

// Sanitizer-emitted mention anchors are plain <a href> inside innerHTML; this
// wrapper turns a plain left click on one into in-app navigation (new-tab and
// modified clicks keep the browser default). Outside a router it renders the
// children untouched and the anchors navigate normally.
export const MentionLinkClicks = ({ children }: { children: React.ReactNode }) =>
	useInRouterContext() ? <RouterMentionLinkClicks>{children}</RouterMentionLinkClicks> : <>{children}</>;

const RouterMentionLinkClicks = ({ children }: { children: React.ReactNode }) => {
	const navigate = useNavigate();
	const onClick = React.useCallback(
		(event: React.MouseEvent<HTMLElement>) => {
			if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
			const target = event.target as Element | null;
			const anchor = target?.closest?.('a[data-tt-mention]');
			if (!anchor || !event.currentTarget.contains(anchor)) return;
			const href = anchor.getAttribute('href') || '';
			if (!href.startsWith('/profile/')) return;
			event.preventDefault();
			navigate(href);
		},
		[navigate]
	);
	return (
		<Box display="contents" onClick={onClick}>
			{children}
		</Box>
	);
};
