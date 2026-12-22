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

import { Rainbow } from '~/components/Rainbow/Rainbow';
import { RenderThing } from '~/components/Kinds';
import { SchemaTemplateRender } from '~/components/Things/ThingsViews';
import { EmojiPicker } from '~/components/Emoji/EmojiPicker';
import { useOutsideTapClose } from '~/hooks/useOutsideTapClose';
import { useRecentReactions } from '~/components/Emoji/useRecentReactions';
import { timeAgo } from '~/components/Feed/feedTypes';
import { useLopu } from '~/components/Lopu/useLopu';
import { isBuilderNavVariant, readNavVariantCache } from '~/components/Nav/navVariant';
import { useNavVariant } from '~/components/Nav/useNavVariant';
import { useElectronDesktop } from '~/components/Shell/ShellProvider';
import type { ShellSchemasPageScope } from '~/components/Shell/shellScope';
import { useApi } from '~/hooks/useApi';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { clearLocalCache, readLocalCache, writeLocalCache } from '~/hooks/localCache';
import { getThingtimeSchema, thingtimeSchemas } from '~/schemas/registry';
import type { SchemaThingField } from '~/schemas/registry';
import { describeSchemaField, flattenSchemaFieldsForDisplay, generateSampleFromFields } from '~/schemas/tools';
import { isElectronDesktop } from '~/utils/electronBridge';
import { getUserDisplayName, getUserIdentityDetail } from '~/utils/userIdentity';

