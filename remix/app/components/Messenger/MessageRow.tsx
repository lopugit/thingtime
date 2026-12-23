import { PresentedImage } from '../Media/PresentedImage';
import React from 'react';
import { Box, Button, Flex, Image } from '@chakra-ui/react';
import { ThingActionMenuButton } from '../Thingtime/ContextMenu/ThingActionMenuButton';
import { buildThingEntityMenu } from '../Thingtime/ContextMenu/thingEntityMenu';

import { NameWithBadges } from '~/components/Badges/UserBadges';
import { badgeUserId } from '~/components/Badges/userBadgesCore';
import { ReactionControl } from '../Feed/ReactionControl';
import { PostAttachments } from '../Attachments/PostAttachments';
import { timeAgo } from '../Feed/feedTypes';
import { REACTION_EMOJIS } from '~/schemas/registry';
import { getUserDisplayName } from '~/utils/userIdentity';
import { CustomEmojiImage, renderTextWithEmojis } from './CustomEmojiImage';
import { MentionText } from '../Mentions/MentionText';
import { MessengerEmojiPicker } from './MessengerEmojiPicker';
import { useEmojiPickerDraft } from '../Emoji/useEmojiPickerDraft';
import {
  customTokenId,
  externalSourceAvatar,
  isCustomToken,
  isLopuAiSource,
  memberDisplayName,
  systemMessageText,
  type ChatMember,
  type ChatMessage,
  type CustomEmoji,
  type CustomEmojiMap,
  type ExternalAiSource,
  type MessengerMode
} from './messengerTypes';

const AVATAR_SIZE = 30;

const Avatar = ({
  profile,
  externalSource,
  size = AVATAR_SIZE
}: {
  profile: ChatMessage['author'];
  externalSource?: ExternalAiSource | null;
  size?: number;
}) => {
  if (externalSource) {
    // ChatGPT/Claude keep their brand discs; Lopu is the unicorn on a rainbow disc
    const look = externalSourceAvatar(externalSource);
    return (
      <Flex
        width={`${size}px`}
        height={`${size}px`}
        borderRadius="full"
        align="center"
        justify="center"
        background={look.background}
        color={look.color}
        fontSize={`${Math.round(size * 0.48)}px`}
        fontWeight={700}
        flexShrink={0}
        title={externalSource.label}
      >
        {look.glyph}
      </Flex>
    );
  }
  const letter = (profile ? getUserDisplayName(profile) : '?').slice(0, 1).toUpperCase();
  if (profile?.avatarUrl) {
		return (
			<Box width={`${size}px`} height={`${size}px`} borderRadius="full" overflow="hidden" flexShrink={0}><PresentedImage src={profile.avatarUrl} presentation={profile.avatarPresentation} alt={letter} /></Box>
		);
  }
  return (
    <Flex
      width={`${size}px`}
      height={`${size}px`}
      borderRadius="full"
      align="center"
      justify="center"
      background="var(--tt-gradient-rainbow, linear-gradient(135deg, #f59e0b, #ec4899, #8b5cf6))"
      color="white"
      fontSize={`${Math.round(size * 0.45)}px`}
      fontWeight={700}
      flexShrink={0}
    >
      {letter}
    </Flex>
  );
};

export type MessageRowProps = {
  message: ChatMessage;
  mode: MessengerMode;
  isMine: boolean;
  grouped: boolean;
  members: ChatMember[];
  customEmojis: CustomEmojiMap;
  pickerEmojis: CustomEmoji[];
  seenBy: ChatMember[];
  isThreadReply?: boolean;
  onReact: (message: ChatMessage, token: string) => void;
  onReply?: (message: ChatMessage) => void;
  onOpenThread?: (message: ChatMessage) => void;
  onEdit?: (message: ChatMessage) => void;
  onDelete?: (message: ChatMessage) => void;
  onUploadEmoji?: () => void;
};

