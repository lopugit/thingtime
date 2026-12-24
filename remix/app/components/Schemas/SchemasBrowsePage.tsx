import React from 'react';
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
  Text
} from '@chakra-ui/react';
import { BookOpen, Columns3, GitFork, LayoutGrid, Library, Plus, Rows3, Search, Sparkles } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router';

import { RenderThing } from '~/components/Kinds';
import { SchemaTemplateRender } from '~/components/Things/ThingsViews';
import { EmojiPicker } from '~/components/Emoji/EmojiPicker';
import { useOutsideTapClose } from '~/hooks/useOutsideTapClose';
import { useRecentReactions } from '~/components/Emoji/useRecentReactions';
import { useLopu } from '~/components/Lopu/useLopu';
import { isBuilderNavVariant, readNavVariantCache } from '~/components/Nav/navVariant';
import { useNavVariant } from '~/components/Nav/useNavVariant';
import { useElectronDesktop } from '~/components/Shell/ShellProvider';
import type { ShellSchemasCard, ShellSchemasPageScope } from '~/components/Shell/shellScope';
import { useApi } from '~/hooks/useApi';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { clearLocalCache, readLocalCache, writeLocalCache } from '~/hooks/localCache';
import { thingtimeSchemas } from '~/schemas/registry';
import { generateSampleFromFields } from '~/schemas/tools';
import { isElectronDesktop } from '~/utils/electronBridge';

import { LOAD_MORE_MARGIN_PX, sentinelShouldLoadMore } from '~/hooks/useLoadMoreSentinel';
import { SchemaBuilder, type BuilderPrefill } from './SchemaBuilder';
import { SchemaThingForm } from './SchemaThingForm';
import {
  SCHEMAS_LEGACY_CACHE_KEY,
  entryToCardSource,
  claimNextPage,
  isSeededBuiltinMirror,
  readCachedSchemas,
  registryToCardSource,
  schemaDetailPath,
  schemaCopyPrefill,
  schemaSearchPath,
  schemasCacheKeyFor,
  searchableSchemaSource,
  type BrowseSchemaEntry,
  type BrowseSchemasResponse,
  type CachedSchemas,
  type SchemaCardSource,
  type SchemasScopeMode as ScopeMode,
  type SchemasSortMode as SortMode,
  type SchemasViewMode as ViewMode
} from './schemaBrowseTypes';
import { INITIAL_SCHEMA_CARD_UI, commandCard, schemaCardFields, systemThingFields, type SchemaCardUi } from './schemaCardFields';

// The per-user cache line (key rule + snapshot shape) lives in
// schemaBrowseTypes so the schema's own page can paint from the same
// snapshot; the legacy global key is purged on mount below.
const PAGE_SIZE = 20;

// kind the renderer registry might know this schema as (e.g. "Post" → post,
// "News analysis" → news-analysis)
export const kindOf = (name: string) => name.toLowerCase().trim().replace(/\s+/g, '-');

const pillProps = (active: boolean) =>
  ({
    background: active ? 'var(--tt-ink, #16161a)' : 'var(--tt-surface-alt, #f5f5f7)',
    borderRadius: 'full',
    color: active ? 'var(--tt-card, #ffffff)' : 'var(--tt-text, #33333c)',
    fontSize: '12px',
    fontWeight: 600,
    height: '28px',
    paddingX: 3,
    _hover: { background: active ? 'var(--tt-ink, #16161a)' : 'var(--tt-surface-hover, #ececee)' }
  }) as const;

// Card bits shared with the schema's own page (SchemaDetailPage) — exported
// from here, the page that defines the card, so both surfaces draw one chip,
// one label, one sample render.
export const monoLabel = {
  color: 'var(--tt-muted, #9a9aa6)',
  fontFamily: 'var(--tt-font-mono, monospace)',
  fontSize: '11px',
  letterSpacing: '0.08em',
  textTransform: 'uppercase' as const
};

// The root Thing schema's system-stamped fields, defined with the card's
// fields (schemaCardFields.ts); the schema's own page reads them from here.
export { systemThingFields };

