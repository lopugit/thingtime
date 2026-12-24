import React from 'react';
import { ThingValueField } from './ThingValueField';
import {
  Badge,
  Box,
  Button,
  Center,
  Flex,
  Grid,
  Input,
  Popover,
  PopoverBody,
  PopoverContent,
  PopoverTrigger,
  Select,
  Switch,
  Text,
  Textarea
} from '@chakra-ui/react';
import { BookOpen, Braces, Columns3, LayoutGrid, Library, Plus, Rows3, Save, Search, SlidersHorizontal, Sparkles } from 'lucide-react';
import { Link, useNavigate } from 'react-router';

import { QuietChevron } from '~/components/Quiet';
import { ChakraThingRenderer, HtmlThingRenderer, isChakraThingNode } from '~/components/Kinds';
import type { ChakraThingNode, HtmlThingNode } from '~/components/Kinds';
import { isSafeCssText } from '~/components/Kinds/safeUrl';
import { EmojiPicker } from '~/components/Emoji/EmojiPicker';
import { useOutsideTapClose } from '~/hooks/useOutsideTapClose';
import { useRecentReactions } from '~/components/Emoji/useRecentReactions';
import { useLopu } from '~/components/Lopu/useLopu';
import { ThingAudienceControl } from '~/components/Sharing/ThingAudienceControl';
import { useApi } from '~/hooks/useApi';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { readLocalCache, writeLocalCache } from '~/hooks/localCache';
import { LOAD_MORE_MARGIN_PX, claimNextPage, sentinelShouldLoadMore } from '~/hooks/useLoadMoreSentinel';
import { getThingtimeSchema } from '~/schemas/registry';
import type { SchemaThingField } from '~/schemas/registry';
import { describeSchemaField } from '~/schemas/tools';
import { isBuilderNavVariant, readNavVariantCache } from '~/components/Nav/navVariant';
import { useNavVariant } from '~/components/Nav/useNavVariant';
import { useElectronDesktop } from '~/components/Shell/ShellProvider';
import { COMPONENTS_PAGE_SCOPES, COMPONENTS_PAGE_SORTS, COMPONENTS_PAGE_VIEWS, exclusiveFlags, type ShellComponentsPageScope } from '~/components/Shell/shellScope';
import { isElectronDesktop } from '~/utils/electronBridge';
import { CatalogImporter } from './CatalogImporter';

import {
  COMPONENT_LIBRARY_LABELS,
  collapseEntriesByFamily,
  deepLinkKeyFor,
  entryToCardSource,
  type BrowseComponentEntry,
  type BrowseComponentsResponse,
  type ComponentCardSource
} from './componentBrowseTypes';
import { commandCard, componentCardFields, componentCardHref, initialCardUi, type ComponentCardUi } from './componentCardFields';
import {
  coerceArgValue,
  hasInputHint,
  defaultsFromArgs,
  resolvePreview,
  type ComponentArgSpec,
  type ComponentArgValues
} from './componentTemplate';

// /components — the UI-first sibling of /schemas. Cards render their
// component from the stored template, args are editable in place, the
// underlying schema hides behind a quiet expander, and "Save version" stores
// the current tester state as a standalone component thing in your Things.
//
// Browse cards stay INERT (claude-todo/20: the grid never arms a control):
// the preview is a plain render with no click wrapper, and the card is a
// LINK — title and preview open the component's dedicated page
// (/components/:key), where the live pane runs under the trust ladder.

const cacheKeyFor = (userId: string | null | undefined) => (userId ? `tt-components-${userId}` : null);
const PAGE_SIZE = 20;

type ViewMode = 'feed' | 'grid' | 'columns';
type SortMode = 'newest' | 'popular' | 'oldest';
type ScopeMode = 'all' | 'mine' | 'library';

const LIB_FILTERS = ['all', 'antd', 'bootstrap', 'mui', 'shadcn', 'untitled', 'daisyui', 'reactflow', 'thingtime'] as const;
type LibFilter = (typeof LIB_FILTERS)[number];

type CachedComponents = {
  q: string;
  sort: SortMode;
  view: ViewMode;
  scope: ScopeMode;
  lib: LibFilter;
  entries: BrowseComponentEntry[];
  nextCursor: string | null;
  total: number | null;
  totalCapped: boolean;
};

const pillProps = (active: boolean) =>
  ({
    background: active ? 'var(--tt-ink, #16161a)' : 'var(--tt-surface-alt, #f5f5f7)',
    border: 0,
    borderRadius: 'full',
    color: active ? 'var(--tt-card, #ffffff)' : 'var(--tt-text, #33333c)',
    fontSize: '12px',
    fontWeight: 600,
    height: '28px',
    paddingX: 3,
    _hover: { background: active ? 'var(--tt-ink, #16161a)' : 'var(--tt-surface-hover, #ececee)' }
  }) as const;

const monoLabel = {
  color: 'var(--tt-muted, #9a9aa6)',
  fontFamily: 'var(--tt-font-mono, monospace)',
  fontSize: '11px',
  letterSpacing: '0.08em',
  textTransform: 'uppercase' as const
};

const systemThingFields = () =>
  ((getThingtimeSchema('thing')?.fields || []) as unknown as SchemaThingField[]).filter(
    (field) => (field as { system?: boolean }).system
  );

const ShapeChip = ({ children, dim }: { children: React.ReactNode; dim?: boolean }) => (
  <Flex
    align="center"
    background="var(--tt-surface-alt, #f5f5f7)"
    borderRadius="var(--tt-radius-xs, 6px)"
    gap={1.5}
    opacity={dim ? 0.66 : 1}
    paddingX={2}
    paddingY={0.5}
  >
    <Text color="var(--tt-ink, #16161a)" fontFamily="var(--tt-font-mono, monospace)" fontSize="11px">
      {children}
    </Text>
  </Flex>
);

// ---------------------------------------------------------------------------
// Card preview: template resolved against the tester args, drawn only through
// the sanitising allowlist renderers. NOT armed — no onClickCapture, ever: a
// browse card is not a trusted surface, the dedicated page is.

const ComponentPreview = ({ source, values }: { source: ComponentCardSource; values: ComponentArgValues }) => {
  const resolved = React.useMemo(() => resolvePreview(source.render, values), [source.render, values]);
  const background =
    source.previewBg && isSafeCssText(source.previewBg) ? source.previewBg : 'var(--tt-surface, #fafafb)';
  return (
    <Center
      background={background}
      borderRadius="var(--tt-radius-md, 12px)"
      minHeight="96px"
      overflow="hidden"
      padding={4}
    >
      <Box maxWidth="100%" sx={{ '& > *': { maxWidth: '100%' } }}>
        {isChakraThingNode(resolved) ? (
          <ChakraThingRenderer node={resolved as ChakraThingNode} />
        ) : (
          <HtmlThingRenderer node={resolved as HtmlThingNode} />
        )}
      </Box>
    </Center>
  );
};