// One message. Slack mode: flat left-aligned rows with hover toolbar and
// thread chips. Messenger mode: bubbles (mine right / theirs left) with
// reaction chips hugging the bubble corner and FB-style seen-by avatars.
export const MessageRow = (props: MessageRowProps) => {
  const { message, mode, isMine, grouped, members, customEmojis, seenBy } = props;
  const [hovered, setHovered] = React.useState(false);
  const pickerDraft = useEmojiPickerDraft(message.id);

  const emojiByName = React.useMemo(() => {
    const map = new Map<string, { id: string; image: string }>();
    for (const emoji of props.pickerEmojis) map.set(emoji.name, { id: emoji.id, image: emoji.image });
    return map;
  }, [props.pickerEmojis]);

  if (message.systemType) {
    return (
      <Flex justify="center" paddingY={1} paddingX={4}>
        <Box fontSize="12px" color="var(--tt-faint, #b9b9c3)" textAlign="center" whiteSpace="normal">
          {systemMessageText(message, members)}
        </Box>
      </Flex>
    );
  }

  const member = members.find((m) => m.userId === message.authorId) || null;
  const displayName = message.externalSource
    ? message.externalSource.role === 'user'
      ? `You · ${message.externalSource.label}`
      : message.externalSource.authorName || message.externalSource.label
    : member
      ? memberDisplayName(member)
      : message.author
        ? getUserDisplayName(message.author)
        : 'Someone';
  // Imported and AI authors are not Thingtime users.
  const badgesOf = message.externalSource ? null : badgeUserId(member?.profile || message.author);
  // @mentions link to profiles; custom :emoji: tokens render inside the rest
  // (your own bubble is accent-coloured, so its mentions inherit the bubble's text colour)
  const bodyText = message.deleted ? null : (
    <MentionText text={message.text} tone={isMine && mode === 'messenger' ? 'inherit' : 'accent'} renderText={(text) => renderTextWithEmojis(text, emojiByName, 20)} />
  );

  const reactionEntries = Object.entries(message.reactionCounts).sort((a, b) => b[1] - a[1]);
  const viewerSet = new Set(message.viewerReactions);

  const reactionChip = ([token, count]: [string, number]) => {
    const mine = viewerSet.has(token);
    return (
      <Button
        key={token}
        size="xs"
        minHeight="22px"
        height="auto"
        minWidth="0"
        maxWidth="100%"
        whiteSpace="normal"
        aria-label={`React ${token}`}
        aria-pressed={mine}
        paddingX="7px"
        variant="ghost"
        onClick={() => props.onReact(message, token)}
        background={mine ? 'var(--tt-accent-tint, #f3e8ff)' : 'var(--tt-surface-alt, #f2f2f5)'}
        boxShadow={mine ? 'inset 0 0 0 1px var(--tt-accent, #a855f7)' : 'none'}
        borderRadius="var(--tt-radius-pill, 999px)"
        fontSize="12px"
        display="inline-flex"
        alignItems="center"
        gap="4px"
      >
        {isCustomToken(token) ? (
          <CustomEmojiImage image={customEmojis[customTokenId(token)]?.image} name={customEmojis[customTokenId(token)]?.name} size={15} />
        ) : (
          <Box as="span" minWidth={0} overflowWrap="anywhere" lineHeight={1.4}>{token}</Box>
        )}
        <Box as="span" color="var(--tt-muted, #9a9aa6)" fontWeight={600} flexShrink={0}>
          {count}
        </Box>
      </Button>
    );
  };

  const pickerContent = (close: () => void) => (
    <Box padding={2}>
      <Flex gap={1} marginBottom={2}>
        {REACTION_EMOJIS.map((emoji) => (
          <Button
            key={emoji}
            size="sm"
            variant="ghost"
            paddingX={2}
            fontSize="18px"
            background={viewerSet.has(emoji) ? 'var(--tt-accent-tint, #f3e8ff)' : 'transparent'}
            onClick={() => {
              props.onReact(message, emoji);
              close();
            }}
          >
            {emoji}
          </Button>
        ))}
      </Flex>
      <MessengerEmojiPicker
        emojis={props.pickerEmojis}
        activeTokens={message.viewerReactions}
        query={pickerDraft.query}
        onQueryChange={pickerDraft.setQuery}
        onPick={(token) => {
          props.onReact(message, token);
          close();
        }}
				onUploadRequest={
					props.onUploadEmoji
						? () => {
								close();
								props.onUploadEmoji!();
						  }
						: undefined
				}
      />
    </Box>
  );

  // imported/live AI rows are locked; Lopu's assistant rows stay non-editable
  // but the user may delete them (the whole conversation is theirs)
  const sourceLocked = !!message.externalSource && !isLopuAiSource(message.externalSource);
  const canEdit = isMine && !!props.onEdit && !message.externalSource;

  const toolbar = message.deleted ? null : (
		<Flex gap={0} opacity={{ base: 1, md: hovered ? 1 : 0 }} transition="opacity 0.12s ease" align="center" flexShrink={0}>
      <ReactionControl
        trigger={
          <Button size="xs" variant="ghost" color="var(--tt-muted, #9a9aa6)" title="React" aria-label="React to message">
            😀
          </Button>
        }
        content={pickerContent}
        onQuickTap={() => {}}
        tapOpens
      />
      {mode === 'messenger' && props.onReply ? (
        <Button size="xs" variant="ghost" color="var(--tt-muted, #9a9aa6)" title="Reply" onClick={() => props.onReply!(message)}>
          ↩
        </Button>
      ) : null}
      {mode === 'slack' && props.onOpenThread && !props.isThreadReply ? (
        <Button size="xs" variant="ghost" color="var(--tt-muted, #9a9aa6)" title="Reply in thread" onClick={() => props.onOpenThread!(message)}>
          🧵
        </Button>
      ) : null}
      {!sourceLocked && (canEdit || props.onDelete) ? (
        <ThingActionMenuButton identity={message.id} label="Message actions"
          model={buildThingEntityMenu({ edit: !!canEdit, delete: !!props.onDelete }, [], message.id)}
          onAction={({ action }) => {
            if (action.command === 'edit' && canEdit) props.onEdit?.(message);
            else if (action.command === 'delete') props.onDelete?.(message);
          }} />
      ) : null}
    </Flex>
  );

  const quotedReply = message.replyTo ? (
    <Box
      fontSize="12px"
      color="var(--tt-muted, #9a9aa6)"
      borderLeft="2px solid var(--tt-border, #ececef)"
      paddingLeft={2}
      marginBottom={1}
      whiteSpace="normal"
    >
      <Box as="span" fontWeight={600}>
        {message.replyTo.authorName || 'Someone'}
      </Box>{' '}
			{message.replyTo.deleted ? 'Deleted message' : message.replyTo.text || (message.replyTo.attachmentCount ? '📎 Attachment' : '…')}
    </Box>
  ) : null;

  const deletedBody = (
    <Box as="span" fontStyle="italic" color="var(--tt-faint, #b9b9c3)">
      This message was deleted
    </Box>
  );

  const seenRow = seenBy.length ? (
    <Flex justify="flex-end" gap="2px" paddingX={2} marginTop="2px" title={`Seen by ${seenBy.map((m) => memberDisplayName(m)).join(', ')}`}>
      {seenBy.slice(0, 8).map((m) => (
        <Avatar key={m.userId} profile={m.profile} size={14} />
      ))}
    </Flex>
  ) : null;

  if (mode === 'messenger') {
    return (
      <Box paddingX={3} marginTop={grouped ? '2px' : 3}>
        <Flex
          direction={isMine ? 'row-reverse' : 'row'}
          align="flex-end"
          gap={2}
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
        >
          {!isMine ? (
            <Box width={`${AVATAR_SIZE}px`} flexShrink={0}>
              {!grouped ? <Avatar profile={member?.profile || message.author} externalSource={message.externalSource} /> : null}
            </Box>
          ) : null}
          <Box maxWidth="min(72%, 480px)" minWidth={0}>
            {!isMine && !grouped ? (
              <Box fontSize="11px" color="var(--tt-muted, #9a9aa6)" marginBottom="2px" marginLeft={2}>
                <NameWithBadges userId={badgesOf} size="xs">
                  <Box overflow="hidden" textOverflow="ellipsis" whiteSpace="nowrap" title={displayName}>
                    {displayName}
                  </Box>
                </NameWithBadges>
              </Box>
            ) : null}
            {quotedReply}
            <Box position="relative">
              <Box
                paddingX="12px"
                paddingY="7px"
                borderRadius="18px"
                background={isMine ? 'var(--tt-accent, #a855f7)' : 'var(--tt-surface-alt, #f2f2f5)'}
                color={isMine ? '#ffffff' : 'var(--tt-ink, #17171c)'}
                fontSize="14px"
                overflowWrap="anywhere"
                title={`${new Date(message.createdAt).toLocaleString()}${message.editedAt ? ' · edited' : ''}`}
              >
								{message.deleted ? (
									deletedBody
								) : (
									<Flex flexDirection="column" rowGap={message.text ? 2 : 0}>
										<PostAttachments attachments={message.attachments} compact ariaLabel="Message attachments" />
										{bodyText}
									</Flex>
								)}
                {message.editedAt && !message.deleted ? (
                  <Box as="span" fontSize="10px" opacity={0.7} marginLeft={1}>
                    (edited)
                  </Box>
                ) : null}
              </Box>
              {reactionEntries.length ? (
								<Flex position="relative" marginTop="-11px" marginX="6px" marginBottom="1px" justify={isMine ? 'flex-start' : 'flex-end'} gap="2px" wrap="wrap">
                  {reactionEntries.map(reactionChip)}
                </Flex>
              ) : null}
            </Box>
          </Box>
          {toolbar}
        </Flex>
        {seenRow}
      </Box>
    );
  }

  // slack mode — flat rows
  return (
    <Box
      paddingX={4}
      paddingY={grouped ? '1px' : undefined}
      marginTop={grouped ? 0 : 2}
      _hover={{ background: 'var(--tt-surface-hover, #f7f7f9)' }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      borderRadius="var(--tt-radius-sm, 6px)"
    >
      <Flex gap={2} align="flex-start">
        <Box width={`${AVATAR_SIZE}px`} flexShrink={0} paddingTop="2px">
          {!grouped ? <Avatar profile={member?.profile || message.author} externalSource={message.externalSource} /> : null}
        </Box>
        <Box flex={1} minWidth={0}>
          {!grouped ? (
            <Flex align="baseline" gap={2}>
              <NameWithBadges userId={badgesOf} size="xs">
                <Box fontWeight={700} fontSize="13.5px" overflow="hidden" textOverflow="ellipsis" whiteSpace="nowrap" title={displayName}>
                  {displayName}
                </Box>
              </NameWithBadges>
              {message.externalSource ? (
                <Box
                  as="span"
                  flexShrink={0}
                  fontSize="9px"
                  lineHeight="16px"
                  paddingX="6px"
                  borderRadius="var(--tt-radius-pill, 999px)"
                  background="var(--tt-surface-alt, #f2f2f5)"
                  color="var(--tt-text, #5a5a66)"
                >
                  {isLopuAiSource(message.externalSource) ? 'assistant' : 'imported'}
                </Box>
              ) : null}
              <Box fontSize="11px" color="var(--tt-faint, #b9b9c3)" flexShrink={0}>
                {timeAgo(message.createdAt)}
              </Box>
            </Flex>
          ) : null}
          {quotedReply}
          <Box fontSize="14px" overflowWrap="anywhere">
            {message.deleted ? deletedBody : bodyText}
            {message.editedAt && !message.deleted ? (
              <Box as="span" fontSize="10px" color="var(--tt-faint, #b9b9c3)" marginLeft={1}>
                (edited)
              </Box>
            ) : null}
          </Box>
					{!message.deleted && message.attachments.length ? (
						<Box marginTop={message.text ? 2 : 0} maxWidth="560px">
							<PostAttachments attachments={message.attachments} compact ariaLabel="Message attachments" />
						</Box>
					) : null}
          {reactionEntries.length ? (
            <Flex gap="4px" marginTop="4px" wrap="wrap">
              {reactionEntries.map(reactionChip)}
            </Flex>
          ) : null}
          {message.threadCount > 0 && props.onOpenThread && !props.isThreadReply ? (
            <Button
              size="xs"
              variant="ghost"
              marginTop="2px"
              color="var(--tt-link, #6366f1)"
              fontWeight={600}
              onClick={() => props.onOpenThread!(message)}
            >
              🧵 {message.threadCount} {message.threadCount === 1 ? 'reply' : 'replies'}
              {message.threadLastAt ? (
                <Box as="span" color="var(--tt-faint, #b9b9c3)" fontWeight={400} marginLeft={1}>
                  · {timeAgo(message.threadLastAt)}
                </Box>
              ) : null}
            </Button>
          ) : null}
        </Box>
        {toolbar}
      </Flex>
      {seenRow}
    </Box>
  );
};
