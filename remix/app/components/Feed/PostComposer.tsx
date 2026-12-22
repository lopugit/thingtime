import { useWorkspaceDraft } from '~/drafts/useWorkspaceDraft';
import { subscribeWorkspaceStorage, workspaceStorageIdentity } from '~/local-workspace/storageStatus.client';
import { CharacterComposer } from '~/components/Characters/CharacterComposer';
import { useCharacterScope } from '~/components/Characters/CharacterScope';
import { characterContentPath } from '~/components/Characters/CharacterContentScope';
import { useNavigate } from 'react-router';
import { DraftPicker, DraftSaveStatus } from '~/drafts/DraftPicker';
import { PostThingPicker } from './PostThingPicker';
import { composePostThing, postThingDraft, postThingReferences, type PostThingReference } from './postThingReferences';
import React from 'react';
import { Box, Button, Flex, IconButton, Input, Modal, ModalContent, ModalOverlay, Select, Text } from '@chakra-ui/react';
import { PictureInPicture2, Plus, Trash2, X } from 'lucide-react';

import { useApi } from '~/hooks/useApi';
import { withPostRequestDeadline } from '~/hooks/postRequest';
import { useDataPlane } from '~/hooks/useDataPlane';
import { useWorkspaceUser } from '~/hooks/useWorkspaceUser';
import { AttachmentComposer, type AttachmentComposerHandle } from '~/components/Attachments/AttachmentComposer';
import {
	MediaLayoutCanvas,
	MediaLayoutFinalPreview,
	MediaLayoutPicker,
	SpanCycleButton,
	type ComposerLayoutMode
} from '~/components/Attachments/MediaLayoutControls';
import type { AttachmentComposerSnapshot, PublicAttachment } from '~/components/Attachments/attachmentTypes';
import type { MediaLayoutSpan, PostMediaLayout } from '~/schemas/registry';
import {
	attachmentFilesFromClipboard,
	canonicalPostTags,
	matchesCommittedPostCreate,
	normalizePublicAttachment,
	shouldFreezeAmbiguousPostSubmission,
	type CommittedPostExpectation
} from '~/components/Attachments/attachmentUiCore';
import { LongTextEditor, textToBlocks, type LongTextEditorHandle } from '~/components/Editor/LongTextEditor';
import { blocksToText, isEditorJsDoc, type EditorJsDoc } from '~/components/Editor/editorJsValue';
import { capturePostEditorValue } from '~/components/Editor/postEditorSubmission';
import { useLopu } from '~/components/Lopu/useLopu';
import { isLegacyLinkedSeedId } from '~/components/Attachments/useAttachmentUploads';
import { UserAvatarCircle } from '~/components/Nav/Drawer/DrawerContent';
import { ContextActionDock } from '~/components/IncomingShare/ContextActionDock';
import { EditorSplit } from '~/components/Thingtime/EditorSplit';
import { ThingView } from '~/components/Thingtime/ThingView';
import { useThingtime } from '~/components/Thingtime/useThingtime';
import { apiErrorMessage, hasUnknownMutationOutcome } from '~/hooks/apiFailure';
import { RAINBOW } from '~/theme/rainbow';
import { extractInlineHashtags } from './hashtags';
import { CIRCLE_META, MARKETPLACE_CATEGORY_META, POST_TYPE_META } from './feedTypes';
import { CustomAudienceModal } from './CustomAudienceModal';
import type { MarketplaceCategory, PostType, PostVisibility, PublicPost } from './feedTypes';
import { composerContextOf, type PublicSubspace, type SubspaceComposerContext } from '~/components/Subspaces/subspaceTypes';

// "What's on your mind?" composer. Collapsed it's a one-line prompt beside
// the viewer's avatar; expanded it grows type TOGGLES (Text is the always-on
// base; Photos, Marketplace and Things each switch their field group on top
// without deselecting the others), a block editor for the body (Editor.js —
// headings, lists, quotes, checklists, inline marks, whitespace, and style
// tunes), the
// secure media uploader + linked image URLs (under the Photos toggle),
// listing fields, tag chips and a circle picker. The stored crystal type is
// DERIVED from the live toggles (things > marketplace > photos-with-visual-
// media > text) so the server vocabulary is unchanged. The Things toggle
// mounts the real things editor (an embedded single-window EditorSplit) over
// the "New Thing" draft branch of the global thingtime store
// (localforage-persisted, so half-built things survive reloads) —
// height-draggable, and poppable into a floating, resizable, splittable
// editor window that stays live-synced with the in-post one. Posts through
// api.v1.things.create and hands the returned post to onPosted for
// prepending; edits save through api.v1.things.update, where the media panel
// stays live — new uploads ride the PATCH attachment sync into the existing
// post.

const INK = 'var(--tt-ink, #16161a)';
const TEXT = 'var(--tt-text, #5a5a66)';
const MUTED = 'var(--tt-muted, #9a9aa6)';
const DANGER = 'var(--tt-danger, #d6455a)';
const BORDER = '1px solid var(--tt-border-light, #f0f0f2)';
const RADIUS_SM = 'var(--tt-radius-sm, 8px)';
const RADIUS_MD = 'var(--tt-radius-md, 12px)';

const CURRENCIES = ['AUD', 'USD', 'EUR'];

const EMPTY_ATTACHMENT_SNAPSHOT: AttachmentComposerSnapshot = {
	attachmentIds: [],
	attachments: [],
	blocking: false,
	hasSelection: false
};

// Each open composer owns a temporary editor branch. Account drafts persist its
// complete value and restore it into the new branch after navigation.
const DRAFT_ROOT_KEY = 'New Thing';
const DRAFT_TMP_KEY = 'tmp';

export type PendingPostSubmission = {
	shareId: string;
	payload: Record<string, unknown>;
	expectation: CommittedPostExpectation | null;
	attachmentIds: string[];
	postType: PostType;
	unknownOutcome: boolean;
};

// the in-post editor's default height; drag the handle for anything else
const DEFAULT_EDITOR_HEIGHT = 440;
const MIN_EDITOR_HEIGHT = 120;

const clonePostJson = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

// A thing "has content" once any leaf holds a real value — numbers, booleans,
// and deliberate nulls count; empty strings don't, so the auto-seeded
// { name: '' } alone never enables Post.
const thingHasContent = (value: unknown): boolean => {
  if (typeof value === 'string') return value.trim().length > 0;
  if (Array.isArray(value)) return value.some(thingHasContent);
  if (value && typeof value === 'object') return Object.values(value).some(thingHasContent);
  return value !== undefined;
};

// The tabs cover the post types plus the Poll mode — a poll publishes as a
// thingtime post whose thing is { kind: 'poll', question, options }, so it
// rides the existing publish path and renders through the poll kind renderer
// (with live vote bars once the server aggregates vote things onto it).
type ComposeMode = PostType | 'poll';

const COMPOSE_MODE_META: Record<ComposeMode, { label: string; emoji: string }> = {
	...POST_TYPE_META,
	poll: { label: 'Poll', emoji: '🗳️' }
};

const MIN_POLL_OPTIONS = 2;
const MAX_POLL_OPTIONS = Number.POSITIVE_INFINITY;

const TEXTAREA_PLACEHOLDERS: Record<ComposeMode, string> = {
  text: "What's on your mind? ✨",
  image: 'Say something about these photos… 🖼️',
  marketplace: 'Describe your listing… 🏪',
  thingtime: 'Say something about this thing… 📦 (optional)',
  poll: 'Ask your question… 🗳️'
};