import { SchemaBuilder, type BuilderPrefill } from './SchemaBuilder';
import { SchemaThingForm } from './SchemaThingForm';
import {
  SCHEMAS_LEGACY_CACHE_KEY,
  entryToCardSource,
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

// The per-user cache line (key rule + snapshot shape) lives in
// schemaBrowseTypes so the schema's own page can paint from the same
// snapshot; the legacy global key is purged on mount below.
const PAGE_SIZE = 20;

// kind the renderer registry might know this schema as (e.g. "Post" → post,
// "News analysis" → news-analysis)
export const kindOf = (name: string) => name.toLowerCase().trim().replace(/\s+/g, '-');

const pillProps = (active: boolean) =>
  ({
    background: active ? 'var(--tt-ink, #16161a)' : 'var(--tt-card, #ffffff)',
    border: '1px solid var(--tt-border, #ececef)',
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

// the root Thing schema's system-stamped fields (shareId, ownerId, createdAt…)
// — every card shows these under "thingtime adds", sourced from one place
export const systemThingFields = () =>
  ((getThingtimeSchema('thing')?.fields || []) as unknown as SchemaThingField[]).filter(
    (field) => (field as { system?: boolean }).system
  );

export const ShapeChip = ({ children, dim }: { children: React.ReactNode; dim?: boolean }) => (
  <Flex
    align="center"
    background="var(--tt-surface-alt, #f5f5f7)"
    borderRadius="var(--tt-radius-xs, 7px)"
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

export const SampleRender = ({ source }: { source: SchemaCardSource }) => {
  const sample = React.useMemo(() => generateSampleFromFields(source.fields), [source.fields]);
  const thing = React.useMemo(() => ({ kind: kindOf(source.name), ...sample }), [source.name, sample]);
  return (
    <Box
      background="var(--tt-surface, #fafafb)"
      border="1px solid var(--tt-border, #ececef)"
      borderRadius="var(--tt-radius-md, 12px)"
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
};

// ---------------------------------------------------------------------------
// One schema card, shared by every view mode.

type SchemaCardProps = {
  source: SchemaCardSource;
  onReact: (source: SchemaCardSource, token: string) => void;
  onSave: (source: SchemaCardSource) => void;
  onFork: (source: SchemaCardSource) => void;
  onCreateThing: (source: SchemaCardSource) => void;
  onSearchThings: (source: SchemaCardSource) => void;
};

const COLLAPSED_FIELD_CHIPS = 8;

// A click that lands on a real control inside the card's linked region (the
// title <Link>, the "+N more" button) is that control's — the region only
// opens the page for clicks on the surrounding text and chips.
const landsOnControl = (event: React.MouseEvent): boolean => !!(event.target as HTMLElement | null)?.closest?.('a, button');

const SchemaCard = React.memo(({ source, onReact, onSave, onFork, onCreateThing, onSearchThings }: SchemaCardProps) => {
  const navigate = useNavigate();
  const entry = source.entry;
  const registry = source.registry;
  const isRoot = registry?.kind === 'root';
  // the card is a LINK to the schema's own page, never an armed control —
  // its header/description/field-tree region opens /schemas/<key>; the
  // buttons below stop propagation so they stay themselves
  const detailPath = schemaDetailPath(source);
  const openDetail = (event: React.MouseEvent) => {
    if (landsOnControl(event)) return;
    navigate(detailPath);
  };
  const stop = (event: React.MouseEvent) => event.stopPropagation();
  const flat = React.useMemo(() => flattenSchemaFieldsForDisplay(source.fields), [source.fields]);
  const [showAllFields, setShowAllFields] = React.useState(false);
  const { recent } = useRecentReactions();
  const [pickerOpen, setPickerOpen] = React.useState(false);
  // outside-tap close (NOT closeOnBlur): dismissing the mobile keyboard blurs
  // the emoji search field and must not close the picker
  const pickerContentRef = useOutsideTapClose<HTMLElement>(pickerOpen, () => setPickerOpen(false));

  // the thingtime ids a thing of this kind actually carries — community
  // schemas describe data crystals, share rides ["post","share"], etc.
  const appliedIds = isRoot ? [] : registry ? registry.appliedThingtime || [registry.id] : ['data'];
  const inherits = isRoot ? [] : ['thing', ...appliedIds.filter((id) => id !== registry?.id)];
  const crystalFieldNames = React.useMemo(() => {
    if (!registry) return ['schema', ...source.fields.map((field) => field.name)];
    return appliedIds.flatMap((id) => (getThingtimeSchema(id)?.fields || []).map((field) => field.name));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [registry, source.fields]);
  const systemFields = React.useMemo(systemThingFields, []);

  const reactionEntries = Object.entries(entry?.reactionCounts || {}).filter(([, count]) => count > 0);

  return (
    <Flex
      background="var(--tt-card, #ffffff)"
      border="1px solid var(--tt-border, #ececef)"
      borderRadius="var(--tt-radius-lg, 16px)"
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
          to={detailPath}
          _hover={{ textDecoration: 'underline' }}
        >
          {source.name}
        </Text>
        <Badge
          background={source.origin === 'builtin' ? 'var(--tt-surface-alt, #f5f5f7)' : 'var(--tt-surface, #fafafb)'}
          border="1px solid var(--tt-border, #ececef)"
          borderRadius="full"
          color="var(--tt-muted, #9a9aa6)"
          fontSize="10px"
          paddingX={2}
          textTransform="none"
        >
          {source.origin === 'builtin' ? '🏛 Platform' : '🌱 Community'}
        </Badge>
        {entry && entry.usageCount > 0 && (
          <Badge background="transparent" color="var(--tt-faint, #b6b6c0)" fontSize="10px" textTransform="none">
            {entry.usageCount} thing{entry.usageCount === 1 ? '' : 's'} use this
          </Badge>
        )}
        {source.forkOf && (
          <Badge background="transparent" color="var(--tt-faint, #b6b6c0)" fontSize="10px" textTransform="none">
            forked
          </Badge>
        )}
        <Box flex={1} />
        {entry && (
          <Text color="var(--tt-faint, #b6b6c0)" fontSize="11px">
            {entry.author ? getUserDisplayName(entry.author) : 'anon'}
            {entry.author?.temporary ? ` · ${getUserIdentityDetail(entry.author)}` : ''} · {timeAgo(entry.createdAt)}
          </Text>
        )}
      </Flex>

      {source.description && (
        <Text color="var(--tt-text, #33333c)" fontSize="sm" lineHeight="1.55">
          {source.description}
        </Text>
      )}

      {inherits.length > 0 && (
        <Flex align="center" gap={1.5} wrap="wrap">
          <Text {...monoLabel}>inherits</Text>
          {inherits.map((id) => (
            <Badge
              background="var(--tt-surface, #fafafb)"
              border="1px solid var(--tt-border, #ececef)"
              borderRadius="full"
              color="var(--tt-text, #33333c)"
              fontSize="10px"
              key={id}
              paddingX={2}
              textTransform="none"
              title={getThingtimeSchema(id)?.summary}
            >
              {getThingtimeSchema(id)?.title || id}
            </Badge>
          ))}
        </Flex>
      )}

      {flat.length > 0 && (
        <Flex align="center" gap={1.5} wrap="wrap">
          <Text {...monoLabel}>fields</Text>
          {(showAllFields ? flat : flat.slice(0, COLLAPSED_FIELD_CHIPS)).map((field) => {
            const system = Boolean((field.field as { system?: boolean }).system);
            return (
              <Flex
                align="center"
                background="var(--tt-surface-alt, #f5f5f7)"
                borderRadius="var(--tt-radius-xs, 7px)"
                gap={1.5}
                key={field.path}
                opacity={system ? 0.7 : 1}
                paddingX={2}
                paddingY={0.5}
                title={field.field.description}
              >
                <Text color="var(--tt-ink, #16161a)" fontFamily="var(--tt-font-mono, monospace)" fontSize="11px">
                  {field.path}
                </Text>
                <Text color="var(--tt-muted, #9a9aa6)" fontSize="10px">
                  {describeSchemaField(field.field)}
                  {field.field.required ? ' *' : ''}
                  {system ? ' ⚙' : ''}
                </Text>
              </Flex>
            );
          })}
          {flat.length > COLLAPSED_FIELD_CHIPS && (
            <Button
              color="var(--tt-muted, #9a9aa6)"
              fontSize="11px"
              height="auto"
              minWidth={0}
              onClick={(event) => {
                stop(event);
                setShowAllFields((open) => !open);
              }}
              padding={0}
              size="xs"
              variant="link"
            >
              {showAllFields ? 'show less' : `+${flat.length - COLLAPSED_FIELD_CHIPS} more`}
            </Button>
          )}
        </Flex>
      )}
      </Flex>

      {!isRoot && (
        <Flex align="center" gap={1.5} wrap="wrap">
          <Text {...monoLabel}>on create</Text>
          {registry?.createdVia ? (
            <ShapeChip>via {registry.createdVia}</ShapeChip>
          ) : (
            <>
              <ShapeChip>thingtime: [{appliedIds.map((id) => `"${id}"`).join(', ')}]</ShapeChip>
              {registry?.requiresTarget && <ShapeChip>targetId *</ShapeChip>}
              <ShapeChip>
                crystal: {'{ '}
                {crystalFieldNames.length ? crystalFieldNames.join(', ') : '…'}
                {' }'}
              </ShapeChip>
              <ShapeChip dim>acl?</ShapeChip>
              <ShapeChip dim>tags?</ShapeChip>
              <ShapeChip dim>extended?</ShapeChip>
            </>
          )}
        </Flex>
      )}

      {!isRoot && (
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
      )}

      <SampleRender source={source} />

      {entry && (
        <Flex align="center" gap={1.5} wrap="wrap">
          {reactionEntries.map(([token, count]) => {
            const mine = entry.viewerReactions.includes(token);
            return (
              <Button
                background={mine ? 'var(--tt-surface-alt, #f5f5f7)' : 'transparent'}
                border="1px solid var(--tt-border, #ececef)"
                borderRadius="full"
                height="26px"
                key={token}
                minWidth={0}
                onClick={(event) => {
                  stop(event);
                  onReact(source, token);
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
          <Popover isLazy isOpen={pickerOpen} onClose={() => setPickerOpen(false)} placement="top-start" closeOnBlur={false}>
            <PopoverTrigger>
              <Button
                border="1px dashed var(--tt-border, #ececef)"
                borderRadius="full"
                color="var(--tt-muted, #9a9aa6)"
                height="26px"
                onClick={(event) => {
                  stop(event);
                  setPickerOpen((open) => !open);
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
            <PopoverContent ref={pickerContentRef as any} border="1px solid var(--tt-border, #ececef)" width="320px">
              <PopoverBody padding={2}>
                <EmojiPicker
                  activeTokens={entry.viewerReactions}
                  autoFocus
                  onPick={(token) => {
                    setPickerOpen(false);
                    onReact(source, token);
                  }}
                  recent={recent}
                />
              </PopoverBody>
            </PopoverContent>
          </Popover>
        </Flex>
      )}

      <Flex gap={2} wrap="wrap">
        {entry && (
          <Button
            leftIcon={<Library size={14} />}
            onClick={(event) => {
              stop(event);
              onSave(source);
            }}
            size="xs"
            variant={entry.saved ? 'solid' : 'outline'}
          >
            {entry.saved ? 'In my library' : 'Add to library'}
          </Button>
        )}
        {!isRoot && (
          <Button
            leftIcon={<Sparkles size={14} />}
            onClick={(event) => {
              stop(event);
              onCreateThing(source);
            }}
            size="xs"
            variant="outline"
          >
            Create a thing
          </Button>
        )}
        {searchableSchemaSource(source) && (
          <Button
            leftIcon={<Search size={14} />}
            onClick={(event) => {
              stop(event);
              onSearchThings(source);
            }}
            size="xs"
            variant="outline"
          >
            Search things
          </Button>
        )}
        {!isRoot && (
          <Button
            leftIcon={<GitFork size={14} />}
            onClick={(event) => {
              stop(event);
              onFork(source);
            }}
            size="xs"
            variant="outline"
          >
            Fork
          </Button>
        )}
        {source.origin === 'builtin' && (
          <Button
            as="a"
            href={`/docs/schemas#schema-${source.id}`}
            leftIcon={<BookOpen size={14} />}
            onClick={stop}
            size="xs"
            variant="ghost"
          >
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
          if (cacheKeyRef.current) writeLocalCache(cacheKeyRef.current, snapshot);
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
  // thing inherits it), then the crystal schemas; filtered client-side by q
  const builtinSources = React.useMemo(() => {
    if (scope !== 'all') return [];
    const needle = q.trim().toLowerCase();
    return thingtimeSchemas
      .map(registryToCardSource)
      .filter((source) => !needle || source.name.toLowerCase().includes(needle) || source.description.toLowerCase().includes(needle));
  }, [scope, q]);

  // the seed-builtin-schemas migration mirrors builtin crystal schemas into
  // things (shareId schema-<id>, system-owned → author null); the registry
  // column already shows those, so the mirrors are dropped from community via
  // the rule shared with /search (isSeededBuiltinMirror in schemaBrowseTypes)
  const communitySources = React.useMemo(
    () =>
      entries
        .filter((entry) => !isSeededBuiltinMirror(entry.id, entry.author))
        .map(entryToCardSource)
        .filter(Boolean) as SchemaCardSource[],
    [entries]
  );
  const sources = React.useMemo(() => [...builtinSources, ...communitySources], [builtinSources, communitySources]);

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
    if (stateRef.current.nextCursor && !stateRef.current.loading) {
      runBrowse({ cursor: stateRef.current.nextCursor });
    }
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
        if (observed.some((observedEntry) => observedEntry.isIntersecting)) loadMoreRef.current();
      },
      { rootMargin: '600px 0px' }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [sentinel]);

  // ---- render -------------------------------------------------------------

  const submit = (event?: React.FormEvent) => {
    event?.preventDefault();
    runBrowse();
  };

  const cardFor = (source: SchemaCardSource) => (
    <SchemaCard
      key={source.key}
      onCreateThing={handleCreateThing}
      onFork={handleFork}
      onReact={handleReact}
      onSave={handleSave}
      onSearchThings={handleSearchThings}
      source={source}
    />
  );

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
      fontSize="md"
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

        {/* same rainbow-ringed input as /search — 2px ring, clipped */}
        <form onSubmit={submit}>
          <Center position="relative" width="100%">
            <Center
              borderRadius="var(--tt-radius-sm, 9px)"
              height="56px"
              overflow="hidden"
              padding="2px"
              position="relative"
              width="100%"
            >
              <Rainbow opacity={0.6} position="absolute" repeats={2} thickness={10} />
              <Flex
                align="center"
                background="var(--tt-card, #ffffff)"
                borderRadius="var(--tt-radius-xs, 7px)"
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
    cards: sources.map(({ key }) => ({ id: key })),
    empty: { visible: showEmpty, text: emptyText },
    more: { visible: !!nextCursor },
    has: { query: true, builder: builderOpen, sentinel: true }
  };
  const isView = (value: unknown): value is ViewMode => value === 'feed' || value === 'grid' || value === 'columns';
  const isSort = (value: unknown): value is SortMode => value === 'newest' || value === 'popular' || value === 'oldest';
  const isScope = (value: unknown): value is ScopeMode => value === 'all' || value === 'mine' || value === 'library';
  return (
    <>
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
            'schemas-card': (key) => {
              const source = sources.find((entry) => entry.key === key);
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
            'schemas.more': () => loadMoreRef.current()
          }}
        />
      </React.Suspense>
      {createForm}
    </>
  );
};
