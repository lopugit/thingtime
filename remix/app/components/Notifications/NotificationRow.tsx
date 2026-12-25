import React from 'react';
import { LopuMarkdown } from '~/components/Lopu/LopuMarkdown';
import { Box, Center, Flex, Text } from '@chakra-ui/react';

import { UserBadges } from '~/components/Badges/UserBadges';
import { ProfileAvatarCircle } from '~/components/Profile/ProfilePage';
import { RAINBOW } from '~/theme/rainbow';
import { type NotificationItem } from './notificationCore';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { DontShowAgain } from './DontShowAgain';
import { useNotificationMutes } from './notificationMutes.client';
import { notificationRowFields, turnOffNotification } from './notificationRowFields';

// One notification row, shared by the nav bell popover (dense) and the
// /notifications history page (with category + unread meta). Unread rows sit
// on the alt surface; the type emoji badges the avatar; system notes wear
// Lopu's 🦄 in a rainbow ring instead of a person's avatar.

const MUTED = 'var(--tt-muted, #9a9aa6)';
const INK = 'var(--tt-ink, #16161a)';

const LopuAvatar = ({ size }: { size: string }) => (
  <Center flexShrink={0} width={size} height={size} borderRadius="full" background={RAINBOW} padding="2px" aria-label="Lopu">
    <Center width="100%" height="100%" borderRadius="full" background="var(--tt-card, #ffffff)" fontSize="sm" lineHeight="1">
      🦄
    </Center>
  </Center>
);

export const NotificationRow = (props: {
  item: NotificationItem;
  onClick?: (item: NotificationItem) => void;
  // popover density: tighter clamps, no category meta
  dense?: boolean;
  // before "Don't show again" acts (the bell closes its list for the dialog)
  onTurnOff?: () => void;
}) => {
  const { item, dense } = props;
  // The Builder page's row template draws these same fields.
  const row = notificationRowFields(item, useNotificationMutes(useCurrentUser()?.id));
  const { system, unread } = row;
  const interactive = !!props.onClick && row.state !== 'quiet';

  return (
    // The row's own button and "Don't show again" are siblings: a button cannot hold a button.
    <Box
      width="100%"
      borderRadius="var(--tt-radius-md, 12px)"
      background={unread ? 'var(--tt-surface-alt, #f5f5f7)' : 'transparent'}
      _hover={{ background: 'var(--tt-surface-hover, #ececee)' }}
      // The aside's grey is for a card; an unread or hovered row is a wash.
      sx={{ [unread ? '& [data-dont-show-again]' : '&:hover [data-dont-show-again]']: { color: 'var(--tt-text, #5a5a66)' } }}
    >
      <Flex
        as="button"
        type="button"
        width="100%"
        textAlign="left"
        alignItems="flex-start"
        columnGap={2.5}
        paddingX={2}
        paddingY={2}
        borderRadius="var(--tt-radius-md, 12px)"
        background="transparent"
        cursor={interactive ? 'pointer' : 'default'}
        aria-label={row.label}
        onClick={() => props.onClick?.(item)}
      >
        <Box position="relative" flexShrink={0}>
          {system ? (
            <LopuAvatar size="32px" />
          ) : (
            <ProfileAvatarCircle avatarUrl={item.actorAvatarUrl} name={item.actorName || item.actorUsername || '?'} size="32px" fontSize="sm" />
          )}
          <Box position="absolute" bottom="-4px" right="-4px" fontSize="11px" lineHeight="1" aria-hidden="true">
            {row.emoji}
          </Box>
        </Box>
        <Box minWidth={0} flex="1" whiteSpace="normal">
          <Text as="div" fontSize="xs" color={INK} overflowWrap="anywhere">
            {row.actor ? (
              <>
                <Text as="span" fontWeight={700}>
                  {row.actor}
                </Text>{' '}
                <UserBadges userId={row.actorId} size="xs" /> {row.text}
              </>
            ) : (
              <Text as="span" fontWeight={600}>
                {row.text}
              </Text>
            )}
          </Text>
          {item.richText && !dense ? <Box fontSize="xs" overflowWrap="anywhere"><LopuMarkdown text={item.richText} /></Box> : (item.detail || item.preview) && item.type !== 'reaction' && (
            <Text fontSize="xs" color={item.outcome === 'error' ? 'var(--tt-danger, #d6455a)' : MUTED} noOfLines={dense ? 2 : undefined} whiteSpace="pre-wrap" overflowWrap="anywhere">
              {dense ? item.preview : item.detail || item.preview}
            </Text>
          )}
          {row.image && <Box as="img" src={row.image} alt="Thingtime notification illustration" width="100%" maxWidth="300px" mt={2} borderRadius="8px" />}
          <Flex alignItems="center" columnGap={1.5} rowGap={0.5} flexWrap="wrap" marginTop={0.5}>
            <Text as="time" dateTime={row.createdAt} title={row.timeTitle} fontSize="10px" color={MUTED}>
              {row.time}
            </Text>
            {!dense && (
              <Text
                fontFamily="var(--tt-font-mono, ui-monospace, Menlo, monospace)"
                fontSize="9px"
                fontWeight={600}
                letterSpacing="0.08em"
                textTransform="uppercase"
                color="var(--tt-text, #5a5a66)"
                paddingX="6px"
                paddingY="1px"
                borderRadius="999px"
                background="var(--tt-surface-alt, #f5f5f7)"
              >
                {row.category}
              </Text>
            )}
            {!dense && unread && (
              <Text fontSize="9px" fontWeight={700} letterSpacing="0.08em" textTransform="uppercase" color="var(--tt-accent, #7c5cff)">
                Unread
              </Text>
            )}
          </Flex>
        </Box>
      </Flex>
      {/* Under the text: 8px inset + 32px avatar + 10px gap, less the button's own 8px. */}
      {row.canTurnOff && (
        <DontShowAgain
          about={row.label}
          css={{ display: 'flex', 'margin-top': '-12px', 'margin-inline-start': '42px' }}
          onPress={() => {
            props.onTurnOff?.();
            turnOffNotification(item);
          }}
        />
      )}
      {row.turnedOff && (
        <Text fontSize="12px" color="var(--tt-text, #5a5a66)" paddingLeft="50px" paddingBottom={2} marginTop={-1}>
          Turned off
        </Text>
      )}
    </Box>
  );
};