// ---------------------------------------------------------------------------
// Args tester: one live input per descriptor.

const ArgInput = ({
  spec,
  value,
  onChange
}: {
  spec: ComponentArgSpec;
  value: unknown;
  onChange: (spec: ComponentArgSpec, raw: unknown) => void;
}) => {
  const label = spec.label || spec.name;
  if (!hasInputHint(spec)) return <ThingValueField label={label} path={spec.name} value={value ?? ''} onChange={(next) => onChange(spec, next)} />;
  const inputProps = {
    fontSize: '13px',
    size: 'sm' as const
  };

  return (
    <Flex align={spec.type === 'text' ? 'flex-start' : 'center'} gap={2} minWidth={0}>
      <Text
        color="var(--tt-muted, #9a9aa6)"
        fontFamily="var(--tt-font-mono, monospace)"
        fontSize="11px"
        minWidth="72px"
        noOfLines={1}
        paddingTop={spec.type === 'text' ? '6px' : 0}
        title={spec.description || spec.name}
      >
        {label}
      </Text>
      {spec.type === 'boolean' && (
        <Switch isChecked={!!value} onChange={(event) => onChange(spec, event.target.checked)} size="sm" />
      )}
      {spec.type === 'enum' && (
        <Select {...inputProps} onChange={(event) => onChange(spec, event.target.value)} value={String(value ?? '')}>
          {(spec.values || []).map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </Select>
      )}
      {spec.type === 'number' && (
        <Input
          {...inputProps}
          max={spec.max}
          min={spec.min}
          onChange={(event) => onChange(spec, event.target.value)}
          type="number"
          value={String(value ?? '')}
        />
      )}
      {spec.type === 'color' && (
        <Input
          {...inputProps}
          maxWidth="72px"
          onChange={(event) => onChange(spec, event.target.value)}
          padding="2px"
          type="color"
          value={String(value || '#888888')}
        />
      )}
      {spec.type === 'text' && (
        <Textarea {...inputProps} onChange={(event) => onChange(spec, event.target.value)} rows={2} value={String(value ?? '')} />
      )}
      {spec.type === 'string' && (
        <Input {...inputProps} maxLength={spec.maxLength} onChange={(event) => onChange(spec, event.target.value)} value={String(value ?? '')} />
      )}
    </Flex>
  );
};

// ---------------------------------------------------------------------------
// One component card.
//
// Its own state (the shown design, arg values, the open expanders and the save
// panel) lives in the page, per card key (componentCardFields.ts
// ComponentCardUi), so the native card and Builder Thingtime's row template
// with its native parts share it, and switching the interface keeps it.

export type ComponentCardActions = {
  patch: (family: ComponentCardSource, patch: Partial<ComponentCardUi> | ((ui: ComponentCardUi) => Partial<ComponentCardUi>)) => void;
  switchDesign: (family: ComponentCardSource, designId: string) => void;
  react: (source: ComponentCardSource, token: string) => void;
  save: (source: ComponentCardSource) => void;
  openVersion: (family: ComponentCardSource) => void;
  submitVersion: (family: ComponentCardSource) => void;
};

type CardPartProps = { family: ComponentCardSource; ui: ComponentCardUi; actions: ComponentCardActions };

// in-card buttons keep working in place: a click on one never reaches the
// card's link targets
const stop = (event: React.SyntheticEvent) => event.stopPropagation();

// the preview stays an inert render; a real anchor stretched over it is the
// click/keyboard target that opens the dedicated page. The card parts are
// memoized: the Builder template draws them one slot each, so typing in one
// card must not re-render every other card's preview.
const CardPreview = React.memo(({ source, values, href }: { source: ComponentCardSource; values: ComponentArgValues; href: string }) => (
  <Box position="relative" data-testid="component-card-preview">
    <ComponentPreview source={source} values={values} />
    <Box
      aria-label={`Open ${source.name}`}
      as={Link}
      borderRadius="var(--tt-radius-md, 12px)"
      bottom={0}
      left={0}
      position="absolute"
      right={0}
      to={href}
      top={0}
      _focusVisible={{ boxShadow: '0 0 0 2px var(--tt-link, #4c7dff)', outline: 'none' }}
      data-testid="component-card-open"
    />
  </Box>
));
CardPreview.displayName = 'CardPreview';

// The Args tester and the schema behind its quiet expander.
const CardEditor = React.memo(({ family, ui, actions }: CardPartProps) => {
  const source = ui.active ?? family;
  const { patch } = actions;
  const onArgChange = React.useCallback(
    (spec: ComponentArgSpec, raw: unknown) => patch(family, (current) => ({ values: { ...current.values, [spec.name]: coerceArgValue(spec, raw) } })),
    [patch, family]
  );
  const systemFields = React.useMemo(systemThingFields, []);
  const { argsOpen, schemaOpen, values } = ui;

  return (
    <>
      {source.args.length > 0 && (
        <Flex direction="column" gap={2}>
          <Button
            alignSelf="flex-start"
            color="var(--tt-muted, #9a9aa6)"
            fontSize="12px"
            aria-expanded={argsOpen}
            leftIcon={<SlidersHorizontal size={13} />}
            onClick={(event) => {
              stop(event);
              patch(family, (current) => ({ argsOpen: !current.argsOpen }));
            }}
            rightIcon={<QuietChevron open={argsOpen} />}
            size="xs"
            variant="ghost"
          >
            Args ({source.args.length})
          </Button>
          {argsOpen && (
            <Flex direction="column" gap={2}>
              {source.args.map((spec) => (
                <ArgInput key={spec.name} onChange={onArgChange} spec={spec} value={values[spec.name]} />
              ))}
              <Button
                alignSelf="flex-start"
                color="var(--tt-muted, #9a9aa6)"
                fontSize="11px"
                onClick={() => patch(family, { values: defaultsFromArgs(source.args) })}
                size="xs"
                variant="link"
              >
                reset to defaults
              </Button>
            </Flex>
          )}
        </Flex>
      )}

      {/* the schema stays hidden away behind this quiet expander */}
      <Flex direction="column" gap={2}>
        <Button
          alignSelf="flex-start"
          color="var(--tt-faint, #b6b6c0)"
          fontSize="12px"
          aria-expanded={schemaOpen}
          leftIcon={<Braces size={13} />}
          onClick={(event) => {
            stop(event);
            patch(family, (current) => ({ schemaOpen: !current.schemaOpen }));
          }}
          rightIcon={<QuietChevron open={schemaOpen} />}
          size="xs"
          variant="ghost"
        >
          Schema
        </Button>
        {schemaOpen && (
          <Flex direction="column" gap={2.5}>
            <Flex align="center" gap={1.5} wrap="wrap">
              <Text {...monoLabel}>inherits</Text>
              <Badge
                background="var(--tt-surface-alt, #f5f5f7)"
                borderRadius="full"
                color="var(--tt-text, #33333c)"
                fontSize="10px"
                paddingX={2}
                textTransform="none"
                title={getThingtimeSchema('thing')?.summary}
              >
                {getThingtimeSchema('thing')?.title || 'thing'}
              </Badge>
              <Badge
                background="var(--tt-surface-alt, #f5f5f7)"
                borderRadius="full"
                color="var(--tt-text, #33333c)"
                fontSize="10px"
                paddingX={2}
                textTransform="none"
                title={getThingtimeSchema('component')?.summary}
              >
                {getThingtimeSchema('component')?.title || 'component'}
              </Badge>
            </Flex>

            {source.args.length > 0 && (
              <Flex align="center" gap={1.5} wrap="wrap">
                <Text {...monoLabel}>args</Text>
                {source.args.map((spec) => (
                  <Flex
                    align="center"
                    background="var(--tt-surface-alt, #f5f5f7)"
                    borderRadius="var(--tt-radius-xs, 6px)"
                    gap={1.5}
                    key={spec.name}
                    paddingX={2}
                    paddingY={0.5}
                    title={spec.description}
                  >
                    <Text color="var(--tt-ink, #16161a)" fontFamily="var(--tt-font-mono, monospace)" fontSize="11px">
                      {spec.name}
                    </Text>
                    <Text color="var(--tt-muted, #9a9aa6)" fontSize="10px">
                      {spec.type === 'enum' ? `enum ${(spec.values || []).slice(0, 3).join('|')}${(spec.values || []).length > 3 ? '|…' : ''}` : spec.type}
                    </Text>
                  </Flex>
                ))}
              </Flex>
            )}

            <Flex align="center" gap={1.5} wrap="wrap">
              <Text {...monoLabel}>on create</Text>
              <ShapeChip>thingtime: ["component"]</ShapeChip>
              <ShapeChip>
                crystal: {'{ '}name, library, category, componentKey, version, args, savedArgs, render{' }'}
              </ShapeChip>
              <ShapeChip dim>acl?</ShapeChip>
              <ShapeChip dim>tags?</ShapeChip>
            </Flex>

            <Flex align="center" gap={1.5} wrap="wrap">
              <Text {...monoLabel} title="System props stamped by Thingtime — from the root Thing schema every thing inherits">
                thingtime adds
              </Text>
              {systemFields.map((field) => (
                <ShapeChip dim key={field.name}>
                  {field.name}: {describeSchemaField(field)}
                </ShapeChip>
              ))}
            </Flex>

            <Flex direction="column" gap={1}>
              <Text {...monoLabel}>definition</Text>
              <Box
                as="pre"
                background="var(--tt-card, #ffffff)"
                border="1px solid var(--tt-border, #ececef)"
                borderRadius="var(--tt-radius-xs, 6px)"
                color="var(--tt-text, #33333c)"
                fontFamily="var(--tt-font-mono, monospace)"
                fontSize="11px"
                maxHeight="260px"
                overflow="auto"
                padding={2.5}
              >
                {JSON.stringify(
                  {
                    name: source.name,
                    library: source.library,
                    category: source.category,
                    componentKey: source.componentKey,
                    version: source.version,
                    args: source.args,
                    ...(source.savedArgs ? { savedArgs: source.savedArgs } : {}),
                    render: source.render
                  },
                  null,
                  2
                )}
              </Box>
            </Flex>
          </Flex>
        )}
      </Flex>
    </>
  );
});
CardEditor.displayName = 'CardEditor';

// "+ react": the emoji picker for a reaction the card does not show yet.
const CardReactPicker = React.memo(({ family, ui, actions }: CardPartProps) => {
  const source = ui.active ?? family;
  const { patch } = actions;
  const { recent } = useRecentReactions();
  // outside-tap close (NOT closeOnBlur): dismissing the mobile keyboard blurs
  // the emoji search field and must not close the picker
  const pickerContentRef = useOutsideTapClose<HTMLElement>(ui.pickerOpen, () => patch(family, { pickerOpen: false }));
  return (
    <Popover isLazy isOpen={ui.pickerOpen} onClose={() => patch(family, { pickerOpen: false })} placement="top-start" closeOnBlur={false}>
      <PopoverTrigger>
        <Button
          background="var(--tt-surface-alt, #f5f5f7)"
          borderRadius="full"
          color="var(--tt-text, #5a5a66)"
          height="26px"
          onClick={(event) => {
            stop(event);
            patch(family, (current) => ({ pickerOpen: !current.pickerOpen }));
          }}
          paddingX={2}
          size="xs"
          variant="unstyled"
        >
          <Flex align="center" gap={1}>
            <Plus size={12} /> react
          </Flex>
        </Button>
      </PopoverTrigger>
      <PopoverContent ref={pickerContentRef as any} border="0" boxShadow="var(--tt-shadow-popover, 0 12px 32px rgba(0, 0, 0, 0.12))" width="320px">
        <PopoverBody padding={2}>
          <EmojiPicker
            activeTokens={source.entry.viewerReactions}
            autoFocus
            onPick={(token) => {
              patch(family, { pickerOpen: false });
              actions.react(source, token);
            }}
            recent={recent}
          />
        </PopoverBody>
      </PopoverContent>
    </Popover>
  );
});
CardReactPicker.displayName = 'CardReactPicker';

// Save version: a name, who can use it, and Save to my Things.
const CardSavePanel = React.memo(({ family, ui, actions }: CardPartProps) => {
  const source = ui.active ?? family;
  const { patch } = actions;
  return (
    <Flex align="center" gap={2} wrap="wrap">
      <Input
        flex={1}
        fontSize="13px"
        minWidth="180px"
        onChange={(event) => patch(family, { versionName: event.target.value })}
        placeholder="Version name"
        size="sm"
        value={ui.versionName}
      />
      <Box flex="1 1 260px" minWidth="220px">
        <ThingAudienceControl
          acl={ui.versionAcl}
          label="Who can use this version?"
          onChange={(acl) => patch(family, { versionAcl: acl })}
          testId={`component-version-audience-${source.id}`}
        />
      </Box>
      <Button colorScheme="pink" isLoading={ui.savingVersion} onClick={() => actions.submitVersion(family)} size="sm">
        Save to my Things
      </Button>
    </Flex>
  );
});
CardSavePanel.displayName = 'CardSavePanel';

type ComponentCardProps = CardPartProps & { viewerId: string | null };

const ComponentCard = React.memo(({ family, ui, actions, viewerId }: ComponentCardProps) => {
  // `source` is the design currently on the card — the family's representative
  // until the designs click-through swaps in a sibling rendition.
  const source = ui.active ?? family;
  // The Builder page's row template draws these same fields.
  const card = componentCardFields(family, ui, viewerId);

  return (
    <Flex
      background="var(--tt-card, #ffffff)"
      boxShadow="var(--tt-shadow-card, 0 1px 2px rgba(0, 0, 0, 0.05))"
      borderRadius="var(--tt-radius-lg, 16px)"
      direction="column"
      gap={3}
      padding={4}
      sx={{ breakInside: 'avoid' }}
    >
      <Flex align="center" gap={2} wrap="wrap">
        {/* a real link: middle-click, keyboard, and "open in new tab" all work */}
        <Text
          as={Link}
          color="var(--tt-ink, #16161a)"
          fontSize="md"
          fontWeight={700}
          to={card.href}
          _hover={{ textDecoration: 'underline' }}
          data-testid="component-card-title"
        >
          {card.title}
        </Text>
        <Badge
          background="var(--tt-surface-alt, #f5f5f7)"
          borderRadius="full"
          color="var(--tt-text, #5a5a66)"
          fontSize="10px"
          paddingX={2}
          textTransform="none"
        >
          {card.library}
        </Badge>
        <Badge background="transparent" color="var(--tt-faint, #b6b6c0)" fontSize="10px" textTransform="none">
          {card.origin} · {card.category}
        </Badge>
        {card.version > 0 && (
          <Badge background="transparent" color="var(--tt-faint, #b6b6c0)" fontSize="10px" textTransform="none">
            v{card.version}
          </Badge>
        )}
        {card.versions > 0 && (
          <Badge background="transparent" color="var(--tt-faint, #b6b6c0)" fontSize="10px" textTransform="none">
            {card.versions} saved version{card.versions === 1 ? '' : 's'}
          </Badge>
        )}
        <Box flex={1} />
        <Text color="var(--tt-faint, #b6b6c0)" fontSize="11px">
          {card.author}
          {card.authorDetail ? ` · ${card.authorDetail}` : ''} · {card.time}
        </Text>
      </Flex>

      {card.description && (
        <Text color="var(--tt-text, #33333c)" fontSize="sm" lineHeight="1.55">
          {card.description}
        </Text>
      )}

      {/* the family's designs click-through — one functional component, many looks */}
      {card.designs.visible && (
        <Flex align="center" gap={1.5} wrap="wrap">
          <Text {...monoLabel}>designs ({card.designs.count})</Text>
          {card.designs.items.map((design) => (
            <Button
              background={design.active ? 'var(--tt-ink, #16161a)' : 'var(--tt-surface-alt, #f5f5f7)'}
              borderRadius="full"
              color={design.active ? 'var(--tt-card, #ffffff)' : 'var(--tt-text, #5a5a66)'}
              fontSize="10px"
              fontWeight={600}
              height="22px"
              key={design.id}
              minWidth={0}
              onClick={(event) => {
                stop(event);
                actions.switchDesign(family, design.id);
              }}
              paddingX={2}
              size="xs"
              variant="unstyled"
              _hover={{ background: design.active ? 'var(--tt-ink, #16161a)' : 'var(--tt-surface-hover, #ececee)' }}
            >
              {design.label}
            </Button>
          ))}
        </Flex>
      )}

      <CardPreview href={card.href} source={source} values={ui.values} />

      <CardEditor actions={actions} family={family} ui={ui} />

      <Flex align="center" gap={1.5} wrap="wrap">
        {card.reactions.map(({ token, count, mine }) => (
          <Button
            background={mine ? 'var(--tt-surface-hover, #ececee)' : 'var(--tt-surface-alt, #f5f5f7)'}
            borderRadius="full"
            height="26px"
            key={token}
            minWidth={0}
            onClick={(event) => {
              stop(event);
              actions.react(source, token);
            }}
            paddingX={2}
            size="xs"
            variant="unstyled"
          >
            <Flex align="center" gap={1}>
              <Text fontSize="13px">{token}</Text>
              <Text color="var(--tt-muted, #9a9aa6)" fontSize="11px">
                {count}
              </Text>
            </Flex>
          </Button>
        ))}
        <CardReactPicker actions={actions} family={family} ui={ui} />
      </Flex>

      {card.tags.length > 0 && (
        <Flex align="center" gap={1.5} wrap="wrap">
          <Text {...monoLabel}>tags</Text>
          {card.tags.map(({ tag, attribution }) => (
            <Flex
              align="center"
              background={attribution ? 'var(--tt-surface-hover, #ececee)' : 'var(--tt-surface-alt, #f5f5f7)'}
              borderRadius="full"
              color={attribution ? 'var(--tt-ink, #16161a)' : 'var(--tt-text, #5a5a66)'}
              fontWeight={attribution ? 600 : 400}
              gap={1}
              key={tag}
              paddingX={2}
              paddingY="1px"
            >
              {attribution && <Sparkles size={10} />}
              <Text fontSize="10px">{tag}</Text>
            </Flex>
          ))}
        </Flex>
      )}

      <Flex gap={2} wrap="wrap">
        <Button
          leftIcon={<Library size={14} />}
          onClick={(event) => {
            stop(event);
            actions.save(source);
          }}
          size="xs"
          variant={card.saved ? 'solid' : 'outline'}
        >
          {card.saved ? 'In my library' : 'Add to library'}
        </Button>
        <Button
          leftIcon={<Save size={14} />}
          onClick={(event) => {
            stop(event);
            actions.openVersion(family);
          }}
          size="xs"
          variant="outline"
        >
          Save version
        </Button>
        {/* the dedicated page, landing on its docs section — a real link */}
        <Button as={Link} leftIcon={<BookOpen size={14} />} onClick={stop} size="xs" to={card.docsHref} variant="ghost" data-testid="component-card-docs">
          Docs
        </Button>
      </Flex>

      {ui.versionOpen && <CardSavePanel actions={actions} family={family} ui={ui} />}
    </Flex>
  );
});
ComponentCard.displayName = 'ComponentCard';

// ---------------------------------------------------------------------------

// Builder Thingtime draws the viewer's Components page (Shell/ShellPageHost.tsx,
// page `thingtime-components`) with the same parts; the desktop app keeps this
// native page. Load its module early when the cached style is Builder.
const loadShellPageHost = () => import('~/components/Shell/ShellPageHost');
if (typeof window !== 'undefined' && isBuilderNavVariant(readNavVariantCache()) && !isElectronDesktop()) void loadShellPageHost();
const ShellPageHost = React.lazy(loadShellPageHost);

const oneOf = <T extends string>(options: readonly T[], value: unknown): T | null => (options as readonly unknown[]).includes(value) ? (value as T) : null;

export const ComponentsBrowsePage = () => {
  const navigate = useNavigate();
  const api = useApi();
  const lopu = useLopu();
  const user = useCurrentUser();
  const { mode: interfaceMode } = useNavVariant();
  const electron = useElectronDesktop();

  const cacheKey = cacheKeyFor(user?.id);
  const cached = React.useMemo(
    () => (cacheKey ? readLocalCache<CachedComponents>(cacheKey) : null),
    [cacheKey]
  );

  const [q, setQ] = React.useState(cached?.q || '');
  const [sort, setSort] = React.useState<SortMode>(cached?.sort || 'newest');
  const [view, setView] = React.useState<ViewMode>(cached?.view || 'grid');
  const [scope, setScope] = React.useState<ScopeMode>(cached?.scope || 'all');
  const [lib, setLib] = React.useState<LibFilter>(cached?.lib || 'all');
  const [entries, setEntries] = React.useState<BrowseComponentEntry[]>(cached?.entries || []);
  const [nextCursor, setNextCursor] = React.useState<string | null>(cached?.nextCursor ?? null);
  const [total, setTotal] = React.useState<number | null>(cached?.total ?? null);
  const [totalCapped, setTotalCapped] = React.useState(cached?.totalCapped || false);
  const [loading, setLoading] = React.useState(false);

  const apiRef = React.useRef(api);
  apiRef.current = api;
  const lopuRef = React.useRef(lopu);
  lopuRef.current = lopu;
  const requestSeqRef = React.useRef(0);
  const stateRef = React.useRef({ q, sort, scope, lib, loading, nextCursor });
  stateRef.current = { q, sort, scope, lib, loading, nextCursor };
  const cacheKeyRef = React.useRef(cacheKey);
  cacheKeyRef.current = cacheKey;

  const runBrowse = React.useCallback(
    async (
      options: {
        cursor?: string | null;
        qOverride?: string;
        sortOverride?: SortMode;
        scopeOverride?: ScopeMode;
        libOverride?: LibFilter;
      } = {}
    ) => {
      const seq = ++requestSeqRef.current;
      const query = options.qOverride !== undefined ? options.qOverride : stateRef.current.q;
      const sortMode = options.sortOverride || stateRef.current.sort;
      const scopeMode = options.scopeOverride || stateRef.current.scope;
      const libMode = options.libOverride || stateRef.current.lib;
      const cursor = options.cursor || undefined;
      setLoading(true);
      try {
        const resp = (await apiRef.current.v1.components.browse({
          q: scopeMode === 'all' ? query.trim() || undefined : undefined,
          sort: scopeMode === 'all' ? sortMode : sortMode === 'oldest' ? 'oldest' : undefined,
          // catalog filters ride no-q pages only — the server ignores them
          // during text search, so don't send a misleading param
          lib: scopeMode === 'all' && !query.trim() && libMode !== 'all' ? libMode : undefined,
          // one card per family on the plain catalog view; q-search pages and
          // library-filtered views stay per-design (q collapses client-side)
          group:
            scopeMode === 'all' && !query.trim() && libMode === 'all' && sortMode === 'newest' ? 'family' : undefined,
          cursor,
          limit: PAGE_SIZE,
          library: scopeMode === 'library' ? 1 : undefined,
          mine: scopeMode === 'mine' ? 1 : undefined
        })) as BrowseComponentsResponse;
        if (seq !== requestSeqRef.current) return;
        if (!resp?.ok) throw resp;

        setEntries((prev) => {
          if (!cursor) return resp.components;
          const seen = new Set(prev.map((entry) => entry.id));
          return [...prev, ...resp.components.filter((entry) => !seen.has(entry.id))];
        });
        setNextCursor(resp.nextCursor);
        setTotal((prev) => (cursor && resp.total === null ? prev : resp.total));
        setTotalCapped(resp.totalCapped);

        if (!cursor) {
          const snapshot: CachedComponents = {
            q: query,
            sort: sortMode,
            view,
            scope: scopeMode,
            lib: libMode,
            entries: resp.components.slice(0, PAGE_SIZE),
            nextCursor: resp.nextCursor,
            total: resp.total,
            totalCapped: resp.totalCapped
          };
          // only persist when signed in, always under the per-user key
          if (cacheKeyRef.current) writeLocalCache(cacheKeyRef.current, snapshot, { ...snapshot, entries: [], nextCursor: null, total: null });
        }
      } catch (err: any) {
        if (seq !== requestSeqRef.current) return;
        lopuRef.current({ title: err?.error || 'Component browsing hiccuped — try again 🌈', status: 'error' });
      } finally {
        if (seq === requestSeqRef.current) setLoading(false);
      }
    },
    [view]
  );

  // reconcile cached paint with fresh data
  React.useEffect(() => {
    runBrowse();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setAndRun = (updates: { sort?: SortMode; scope?: ScopeMode; lib?: LibFilter }) => {
    if (updates.sort) setSort(updates.sort);
    if (updates.scope) setScope(updates.scope);
    if (updates.lib) setLib(updates.lib);
    runBrowse({ sortOverride: updates.sort, scopeOverride: updates.scope, libOverride: updates.lib });
  };

  // One card per family everywhere: grouped server pages arrive one-per-family
  // (collapse is then the identity), q-search pages collapse client-side over
  // the loaded entries.
  const sources = React.useMemo(() => collapseEntriesByFamily(entries), [entries]);
  const sourceByKey = React.useMemo(() => new Map(sources.map((source) => [source.key, source])), [sources]);

  // family design rosters hydrate lazily on first switch, cached per key
  const familyCacheRef = React.useRef(new Map<string, BrowseComponentEntry[]>());
  const loadFamily = React.useCallback(async (key: string): Promise<BrowseComponentEntry[]> => {
    const cached = familyCacheRef.current.get(key);
    if (cached) return cached;
    try {
      const resp = (await apiRef.current.v1.components.browse({ family: key })) as BrowseComponentsResponse;
      if (!resp?.ok) throw resp;
      familyCacheRef.current.set(key, resp.components);
      return resp.components;
    } catch (err: any) {
      lopuRef.current({ title: err?.error || 'Couldn’t load this component’s designs 🌈', status: 'error' });
      return [];
    }
  }, []);

  // ---- each card's own state -----------------------------------------------

  const [cardUi, setCardUi] = React.useState<Record<string, ComponentCardUi>>({});
  // A card nobody has touched shows its initial state, made once per key like
  // a component's own useState initializer (its values stay one object).
  const freshUiRef = React.useRef(new Map<string, ComponentCardUi>());
  const uiFor = (family: ComponentCardSource): ComponentCardUi => {
    const touched = cardUi[family.key];
    if (touched) return touched;
    let fresh = freshUiRef.current.get(family.key);
    if (!fresh) {
      fresh = initialCardUi(family);
      freshUiRef.current.set(family.key, fresh);
    }
    return fresh;
  };
  const uiForRef = React.useRef(uiFor);
  uiForRef.current = uiFor;
  const patchCard = React.useCallback<ComponentCardActions['patch']>((family, patch) => {
    setCardUi((prev) => {
      const base = prev[family.key] ?? freshUiRef.current.get(family.key) ?? initialCardUi(family);
      return { ...prev, [family.key]: { ...base, ...(typeof patch === 'function' ? patch(base) : patch) } };
    });
  }, []);

  // ---- actions ------------------------------------------------------------

  const patchEntry = React.useCallback(
    (id: string, patch: Partial<BrowseComponentEntry> | ((entry: BrowseComponentEntry) => BrowseComponentEntry)) => {
      setEntries((prev) =>
        prev.map((entry) => (entry.id === id ? (typeof patch === 'function' ? patch(entry) : { ...entry, ...patch }) : entry))
      );
    },
    []
  );

  const handleReact = React.useCallback(
    (source: ComponentCardSource, token: string) => {
      if (!user) {
        lopuRef.current({ title: 'Sign in to react to components ✨', status: 'info', duration: 6000 });
        return;
      }
      const had = source.entry.viewerReactions.includes(token);
      patchEntry(source.id, (entry) => ({
        ...entry,
        viewerReactions: had ? entry.viewerReactions.filter((t) => t !== token) : [...entry.viewerReactions, token],
        reactionCounts: {
          ...entry.reactionCounts,
          [token]: Math.max(0, (entry.reactionCounts[token] || 0) + (had ? -1 : 1))
        }
      }));
      apiRef.current.v1.things
        .react({ id: source.id, emoji: token })
        .then((resp: any) => {
          if (resp?.ok) {
            patchEntry(source.id, { reactionCounts: resp.reactionCounts, viewerReactions: resp.viewerReactions });
          }
        })
        .catch((err: any) => {
          patchEntry(source.id, (entry) => ({
            ...entry,
            viewerReactions: had ? [...entry.viewerReactions, token] : entry.viewerReactions.filter((t) => t !== token),
            reactionCounts: {
              ...entry.reactionCounts,
              [token]: Math.max(0, (entry.reactionCounts[token] || 0) + (had ? 1 : -1))
            }
          }));
          lopuRef.current({ title: err?.error || 'Reaction didn’t land — try again 🌈', status: 'error' });
        });
    },
    [user, patchEntry]
  );

  const handleSave = React.useCallback(
    (source: ComponentCardSource) => {
      if (!user) {
        lopuRef.current({ title: 'Sign in to build your component library 📚', status: 'info', duration: 6000 });
        return;
      }
      const wasSaved = source.entry.saved;
      patchEntry(source.id, { saved: !wasSaved });
      apiRef.current.v1.things
        .save({ id: source.id })
        .then((resp: any) => {
          if (resp?.ok) {
            patchEntry(source.id, { saved: resp.saved });
            if (!resp.saved && stateRef.current.scope === 'library') {
              setEntries((prev) => prev.filter((entry) => entry.id !== source.id));
            }
          }
        })
        .catch((err: any) => {
          patchEntry(source.id, { saved: wasSaved });
          lopuRef.current({ title: err?.error || 'Save didn’t stick — try again 🌈', status: 'error' });
        });
    },
    [user, patchEntry]
  );

  const handleSaveVersion = React.useCallback(
    async (source: ComponentCardSource, values: ComponentArgValues, name: string, acl: string[]): Promise<boolean> => {
      if (!user) {
        lopuRef.current({ title: 'Sign in to save component versions ✨', status: 'info', duration: 6000 });
        return false;
      }
      const trimmed = name.trim();
      if (!trimmed) {
        lopuRef.current({ title: 'Give your version a name 🌱', status: 'info' });
        return false;
      }
      const savedArgs: Record<string, unknown> = {};
      for (const spec of source.args) {
        const value = values[spec.name];
        if (value !== undefined) savedArgs[spec.name] = value;
      }
      try {
        const resp: any = await apiRef.current.v1.things.create({
          thingtime: ['component'],
          crystal: {
            name: trimmed,
            description: source.description,
            library: source.library,
            category: source.category,
            ...(source.componentKey ? { componentKey: source.componentKey } : {}),
            version: (source.entry.usageCount || 0) + 2,
            args: source.args,
            savedArgs,
            render: source.render,
            ...(source.previewBg ? { previewBg: source.previewBg } : {}),
            forkOf: source.id
          },
          acl
        });
        if (!resp?.ok) throw resp;
        patchEntry(source.id, (entry) => ({ ...entry, usageCount: (entry.usageCount || 0) + 1 }));
        lopuRef.current({ title: `Saved "${trimmed}" to your Things ✨`, status: 'success' });
        return true;
      } catch (err: any) {
        lopuRef.current({ title: err?.error || 'Version didn’t save — try again 🌈', status: 'error' });
        return false;
      }
    },
    [user, patchEntry]
  );

  // The designs click-through: show one of the family's designs.
  const switchDesign = React.useCallback(
    async (family: ComponentCardSource, designId: string) => {
      const current = uiForRef.current(family).active ?? family;
      if (designId === current.id || !family.designs.some((design) => design.id === designId)) return;
      const entries = await loadFamily(deepLinkKeyFor(family));
      const nextEntry = entries.find((candidate) => candidate.id === designId);
      const nextSource = nextEntry ? entryToCardSource(nextEntry) : null;
      if (!nextSource) return;
      nextSource.designs = family.designs;
      nextSource.key = family.key;
      // args are shared across a family — keep the user's tweaks through a switch
      patchCard(family, (ui) => ({
        active: nextSource.id === family.id ? null : nextSource,
        values: { ...defaultsFromArgs(nextSource.args), ...(nextSource.savedArgs || {}), ...ui.values }
      }));
    },
    [loadFamily, patchCard]
  );

  const openVersion = React.useCallback(
    (family: ComponentCardSource) => {
      const source = uiForRef.current(family).active ?? family;
      patchCard(family, (ui) => ({ versionName: `${source.name} v${(source.entry?.usageCount || 0) + 2}`, versionAcl: ['tt:user'], versionOpen: !ui.versionOpen }));
    },
    [patchCard]
  );

  const submitVersion = React.useCallback(
    async (family: ComponentCardSource) => {
      const ui = uiForRef.current(family);
      patchCard(family, { savingVersion: true });
      const ok = await handleSaveVersion(ui.active ?? family, ui.values, ui.versionName, ui.versionAcl);
      patchCard(family, ok ? { savingVersion: false, versionOpen: false } : { savingVersion: false });
    },
    [handleSaveVersion, patchCard]
  );

  const cardActions = React.useMemo<ComponentCardActions>(
    () => ({ patch: patchCard, switchDesign, react: handleReact, save: handleSave, openVersion, submitVersion }),
    [patchCard, switchDesign, handleReact, handleSave, openVersion, submitVersion]
  );

  // ---- infinite scroll ----------------------------------------------------

  const loadMoreRef = React.useRef<() => void>(() => {});
  loadMoreRef.current = () => {
    const cursor = claimNextPage(stateRef.current);
    if (cursor) runBrowse({ cursor });
  };
  // The sentinel is state, not a ref: in Builder Thingtime it moves from the
  // native fallback into the Builder page, and the observer follows it.
  const [sentinel, setSentinel] = React.useState<HTMLDivElement | null>(null);
  React.useEffect(() => {
    if (!sentinel || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (observed) => {
        if (sentinelShouldLoadMore(observed, sentinel)) loadMoreRef.current();
      },
      { rootMargin: `${LOAD_MORE_MARGIN_PX}px 0px` }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [sentinel]);

  // ---- render -------------------------------------------------------------

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    runBrowse();
  };

  const viewerId = user?.id ?? null;
  const cardFor = (family: ComponentCardSource) => (
    <ComponentCard actions={cardActions} family={family} key={family.key} ui={uiFor(family)} viewerId={viewerId} />
  );

  const countLabel = total !== null ? `${total}${totalCapped ? '+' : ''}` : entries.length ? String(entries.length) : '…';
  const countText =
    scope === 'all'
      ? `${countLabel} component${countLabel === '1' ? '' : 's'}${lib !== 'all' ? ` · ${COMPONENT_LIBRARY_LABELS[lib] || lib}` : ''}`
      : scope === 'mine'
        ? `${countLabel} of yours`
        : `${entries.length} in your library`;
  const showEmpty = !sources.length && !loading;

  // The native parts both layouts draw.
  const importer = user?.isAdmin ? <CatalogImporter key={user.id} onPublished={() => { familyCacheRef.current.clear(); void runBrowse(); }} /> : null;
  const queryInput = (
    <Input
      _placeholder={{ color: 'var(--tt-text, #5a5a66)' }}
      border="none"
      height="100%"
      onChange={(event) => setQ(event.target.value)}
      outline="none"
      padding={0}
      placeholder="Search every component…"
      value={q}
      variant="unstyled"
    />
  );
  const sentinelBox = <div ref={setSentinel} />;

  const renderNative = () => (
    <Flex background="var(--tt-surface, #fafafb)" justifyContent="center" minHeight="100vh" width="100%">
      <Flex direction="column" gap={5} maxWidth={view === 'feed' ? '760px' : '1180px'} pb={24} paddingTop="calc(var(--thingtime-safe-area-top, 0px) + var(--tt-nav-clearance, 54px) + 36px)" px={4} width="100%">
        <Flex align="baseline" gap={3} wrap="wrap">
          <Text color="var(--tt-ink, #16161a)" fontSize="2xl" fontWeight={800}>
            Components
          </Text>
          <Text color="var(--tt-muted, #9a9aa6)" fontSize="sm">
            living UI pieces — tweak the args, watch them render, save your versions
          </Text>
          <Box flex={1} />
          <Button
            color="var(--tt-muted, #9a9aa6)"
            fontSize="12px"
            onClick={() => navigate('/schemas')}
            size="xs"
            variant="ghost"
          >
            💎 Schemas
          </Button>
        </Flex>

        {importer}

        {/* same wash field as /search and /schemas */}
        <form onSubmit={submit}>
          <Center position="relative" width="100%">
            <Center
              borderRadius="var(--tt-radius-sm, 8px)"
              height="36px"
              overflow="hidden"
              position="relative"
              width="100%"
            >
              <Flex
                align="center"
                _focusWithin={{ boxShadow: 'inset 0 0 0 2px var(--tt-accent, hotpink)' }}
                background="var(--tt-surface-alt, #f5f5f7)"
                borderRadius="var(--tt-radius-sm, 8px)"
                gap={2}
                height="100%"
                position="relative"
                px={3}
                width="100%"
                zIndex={1}
              >
                <Search color="var(--tt-muted, #9a9aa6)" size={18} />
                {queryInput}
                <Button colorScheme="pink" isLoading={loading && !entries.length} size="sm" type="submit" variant="solid">
                  Search
                </Button>
              </Flex>
            </Center>
          </Center>
        </form>

        <Flex align="center" gap={2} wrap="wrap">
          <Text {...monoLabel}>library</Text>
          {LIB_FILTERS.map((filter) => (
            <Button {...pillProps(lib === filter)} key={filter} onClick={() => setAndRun({ lib: filter })}>
              {filter === 'all' ? 'All' : COMPONENT_LIBRARY_LABELS[filter] || filter}
            </Button>
          ))}
        </Flex>

        <Flex align="center" gap={2} wrap="wrap">
          <Text {...monoLabel}>view</Text>
          <Button {...pillProps(view === 'grid')} leftIcon={<LayoutGrid size={13} />} onClick={() => setView('grid')}>
            Grid
          </Button>
          <Button {...pillProps(view === 'feed')} leftIcon={<Rows3 size={13} />} onClick={() => setView('feed')}>
            Feed
          </Button>
          <Button {...pillProps(view === 'columns')} leftIcon={<Columns3 size={13} />} onClick={() => setView('columns')}>
            Columns
          </Button>
          <Box width={2} />
          <Text {...monoLabel}>sort</Text>
          <Button {...pillProps(sort === 'newest')} onClick={() => setAndRun({ sort: 'newest' })}>
            Newest
          </Button>
          <Button {...pillProps(sort === 'popular')} onClick={() => setAndRun({ sort: 'popular' })}>
            Popular
          </Button>
          <Button {...pillProps(sort === 'oldest')} onClick={() => setAndRun({ sort: 'oldest' })}>
            Oldest
          </Button>
          {user && (
            <>
              <Box width={2} />
              <Text {...monoLabel}>show</Text>
              <Button {...pillProps(scope === 'all')} onClick={() => setAndRun({ scope: 'all' })}>
                All
              </Button>
              <Button {...pillProps(scope === 'mine')} onClick={() => setAndRun({ scope: 'mine' })}>
                Mine
              </Button>
              <Button {...pillProps(scope === 'library')} leftIcon={<Library size={13} />} onClick={() => setAndRun({ scope: 'library' })}>
                Library
              </Button>
            </>
          )}
        </Flex>

        <Text color="var(--tt-faint, #b6b6c0)" fontSize="12px">
          {countText}
        </Text>

        {view === 'feed' && <Flex direction="column" gap={3}>{sources.map(cardFor)}</Flex>}
        {view === 'grid' && (
          <Grid gap={3} templateColumns="repeat(auto-fill, minmax(340px, 1fr))">
            {sources.map(cardFor)}
          </Grid>
        )}
        {view === 'columns' && (
          <Box sx={{ columnCount: { base: 1, md: 2, xl: 3 }, columnGap: '12px', '& > *': { marginBottom: '12px' } }}>
            {sources.map(cardFor)}
          </Box>
        )}

        {showEmpty && (
          <Box
            color="var(--tt-muted, #9a9aa6)"
            padding={10}
            textAlign="center"
          >
            {scope === 'library'
              ? 'Nothing saved yet — browse All and tap “Add to library” 📚'
              : scope === 'mine'
                ? 'You haven’t saved a component version yet — tap “Save version” on any card ✨'
                : 'No components match — try a different search or library 🌈'}
          </Box>
        )}

        {sentinelBox}
        {nextCursor && (
          <Button alignSelf="center" isLoading={loading} onClick={() => loadMoreRef.current()} size="sm" variant="outline">
            Load more
          </Button>
        )}
      </Flex>
    </Flex>
  );

  if (interfaceMode !== 'builder' || electron) return renderNative();

  // Builder Thingtime: the same parts in the viewer's Components page. Until its
  // module arrives the native layout shows, so the page is never empty.
  const componentsPage: ShellComponentsPageScope = {
    busy: loading && !entries.length,
    moreBusy: loading,
    signedIn: !!user,
    view: { ...exclusiveFlags(COMPONENTS_PAGE_VIEWS, view), name: view },
    sort: exclusiveFlags(COMPONENTS_PAGE_SORTS, sort),
    scope: exclusiveFlags(COMPONENTS_PAGE_SCOPES, scope),
    lib: exclusiveFlags(LIB_FILTERS, lib),
    count: countText,
    cards: sources.map((family) => componentCardFields(family, uiFor(family), viewerId)),
    empty: { visible: showEmpty, all: scope === 'all', mine: scope === 'mine', library: scope === 'library' },
    more: { visible: !!nextCursor },
    has: { importer: !!user?.isAdmin, query: true, sentinel: true }
  };
  return (
    <React.Suspense fallback={renderNative()}>
      <ShellPageHost
        page="components"
        scope={{ componentsPage }}
        parts={{
          'components-importer': importer,
          // A form of its own, so Enter in the query box still searches.
          'components-query': (
            <Box as="form" display="contents" onSubmit={submit}>
              {queryInput}
            </Box>
          ),
          'components-sentinel': sentinelBox
        }}
        keyedParts={{
          // The row template's live parts, each for one card.
          'components-card-preview': (key) => {
            const family = sourceByKey.get(key);
            if (!family) return null;
            const ui = uiFor(family);
            const source = ui.active ?? family;
            return <CardPreview href={componentCardHref(family, source, viewerId)} source={source} values={ui.values} />;
          },
          'components-card-editor': (key) => {
            const family = sourceByKey.get(key);
            return family ? <CardEditor actions={cardActions} family={family} ui={uiFor(family)} /> : null;
          },
          'components-card-react': (key) => {
            const family = sourceByKey.get(key);
            return family ? <CardReactPicker actions={cardActions} family={family} ui={uiFor(family)} /> : null;
          },
          'components-card-save': (key) => {
            const family = sourceByKey.get(key);
            return family && uiFor(family).versionOpen ? <CardSavePanel actions={cardActions} family={family} ui={uiFor(family)} /> : null;
          },
          // A whole native card: only Builder pages saved before the row template use it.
          'components-card': (key) => {
            const family = sourceByKey.get(key);
            return family ? cardFor(family) : null;
          }
        }}
        handlers={{
          'components.submit': () => runBrowse(),
          'components.schemas': () => navigate('/schemas'),
          'components.lib': ({ input }) => {
            const next = oneOf(LIB_FILTERS, input.lib);
            if (next) setAndRun({ lib: next });
          },
          'components.view': ({ input }) => {
            const next = oneOf(COMPONENTS_PAGE_VIEWS, input.view);
            if (next) setView(next);
          },
          'components.sort': ({ input }) => {
            const next = oneOf(COMPONENTS_PAGE_SORTS, input.sort);
            if (next) setAndRun({ sort: next });
          },
          'components.scope': ({ input }) => {
            // Mine and Library need an account, like the native pills.
            const next = oneOf(COMPONENTS_PAGE_SCOPES, input.scope);
            if (next && user) setAndRun({ scope: next });
          },
          'components.more': () => loadMoreRef.current(),
          'components.design': ({ input }) => {
            const family = commandCard(sources, input);
            if (family && typeof input.design === 'string') void switchDesign(family, input.design);
          },
          'components.react': ({ input }) => {
            // Only a reaction the card shows: its pills are the only ones the template draws.
            const family = commandCard(sources, input);
            const source = family && (uiFor(family).active ?? family);
            const token = input.token;
            if (source && typeof token === 'string' && Object.prototype.hasOwnProperty.call(source.entry.reactionCounts, token) && source.entry.reactionCounts[token] > 0) handleReact(source, token);
          },
          'components.library': ({ input }) => {
            const family = commandCard(sources, input);
            if (family) handleSave(uiFor(family).active ?? family);
          },
          'components.version': ({ input }) => {
            const family = commandCard(sources, input);
            if (family) openVersion(family);
          }
        }}
      />
    </React.Suspense>
  );
};