export const ShapeChip = ({ children, dim }: { children: React.ReactNode; dim?: boolean }) => (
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
// Sample preview: rendered via the kind registry when a renderer exists for
// the schema's name, else an honest generated-sample chip card.

const SamplePreview = ({ source }: { source: SchemaCardSource }) => {
  const sample = React.useMemo(() => generateSampleFromFields(source.fields), [source.fields]);
  const entries = React.useMemo(
    () =>
      Object.entries(sample)
        .slice(0, 8)
        .map(([key, value]) => [key, typeof value === 'object' ? JSON.stringify(value) : String(value)] as const),
    [sample]
  );
  if (!entries.length) {
    return (
      <Text color="var(--tt-faint, #b6b6c0)" fontSize="sm">
        No fields yet — fork it and add some ✨
      </Text>
    );
  }
  return (
    <Flex direction="column" gap={1.5}>
      {entries.map(([key, value]) => (
        <Flex align="baseline" gap={2} key={key} minWidth={0}>
          <Text color="var(--tt-muted, #9a9aa6)" fontFamily="var(--tt-font-mono, monospace)" fontSize="11px">
            {key}
          </Text>
          <Text color="var(--tt-text, #33333c)" fontSize="13px" noOfLines={1}>
            {value.slice(0, 160)}
          </Text>
        </Flex>
      ))}
    </Flex>
  );
};

// Memoized: the Builder template draws it in a keyed slot per card.
export const SampleRender = React.memo(({ source }: { source: SchemaCardSource }) => {
  const sample = React.useMemo(() => generateSampleFromFields(source.fields), [source.fields]);
  const thing = React.useMemo(() => ({ kind: kindOf(source.name), ...sample }), [source.name, sample]);
  return (
    <Box
      background="var(--tt-surface-alt, #f5f5f7)"
      borderRadius="var(--tt-radius-sm, 8px)"
      overflow="hidden"
      padding={3}
    >
      {source.render ? (
        // the schema ships its own render template — drawn over a generated
        // sample through the SAME {field}-interpolation + sanitising-renderer
        // path /things draws a real data thing with (never the legacy
        // unsanitised chakra path, never a click wrapper)
        <SchemaTemplateRender crystal={sample} template={source.render} />
      ) : (
        <RenderThing context={{ size: 'card' }} fallback={<SamplePreview source={source} />} thing={thing} />
      )}
    </Box>
  );
});
SampleRender.displayName = 'SampleRender';

// ---------------------------------------------------------------------------
// One schema card, shared by every view mode.
//
// Its own state (the opened field list, the emoji picker) lives in the page,
// per card key (schemaCardFields.ts SchemaCardUi), so the native card and
// Builder Thingtime's row template with its native parts share it, and
// switching the interface keeps it.

export type SchemaCardActions = {
  patch: (source: SchemaCardSource, patch: Partial<SchemaCardUi> | ((ui: SchemaCardUi) => Partial<SchemaCardUi>)) => void;
  react: (source: SchemaCardSource, token: string) => void;
  save: (source: SchemaCardSource) => void;
  fork: (source: SchemaCardSource) => void;
  createThing: (source: SchemaCardSource) => void;
  searchThings: (source: SchemaCardSource) => void;
};

// A click that lands on a real control inside the card's linked region (the
// title <Link>, the "+N more" button) is that control's — the region only
// opens the page for clicks on the surrounding text and chips.
const landsOnControl = (event: React.MouseEvent): boolean => !!(event.target as HTMLElement | null)?.closest?.('a, button');

// the card's buttons keep working in place: a click on one never reaches the
// card's link region
const stop = (event: React.SyntheticEvent) => event.stopPropagation();

// The card's live parts are memoized: the Builder template draws them one
// slot each, so a reaction or an open picker in one card must not re-render
// every other card's parts.

// The reaction pills and "+ react" with its emoji picker (community schemas).
const SchemaCardReactions = React.memo(({ source, pickerOpen, actions }: { source: SchemaCardSource; pickerOpen: boolean; actions: SchemaCardActions }) => {
  const { recent } = useRecentReactions();
  const { patch } = actions;
  // outside-tap close (NOT closeOnBlur): dismissing the mobile keyboard blurs
  // the emoji search field and must not close the picker
  const pickerContentRef = useOutsideTapClose<HTMLElement>(pickerOpen, () => patch(source, { pickerOpen: false }));
  const entry = source.entry;
  if (!entry) return null;
  const reactionEntries = Object.entries(entry.reactionCounts || {}).filter(([, count]) => count > 0);
  return (
    <Flex align="center" gap={1.5} wrap="wrap">
      {reactionEntries.map(([token, count]) => {
        const mine = entry.viewerReactions.includes(token);
        return (
          <Button
            background={mine ? 'var(--tt-surface-alt, #f5f5f7)' : 'transparent'}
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
        );
      })}
      <Popover isLazy isOpen={pickerOpen} onClose={() => patch(source, { pickerOpen: false })} placement="top-start" closeOnBlur={false}>
        <PopoverTrigger>
          <Button
            background="var(--tt-surface-alt, #f5f5f7)"
            borderRadius="full"
            color="var(--tt-text, #5a5a66)"
            height="26px"
            onClick={(event) => {
              stop(event);
              patch(source, (ui) => ({ pickerOpen: !ui.pickerOpen }));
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
              activeTokens={entry.viewerReactions}
              autoFocus
              onPick={(token) => {
                patch(source, { pickerOpen: false });
                actions.react(source, token);
              }}
              recent={recent}
            />
          </PopoverBody>
        </PopoverContent>
      </Popover>
    </Flex>
  );
});
SchemaCardReactions.displayName = 'SchemaCardReactions';

// Add to library, or In my library (community schemas).
const SchemaCardLibrary = React.memo(({ source, actions }: { source: SchemaCardSource; actions: SchemaCardActions }) =>
  source.entry ? (
    <Button
      leftIcon={<Library size={14} />}
      onClick={(event) => {
        stop(event);
        actions.save(source);
      }}
      size="xs"
      variant={source.entry.saved ? 'solid' : 'outline'}
    >
      {source.entry.saved ? 'In my library' : 'Add to library'}
    </Button>
  ) : null
);
SchemaCardLibrary.displayName = 'SchemaCardLibrary';

// Fork: a copy in the Schema builder.
const SchemaCardFork = React.memo(({ source, actions }: { source: SchemaCardSource; actions: SchemaCardActions }) => (
  <Button
    leftIcon={<GitFork size={14} />}
    onClick={(event) => {
      stop(event);
      actions.fork(source);
    }}
    size="xs"
    variant="outline"
  >
    Fork
  </Button>
));
SchemaCardFork.displayName = 'SchemaCardFork';

type SchemaCardProps = { source: SchemaCardSource; ui: SchemaCardUi; actions: SchemaCardActions };

const SchemaCard = React.memo(({ source, ui, actions }: SchemaCardProps) => {
  const navigate = useNavigate();
  // The Builder page's row template draws these same fields.
  const card = schemaCardFields(source, ui);
  // the card is a LINK to the schema's own page, never an armed control —
  // its header/description/field-tree region opens /schemas/<key>; the
  // buttons below stop propagation so they stay themselves
  const openDetail = (event: React.MouseEvent) => {
    if (landsOnControl(event)) return;
    navigate(card.href);
  };

  return (
    <Flex
      background="var(--tt-card, #ffffff)"
      borderRadius="var(--tt-radius-lg, 16px)"
      boxShadow="var(--tt-shadow-card, 0px 1px 2px rgba(22, 22, 26, 0.05))"
      direction="column"
      gap={3}
      padding={4}
      sx={{ breakInside: 'avoid' }}
    >
      <Flex
        cursor="pointer"
        data-testid="schema-card-link-region"
        direction="column"
        gap={3}
        onClick={openDetail}
        sx={{ '&:hover [data-schema-title]': { textDecoration: 'underline' } }}
      >
      <Flex align="center" gap={2} wrap="wrap">
        <Text
          as={Link}
          color="var(--tt-ink, #16161a)"
          data-schema-title
          fontSize="md"
          fontWeight={700}
          to={card.href}
          _hover={{ textDecoration: 'underline' }}
        >
          {card.title}
        </Text>
        <Badge
          background={card.platform ? 'var(--tt-surface-alt, #f5f5f7)' : 'var(--tt-surface, #fafafb)'}
          borderRadius="full"
          color="var(--tt-text, #5a5a66)"
          fontSize="10px"
          paddingX={2}
          textTransform="none"
        >
          {card.origin}
        </Badge>
        {card.uses > 0 && (
          <Badge background="transparent" color="var(--tt-faint, #b6b6c0)" fontSize="10px" textTransform="none">
            {card.uses} thing{card.uses === 1 ? '' : 's'} use this
          </Badge>
        )}
        {card.forked && (
          <Badge background="transparent" color="var(--tt-faint, #b6b6c0)" fontSize="10px" textTransform="none">
            forked
          </Badge>
        )}
        <Box flex={1} />
        {card.author && (
          <Text color="var(--tt-faint, #b6b6c0)" fontSize="11px">
            {card.author}
            {card.authorDetail ? ` · ${card.authorDetail}` : ''} · {card.time}
          </Text>
        )}
      </Flex>

      {card.description && (
        <Text color="var(--tt-text, #33333c)" fontSize="sm" lineHeight="1.55">
          {card.description}
        </Text>
      )}

      {card.inherits.length > 0 && (
        <Flex align="center" gap={1.5} wrap="wrap">
          <Text {...monoLabel}>inherits</Text>
          {card.inherits.map(({ id, title, summary }) => (
            <Badge
              background="var(--tt-surface, #fafafb)"
              borderRadius="full"
              color="var(--tt-text, #33333c)"
              fontSize="10px"
              key={id}
              paddingX={2}
              textTransform="none"
              title={summary || undefined}
            >
              {title}
            </Badge>
          ))}
        </Flex>
      )}

      {card.fields.length > 0 && (
        <Flex align="center" gap={1.5} wrap="wrap">
          <Text {...monoLabel}>fields</Text>
          {card.fields.map((field) => (
            <Flex
              align="center"
              background="var(--tt-surface-alt, #f5f5f7)"
              borderRadius="var(--tt-radius-xs, 6px)"
              gap={1.5}
              key={field.path}
              opacity={field.system ? 0.7 : 1}
              paddingX={2}
              paddingY={0.5}
              title={field.description || undefined}
            >
              <Text color="var(--tt-ink, #16161a)" fontFamily="var(--tt-font-mono, monospace)" fontSize="11px">
                {field.path}
              </Text>
              <Text color="var(--tt-muted, #9a9aa6)" fontSize="10px">
                {field.type}
                {field.required ? ' *' : ''}
                {field.system ? ' ⚙' : ''}
              </Text>
            </Flex>
          ))}
          {card.fieldsMore.visible && (
            <Button
              color="var(--tt-muted, #9a9aa6)"
              fontSize="11px"
              height="auto"
              minWidth={0}
              onClick={(event) => {
                stop(event);
                actions.patch(source, (current) => ({ fieldsOpen: !current.fieldsOpen }));
              }}
              padding={0}
              size="xs"
              variant="link"
            >
              {card.fieldsMore.label}
            </Button>
          )}
        </Flex>
      )}
      </Flex>

      {card.creatable && (
        <Flex align="center" gap={1.5} wrap="wrap">
          <Text {...monoLabel}>on create</Text>
          {card.create.via ? (
            <ShapeChip>via {card.create.via}</ShapeChip>
          ) : (
            <>
              <ShapeChip>thingtime: [{card.create.thingtime}]</ShapeChip>
              {card.create.target && <ShapeChip>targetId *</ShapeChip>}
              <ShapeChip>
                crystal: {'{ '}
                {card.create.crystal}
                {' }'}
              </ShapeChip>
              <ShapeChip dim>acl?</ShapeChip>
              <ShapeChip dim>tags?</ShapeChip>
              <ShapeChip dim>extended?</ShapeChip>
            </>
          )}
        </Flex>
      )}

      {card.creatable && (
        <Flex align="center" gap={1.5} wrap="wrap">
          <Text {...monoLabel} title="System props stamped by Thingtime — from the root Thing schema every thing inherits">
            thingtime adds
          </Text>
          {card.adds.map(({ name, type }) => (
            <ShapeChip dim key={name}>
              {name}: {type}
            </ShapeChip>
          ))}
        </Flex>
      )}

      <SampleRender source={source} />

      {card.community && <SchemaCardReactions actions={actions} pickerOpen={ui.pickerOpen} source={source} />}

      <Flex gap={2} wrap="wrap">
        {card.community && <SchemaCardLibrary actions={actions} source={source} />}
        {card.creatable && (
          <Button
            leftIcon={<Sparkles size={14} />}
            onClick={(event) => {
              stop(event);
              actions.createThing(source);
            }}
            size="xs"
            variant="outline"
          >
            Create a thing
          </Button>
        )}
        {card.searchable && (
          <Button
            leftIcon={<Search size={14} />}
            onClick={(event) => {
              stop(event);
              actions.searchThings(source);
            }}
            size="xs"
            variant="outline"
          >
            Search things
          </Button>
        )}
        {card.creatable && <SchemaCardFork actions={actions} source={source} />}
        {card.docsHref && (
          <Button as="a" href={card.docsHref} leftIcon={<BookOpen size={14} />} onClick={stop} size="xs" variant="ghost">
            Docs
          </Button>
        )}
      </Flex>
    </Flex>
  );
});
SchemaCard.displayName = 'SchemaCard';

// ---------------------------------------------------------------------------

// Builder Thingtime draws the viewer's schemas page (Shell/ShellPageHost.tsx,
// page `thingtime-schemas`) with the same parts; the desktop app keeps this
// native page. Load its module early when the cached style is Builder.
const loadShellPageHost = () => import('~/components/Shell/ShellPageHost');
if (typeof window !== 'undefined' && isBuilderNavVariant(readNavVariantCache()) && !isElectronDesktop()) void loadShellPageHost();
const ShellPageHost = React.lazy(loadShellPageHost);

const HEIGHT_KEY = 'tt-schemas-height';
/**
 * Keeps the page as tall as it last was in this tab until its rows, which draw
 * in steps, have filled it. Without this a reload or a step back restores the
 * scroll position while only the first cards exist and lands near the top.
 */
const KeepHeight = ({ children }: { children: React.ReactNode }) => {
  const inner = React.useRef<HTMLDivElement>(null);
  const place = `${window.location.pathname}${window.location.search}@${window.innerWidth}`;
  const [kept, setKept] = React.useState(() => {
    try {
      const saved = JSON.parse(window.sessionStorage.getItem(HEIGHT_KEY) || 'null');
      return saved?.place === place && Number.isFinite(saved.height) ? Number(saved.height) : 0;
    } catch {
      return 0;
    }
  });
  const latest = React.useRef({ place, kept });
  latest.current = { place, kept };
  React.useEffect(() => {
    const element = inner.current;
    if (!element || typeof ResizeObserver === 'undefined') return setKept(0);
    let height = 0;
    let stalled = 0;
    const observer = new ResizeObserver(() => {
      height = element.offsetHeight;
      window.clearTimeout(stalled);
      if (!latest.current.kept) return;
      if (height >= latest.current.kept) setKept(0);
      // Rows stopped coming: the list is shorter now, so let the space go.
      else stalled = window.setTimeout(() => setKept(0), 3000);
    });
    observer.observe(element);
    const save = () => {
      try {
        window.sessionStorage.setItem(HEIGHT_KEY, JSON.stringify({ place: latest.current.place, height: Math.max(height, latest.current.kept) }));
      } catch {
        // No storage: the next load starts without a kept height.
      }
    };
    window.addEventListener('pagehide', save);
    return () => {
      save();
      observer.disconnect();
      window.clearTimeout(stalled);
      window.removeEventListener('pagehide', save);
    };
  }, []);
  return (
    <Box minH={kept ? `${kept}px` : undefined} minW={0} w="100%">
      <Box ref={inner}>{children}</Box>
    </Box>
  );
};

export const SchemasBrowsePage = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const api = useApi();
  const lopu = useLopu();
  const user = useCurrentUser();
  const { mode: interfaceMode } = useNavVariant();
  const electron = useElectronDesktop();

  const cacheKey = schemasCacheKeyFor(user?.id);
  // Purge any pre-scoping global 'tt-schemas' blob (it may hold another
  // account's private/viewer-scoped schemas) once, so it can never paint for
  // the wrong principal.
  React.useEffect(() => {
    clearLocalCache(SCHEMAS_LEGACY_CACHE_KEY);
  }, []);
  const cached = React.useMemo(() => readCachedSchemas(user?.id), [user?.id]);

  const [q, setQ] = React.useState(cached?.q || '');
  const [sort, setSort] = React.useState<SortMode>(cached?.sort || 'newest');
  const [view, setView] = React.useState<ViewMode>(cached?.view || 'feed');
  const [scope, setScope] = React.useState<ScopeMode>(cached?.scope || 'all');
  const [entries, setEntries] = React.useState<BrowseSchemaEntry[]>(cached?.entries || []);
  const [nextCursor, setNextCursor] = React.useState<string | null>(cached?.nextCursor ?? null);
  const [total, setTotal] = React.useState<number | null>(cached?.total ?? null);
  const [totalCapped, setTotalCapped] = React.useState(cached?.totalCapped || false);
  const [loading, setLoading] = React.useState(false);
  const [builderOpen, setBuilderOpen] = React.useState(false);
  const [builderPrefill, setBuilderPrefill] = React.useState<BuilderPrefill | null>(null);
  const [createFor, setCreateFor] = React.useState<SchemaCardSource | null>(null);

  const apiRef = React.useRef(api);
  apiRef.current = api;
  const lopuRef = React.useRef(lopu);
  lopuRef.current = lopu;
  const requestSeqRef = React.useRef(0);
  const stateRef = React.useRef({ q, sort, scope, loading, nextCursor });
  stateRef.current = { q, sort, scope, loading, nextCursor };
  // keep the current per-user key reachable inside the stable runBrowse callback
  const cacheKeyRef = React.useRef(cacheKey);
  cacheKeyRef.current = cacheKey;

  // Legacy deep links: /schemas#schema-<id> anchors moved to /docs/schemas.
  React.useEffect(() => {
    if (location.hash.startsWith('#schema-')) {
      navigate(`/docs/schemas${location.hash}`, { replace: true });
    }
  }, [location.hash, navigate]);

  const runBrowse = React.useCallback(
    async (options: { cursor?: string | null; qOverride?: string; sortOverride?: SortMode; scopeOverride?: ScopeMode } = {}) => {
      const seq = ++requestSeqRef.current;
      const query = options.qOverride !== undefined ? options.qOverride : stateRef.current.q;
      const sortMode = options.sortOverride || stateRef.current.sort;
      const scopeMode = options.scopeOverride || stateRef.current.scope;
      const cursor = options.cursor || undefined;
      setLoading(true);
      try {
        const resp = (await apiRef.current.v1.schemas.browse({
          q: scopeMode === 'all' ? query.trim() || undefined : undefined,
          sort: scopeMode === 'all' ? sortMode : sortMode === 'oldest' ? 'oldest' : undefined,
          cursor,
          limit: PAGE_SIZE,
          library: scopeMode === 'library' ? 1 : undefined,
          mine: scopeMode === 'mine' ? 1 : undefined
        })) as BrowseSchemasResponse;
        if (seq !== requestSeqRef.current) return;
        if (!resp?.ok) throw resp;

        setEntries((prev) => {
          if (!cursor) return resp.schemas;
          const seen = new Set(prev.map((entry) => entry.id));
          return [...prev, ...resp.schemas.filter((entry) => !seen.has(entry.id))];
        });
        setNextCursor(resp.nextCursor);
        setTotal((prev) => (cursor && resp.total === null ? prev : resp.total));
        setTotalCapped(resp.totalCapped);

        if (!cursor) {
          const snapshot: CachedSchemas = {
            q: query,
            sort: sortMode,
            view,
            scope: scopeMode,
            entries: resp.schemas.slice(0, PAGE_SIZE),
            nextCursor: resp.nextCursor,
            total: resp.total,
            totalCapped: resp.totalCapped
          };
          // Only persist when signed in, and always under the per-user key.
          if (cacheKeyRef.current) writeLocalCache(cacheKeyRef.current, snapshot, { ...snapshot, entries: [], nextCursor: null, total: null });
        }
      } catch (err: any) {
        if (seq !== requestSeqRef.current) return;
        lopuRef.current({ title: err?.error || 'Schema browsing hiccuped — try again 🌈', status: 'error' });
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

  const setAndRun = (updates: { sort?: SortMode; scope?: ScopeMode }) => {
    if (updates.sort) setSort(updates.sort);
    if (updates.scope) setScope(updates.scope);
    runBrowse({ sortOverride: updates.sort, scopeOverride: updates.scope });
  };

  // builtin registry schemas (platform) — the root Thing schema leads (every
  // thing inherits it), then the crystal schemas; filtered client-side by q.
  // Made once, so a card keeps the same source and its memoized parts skip
  // re-rendering when another card changes.
  const allBuiltinSources = React.useMemo(() => thingtimeSchemas.map(registryToCardSource), []);
  const builtinSources = React.useMemo(() => {
    if (scope !== 'all') return [];
    const needle = q.trim().toLowerCase();
    return allBuiltinSources.filter((source) => !needle || source.name.toLowerCase().includes(needle) || source.description.toLowerCase().includes(needle));
  }, [allBuiltinSources, scope, q]);

  // the seed-builtin-schemas migration mirrors builtin crystal schemas into
  // things (shareId schema-<id>, system-owned → author null); the registry
  // column already shows those, so the mirrors are dropped from community via
  // the rule shared with /search (isSeededBuiltinMirror in schemaBrowseTypes).
  // One source per entry object: an entry nobody changed keeps its source.
  const communitySourceCache = React.useRef(new WeakMap<BrowseSchemaEntry, SchemaCardSource | null>());
  const communitySources = React.useMemo(() => {
    const cache = communitySourceCache.current;
    const sourceFor = (entry: BrowseSchemaEntry) => {
      if (!cache.has(entry)) cache.set(entry, entryToCardSource(entry));
      return cache.get(entry) ?? null;
    };
    return entries.filter((entry) => !isSeededBuiltinMirror(entry.id, entry.author)).map(sourceFor).filter(Boolean) as SchemaCardSource[];
  }, [entries]);
  const sources = React.useMemo(() => [...builtinSources, ...communitySources], [builtinSources, communitySources]);
  const sourceByKey = React.useMemo(() => new Map(sources.map((source) => [source.key, source])), [sources]);

  // ---- each card's own state -----------------------------------------------

  // Only touched cards have an entry; the rest share INITIAL_SCHEMA_CARD_UI.
  const [cardUi, setCardUi] = React.useState<Record<string, SchemaCardUi>>({});
  const uiFor = (source: SchemaCardSource): SchemaCardUi => cardUi[source.key] ?? INITIAL_SCHEMA_CARD_UI;
  const patchCard = React.useCallback<SchemaCardActions['patch']>((source, patch) => {
    setCardUi((prev) => {
      const base = prev[source.key] ?? INITIAL_SCHEMA_CARD_UI;
      return { ...prev, [source.key]: { ...base, ...(typeof patch === 'function' ? patch(base) : patch) } };
    });
  }, []);
  // The Builder template's fields for a card, the same object while its source
  // and state are: the template reuses an unchanged row only for the same item.
  const cardFieldsCache = React.useRef(new WeakMap<SchemaCardSource, { ui: SchemaCardUi; card: ShellSchemasCard }>());
  const cardFieldsFor = (source: SchemaCardSource): ShellSchemasCard => {
    const ui = uiFor(source);
    const cached = cardFieldsCache.current.get(source);
    if (cached?.ui === ui) return cached.card;
    const card = schemaCardFields(source, ui);
    cardFieldsCache.current.set(source, { ui, card });
    return card;
  };

  // ---- actions ------------------------------------------------------------

  const patchEntry = React.useCallback((id: string, patch: Partial<BrowseSchemaEntry> | ((entry: BrowseSchemaEntry) => BrowseSchemaEntry)) => {
    setEntries((prev) =>
      prev.map((entry) => (entry.id === id ? (typeof patch === 'function' ? patch(entry) : { ...entry, ...patch }) : entry))
    );
  }, []);

  const handleReact = React.useCallback(
    (source: SchemaCardSource, token: string) => {
      if (!user) {
        lopuRef.current({ title: 'Sign in to react to schemas ✨', status: 'info', duration: 6000 });
        return;
      }
      if (!source.entry) return;
      const had = source.entry.viewerReactions.includes(token);
      // optimistic flip, per-token reconcile when the server answers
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
    (source: SchemaCardSource) => {
      if (!user) {
        lopuRef.current({ title: 'Sign in to build your schema library 📚', status: 'info', duration: 6000 });
        return;
      }
      if (!source.entry) return;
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

  const handleFork = React.useCallback(
    (source: SchemaCardSource) => {
      if (!user) {
        lopuRef.current({ title: 'Sign in to fork schemas 🍴', status: 'info', duration: 6000 });
        return;
      }
      setBuilderPrefill(schemaCopyPrefill(source));
      setBuilderOpen(true);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [user]
  );

  const handleCreateThing = React.useCallback(
    (source: SchemaCardSource) => {
      if (!user) {
        lopuRef.current({ title: 'Sign in to create things ✨', status: 'info', duration: 6000 });
        return;
      }
      setCreateFor(source);
    },
    [user]
  );

  const handleSearchThings = React.useCallback(
    (source: SchemaCardSource) => {
      navigate(schemaSearchPath(source));
    },
    [navigate]
  );

  const cardActions = React.useMemo<SchemaCardActions>(
    () => ({ patch: patchCard, react: handleReact, save: handleSave, fork: handleFork, createThing: handleCreateThing, searchThings: handleSearchThings }),
    [patchCard, handleReact, handleSave, handleFork, handleCreateThing, handleSearchThings]
  );

  const handleCreated = React.useCallback((thing: any) => {
    const entry: BrowseSchemaEntry = {
      ...thing,
      reactionCounts: {},
      viewerReactions: [],
      saved: false,
      usageCount: 0
    };
    setEntries((prev) => [entry, ...prev.filter((existing) => existing.id !== entry.id)]);
    setTotal((prev) => (typeof prev === 'number' ? prev + 1 : prev));
    setBuilderOpen(false);
    setBuilderPrefill(null);
  }, []);

  // ---- infinite scroll ----------------------------------------------------

  const loadMoreRef = React.useRef<() => void>(() => {});
  loadMoreRef.current = () => {
    const cursor = claimNextPage(stateRef.current);
    if (cursor) runBrowse({ cursor });
  };
  // The marker is in the native layout or in the Builder page's slot; observe
  // whichever is mounted.
  const [sentinel, setSentinel] = React.useState<HTMLDivElement | null>(null);
  const sentinelRef = React.useCallback((element: HTMLDivElement | null) => {
    setSentinel(element);
    return () => setSentinel((current) => (current === element ? null : current));
  }, []);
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

  const submit = (event?: React.FormEvent) => {
    event?.preventDefault();
    runBrowse();
  };

  const cardFor = (source: SchemaCardSource) => <SchemaCard actions={cardActions} key={source.key} source={source} ui={uiFor(source)} />;

  const communityCount = total !== null ? `${total}${totalCapped ? '+' : ''}` : entries.length ? String(entries.length) : '…';
  const countText =
    scope === 'all'
      ? `${builtinSources.length} platform · ${communityCount} community`
      : scope === 'mine'
        ? `${communityCount} of yours`
        : `${entries.length} in your library`;
  const emptyText =
    scope === 'library'
      ? 'Nothing saved yet — browse All and tap “Add to library” 📚'
      : scope === 'mine'
        ? 'You haven’t published a schema yet — Create a Schema above ✨'
        : 'No schemas match — try a different search 🌈';
  const showEmpty = !sources.length && !loading;

  // The live parts, shared by both layouts.
  const queryInput = (
    <Input
      _placeholder={{ color: 'var(--tt-text, #5a5a66)' }}
      border="none"
      fontSize="sm"
      height="100%"
      onChange={(event) => setQ(event.target.value)}
      outline="none"
      padding={0}
      placeholder="Search every schema…"
      value={q}
      variant="unstyled"
    />
  );
  const toggleBuilder = () => {
    setBuilderPrefill(null);
    setBuilderOpen((open) => !open);
  };
  const schemaBuilder = builderOpen ? (
    <SchemaBuilder
      onClose={() => {
        setBuilderOpen(false);
        setBuilderPrefill(null);
      }}
      onCreated={handleCreated}
      prefill={builderPrefill}
    />
  ) : null;
  const sentinelMarker = <div ref={sentinelRef} />;
  // A dialog, so it mounts once outside both layouts.
  const createForm = createFor ? <SchemaThingForm onClose={() => setCreateFor(null)} source={createFor} /> : null;

  const renderNative = (withOverlays: boolean) => (
    <Flex background="var(--tt-surface, #fafafb)" justifyContent="center" minHeight="100vh" width="100%">
      <Flex direction="column" gap={5} maxWidth={view === 'feed' ? '760px' : '1180px'} pb={24} paddingTop="calc(var(--thingtime-safe-area-top, 0px) + var(--tt-nav-clearance, 54px) + 36px)" px={4} width="100%">
        <Flex align="baseline" gap={3} wrap="wrap">
          <Text color="var(--tt-ink, #16161a)" fontSize="2xl" fontWeight={800}>
            Schemas
          </Text>
          <Text color="var(--tt-muted, #9a9aa6)" fontSize="sm">
            shapes for every thing — browse, fork, build your own
          </Text>
          <Box flex={1} />
          <Button
            as="a"
            color="var(--tt-muted, #9a9aa6)"
            fontSize="12px"
            href="/docs/schemas"
            size="xs"
            variant="ghost"
          >
            <BookOpen size={13} style={{ marginRight: 6 }} /> Reference docs
          </Button>
        </Flex>

        {/* same wash field as /search */}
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
          <Text {...monoLabel}>view</Text>
          <Button {...pillProps(view === 'feed')} leftIcon={<Rows3 size={13} />} onClick={() => setView('feed')}>
            Feed
          </Button>
          <Button {...pillProps(view === 'grid')} leftIcon={<LayoutGrid size={13} />} onClick={() => setView('grid')}>
            Grid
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
          <Box flex={1} />
          <Button colorScheme="pink" leftIcon={<Plus size={14} />} onClick={toggleBuilder} size="sm">
            Create a Schema
          </Button>
        </Flex>

        {schemaBuilder}

        <Text color="var(--tt-faint, #b6b6c0)" fontSize="12px">
          {countText}
        </Text>

        {view === 'feed' && <Flex direction="column" gap={3}>{sources.map(cardFor)}</Flex>}
        {view === 'grid' && (
          <Grid gap={3} templateColumns="repeat(auto-fill, minmax(310px, 1fr))">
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
            border="1px dashed var(--tt-border, #ececef)"
            borderRadius="var(--tt-radius-lg, 16px)"
            color="var(--tt-muted, #9a9aa6)"
            padding={10}
            textAlign="center"
          >
            {emptyText}
          </Box>
        )}

        {sentinelMarker}
        {nextCursor && (
          <Button alignSelf="center" isLoading={loading} onClick={() => loadMoreRef.current()} size="sm" variant="outline">
            Load more
          </Button>
        )}
      </Flex>

      {withOverlays ? createForm : null}
    </Flex>
  );

  if (interfaceMode !== 'builder' || electron) return renderNative(true);

  // Builder Thingtime: the same parts in the viewer's schemas page. Until its
  // module arrives the native layout shows, so the page is never empty.
  const schemasPage: ShellSchemasPageScope = {
    signedIn: !!user,
    busy: loading && !entries.length,
    loading,
    view: { name: view, feed: view === 'feed', grid: view === 'grid', columns: view === 'columns' },
    sort: { newest: sort === 'newest', popular: sort === 'popular', oldest: sort === 'oldest' },
    show: { all: scope === 'all', mine: scope === 'mine', library: scope === 'library' },
    creating: builderOpen,
    count: countText,
    cards: sources.map(cardFieldsFor),
    empty: { visible: showEmpty, text: emptyText },
    more: { visible: !!nextCursor },
    has: { query: true, builder: builderOpen, sentinel: true }
  };
  const isView = (value: unknown): value is ViewMode => value === 'feed' || value === 'grid' || value === 'columns';
  const isSort = (value: unknown): value is SortMode => value === 'newest' || value === 'popular' || value === 'oldest';
  const isScope = (value: unknown): value is ScopeMode => value === 'all' || value === 'mine' || value === 'library';
  return (
    <>
      <KeepHeight>
        <React.Suspense fallback={renderNative(false)}>
          <ShellPageHost
            page="schemas"
            scope={{ schemasPage }}
            parts={{
              // A form of its own, so Enter in the query box still searches.
              'schemas-query': (
                <Box as="form" display="contents" onSubmit={submit}>
                  {queryInput}
                </Box>
              ),
              'schemas-builder': schemaBuilder,
              'schemas-sentinel': sentinelMarker
            }}
            keyedParts={{
              // The row template's live parts, each for one card.
              'schemas-card-sample': (key) => {
                const source = sourceByKey.get(key);
                return source ? <SampleRender source={source} /> : null;
              },
              'schemas-card-reactions': (key) => {
                const source = sourceByKey.get(key);
                return source ? <SchemaCardReactions actions={cardActions} pickerOpen={uiFor(source).pickerOpen} source={source} /> : null;
              },
              'schemas-card-library': (key) => {
                const source = sourceByKey.get(key);
                return source ? <SchemaCardLibrary actions={cardActions} source={source} /> : null;
              },
              'schemas-card-fork': (key) => {
                const source = sourceByKey.get(key);
                return source ? <SchemaCardFork actions={cardActions} source={source} /> : null;
              },
              // A whole native card: only Builder pages saved before the row template use it.
              'schemas-card': (key) => {
                const source = sourceByKey.get(key);
                return source ? cardFor(source) : null;
              }
            }}
            handlers={{
              'schemas.submit': () => submit(),
              'schemas.view': ({ input }) => {
                if (isView(input.view)) setView(input.view);
              },
              'schemas.sort': ({ input }) => {
                if (isSort(input.sort)) setAndRun({ sort: input.sort });
              },
              'schemas.show': ({ input }) => {
                if (user && isScope(input.show)) setAndRun({ scope: input.show });
              },
              'schemas.create': toggleBuilder,
              'schemas.docs': () => navigate('/docs/schemas'),
              'schemas.more': () => loadMoreRef.current(),
              // A card's own blocks, for a card on the page.
              'schemas.open': ({ input }) => {
                const source = commandCard(sources, input);
                if (source) navigate(schemaDetailPath(source));
              },
              'schemas.fields': ({ input }) => {
                const source = commandCard(sources, input);
                if (source) patchCard(source, (ui) => ({ fieldsOpen: !ui.fieldsOpen }));
              },
              'schemas.create-thing': ({ input }) => {
                const source = commandCard(sources, input);
                if (source && source.registry?.kind !== 'root') handleCreateThing(source);
              },
              'schemas.search-things': ({ input }) => {
                const source = commandCard(sources, input);
                if (source && searchableSchemaSource(source)) handleSearchThings(source);
              }
            }}
          />
        </React.Suspense>
      </KeepHeight>
      {createForm}
    </>
  );
};