export type PostComposerProps = {
  incomingShareActive?: boolean;
  incomingShareToolbarHeight?: number;
  initialSubmission?: PendingPostSubmission;
  beforeSubmit?: (submission: PendingPostSubmission) => Promise<void>;
  initialDraft?: { id: string; text: string; richText?: EditorJsDoc; files?: readonly File[] };
  // in comment mode this receives the created comment (post-shaped — comments
  // share the post schema); in edit mode it receives the UPDATED post
  onPosted: (post: PublicPost) => void;
  // compose a COMMENT on this thing instead of a top-level post — starts
  // expanded, hides the circle picker (comments inherit the thread root's
  // audience) and posts through api.v1.things.comment
  parentId?: string;
  // called when the comment/edit composer's close button is pressed
  onClose?: () => void;
  // EDIT an existing post: starts expanded and pre-filled from this post
  // (type tabs, photos, listing, thing, tags, circle all editable — the same
  // suite as a new post) and saves through api.v1.things.update
  editPost?: PublicPost;
};

const Eyebrow = ({ children }: { children: React.ReactNode }) => (
	<Text fontFamily="mono" fontSize="10px" fontWeight={600} letterSpacing="0.08em" textTransform="uppercase" color={MUTED}>
    {children}
  </Text>
);

export const PostComposer = (props: PostComposerProps) => {
  const { onPosted, parentId, onClose, editPost } = props;

  const isComment = !!parentId;
  const isEdit = !!editPost;

  const api = useApi();
  const dataPlane = useDataPlane();
	const user = useWorkspaceUser();
  const character = useCharacterScope();
  const navigate = useNavigate();
  const lopu = useLopu();
  const { getThingtime, setThingtime, loading: thingtimeLoading, events } = useThingtime();

  const [expanded, setExpanded] = React.useState(isComment || isEdit);
  const [type, setType] = React.useState<PostType>(editPost?.type || 'text');
  const [text, setText] = React.useState(editPost?.text || '');
  const [images, setImages] = React.useState<string[]>(editPost?.images || []);
  const [title, setTitle] = React.useState(editPost?.listing?.title || '');
  const [price, setPrice] = React.useState(editPost?.listing ? String(editPost.listing.price) : '');
  const [currency, setCurrency] = React.useState(editPost?.listing?.currency || 'AUD');
  const [category, setCategory] = React.useState<MarketplaceCategory>(editPost?.listing?.category || 'other');
  const [condition, setCondition] = React.useState(editPost?.listing?.condition || '');
  const [listingLocation, setListingLocation] = React.useState(editPost?.listing?.location || '');
  const [tagsInput, setTagsInput] = React.useState(editPost?.tags?.join(', ') || '');
  const [visibility, setVisibility] = React.useState<PostVisibility>(editPost?.visibility || 'public');
  const [posting, setPosting] = React.useState(false);
	const [submissionUncertain, setSubmissionUncertain] = React.useState(!!props.initialSubmission);
	const [mediaDefaults, setMediaDefaults] = React.useState(editPost?.mediaLayout?.mediaDefaults);
	const [mediaStyles, setMediaStyles] = React.useState<NonNullable<GalleryPresentation['mediaStyles']>>(editPost?.mediaLayout?.mediaStyles ?? {});
	const setAttachmentStyle = React.useCallback((id: string, style: AttachmentPresentation | undefined) => {
		setMediaStyles((current) => {
			const next = { ...current };
			if (style) next[id] = style;
			else delete next[id];
			return next;
		});
	}, []);
	const presentation = React.useMemo(() => ({ mediaDefaults, mediaStyles, onStyle: setAttachmentStyle }), [mediaDefaults, mediaStyles, setAttachmentStyle]);
	const [attachmentSnapshot, setAttachmentSnapshot] = React.useState<AttachmentComposerSnapshot>(EMPTY_ATTACHMENT_SNAPSHOT);

  // thingtime-tab extras: toggleable photos/marketplace field groups, the
  // in-post editor's draggable height, and its imperative API (the pop-out
  // button duplicates the window into one of the editor's own floating frames)
  const [thingPhotos, setThingPhotos] = React.useState(isEdit && editPost?.type === 'thingtime' && !!editPost.images?.length);
  const [thingListing, setThingListing] = React.useState(isEdit && editPost?.type === 'thingtime' && !!editPost.listing);
  // the thing edits in a bottom-sheet modal (nested comment composers can't
  // host a full editor inline, and mobile needs the room)
  const [thingModalOpen, setThingModalOpen] = React.useState(false);
  const editorApiRef = React.useRef<{ popOutDuplicate: () => void } | null>(null);
	const attachmentComposerRef = React.useRef<AttachmentComposerHandle | null>(null);
	const pendingMediaFilesRef = React.useRef<File[]>([]);
	const postTextEditorRef = React.useRef<LongTextEditorHandle | null>(null);
	// A stable client id turns a lost POST response into a safely reconcilable
	// read. It is rotated only after the draft is definitively committed/reset.
	const pendingPostSubmissionRef = React.useRef<PendingPostSubmission | null>(props.initialSubmission || null);
	React.useEffect(() => {
		pendingPostSubmissionRef.current = props.initialSubmission || null;
		setSubmissionUncertain(!!props.initialSubmission);
	}, [user?.id, props.initialSubmission]);
  const handleEditorApi = React.useCallback((api: { popOutDuplicate: () => void } | null) => {
    editorApiRef.current = api;
  }, []);

  // bumping the session remounts the block editor with a clean document
  // (while mounted, the editor owns the text)
  const [composerSession, setComposerSession] = React.useState(0);
  const composerGeneration = React.useRef(0);
  const editorGeneration = composerGeneration.current;
  const advanceComposerSession = () => { composerGeneration.current += 1; setComposerSession(session => session + 1); };

  // edit mode: the thing to seed the draft branch with, captured at mount so
  // the seed effect's deps stay constant
  const editSeedRef = React.useRef(editPost?.thing || null);

  const parsedTags = Array.from(
    new Set(
      tagsInput
        .split(',')
        .map((tag) => tag.trim().toLowerCase())
        .filter(Boolean)
    )
  );


  // this composer's session-scoped draft home (fresh per mount — see
  // DRAFT_ROOT_KEY above). State, not a const: renaming the draft's root key
  // in the editor emits 'path-renamed' and the binding follows.
  const [draftSessionId] = React.useState(() => `s${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`);
  const [draftPath, setDraftPath] = React.useState(`${DRAFT_TMP_KEY}.${draftSessionId}.${DRAFT_ROOT_KEY}`);

  React.useEffect(() => {
    const subscription = (events as any)?.subscribe?.((event: any) => {
      if (event?.type !== 'path-renamed' || typeof event.from !== 'string' || typeof event.to !== 'string') return;
			setDraftPath((prev) => (prev === event.from || prev.startsWith(`${event.from}.`) ? `${event.to}${prev.slice(event.from.length)}` : prev));
    });
    return () => {
      subscription?.unsubscribe?.();
    };
  }, [events]);

  // read the draft only when the Things toggle is on (this render path runs
  // per keystroke)
  const draftThing = thingOn ? getThingtime(draftPath) : null;
  const draftReady = !!draftThing && typeof draftThing === 'object' && !Array.isArray(draftThing);

  // Seed ONCE per mount, post-hydration: rewrite the tmp branch keeping any
  // user-authored keys, dropping only prior composer sessions (abandoned
  // drafts in the persisted blob), and starting this one clean. The once-guard
  // matters — setThingtime/getThingtime change identity on every store write,
  // and a re-running seed used to clobber the draft right after a change-type
  // action turned it into a non-object (string/boolean/…).
  const seededRef = React.useRef(false);
  React.useEffect(() => {
    if (seededRef.current || thingtimeLoading || !thingOn || !expanded) return;
    seededRef.current = true;
    const currentTmp = getThingtime(DRAFT_TMP_KEY);
    const preserved: Record<string, unknown> = {};
    if (currentTmp && typeof currentTmp === 'object' && !Array.isArray(currentTmp)) {
      for (const [key, value] of Object.entries(currentTmp as Record<string, unknown>)) {
        if (!COMPOSER_SESSION_KEY.test(key)) preserved[key] = value;
      }
    }
    // seed the session BRANCH only — the draft value itself starts undefined,
    // so the editor opens on a truly blank "Imagine.." slate instead of an
    // empty object rendering as {} chrome. Editing an existing thingtime post
    // seeds the draft with the post's thing as of mount (editSeedRef).
    setThingtime(DRAFT_TMP_KEY, {
      ...preserved,
      [draftSessionId]: editSeedRef.current ? { [DRAFT_ROOT_KEY]: editSeedRef.current } : {}
    });
  }, [type, expanded, thingtimeLoading, getThingtime, setThingtime, draftSessionId]);

  // which optional field groups are in play — exactly the live toggles
  const showPhotos = photosOn;
  const showListing = marketOn;

  const listingValid =
		title.trim().length > 0 && price.trim() !== '' && Number.isFinite(Number(price)) && Number(price) >= 0 && !!currency && !!category;

	// every attachment going out with this post: in edit mode the existing
	// bound set (reorderable) plus any NEW uploads from the live panel — an
	// attachment-only post must stay saveable while its media is reordered
	const composerAttachments = [...(isEdit ? editAttachments : []), ...draftAttachments, ...attachmentSnapshot.attachments];
	const hasReadyAttachment = composerAttachments.length > 0;
	const hasReadyVisualAttachment = composerAttachments.some((attachment) => attachment.mediaKind === 'image' || attachment.mediaKind === 'video');

	// gallery-layout picker visibility + the tier-2 per-tile size badge (grid)
	const visualLayoutCount = composerAttachments.filter((attachment) => attachment.mediaKind === 'image' || attachment.mediaKind === 'video').length;
	const layoutSpanBadge = React.useCallback(
		(attachment: PublicAttachment) =>
			attachment.mediaKind === 'image' || attachment.mediaKind === 'video' ? (
				<SpanCycleButton
					name={attachment.filenamePreview || attachment.name}
					span={layoutSpans[attachment.id] || 'normal'}
					onChange={(next) => setLayoutSpans((current) => ({ ...current, [attachment.id]: next }))}
				/>
			) : null,
		[layoutSpans]
	);

	// The stored crystal type, derived from the live toggles. Photos alone
	// counts only once visual media actually exists (uploaded OR linked) — a
	// files-only or empty media panel stays a valid text post. Poll wins
	// outright: it owns the thing slot, so its badge switches the others off.
	const type: ComposeMode = pollOn
		? 'poll'
		: thingOn
		? 'thingtime'
		: marketOn
		? 'marketplace'
		: photosOn && hasReadyVisualAttachment
		? 'image'
		: 'text';

	const contentValid =
    type === 'text'
			? text.trim().length > 0 || hasReadyAttachment
      : type === 'image'
			? hasReadyVisualAttachment
        : type === 'thingtime'
			? (pickedThings.length > 0 || (draftReady && Object.keys(draftThing).length > 0 && thingHasContent(draftThing))) && (!marketOn || listingValid)
			: type === 'poll'
				? text.trim().length > 0 && parsedPollOptions.length >= MIN_POLL_OPTIONS
				: listingValid;
	const valid = contentValid && !attachmentSnapshot.blocking;

  // the viewer's joined subspaces for the destination picker — loaded once,
  // only for a top-level composer with no page-provided subspace
  React.useEffect(() => {
    if (!expanded || isComment || subspace || mySubspaces || !user || user.localOnly || user.offline || navigator.onLine === false) return;
    let cancelled = false;
    api.v1.subspaces
      .list({ mine: true, limit: 50 })
      .then((resp: any) => {
        if (cancelled) return;
        setMySubspaces(((resp?.subspaces || []) as PublicSubspace[]).filter((entry) => entry.viewer?.canPost).map(composerContextOf));
      })
      .catch(() => {
        if (!cancelled) setMySubspaces([]);
      });
    return () => {
      cancelled = true;
    };
    // api.v1.subspaces.list is a stable useCallback
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expanded, isComment, subspace, mySubspaces, user?.id, user?.offline]);
  const activeSubspace: SubspaceComposerContext | null =
    subspace || (subspaceId ? mySubspaces?.find((entry) => entry.id === subspaceId) || null : null);
  const flairOptions = (activeSubspace?.flairs || []).filter((flair) => !flair.modOnly || activeSubspace?.canModerate);

  const latestEditorDraft = React.useRef<EditorJsDoc | null>(null);
  const [postEditorDraft, setPostEditorDraft] = React.useState<EditorJsDoc | null>(null);
  const draftSnapshot = JSON.stringify({
    photosOn, marketOn, thingOn, pickedThings, pollOn, pollOptions, postEditorValue: postEditorDraft || postEditorValue,
    title, price, currency, category, condition, listingLocation, tagsInput, visibility, customAcl,
    postTitle, subspaceId, flairId, layoutMode, layoutPattern, layoutColumns, layoutSpans, mediaDefaults, mediaStyles,
    thing: getThingtime(draftPath) ?? null, attachments: [...draftAttachments, ...attachmentSnapshot.attachments],
    editAttachments, legacyImages, pendingSubmission: pendingPostSubmissionRef.current
  });
  const draftContext = isEdit ? `post:edit:${editPost!.id}` : isComment ? `comment:rich:${parentId}` : props.initialDraft ? `post:incoming:${props.initialDraft.id}` : `post:new:${subspace?.id || ''}`;
  const accountDraft = useWorkspaceDraft({ context: draftContext, surface: isComment ? 'comment' : 'post',
    onRestore: (saved) => {
      const value = JSON.parse(saved.snapshot);
      pendingPostSubmissionRef.current = props.initialSubmission || value.pendingSubmission || null;
      if (pendingPostSubmissionRef.current) pendingPostSubmissionRef.current.unknownOutcome = true;
      setSubmissionUncertain(!!pendingPostSubmissionRef.current);
      advanceComposerSession();
      setPostEditorDraft(null); latestEditorDraft.current = null;
      setPhotosOn(!!value.photosOn); setMarketOn(!!value.marketOn); setThingOn(!!value.thingOn);
      setPickedThings(value.pickedThings || []); setPollOn(!!value.pollOn); setPollOptions(value.pollOptions || ['', '']);
      if (isEditorJsDoc(value.postEditorValue)) setPostEditorValue(value.postEditorValue);
      else setPostEditorValue({ kind: 'rich-text', blocks: textToBlocks(value.text || '') });
      setTitle(value.title || ''); setPrice(value.price || ''); setCurrency(value.currency || 'AUD');
      setCategory(value.category || 'other'); setCondition(value.condition || ''); setListingLocation(value.listingLocation || '');
      setTagsInput(value.tagsInput || ''); setVisibility(user?.localOnly ? 'private' : value.visibility || 'public'); setCustomAcl(value.customAcl || null);
      audienceAppliedRef.current = !!value.customAcl;
      setPostTitle(value.postTitle || ''); setSubspaceId(subspace?.id || value.subspaceId || null); setFlairId(value.flairId || null);
      setLayoutMode(value.layoutMode === 'masonry' ? 'auto' : value.layoutMode || 'auto'); setLayoutPattern(value.layoutPattern || [1, 2]); setLayoutColumns(value.layoutColumns || 3); setLayoutSpans(value.layoutSpans || {});
      setMediaDefaults(value.mediaDefaults); setMediaStyles(value.mediaStyles || {});
      setDraftAttachments(value.attachments || []); setLegacyImages(value.legacyImages || []);
      if (isEdit && value.editAttachments) setEditAttachments(value.editAttachments);
      setAttachmentSnapshot(EMPTY_ATTACHMENT_SNAPSHOT);
      seededRef.current = true;
      setThingtime(draftPath, value.thing ?? undefined, { namespace: 'default', tabLocal: true });
      setExpanded(true);
    }
  });
  const draftContent = {
    surface: (isComment ? 'comment' : 'post') as 'comment' | 'post', context: accountDraft.context,
    name: (postTitle || title || text || (thingOn ? 'Thing draft' : 'Post draft')).slice(0, 160), snapshot: draftSnapshot,
    attachmentIds: [...draftAttachments.map(file => file.id), ...attachmentSnapshot.attachmentIds].filter(id => !isLegacyLinkedSeedId(id))
  };
  React.useEffect(() => {
    if (accountDraft.context && !posting && !submissionUncertain) {
      accountDraft.capture(draftContent, !!(text || title || postTitle || thingOn || photosOn || marketOn || pollOn || tagsInput));
    }
    // Snapshot is the complete editing state; method identities are stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftSnapshot, posting, submissionUncertain, accountDraft.context, accountDraft.capture]);

  const preserveComposerDraft = async () => {
    const value = await capturePostEditorValue(postTextEditorRef.current, postEditorValue);
    const document = latestEditorDraft.current || value;
    accountDraft.capture({ ...draftContent, snapshot: JSON.stringify({ ...JSON.parse(draftSnapshot), postEditorValue: document }) },
      !!(blocksToText(document.blocks) || title || postTitle || thingOn || photosOn || marketOn || pollOn || tagsInput), true);
    await accountDraft.flush();
  };

  const reset = () => {
		pendingPostSubmissionRef.current = null;
		setSubmissionUncertain(false);
		setMediaDefaults(undefined);
		setMediaStyles({});
    setExpanded(isComment);
    setDraftAttachments([]);
    setLegacyImages([]);
    setPhotosOn(false);
    setMarketOn(false);
    setThingOn(false);
    setPickedThings([]);
    setPollOn(false);
    setPollOptions(['', '']);
    setPostEditorDraft(null); latestEditorDraft.current = null;
    setPostEditorValue({ kind: 'rich-text', blocks: textToBlocks('') });
    advanceComposerSession();
    setTitle('');
    setPrice('');
    setCurrency('AUD');
    setCategory('other');
    setCondition('');
    setListingLocation('');
    setTagsInput('');
    setVisibility(user?.localOnly ? 'private' : 'public');
    setPostTitle('');
    setFlairId(null);
    if (!subspace) setSubspaceId(null);
		setAttachmentSnapshot(EMPTY_ATTACHMENT_SNAPSHOT);
  };

  // Trash beside Close: first press arms a danger confirm, the second deletes
  // the account draft and leaves a blank composer open for a new post.
  const [confirmDiscard, setConfirmDiscard] = React.useState(false);
  const discardConfirmRef = React.useRef<HTMLButtonElement>(null);
  React.useEffect(() => {
    if (!confirmDiscard) return;
    // Cancel on a press anywhere else, not on blur: WebKit (iOS, Safari) does
    // not focus a tapped button, so it blurs the confirm before its click lands.
    const cancel = (event: PointerEvent) => {
      if (!discardConfirmRef.current?.contains(event.target as Node)) setConfirmDiscard(false);
    };
    document.addEventListener('pointerdown', cancel, true);
    return () => document.removeEventListener('pointerdown', cancel, true);
  }, [confirmDiscard]);
  const discardDraft = async () => {
    setConfirmDiscard(false);
    try {
      // Clear before reset: a reset first would autosave the blank composer
      // into the draft that is being discarded.
      await accountDraft.clear();
    } catch (failure) {
      lopu({ title: 'Could not discard this draft', description: apiErrorMessage(failure, 'Please try again.'), status: 'error' });
      return;
    }
    pendingMediaFilesRef.current = [];
    setThingtime(`${DRAFT_TMP_KEY}.${draftSessionId}`, {}, { namespace: 'default', tabLocal: true });
    reset();
    setExpanded(true);
    lopu({ title: 'Draft discarded 🗑️', status: 'success' });
  };

  const handlePost = async () => {
		if ((!valid && !pendingPostSubmissionRef.current) || posting || attachmentSnapshot.blocking) return;
		setPosting(true);
		setThingModalOpen(false);
		let submittedEditorValue = postEditorValue;
		if (!pendingPostSubmissionRef.current) {
			try {
				submittedEditorValue = await capturePostEditorValue(postTextEditorRef.current, postEditorValue);
				setPostEditorValue(submittedEditorValue);
			} catch {
				setPosting(false);
				lopu({ title: 'Rich text is still saving — please try again ✍️', status: 'error' });
				return;
			}
		}
		const currentAttachmentIds = [...draftAttachments.map(file => file.id), ...attachmentSnapshot.attachmentIds];
		const incomingScope = props.initialDraft && user?.id && !user.localOnly
			? { expectedActor: user.id, expectedApiOrigin: window.location.origin, expectedDataPlane: dataPlane, storageMode: 'cloud' as const } : undefined;
		const currentPostShareId = `${user?.localOnly ? 'local-post-' : ''}${props.initialDraft?.id || crypto.randomUUID()}`;
		// polls publish as thingtime posts; the question lives on the thing (the
		// poll card renders it), so the post text stays empty — no double render
		const apiType: PostType = type === 'poll' ? 'thingtime' : type;
		// the captured snapshot, not the last-rendered `text` — capture flushes
		// keystrokes Editor.js had not committed yet
		const submittedText = blocksToText(submittedEditorValue.blocks).trim();
		const canonicalText = type === 'poll' ? '' : submittedText;
		const canonicalListing = showListing
			? {
					title: title.trim(),
					price: Math.round(Number(price) * 100) / 100,
					currency: currency.trim().toUpperCase(),
					category,
					condition: condition === 'new' || condition === 'used' ? condition : null,
					location: listingLocation.trim() || null,
					sold: false
			  }
			: null;
		// URL media is linked ATTACHMENTS now — new posts never write
		// crystal.images, and saving an edit clears the legacy list (its URLs
		// migrate into linked attachments via the seed mints below).
		const canonicalImages: string[] = [];
		// a poll's thing IS the poll: the question rides the thing (the poll
		// kind renderer draws it above the live tally), which is why the post
		// text stays empty for polls
		const canonicalThing =
			type === 'thingtime'
				? composePostThing(draftReady && thingHasContent(draftThing) ? draftThing : null, pickedThings)
				: type === 'poll'
					? { kind: 'poll', question: submittedText, options: parsedPollOptions }
					: null;
		const canonicalRichText: EditorJsDoc | null = canonicalText
			? { ...submittedEditorValue, kind: 'rich-text' }
			: null;
		if (!pendingPostSubmissionRef.current && type === 'text' && !canonicalText && !hasReadyAttachment) {
			setPosting(false);
			return;
		}
		const visualIds = new Set(composerAttachments
			.filter(({ mediaKind }) => mediaKind === 'image' || mediaKind === 'video')
			.map(({ id }) => id));
		const spans = Object.fromEntries(Object.entries(layoutSpans).filter(([id, span]) => visualIds.has(id) && span !== 'normal'));
		const styles = Object.fromEntries(Object.entries(mediaStyles).filter(([id]) => visualIds.has(id)));
		const savedPresentation: GalleryPresentation = {
			...(mediaDefaults && visualIds.size ? { mediaDefaults } : {}),
			...(Object.keys(styles).length ? { mediaStyles: styles } : {})
		};
		const canonicalMediaLayout: PostMediaLayout | null =
			visualIds.size < 2 || layoutMode === 'auto'
				? Object.keys(savedPresentation).length ? { mode: 'masonry', ...savedPresentation } : null
				: layoutMode === 'rows'
				? { mode: 'rows', pattern: layoutPattern, ...savedPresentation }
				: { mode: 'grid', columns: layoutColumns, ...(Object.keys(spans).length ? { spans } : {}), ...savedPresentation };
		const canonicalTags = [...parsedTags, ...(canonicalListing ? [canonicalListing.category] : [])].filter(
			(tag, index, all) => all.indexOf(tag) === index
		);
		const currentCommittedExpectation =
			!isComment && currentPostShareId && user?.id
				? {
						shareId: currentPostShareId,
						ownerId: user.id,
						crystal: {
							type: apiType,
							text: canonicalText,
							richText: canonicalRichText,
							images: canonicalImages,
							listing: canonicalListing,
							thing: canonicalThing,
							mediaLayout: canonicalMediaLayout
						},
						tags: canonicalTags,
						visibility,
						attachmentIds: currentAttachmentIds
				  }
				: null;
		const currentPayload: Record<string, unknown> = {
			type: apiType,
			text: canonicalText,
			richText: canonicalRichText,
			tags: parsedTags
		};
		if (currentPostShareId) currentPayload.shareId = currentPostShareId;
      // comments inherit the thread root's audience server-side
		if (!isComment) currentPayload.visibility = visibility;
		// subspace vocabulary rides the crystal: a headline, the destination
		// subspace, and its flair (the server re-validates posting rights)
		if (!isComment) {
			if (postTitle.trim()) currentPayload.title = postTitle.trim();
			if (subspaceId) {
				currentPayload.subspaceId = subspaceId;
				if (flairId) currentPayload.flairId = flairId;
			}
		}
		// custom audiences ride the explicit acl (the server prefers acl over the
		// visibility name)
		if (!isComment && visibility === 'custom' && customAcl) currentPayload.acl = customAcl;
		if (currentAttachmentIds.length > 0) currentPayload.attachmentIds = currentAttachmentIds;
		if (showPhotos) currentPayload.images = canonicalImages;
		if (apiType === 'thingtime') currentPayload.thing = canonicalThing;
		if (showListing) currentPayload.listing = canonicalListing;
		if (canonicalMediaLayout) currentPayload.mediaLayout = canonicalMediaLayout;

		if (!pendingPostSubmissionRef.current && currentPostShareId && (isComment || currentCommittedExpectation)) {
			pendingPostSubmissionRef.current = {
				shareId: currentPostShareId,
				// Thingtime editor writes may mutate nested draft objects in place.
				// Clone the JSON-safe submission so retry/reconciliation cannot drift.
				payload: clonePostJson(currentPayload),
				expectation: clonePostJson(currentCommittedExpectation),
				attachmentIds: currentAttachmentIds,
				postType: apiType,
				unknownOutcome: false
        };
      }
		const pendingSubmission = pendingPostSubmissionRef.current;
		const postShareId = pendingSubmission?.shareId ?? null;
		const committedExpectation = pendingSubmission?.expectation ?? null;
		const payload = pendingSubmission?.payload ?? currentPayload;
		const attachmentIds = pendingSubmission?.attachmentIds ?? currentAttachmentIds;
		const submittedPostType = pendingSubmission?.postType ?? type;

      let resp: any;
      if (isEdit) {
        // full-crystal replace: the server sanitizer rebuilds { type, text,
        // images, listing, thing } per type, so switching type clears the
        // fields that no longer apply
        resp = await api.v1.things.update({
          id: editPost!.id,
          crystal: {
            type,
            text: text.trim(),
            images: showPhotos ? validImages : [],
            listing: payload.listing ?? null,
            thing: type === 'thingtime' ? draftThing : null
          },
          tags: parsedTags,
          visibility
        });
      } else {
        resp = isComment
          ? await api.v1.things.comment({ id: parentId, ...payload })
          : await api.v1.things.create(payload);
      }
      lopu({
        title: isEdit ? 'Post updated ✏️' : isComment ? 'Commented 💬' : 'Posted ✨',
        status: 'success',
        duration: 6000
      });
      // the posted thing draft is spent — next thingtime tab starts fresh
      // (reset the whole session branch so the draft value is undefined again,
      // not an empty {} that would render as an object)
      if (type === 'thingtime') setThingtime(`${DRAFT_TMP_KEY}.${draftSessionId}`, {});
      if (!isEdit) reset();
      onPosted(isComment ? resp.comment : resp.post);
    } catch (err: any) {
      lopu({ title: err?.error || 'Post did not go through 😞', status: 'error' });
    }
				}
			}
			if (reconciled) {
				window.dispatchEvent(new Event('thingtime:root-data-refresh'));
				await finishPost(reconciled);
			} else {
				const unknownNow = hasUnknownMutationOutcome(error);
				const preserveAmbiguousSubmission = shouldFreezeAmbiguousPostSubmission(unknownNow, status, pendingSubmission?.unknownOutcome === true);
				if (preserveAmbiguousSubmission) {
					// Freeze the immutable first submission. Its id, attachments and payload
					// must not drift while a lost response may still be committing.
					if (unknownNow && pendingPostSubmissionRef.current) {
						pendingPostSubmissionRef.current.unknownOutcome = true;
					}
					setSubmissionUncertain(true);
				} else {
					pendingPostSubmissionRef.current = null;
					setSubmissionUncertain(false);
				}
				lopu({
					title: preserveAmbiguousSubmission ? 'Still confirming your post' : isComment ? 'Comment did not go through 😞' : 'Post did not go through 😞',
					description: apiErrorMessage(error, 'Please try again. Your draft is still here.'),
					status: preserveAmbiguousSubmission ? 'info' : 'error'
				});
			}
		} finally {
    setPosting(false);
		}
  };

  if (!expanded) {
    return (
      <Flex
        data-lopu-launcher-clearance
        onDragOverCapture={handleComposerDragOver}
        onDropCapture={handleComposerDrop}
        background="var(--tt-card, #ffffff)"
        borderRadius="var(--tt-radius-lg, 16px)"
        boxShadow="var(--tt-shadow-card, 0px 1px 2px rgba(22, 22, 26, 0.05))"
        padding={3}
        alignItems="center"
        columnGap={3}
      >
        <UserAvatarCircle size="36px" fontSize="sm" />
        <Box
          as="button"
          type="button"
          flex="1"
          textAlign="left"
          background="var(--tt-surface-alt, #f5f5f7)"
          borderRadius="999px"
          paddingX={4}
          paddingY={2}
          fontSize="sm"
          color="var(--tt-text, #5a5a66)"
          _hover={{ background: 'var(--tt-surface-hover, #ececee)' }}
          onClick={() => setExpanded(true)}
        >
          What's on your mind? ✨
        </Box>
      </Flex>
    );
  }

  return (
    <Flex
      data-editor-scope="post-composer"
      data-lopu-launcher-clearance
			position="relative"
      flexDirection="column"
      rowGap={3}
      background="var(--tt-card, #ffffff)"
      borderRadius="var(--tt-radius-lg, 16px)"
      boxShadow="var(--tt-shadow-card, 0px 1px 2px rgba(22, 22, 26, 0.05))"
      padding={4}
			onPasteCapture={handleComposerPaste}
			onDragOverCapture={handleComposerDragOver}
			onDropCapture={handleComposerDrop}
    >
			{(posting || submissionUncertain) && (
				<Flex
					position="absolute"
					inset={0}
					zIndex={20}
					alignItems="center"
					justifyContent="center"
					padding={4}
					borderRadius="inherit"
					background={submissionUncertain && !posting ? 'rgba(255, 255, 255, 0.94)' : 'transparent'}
				>
					{submissionUncertain && !posting && (
						<Flex flexDirection="column" alignItems="center" textAlign="center" rowGap={3} maxWidth="360px">
							<Text fontSize="sm" color={TEXT}>
								Thingtime could not confirm whether this exact {isComment ? 'comment' : 'post'} went live. Your draft is kept safe. Check again to recover the saved post or retry the same submission.
							</Text>
							<Button size="sm" borderRadius={RADIUS_MD} onClick={handlePost}>
								Check and retry safely
							</Button>
						</Flex>
					)}
				</Flex>
			)}
			<Box display="contents" inert={posting || submissionUncertain ? true : undefined}>
      {user && <Flex gap={2} align="center" flexWrap="wrap"><DraftSaveStatus status={accountDraft.status} error={accountDraft.error} retry={accountDraft.retry} />{!isEdit && <DraftPicker actor={user.id} surface={isComment ? 'comment' : 'post'} context={accountDraft.context} includeTemplates={!isComment} disabled={!accountDraft.context || posting || submissionUncertain} beforeOpen={preserveComposerDraft}
      onDeleted={async id => { if (accountDraft.current()?.id === id) { await accountDraft.forget(id); reset(); } }}
      onLoad={async saved => {
        if (saved.context !== accountDraft.context || saved.surface !== (isComment ? 'comment' : 'post')) throw new Error('This draft belongs to another editor workspace. Its original has been kept.');
        await accountDraft.load(saved);
      }} />}</Flex>}
      {/* type badges — additive toggles that wrap on narrow screens. Text is
      the always-on base; Photos/Marketplace/Things each switch their field
      group on without deselecting the others, and clicking Text switches
      every extra group off again. Poll is the exception: its thing IS the
      poll, so it is mutually exclusive with the other groups, and it is
      compose-only — an existing poll edits through the Things badge. */}
      <Flex columnGap={1} rowGap={1} alignItems="center" flexWrap="wrap">
					<Button
						size="xs"
						variant="solid"
						borderRadius={RADIUS_SM}
						title="Plain text post — switches the other groups off"
						onClick={() => {
							setPhotosOn(false);
							setMarketOn(false);
							setThingOn(false);
							setPollOn(false);
						}}
					>
						{POST_TYPE_META.text.emoji} {POST_TYPE_META.text.label}
					</Button>
					<Button
						size="xs"
						variant={photosOn ? 'solid' : 'ghost'}
						borderRadius={RADIUS_SM}
						aria-pressed={photosOn}
						title="Add photos, videos and files to this post"
						onClick={() => {
							setPollOn(false);
							setPhotosOn((on) => !on);
						}}
					>
						{POST_TYPE_META.image.emoji} {POST_TYPE_META.image.label}
					</Button>
					<Button
						size="xs"
						variant={marketOn ? 'solid' : 'ghost'}
						borderRadius={RADIUS_SM}
						aria-pressed={marketOn}
						title="Add marketplace listing fields to this post"
						onClick={() => {
							setPollOn(false);
							setMarketOn((on) => !on);
						}}
					>
						{POST_TYPE_META.marketplace.emoji} {POST_TYPE_META.marketplace.label}
					</Button>
					<Button
						size="xs"
						variant={thingOn ? 'solid' : 'ghost'}
						borderRadius={RADIUS_SM}
						aria-pressed={thingOn}
						title="Attach existing Things or create a new structured Thing"
						onClick={() => {
							setPollOn(false);
							setThingOn((on) => !on);
						}}
					>
						{POST_TYPE_META.thingtime.emoji} {POST_TYPE_META.thingtime.label}
					</Button>
					{!isEdit && (
						<Button
							size="xs"
							variant={pollOn ? 'solid' : 'ghost'}
							borderRadius={RADIUS_SM}
							aria-pressed={pollOn}
							title="Ask a question with a poll — the poll is the post's thing"
							onClick={() =>
								setPollOn((on) => {
									if (!on) {
										setPhotosOn(false);
										setMarketOn(false);
										setThingOn(false);
									}
									return !on;
								})
							}
						>
							{COMPOSE_MODE_META.poll.emoji} {COMPOSE_MODE_META.poll.label}
						</Button>
					)}
        <Flex marginLeft="auto" gap={1} alignItems="center">
        {!isEdit && accountDraft.status !== 'idle' && (confirmDiscard ? (
          <Button
            size="xs"
            autoFocus
            borderRadius="8px"
            bg={DANGER}
            color="#ffffff"
            _hover={{ bg: DANGER, opacity: 0.9 }}
            _active={{ bg: DANGER }}
            isDisabled={posting}
            ref={discardConfirmRef}
            onBlur={(event) => { if (event.relatedTarget) setConfirmDiscard(false); }}
            onKeyDown={(event) => { if (event.key === 'Escape') setConfirmDiscard(false); }}
            onClick={() => { void discardDraft(); }}
          >
            Discard draft
          </Button>
        ) : (
          <IconButton
            aria-label="Discard draft"
            title="Discard this draft and start a new post"
            icon={<Trash2 size={14} />}
            size="xs"
            variant="ghost"
            color={MUTED}
            _hover={{ color: DANGER }}
            borderRadius="8px"
            isDisabled={posting}
            onClick={() => setConfirmDiscard(true)}
          />
        ))}
        <IconButton
          aria-label="Close composer"
          icon={<X size={14} />}
          size="xs"
          variant="ghost"
          color={MUTED}
          borderRadius="8px"
          onClick={() => (isComment || isEdit ? onClose?.() : setExpanded(false))}
        />
        </Flex>
      </Flex>

      {!isComment && (subspaceId || subspace || postTitle) && (
        <Input
          size="md"
          variant="unstyled"
          fontFamily="heading"
          fontSize="lg"
          fontWeight={700}
          color={INK}
          placeholder={activeSubspace ? `Title for s/${activeSubspace.slug}` : 'Title (optional)'}
          value={postTitle}
          onChange={(event) => setPostTitle(event.target.value)}
          aria-label="Post title"
          data-testid="composer-title"
        />
      )}
      <Flex columnGap={3}>
        <UserAvatarCircle size="36px" fontSize="sm" />
        {/* @mention suggestions come from the app-wide MentionAutocompleteHost */}
        <Box flex="1" minWidth={0}>
          <LongTextEditor
            ref={postTextEditorRef}
            // Editor.js reads its placeholder once at init, so entering/leaving
            // poll mode remounts the editor (the value prop reseeds it) — the
            // question prompt must actually show for polls
            key={`${composerSession}-${type === 'poll' ? 'poll' : 'post'}`}
						value={postEditorValue}
						onDraftValueChange={next => { if (composerGeneration.current === editorGeneration) { latestEditorDraft.current = next; setPostEditorDraft(next); } }}
						onValueChange={(next) => {
							if (composerGeneration.current === editorGeneration && isEditorJsDoc(next)) setPostEditorValue(next);
						}}
            placeholder={TEXTAREA_PLACEHOLDERS[type]}
            minHeight="72px"
						// Only an existing post has saved history to open; new posts and comments get no History button.
						thingId={editPost?.id ?? null}
          />
        </Box>
      </Flex>

      {/* the thing itself — the real things editor over the draft branch
      (photos and listing field groups toggle on via the type badges above) */}
      {thingOn && (
        <Flex flexDirection="column" rowGap={2}>
          <Eyebrow>Things 📦</Eyebrow>
          <PostThingPicker value={pickedThings} onChange={setPickedThings} />

          {/* tappable preview — the real editing happens in the bottom-sheet
          modal (nested comment composers can't host a full editor inline, and
          mobile needs the room) */}
          <Box
            as="button"
            type="button"
            textAlign="left"
            width="100%"
            minHeight="88px"
            borderRadius={RADIUS_MD}
            background="var(--tt-surface, #fafafb)"
            padding={3}
            _hover={{ background: 'var(--tt-surface-alt, #f5f5f7)' }}
            onClick={() => setThingModalOpen(true)}
          >
            {thingtimeLoading ? (
              <Text fontSize="sm" color={MUTED}>
                Summoning your thing… 🌀
              </Text>
            ) : draftReady && thingHasContent(draftThing) ? (
              <ThingView thing={draftThing as Record<string, any>} compact />
            ) : (
              <Text fontSize="md" color={MUTED}>
                Create a new Thing (optional)
              </Text>
            )}
            <Text fontSize="10px" color={MUTED} paddingTop={2}>
              Tap to build your thing — fields, nested objects, arrays, whatever it needs ✨
            </Text>
          </Box>

          {/* bottom-sheet editor: flush left/right/bottom, padded + rounded
          top on mobile; a centered sheet on desktop */}
						<Modal isOpen={thingModalOpen} onClose={() => setThingModalOpen(false)} size="full" motionPreset="slideInBottom" autoFocus={false}>
            <ModalOverlay background="rgba(20, 20, 26, 0.45)" />
            <ModalContent
              position="fixed"
              left={0}
              right={0}
              bottom={0}
              top={['calc(var(--thingtime-safe-area-top, 0px) + 44px)', '8vh']}
              marginY={0}
              marginX={[0, 'auto']}
              width="100%"
              maxWidth={['100%', '680px']}
              // size="full" forces 100vh — pin the height to the anchored gap
              // so the sheet ends exactly at the bottom edge
              height={['calc(100dvh - var(--thingtime-safe-area-top, 0px) - 44px)', '92vh']}
              minHeight={0}
              borderTopRadius="var(--tt-radius-lg, 16px)"
              borderBottomRadius={0}
              overflow="hidden"
              display="flex"
              flexDirection="column"
              background="var(--tt-card, #ffffff)"
            >
								<Flex alignItems="center" columnGap={2} paddingX={4} paddingY={3} borderBottom={BORDER} flexShrink={0}>
                <Eyebrow>Thing 📦</Eyebrow>
                <Flex marginLeft="auto" columnGap={1} alignItems="center">
                  <IconButton
                    aria-label="Pop the editor out"
                    icon={<PictureInPicture2 size={13} />}
                    size="xs"
                    variant="ghost"
                    color={MUTED}
                    borderRadius="8px"
                    title="Pop out a floating, resizable, splittable editor window"
                    onClick={() => editorApiRef.current?.popOutDuplicate()}
                  />
                  <Button size="xs" borderRadius={RADIUS_SM} onClick={() => setThingModalOpen(false)}>
                    Done ✨
                  </Button>
                </Flex>
              </Flex>
              <Box flex="1" minHeight={0}>
                {!thingtimeLoading && thingModalOpen && (
                  <EditorSplit initialPath={draftPath} embedded chromeless height="100%" onApi={handleEditorApi} />
                )}
              </Box>
            </ModalContent>
          </Modal>
        </Flex>
      )}

      {/* poll options — the main text box above is the question */}
      {type === 'poll' && (
        <Flex flexDirection="column" rowGap={2}>
          <Eyebrow>Options 🗳️</Eyebrow>
          {pollOptions.map((option, idx) => (
            <Flex key={idx} columnGap={2} alignItems="center">
              <Input
                size="sm"
                borderRadius={RADIUS_SM}
                placeholder={`Option ${idx + 1}`}
                value={option}
                onChange={(event) => {
                  const next = [...pollOptions];
                  next[idx] = event.target.value;
                  setPollOptions(next);
                }}
              />
              {pollOptions.length > MIN_POLL_OPTIONS && (
                <IconButton
                  aria-label={`Remove option ${idx + 1}`}
                  icon={<X size={13} />}
                  size="xs"
                  variant="ghost"
                  color={MUTED}
                  borderRadius="8px"
                  flexShrink={0}
                  onClick={() => setPollOptions(pollOptions.filter((_entry, index) => index !== idx))}
                />
              )}
            </Flex>
          ))}
          {pollOptions.length < MAX_POLL_OPTIONS && (
            <Button
              size="xs"
              variant="ghost"
              alignSelf="flex-start"
              borderRadius={RADIUS_SM}
              leftIcon={<Plus size={13} />}
              onClick={() => setPollOptions([...pollOptions, ''])}
            >
              Add option
            </Button>
          )}
          <Text fontSize="10px" color={MUTED}>
            At least {MIN_POLL_OPTIONS} options · voters pick one and can change or remove their vote ✨
          </Text>
        </Flex>
      )}

      {user?.localOnly && <Text fontSize="sm" role="status">Saved on this device only. This post is not published or synced to an account.</Text>}

      {/* photos + media — the whole media suite lives under the Photos
      toggle: the post's existing bound media (edit mode, reorderable), the
      secure uploader (live in edit mode too — new uploads bind through the
      PATCH attachment sync), the gallery layout controls, and the linked
      image URL adder BELOW the uploader grid (type a URL, hit Add, tile
      lands in the grid, field clears for the next one). */}
      {(showPhotos || attachmentSnapshot.attachments.length > 0 || draftAttachments.length > 0) && (
        <Flex display={showPhotos ? "flex" : "none"} flexDirection="column" rowGap={2}>
          <AttachmentPresentationContext.Provider value={presentation}>
          <Eyebrow>Photos {type !== 'image' ? '(optional) ' : ''}🖼️</Eyebrow>

					{user && (
						<AttachmentComposer
							ref={attachmentComposerRef}
							key={`attachments-${user.id}-${composerSession}`}
							ownerId={user.id}
              initialFiles={!accountDraft.resumeComplete || props.initialSubmission || props.incomingShareActive === false || draftAttachments.length ? undefined : props.initialDraft?.files}
							disabled={posting || submissionUncertain}
              preserveDrafts
							purpose={attachmentPurpose}
							ariaLabel={attachmentPurpose === 'comment' ? 'Comment attachments' : 'Post attachments'}
							remainingBytes={user.storage.remainingBytes}
							storageStatus={user.storage.status}
							onChange={setAttachmentSnapshot}
							allowLinkedUrls
							// Preserve every legacy image when reopening an existing post.
							initialLinkedSeeds={
								legacyImages
							}
							tileExtras={layoutMode === 'grid' ? layoutSpanBadge : undefined}
								existingAttachments={[...(isEdit ? editAttachments : []), ...draftAttachments]}
								onExistingChange={(files) => {
                const oldIds = new Set(editAttachmentsSeedRef.current.map(file => file.id));
                setEditAttachments(files.filter(file => oldIds.has(file.id)));
                setDraftAttachments(files.filter(file => !oldIds.has(file.id)));
              }}
								onExistingRemove={(file) => {
                if (editAttachments.some(entry => entry.id === file.id)) removeExistingAttachment(file);
                else setDraftAttachments(files => files.filter(entry => entry.id !== file.id));
              }}
						/>
					)}

					{/* gallery layout (crystal.mediaLayout) — meaningful from 2 visual
					attachments; Auto keeps the masonry default (stored null) */}
					{visualLayoutCount >= 2 && (
						<MediaLayoutPicker
							mode={layoutMode}
							onMode={setLayoutMode}
							pattern={layoutPattern}
							onPattern={setLayoutPattern}
							columns={layoutColumns}
							onColumns={setLayoutColumns}
							imageCount={visualLayoutCount}
						/>
					)}

					{visualLayoutCount > 0 && (
						<GalleryPresentationControls value={mediaDefaults} disabled={posting || submissionUncertain} onApply={(style) => {
							setMediaDefaults(Object.keys(style).length ? style : undefined);
							setMediaStyles({});
						}} />
					)}

					{/* tier 3: the grid canvas — live preview with drag-resize handles */}
					{visualLayoutCount >= 2 && layoutMode === 'grid' && (
						<MediaLayoutCanvas
								attachments={composerAttachments.filter((attachment) => attachment.mediaKind === 'image' || attachment.mediaKind === 'video')}
							columns={layoutColumns}
							onColumns={setLayoutColumns}
							spans={layoutSpans}
							onSpanChange={(id, span) => setLayoutSpans((current) => ({ ...current, [id]: span }))}
							disabled={posting || submissionUncertain}
						/>
					)}
						{visualLayoutCount > 0 && (visualLayoutCount === 1 || layoutMode !== 'grid') && (
							<MediaLayoutFinalPreview
								attachments={composerAttachments.filter((attachment) => attachment.mediaKind === 'image' || attachment.mediaKind === 'video')}
								mode={layoutMode === 'rows' && visualLayoutCount > 1 ? 'rows' : 'auto'}
								pattern={layoutPattern}
							/>
						)}
          </AttachmentPresentationContext.Provider>
            </Flex>
      )}

      {/* marketplace listing */}
      {showListing && (
        <Flex flexDirection="column" rowGap={2}>
          <Eyebrow>Listing 🏪</Eyebrow>
          <Input
            size="sm"
            borderRadius={RADIUS_SM}
            placeholder="What are you selling?"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
          <Flex columnGap={2}>
            <Input
              size="sm"
              type="number"
              min={0}
              borderRadius={RADIUS_SM}
              placeholder="Price"
              value={price}
              onChange={(event) => setPrice(event.target.value)}
            />
            <Select
              size="sm"
              width="110px"
              flexShrink={0}
              borderRadius={RADIUS_SM}
              value={currency}
              onChange={(event) => setCurrency(event.target.value)}
            >
              {CURRENCIES.map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </Select>
          </Flex>
          <Flex columnGap={2}>
            <Select
              size="sm"
              borderRadius={RADIUS_SM}
              value={category}
              onChange={(event) => setCategory(event.target.value as MarketplaceCategory)}
            >
              {(Object.keys(MARKETPLACE_CATEGORY_META) as MarketplaceCategory[]).map((key) => (
                <option key={key} value={key}>
                  {MARKETPLACE_CATEGORY_META[key].emoji} {MARKETPLACE_CATEGORY_META[key].label}
                </option>
              ))}
            </Select>
							<Select size="sm" borderRadius={RADIUS_SM} value={condition} onChange={(event) => setCondition(event.target.value)}>
              <option value="">Condition…</option>
              <option value="new">New ✨</option>
              <option value="used">Used ♻️</option>
            </Select>
          </Flex>
          <Input
            size="sm"
            borderRadius={RADIUS_SM}
            placeholder="Location 📍 (optional)"
            value={listingLocation}
            onChange={(event) => setListingLocation(event.target.value)}
          />
        </Flex>
      )}

      {/* tags */}
      <Flex flexDirection="column" rowGap={2}>
        <Input
          size="sm"
          borderRadius={RADIUS_SM}
          placeholder="Tags, comma separated 🏷️"
          value={tagsInput}
          onChange={(event) => setTagsInput(event.target.value)}
        />
        {parsedTags.length > 0 && (
          <Flex columnGap={1} rowGap={1} flexWrap="wrap">
            {parsedTags.map((tag) => (
              <Box
                key={tag}
                fontSize="xs"
                background="var(--tt-surface-alt, #f5f5f7)"
                color={TEXT}
                borderRadius="999px"
                paddingX={2}
                paddingY="2px"
              >
                #{tag}
              </Box>
            ))}
          </Flex>
        )}
      </Flex>

      {/* footer: subspace destination + flair + circle + post (comments
      inherit the thread's circle) */}
      <ContextActionDock active={!!props.incomingShareActive} bottomOffset={props.incomingShareToolbarHeight}><Flex
        data-testid="composer-submit-row"
        alignItems="center" columnGap={2} rowGap={2} flexWrap="wrap" borderTop={BORDER} paddingTop={3}
        background={props.incomingShareActive ? 'var(--tt-card, #fff)' : undefined}
        paddingBottom={props.incomingShareActive ? 3 : undefined}
      >
        {!isComment && subspace && (
          <Flex
            alignItems="center"
            columnGap={1}
            fontSize="xs"
            fontWeight={700}
            color={INK}
            background="var(--tt-surface-alt, #f5f5f7)"
            borderRadius="999px"
            paddingX={2}
            height="32px"
            title={`Posting in s/${subspace.slug}`}
            data-testid="composer-subspace"
          >
            <Text as="span">{subspace.icon || '🪐'}</Text>
            <Text as="span" fontFamily="mono" fontWeight={600}>
              s/{subspace.slug}
            </Text>
          </Flex>
        )}
        {!isComment && !subspace && user && !user.localOnly && (
          <Select
            size="sm"
            width="170px"
            borderRadius={RADIUS_SM}
            value={subspaceId || ''}
            onChange={(event) => {
              setSubspaceId(event.target.value || null);
              setFlairId(null);
            }}
            aria-label="Post into a subspace"
            data-testid="composer-subspace-select"
          >
            <option value="">🪐 No subspace</option>
            {subspaceId && mySubspaces && !mySubspaces.some((entry) => entry.id === subspaceId) && editPost?.subspace && (
              <option value={subspaceId}>s/{editPost.subspace.slug}</option>
            )}
            {(mySubspaces || []).map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.icon || '🪐'} s/{entry.slug}
              </option>
            ))}
            {mySubspaces === null && <option disabled>Loading…</option>}
          </Select>
        )}
        {!isComment && activeSubspace && flairOptions.length > 0 && (
          <Select
            size="sm"
            width="150px"
            borderRadius={RADIUS_SM}
            value={flairId || ''}
            onChange={(event) => setFlairId(event.target.value || null)}
            aria-label="Post flair"
            data-testid="composer-flair-select"
          >
            <option value="">No flair</option>
            {flairOptions.map((flair) => (
              <option key={flair.id} value={flair.id}>
                {flair.emoji ? `${flair.emoji} ` : ''}
                {flair.label}
              </option>
            ))}
          </Select>
        )}
        {!isComment && !user?.localOnly && (
          <>
            <Select
              size="sm"
              width="150px"
              borderRadius={RADIUS_SM}
              value={visibility}
              onChange={(event) => {
                const next = event.target.value as PostVisibility;
                // custom opens the picker; re-picking custom re-opens it.
                // Remember the circle we're LEAVING first: abandoning the
                // picker has to come back here, and `visibility` still holds
                // the pre-change value on this render.
                if (next === 'custom') {
                  audiencePreviousVisibilityRef.current = visibility;
                  setAudienceOpen(true);
                }
                setVisibility(next);
              }}
              aria-label="Who can see this post"
            >
              {(Object.keys(CIRCLE_META) as PostVisibility[]).map((key) => (
                <option key={key} value={key}>
                  {CIRCLE_META[key].emoji} {CIRCLE_META[key].label}
                </option>
              ))}
            </Select>
            {visibility === 'custom' && (
              <Button size="sm" variant="ghost" onClick={() => setAudienceOpen(true)} title="Edit the custom audience">
                🎭 Edit
              </Button>
            )}
          </>
        )}
        <Button
          marginLeft="auto"
          size="sm"
          color="white"
          fontFamily="heading"
          fontWeight={600}
          background={RAINBOW}
          backgroundSize="calc(100px + 200%)"
          sx={{ animation: 'var(--tt-rainbow-anim, moving-rainbow 5s linear infinite)' }}
          _hover={{ opacity: 0.9 }}
          borderRadius={RADIUS_MD}
						isDisabled={!valid || attachmentSnapshot.blocking}
          isLoading={posting}
          onClick={handlePost}
        >
          {isEdit ? 'Save ✨' : isComment ? 'Comment 💬' : 'Post ✨'}
        </Button>
      </Flex></ContextActionDock>
			</Box>
      {!isComment && (
        <CustomAudienceModal
          isOpen={audienceOpen}
          onClose={() => {
            setAudienceOpen(false);
            // Abandoning the picker with nothing EVER composed restores the
            // circle that was in effect before it opened (a cancel after
            // applying keeps the composed audience). It must NOT fall through
            // to a fixed 'public': editing a 🔒/👥/🕵️ post, opening 🎭 out of
            // curiosity and cancelling would leave the composer set to 🌐, so
            // the next Save silently published it.
            if (!audienceAppliedRef.current) {
              setVisibility((current) => (current === 'custom' ? audiencePreviousVisibilityRef.current : current));
            }
          }}
          initialAcl={customAcl || undefined}
          onApply={(acl) => {
            audienceAppliedRef.current = true;
            setCustomAcl(acl);
            setVisibility('custom');
          }}
        />
      )}
    </Flex>
  );
};
