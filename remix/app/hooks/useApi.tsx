import type { RunScope } from '~/api/utils/actions/runScope';
import { usedPartsHash, usedPartsRequests } from '~/utils/ownerEdit';
import type { ReviewedDocument } from '~/api/utils/things/contentReview';
import type { ShareChange } from '~/components/Sharing/shareItemsCore';
import { hasPostMediaStyling, POST_MEDIA_STYLE_REQUIREMENTS } from '~/schemas/attachmentPresentation';
import { postThingReferences } from '~/components/Feed/postThingReferences';
import { POST_FULL_WIDTH_REQUIREMENTS } from '~/components/Feed/postWidth';
import { POST_DESIGN_REQUIREMENTS } from '~/components/Feed/postDesign';
import { DEVICE_DIAGNOSTIC_REQUIREMENTS } from '~/devices/deviceDiagnostics';
import { DeviceDebugScopeError } from '~/utils/deviceDebugScope';
import { usesPdfBlocks, PDF_BUILDER_REQUIREMENTS } from '../components/Attachments/pdfControlContract';
import { requireAuthoredCollectionCapability, usesExpandedAuthoredCollections } from '~/utils/authoredCollectionCapabilities';
import { requireAccountCollectionCapability, requireSubspaceCollectionCapability } from '~/utils/relationalCollectionsCapabilities';

import { THING_BROWSER_PIN_REQUIREMENTS, type ThingBrowserPinChange, type ThingBrowserPins } from '~/utils/thingBrowserPins';

import { requireLibraryArchiveRead, requireLibraryArchiveCapability } from '~/utils/libraryArchiveCapabilities.client';
import { EXPANDED_WEBPAGE_AUTHORING_REQUIREMENTS, usesExpandedWebpageAuthoring } from '~/schemas/cssDeclarationNames';
import { actionActivationWriteMinimum } from '~/schemas/webpageActivation';
import { requireSharedContentCapability, sharedContentWrite } from '~/utils/sharedContentCapabilities';
import { CONTENT_EXECUTION_READ_REQUIREMENTS } from '~/backups/contentCreation';
import { BACKUP_WORKSPACE_PATH, BACKUP_WORKSPACE_REQUIREMENTS, type BackupWorkspaceCatalog, type BackupWorkspaceEntry, type BackupWorkspacePage, type BackupWorkspaceReview, type BackupWorkspaceCommand } from '~/backups/workspace';
import type { BackupJobView } from '~/backups/workflow';
import { BACKUP_DESTINATIONS_PATH, BACKUP_DESTINATIONS_REQUIREMENTS, type BackupDestinationsResult } from '~/backups/destinations';
import { MARKER_OVERLAP_REQUIREMENTS, usesMarkerOverlap, AUTHORED_CONTROL_REQUIREMENTS, COMPONENT_ARGUMENT_BINDING_REQUIREMENTS, MAP_POINTS_SOURCE_REQUIREMENTS, PAGE_COLLECTION_REQUIREMENTS, FOLDER_SEARCH_REQUIREMENTS, usesFolderSearch, LIST_WINDOW_REQUIREMENTS, usesListWindows, BUILDER_PARITY_REQUIREMENTS, usesBuilderParity, EFFECT_POINTER_REQUIREMENTS, usesEffectPointerTriggers, EXPANDED_TEMPLATE_BLOCK_REQUIREMENTS, usesExpandedTemplateBlocks, PASSIVE_SOURCE_REQUIREMENTS, SOURCE_INPUT_REFERENCE_REQUIREMENTS, usesAuthoredControls, usesComponentArgumentBindings, usesMapPointsSource, usesPageCollections, usesPassiveSource, usesSourceInputReferences } from '~/schemas/authoredControls';
import { DOMAINS_FEATURE, DOMAINS_PATH, DOMAINS_VERSION, type DomainChange } from '~/api/utils/domains/dnsRecords';
import { SIGN_IN_ALIASES_BASE_VERSION, SIGN_IN_ALIASES_FEATURE, SIGN_IN_ALIASES_PATH, SIGN_IN_ALIASES_VERSION } from '~/api/utils/auth/signInAliasNames';
import { CONNECTOR_PROTECTIONS_FEATURE, CONNECTOR_PROTECTIONS_PATH, CONNECTOR_PROTECTIONS_VERSION, type ConnectorConfirmationPatch } from '~/api/utils/chatgpt/connectorProtections';
import { isBuilderThing } from '~/schemas/builderThing';
import { hasRenderComponent, THING_PRESENTATION_REQUIREMENTS } from '../components/Thingtime/renderComponentDeclaration';
import { requireMediaSizeWriteCapability } from '~/webPlatform/mediaSizeRequirements';
import { hasLiveSourceBinding } from '~/schemas/liveSources';
import { FILE_SYNC_REQUIREMENTS } from '~/fileSync/configuration';
import { THING_STORAGE_CLOUD_WRITE_REQUIREMENTS } from '~/utils/thingStoragePolicy';
import { parseCloudFile, parseCloudFileCommit, type CloudFileCommit } from '~/fileSync/cloudFile';
import type { TimelineScope } from '~/timeline/contract';
import { useCharacterScope, CHARACTER_HEADER } from '~/components/Characters/CharacterScope';
import type { VersionRequest } from '../timeline/publishedVersion';
import type { BranchCheckoutRequest } from '../timeline/branchCheckout';
import { timelineRequestScope, type TimelineStorage } from '../timeline/storageScope';
import { draftRequest } from '~/drafts/draftClient';
import type { BranchMergeRequest } from '../timeline/branchMerge';
import { parseTimelineBranchLookup, parseTimelineBranchLookupResult, type TimelineBranchCommand } from '../timeline/branches';
import type { TimelineNote, TimelineNoteCommand } from '../timeline/notes';
import { parseTimelineVersionName, type TimelineVersionName, type TimelineVersionNameCommand } from '../timeline/versionNames';
import { browserActionMinimumVersion } from '~/schemas/actionRequestPagination';
import { BROWSER_RETURN_VERSION } from '~/connections/browserReturn';
import { namedOperationMinimumVersion } from '~/connections/namedAccess';
import { parseTimelineEntry, type TimelineEvent, type TimelineReceipt, type TimelineSnapshot } from '~/timeline/contract';
import { retainActionOutcomeRecovery, type ActionOutcomeRecovery } from '~/timeline/actionRecovery';
import { enqueueActionOutcomeRecovery } from '~/timeline/localBackend.client';
import type { TimelinePageRequest } from '~/timeline/sync';
import { announceTimelineScopeChange } from '~/timeline/clientEvents';
import { ensureFoundPostBrowserIdentity } from './foundPostIdentity.client';
import { useCallback, useRef } from 'react';
import { useCurrentUser } from './useCurrentUser';
import { useDataPlane } from './useDataPlane';
import { EXPECTED_DATA_PLANE_HEADER } from '../utils/dataPlane';
import { rootIdentity } from '../utils/rootIdentity';
import { createBrowserActionHost, finishBrowserAction } from '~/components/Actions/browserActionHost';
import { withPostRequestDeadline } from './postRequest';
import { isDefaultAlgorithm } from '~/components/Feed/defaultAlgorithms';
import { THEME_CAPABILITY_REQUIREMENTS } from '~/theme/capabilities';
import { VIEW_STATS_REQUIREMENTS } from '~/utils/viewReporting';
import { PREVIEW_RETENTION_REQUIREMENTS } from '~/api/utils/ciControl/previewRetentionCore';
import { requireActiveThingtimeCapability, requireThingtimeCapability, type CapabilityTransport } from '~/api/utils/capabilities/requireCapability.client';
import { DONT_SHOW_AGAIN_LINK_REQUIREMENTS } from '~/utils/notificationDestination';
import { FEATURE_LIMIT_FIELDS } from '~/api/utils/subscriptions/featureLimits';
import { TIER_ALLOWANCE_FIELDS } from '~/api/utils/subscriptions/tierCatalog';
import { requireSubspaceImagePresentation } from '~/utils/subspaceMediaCapabilities';
import { patScopesIncludeCapability } from '~/api/utils/auth/patScopes';
import { AI_COMPLETION_REQUIREMENTS, type AiCompletionInput } from '~/api/utils/ai/completionCore';
import { AI_MODEL_CHECK_REQUIREMENTS, type AiModelCheckOutcome, type AiModelCheckTarget } from '~/api/utils/ai/modelCheckCore';

import type { UserBadgeCandidatesResponse, UserBadgesResponse } from '~/components/Badges/userBadgesCore';
import { buildActionRunBody } from '~/components/Actions/actionRunRequest';
import { flushAttachmentDraftCleanups } from '~/components/Attachments/attachmentDraftCleanup';
import type { AttachmentUploadPurpose } from '~/components/Attachments/attachmentTypes';
import { ATTACHMENT_ARCHIVE_REQUIREMENTS, attachmentArchiveUrl } from '~/components/Attachments/attachmentUiCore';
import { postLopuReply, type LopuReplyBody } from '~/components/Lopu/lopuChatStream';
import { recordApiCall } from './apiRequestLog';
import { useAsyncFetcher } from './useAsyncFetcher';
import { applyGroupMemberBatches, applyNestedGroupBatches } from './groupMemberBatches';
import { clearSignedInCaches } from './signedInCaches';
import { createApiFailure, readApiResponsePayload, ThingtimeApiError } from './apiFailure';
import { buildThingCommentRequestPayload, buildThingCreateRequestPayload } from './thingsRequestPayload';
import { withExportDeadline } from '~/utils/thingTransfer/exportDeadline';
import { HOST_REQUEST_MS } from '~/utils/workGuard';
import { getElectronBridge, requestApiOrigin, selectedDesktopApiOrigin } from '~/utils/electronBridge';

const refreshRootData = () => {
  window.dispatchEvent(new Event('thingtime:root-data-refresh'));
};

// GET helper mirroring useAsyncFetcher semantics: parses JSON and throws the
// parsed payload on !ok so callers catch { ok: false, error } shapes.
// Every call is recorded in the DevKit request log (method/path/status/ms).
export type ThingRequestOptions = { signal?: AbortSignal; expectedDataPlane?: string | null; expectedActor?: string; expectedApiOrigin?: string; characterId?: string; storageMode?: 'cloud';
  /** The hash of a comment's text that a person saves in the comment editor. Only that save passes it. */
  ownerEdit?: string };
const getJsonRequest = async (url: string, options?: ThingRequestOptions) => {
  if (url.startsWith('/api/v1/things')) ensureFoundPostBrowserIdentity();
  const started = performance.now();
  let response: Response;
  try {
    const expectedApiOrigin = options?.expectedApiOrigin && await requestApiOrigin(options.expectedApiOrigin);
    response = await fetch(url, { credentials: 'include', signal: options?.signal,
      ...(expectedApiOrigin ? { redirect: 'error' as const, cache: 'no-store' as const } : {}),
      headers: { ...(expectedApiOrigin ? { 'X-Thingtime-Expected-Api-Origin': expectedApiOrigin } : {}), ...(options?.expectedDataPlane ? { [EXPECTED_DATA_PLANE_HEADER]: options.expectedDataPlane } : {}), ...(options?.expectedActor ? { 'X-Thingtime-Expected-Actor': options.expectedActor } : {}), ...(options?.characterId ? { [CHARACTER_HEADER]: options.characterId } : {}) } });
    if (expectedApiOrigin && (response.redirected || (expectedApiOrigin !== window.location.origin && response.headers.get('x-thingtime-api-fallback') !== expectedApiOrigin))) {
      await response.body?.cancel().catch(() => {});
      throw Error('The selected API server changed.');
    }
  } catch (error) {
    const aborted = error instanceof Error && error.name === 'AbortError';
    recordApiCall({
      at: Date.now(),
      method: 'GET',
      url,
      status: 0,
      ok: false,
      aborted,
      durationMs: Math.round(performance.now() - started)
    });
    if (aborted) throw error;
    throw createApiFailure({ cause: error, action: 'load Thingtime data', method: 'GET' });
  }
  recordApiCall({
    at: Date.now(),
    method: 'GET',
    url,
    status: response.status,
    ok: response.ok,
    durationMs: Math.round(performance.now() - started)
  });
  const data = await readApiResponsePayload(response, { action: 'load Thingtime data', method: 'GET' });
  if (!response.ok) {
    if (response.status === 409 && data?.code === 'DATA_PLANE_CHANGED') { rootIdentity.changed(); refreshRootData(); }
    throw createApiFailure({
      payload: data,
      status: response.status,
      retryAfter: response.headers.get('Retry-After'),
      action: 'load Thingtime data',
      method: 'GET'
    });
  }
  return data;
};

// Build "?a=1&b=2" from an args object, skipping null/undefined/'' and
// joining array values with commas (the feed API's csv convention).
/** One saved version as the server exports it (`export=1`): the raw event and
 * receipt, its resolved restorable content, notes and 📌 name. Parsed leniently
 * so a later server may add fields; the entry itself is parsed exactly. */
export type TimelineVersionExport = {
  formatVersion: 1; exportedAt: string; event: TimelineEvent; receipt: TimelineReceipt;
  content: TimelineSnapshot; notes: TimelineNote[]; name: TimelineVersionName | null;
};
const parseTimelineVersionExport = (input: unknown, ownerId: string, eventId: string): TimelineVersionExport => {
  const data = (input as any)?.export;
  if ((input as any)?.ok !== true || !data || typeof data !== 'object' || Array.isArray(data) || data.formatVersion !== 1) throw new Error('Invalid Timeline export');
  const entry = parseTimelineEntry({ event: data.event, receipt: data.receipt });
  if (entry.event.id !== eventId || entry.event.ownerId !== ownerId) throw new Error('Server exported a different version');
  const name = data.name === undefined || data.name === null ? null : parseTimelineVersionName(data.name);
  if (name && (name.eventId !== eventId || name.ownerId !== ownerId)) throw new Error('Server exported a different version');
  return { ...data, event: entry.event, receipt: entry.receipt, notes: Array.isArray(data.notes) ? data.notes : [], name };
};

const toQuery = (args?: Record<string, unknown>) => {
  const params = new URLSearchParams();
  Object.entries(args || {}).forEach(([key, value]) => {
    if (value === null || value === undefined || value === '') return;
    const str = Array.isArray(value) ? value.join(',') : String(value);
    if (str) params.set(key, str);
  });
  const qs = params.toString();
  return qs ? `?${qs}` : '';
};

/** The badges beside people's names. Outside the hook because one store asks for every name on the page (components/Badges/userBadgesStore.ts). */
export const listUserBadges = async (args: { userIds: string[]; includeHidden?: boolean }, options?: ThingRequestOptions): Promise<UserBadgesResponse> => {
  await requireThingtimeCapability('api.user-badges', '1.0.0');
  return getJsonRequest(`/api/v1/users/badges${toQuery({ userIds: args.userIds, includeHidden: args.includeHidden ? 1 : undefined })}`, options);
};

export function useApi() {
  const character = useCharacterScope();
  const getJson = useCallback((url: string, options?: ThingRequestOptions) =>
    getJsonRequest(url, { ...options, ...(character ? { characterId: character.id } : {}) }), [character]);
  const dataPlane = useDataPlane();
  const planeRef = useRef(dataPlane); planeRef.current = dataPlane;
  const asyncFetcher = useAsyncFetcher();
  const actionUser = useCurrentUser();
  const actionActor = useRef(actionUser?.id);
  actionActor.current = actionUser?.id;

  const groupMemberBatches = useCallback(async (
    args: { id: string; addMemberIds?: string[]; removeMemberIds?: string[]; addMemberGroupIds?: string[]; removeMemberGroupIds?: string[] },
    scope?: { actor: string; plane: string | null; origin: string; guard: () => void }
  ) => {
    const actor = scope?.actor ?? actionActor.current, plane = scope?.plane ?? planeRef.current;
    const origin = scope?.origin ?? window.location.origin;
    const generation = rootIdentity.read().generation;
    const guard = scope?.guard ?? (() => {
      const identity = rootIdentity.read();
      if (identity.pending || identity.generation !== generation || actionActor.current !== actor || planeRef.current !== plane || window.location.origin !== origin)
        throw new DOMException('Account or API origin changed', 'AbortError');
    });
    if (!actor) throw new DOMException('Sign in before editing a group', 'AbortError');
    guard();
    const { addMemberGroupIds, removeMemberGroupIds, ...people } = args;
    const nested = !!(addMemberGroupIds?.length || removeMemberGroupIds?.length);
    await requireThingtimeCapability('api.groups', nested ? '1.4.0' : '1.2.0', origin);
    guard();
    const options = { action: '/api/v1/groups', method: 'PATCH', expectedActor: actor, expectedDataPlane: plane, expectedApiOrigin: origin };
    const deps = {
      guard,
      submit: (body: any) => asyncFetcher.submit(body, options),
      read: async () => {
        const groups = await getJson('/api/v1/groups', { expectedActor: actor, expectedDataPlane: plane, expectedApiOrigin: origin });
        return groups?.groups?.find((entry: any) => entry.id === args.id);
      }
    };
    if (nested) {
      const result = await applyNestedGroupBatches({ id: args.id, addMemberGroupIds, removeMemberGroupIds }, deps);
      if (!people.addMemberIds?.length && !people.removeMemberIds?.length) return result;
    }
    return applyGroupMemberBatches(people, deps);
  }, [asyncFetcher, getJson]);

  const v1 = {
    backups: {
      destinations: useCallback(async (scope: TimelineScope, options?: { signal?: AbortSignal }): Promise<BackupDestinationsResult> => {
        if (scope.dataPlane !== 'home') throw Error('Backups require home storage.');
        for (const [feature, minimum] of Object.entries(BACKUP_DESTINATIONS_REQUIREMENTS))
          await requireThingtimeCapability(feature, minimum, scope.apiOrigin);
        options?.signal?.throwIfAborted();
        return getJson(BACKUP_DESTINATIONS_PATH, { ...options, expectedActor: scope.ownerId,
          expectedDataPlane: 'home', expectedApiOrigin: scope.apiOrigin });
      }, [getJson])
    },
    files: {
      read: useCallback(async (scope: TimelineScope, id: string, options?: { signal?: AbortSignal }) => {
        if (scope.dataPlane !== 'home') throw Error('Files require home storage.');
        await requireSharedContentCapability('api.files', { expectedApiOrigin: scope.apiOrigin });
        await requireThingtimeCapability('api.actions-run', '1.7.0', scope.apiOrigin);
        await requireThingtimeCapability('api.mongodb-endpoint', '1.1.0', scope.apiOrigin);
        const result = await getJson(`/api/v1/files${toQuery({ id })}`, { ...options, expectedActor: scope.ownerId, expectedDataPlane: 'home', expectedApiOrigin: scope.apiOrigin });
        const file = parseCloudFile(result?.file);
        if (file.id !== id) throw Error('File identity changed.');
        return file;
      }, []),
      commit: useCallback(async (scope: TimelineScope, input: CloudFileCommit, options?: { signal?: AbortSignal }) => {
        if (scope.dataPlane !== 'home') throw Error('Files require home storage.');
        const command = parseCloudFileCommit(input);
        await requireSharedContentCapability('api.files', { expectedApiOrigin: scope.apiOrigin });
        await requireThingtimeCapability('api.actions-run', '1.7.0', scope.apiOrigin);
        return asyncFetcher.submit(command, { action: '/api/v1/files', ...options, expectedActor: scope.ownerId, expectedDataPlane: 'home', expectedApiOrigin: scope.apiOrigin });
      }, [asyncFetcher])
    },
    drafts: useCallback((input?: Record<string, unknown>, query?: Record<string, string>) => draftRequest(actionActor.current || '', input, query), []),
    webpages: {
      resolveComponents: useCallback(async (scope: { ownerId: string; dataPlane: string }, blocks: unknown[], options?: { signal?: AbortSignal }) => {
        await requireThingtimeCapability('api.webpages-resolve', usesEffectPointerTriggers(blocks)
          ? EFFECT_POINTER_REQUIREMENTS['api.webpages-resolve'] : usesComponentArgumentBindings(blocks)
          ? COMPONENT_ARGUMENT_BINDING_REQUIREMENTS['api.webpages-resolve'] : usesExpandedWebpageAuthoring(blocks)
            ? EXPANDED_WEBPAGE_AUTHORING_REQUIREMENTS['api.webpages-resolve'] : CONTENT_EXECUTION_READ_REQUIREMENTS['api.webpages-resolve']);
        return asyncFetcher.submit({ blocks }, { action: `/api/v1/webpages/resolve${toQuery({ ownerId: scope.ownerId, dataPlane: scope.dataPlane })}`, expectedActor: scope.ownerId, expectedDataPlane: scope.dataPlane, signal: options?.signal });
      }, [asyncFetcher])
    },
    timeline: {
      recoverOutcome: useCallback(async (scope: { ownerId: string; dataPlane: string }, recovery: ActionOutcomeRecovery, options?: { signal?: AbortSignal }) => {
        await requireThingtimeCapability('api.timeline', '1.16.0');
        return asyncFetcher.submit({ command: 'recover-action-outcome', recovery }, { action: `/api/v1/timeline${toQuery(timelineRequestScope(scope))}`, expectedActor: scope.ownerId, signal: options?.signal });
      }, [asyncFetcher]),
      componentBindings: useCallback(async (scope: { ownerId: string; dataPlane: string }, eventId: string, options?: { signal?: AbortSignal }) => {
        await requireThingtimeCapability('api.timeline', '1.10.0');
        return getJson(`/api/v1/timeline${toQuery({ ...timelineRequestScope(scope), eventId, components: 1 })}`, options);
      }, []),
      branchHead: useCallback(async (scope: { ownerId: string; dataPlane: string }, branchId: string, thingId: string, options?: { signal?: AbortSignal }) => {
        const lookup = parseTimelineBranchLookup({ branchId, thingId });
        await requireThingtimeCapability('api.timeline', '1.9.0');
        const result = await getJson(`/api/v1/timeline${toQuery({ ...timelineRequestScope(scope), ...lookup })}`, options);
        return parseTimelineBranchLookupResult(result, scope.ownerId, lookup);
      }, []),
      checkoutBranch: useCallback(async (scope: { ownerId: string; dataPlane: string }, request: BranchCheckoutRequest, options?: { signal?: AbortSignal }) => {
        await requireSharedContentCapability('api.timeline');
        return asyncFetcher.submit(request, { action: `/api/v1/timeline${toQuery(timelineRequestScope(scope))}`, expectedActor: scope.ownerId, signal: options?.signal });
      }, [asyncFetcher]),
      branchMerge: useCallback(async (scope: { ownerId: string; dataPlane: string }, request: BranchMergeRequest, options?: { signal?: AbortSignal }) => {
        await requireSharedContentCapability('api.timeline');
        return asyncFetcher.submit(request, { action: `/api/v1/timeline${toQuery(timelineRequestScope(scope))}`, expectedActor: scope.ownerId, signal: options?.signal });
      }, [asyncFetcher]),
      entry: useCallback(async (scope: { ownerId: string; dataPlane: string }, eventId: string, options?: { signal?: AbortSignal }) => {
        await requireThingtimeCapability('api.timeline', scope.dataPlane === 'home' ? '1.6.0' : '1.2.0');
        return getJson(`/api/v1/timeline${toQuery({ ...timelineRequestScope(scope), eventId })}`, options);
      }, []),
      branches: useCallback(async (scope: { ownerId: string; dataPlane: string }, thingId: string, before?: number, options?: { signal?: AbortSignal }) => {
        await requireThingtimeCapability('api.timeline', scope.dataPlane === 'home' ? '1.6.0' : '1.2.0');
        return getJson(`/api/v1/timeline${toQuery({ ...timelineRequestScope(scope), thingId, branches: 1, before })}`, options);
      }, []),
      branch: useCallback(async (scope: { ownerId: string; dataPlane: string }, command: TimelineBranchCommand, options?: { signal?: AbortSignal }) => {
        await requireThingtimeCapability('api.timeline', scope.dataPlane === 'home' ? '1.6.0' : '1.2.0');
        return asyncFetcher.submit(command, { action: `/api/v1/timeline${toQuery(timelineRequestScope(scope))}`, expectedActor: scope.ownerId, signal: options?.signal });
      }, [asyncFetcher]),
      note: useCallback(async (scope: { ownerId: string; dataPlane: string }, command: TimelineNoteCommand, options?: { signal?: AbortSignal }) => {
        await requireThingtimeCapability('api.timeline', '1.17.0');
        return asyncFetcher.submit(command, { action: `/api/v1/timeline${toQuery(timelineRequestScope(scope))}`, expectedActor: scope.ownerId, signal: options?.signal });
      }, [asyncFetcher]),
      // Online only: there is no offline name queue, so the editor stays disabled without a verified connection.
      nameVersion: useCallback(async (scope: { ownerId: string; dataPlane: string }, command: TimelineVersionNameCommand, options?: { signal?: AbortSignal }) => {
        await requireThingtimeCapability('api.timeline', '1.18.0');
        return asyncFetcher.submit(command, { action: `/api/v1/timeline${toQuery(timelineRequestScope(scope))}`, expectedActor: scope.ownerId, signal: options?.signal });
      }, [asyncFetcher]),
      // Strict gate: a 1.17 server answers `export=1&eventId=` with a plain entry read (HTTP 200), so the manifest is the only reliable signal.
      exportVersion: useCallback(async (scope: { ownerId: string; dataPlane: string }, eventId: string, options?: { signal?: AbortSignal }) => {
        await requireSharedContentCapability('api.timeline');
        const result = await getJson(`/api/v1/timeline${toQuery({ ...timelineRequestScope(scope), eventId, export: 1 })}`, options);
        return parseTimelineVersionExport(result, scope.ownerId, eventId);
      }, []),
      discover: useCallback(async (ownerId: string, options?: { signal?: AbortSignal; storage?: TimelineStorage }) => {
        const expectedDataPlane = planeRef.current;
        if (expectedDataPlane) await requireThingtimeCapability('api.mongodb-endpoint', '1.1.0');
        await requireThingtimeCapability('api.timeline', options?.storage === 'home' ? '1.6.0' : '1.0.0');
        return getJson(`/api/v1/timeline${toQuery({ ownerId, ...(options?.storage === 'home' ? { storage: 'home' } : {}) })}`, { ...options, expectedDataPlane });
      }, []),
      page: useCallback(async (scope: { ownerId: string; dataPlane: string }, request: TimelinePageRequest, options?: { signal?: AbortSignal }) => {
        await requireThingtimeCapability('api.timeline', request.related ? '1.13.0' : scope.dataPlane === 'home' ? '1.6.0' : '1.0.0');
        return getJson(`/api/v1/timeline${toQuery({ ...timelineRequestScope(scope), ...request, ...(request.related ? { related: 1 } : {}), ...(request.thingId === null ? { history: 1 } : {}) })}`, options);
      }, []),
      push: useCallback(async (scope: { ownerId: string; dataPlane: string }, event: TimelineEvent, options?: { signal?: AbortSignal }) => {
        await requireThingtimeCapability('api.timeline', scope.dataPlane === 'home' ? '1.6.0' : '1.0.0');
        return asyncFetcher.submit(event, { action: `/api/v1/timeline${toQuery(timelineRequestScope(scope))}`, expectedActor: scope.ownerId, signal: options?.signal });
      }, [asyncFetcher]),
      version: useCallback(async (scope: { ownerId: string; dataPlane: string }, request: VersionRequest) => {
        // Full content operations require the corrected broad-snapshot reader.
        await requireSharedContentCapability('api.timeline');
        return asyncFetcher.submit(request, { action: `/api/v1/timeline${toQuery(timelineRequestScope(scope))}`, expectedActor: scope.ownerId });
      }, [asyncFetcher])
    },
    tiers: useCallback(async (options?: { signal?: AbortSignal }) => {
      await requireThingtimeCapability('api.tiers', '1.1.0');
      return getJson('/api/v1/tiers', options);
    }, []),
    login: useCallback(
      async (args) => {
        const { username, password, challenge, code } = args;

        // two-step email 2FA: the second call swaps the emailed code for the
        // session the password step withheld
        const body = challenge ? { challenge, code } : { username, password };
        const ret = asyncFetcher.submit(body, { action: '/api/v1/login' });
        ret.then(refreshRootData).catch(() => {});
        return ret;
      },
      [asyncFetcher]
    ),
    auth: {
      register: useCallback(
        async (args) => {
          const { username, password, email, displayName } = args;
          const ret = asyncFetcher.submit({ username, password, email, displayName }, { action: '/api/v1/auth/register' });
          ret.then(refreshRootData).catch(() => {});
          return ret;
        },
        [asyncFetcher]
      ),
      resendVerification: useCallback(
        async (args) => {
          const { email } = args;
          const ret = asyncFetcher.submit({ email }, { action: '/api/v1/auth/resend-verification' });
          ret.then(refreshRootData).catch(() => {});
          return ret;
        },
        [asyncFetcher]
      ),
      passwordReset: {
        // neutral response by design — never confirms the account exists
        request: useCallback(async (args) => asyncFetcher.submit({ email: args?.email }, { action: '/api/v1/auth/password-reset' }), [asyncFetcher]),
        confirm: useCallback(
          async (args) => asyncFetcher.submit({ token: args?.token, password: args?.password }, { action: '/api/v1/auth/password-reset/confirm' }),
          [asyncFetcher]
        )
      },
      twoFactor: {
        get: useCallback(async () => getJson('/api/v1/auth/two-factor'), []),
        set: useCallback(async (args) => asyncFetcher.submit({ enabled: !!args?.enabled }, { action: '/api/v1/auth/two-factor' }), [asyncFetcher])
      },
      logout: useCallback(
        async (args?: { all?: boolean }) => {
					await flushAttachmentDraftCleanups();
          clearSignedInCaches();
          const ret = asyncFetcher.submit(args?.all ? { all: true } : {}, { action: '/api/v1/auth/logout' });
          // again for a read that was still in flight
          ret.then(clearSignedInCaches).catch(() => {});
          ret.then(refreshRootData).catch(() => {});
          return ret;
        },
        [asyncFetcher]
      ),
      accounts: {
        // Listing changes no state, so no refreshRootData (pruning only rewrites
        // the roster cookie, never the active user).
        list: useCallback(async () => getJson('/api/v1/auth/accounts'), []),
        switch: useCallback(
          async (args) => {
						await flushAttachmentDraftCleanups();
            const ret = asyncFetcher.submit({ userId: args?.userId }, { action: '/api/v1/auth/accounts/switch' });
            ret.then(refreshRootData).catch(() => {});
            return ret;
          },
          [asyncFetcher]
        ),
        remove: useCallback(
          async (args) => {
            const ret = asyncFetcher.submit({ userId: args?.userId }, { action: '/api/v1/auth/accounts/remove' });
            ret.then(refreshRootData).catch(() => {});
            return ret;
          },
          [asyncFetcher]
        ),
        owned: useCallback(async () => getJson('/api/v1/auth/accounts/owned'), []),
        assume: useCallback(
          async (args: { accountId: string }) => {
						await flushAttachmentDraftCleanups();
            const ret = asyncFetcher.submit({ accountId: args?.accountId }, { action: '/api/v1/auth/accounts/assume' });
            ret.then(refreshRootData).catch(() => {});
            return ret;
          },
          [asyncFetcher]
        )
      },
      // Accounts this browser is signed into on OTHER Thingtime deployments
      // (cross-deployment auto-login suggestions). Read-only.
      accountHints: useCallback(async () => getJson('/api/v1/auth/account-hints'), []),
      // Cross-origin session handoff (Login with Thingtime anywhere): mint a
      // code for a target origin / redeem one minted for THIS origin.
      ssoHandoff: useCallback(
        async (args: { origin: string }) => asyncFetcher.submit({ origin: args?.origin }, { action: '/api/v1/auth/sso-handoff' }),
        [asyncFetcher]
      ),
      ssoSession: useCallback(
        async (args: { code: string }) => {
          const ret = asyncFetcher.submit({ code: args?.code }, { action: '/api/v1/auth/sso-session' });
          ret.then(refreshRootData).catch(() => {});
          return ret;
        },
        [asyncFetcher]
      ),
      passkeys: {
        list: useCallback(async () => getJson('/api/v1/auth/passkeys'), []),
        registerOptions: useCallback(
          async (args: { password: string; verificationRequestId?:string; signal?: AbortSignal }) => asyncFetcher.submit({ password: args?.password, ...(args.verificationRequestId ? {verificationRequestId:args.verificationRequestId} : {}) }, { action: '/api/v1/auth/passkeys/register-options', signal: args.signal }),
          [asyncFetcher]
        ),
        register: useCallback(
          async (args: { response: unknown; nickname?: string; description?: string; signal?: AbortSignal }) =>
            asyncFetcher.submit(
              { response: args?.response, nickname: args?.nickname, description: args?.description },
              { action: '/api/v1/auth/passkeys/register', signal: args.signal }
            ),
          [asyncFetcher]
        ),
        loginOptions: useCallback(async (args?: { signal?: AbortSignal }) => asyncFetcher.submit({}, { action: '/api/v1/auth/passkeys/login-options', signal: args?.signal }), [asyncFetcher]),
        // Finishing a passkey login changes the active user — refresh root data
        // exactly like password login does.
        login: useCallback(
          async (args: { response: unknown; clientId?: string; signal?: AbortSignal }) => {
            const ret = asyncFetcher.submit(
              { response: args?.response, ...(args?.clientId ? { clientId: args.clientId } : {}) },
              { action: '/api/v1/auth/passkeys/login', signal: args.signal }
            );
            ret.then(refreshRootData).catch(() => {});
            return ret;
          },
          [asyncFetcher]
        ),
        update: useCallback(
          async (args: { id: string; nickname?: string; description?: string }) =>
            asyncFetcher.submit(
              { id: args?.id, ...(args?.nickname !== undefined ? { nickname: args.nickname } : {}), ...(args?.description !== undefined ? { description: args.description } : {}) },
              { action: '/api/v1/auth/passkeys/update' }
            ),
          [asyncFetcher]
        ),
        revoke: useCallback(
          async (args: { id: string; password: string }) =>
            asyncFetcher.submit({ id: args?.id, password: args?.password }, { action: '/api/v1/auth/passkeys/revoke' }),
          [asyncFetcher]
        ),
        delete: useCallback(
          async (args: { id: string; password: string }) =>
            asyncFetcher.submit({ id: args?.id, password: args?.password }, { action: '/api/v1/auth/passkeys/delete' }),
          [asyncFetcher]
        )
      },
      // Private extra sign-in names (`<username>-<alias>`) for the session
      // account, plus the label its passkeys use in password managers.
      signInAliases: {
        list: useCallback(async (options?: { signal?: AbortSignal }) => {
          await requireThingtimeCapability(SIGN_IN_ALIASES_FEATURE, SIGN_IN_ALIASES_BASE_VERSION);
          options?.signal?.throwIfAborted();
          return getJson(SIGN_IN_ALIASES_PATH, options);
        }, [getJson]),
        change: useCallback(
          async (
            body:
              | { operation: 'create'; alias: string }
              | { operation: 'rename'; id: string; alias: string }
              | { operation: 'delete'; id: string }
              | { operation: 'passkey-name'; id: string | null },
            options?: { signal?: AbortSignal }
          ) => {
            // Only rename needs the 1.1 contract; the rest work against 1.0.
            await requireThingtimeCapability(SIGN_IN_ALIASES_FEATURE, body.operation === 'rename' ? SIGN_IN_ALIASES_VERSION : SIGN_IN_ALIASES_BASE_VERSION);
            options?.signal?.throwIfAborted();
            return asyncFetcher.submit(body, { action: SIGN_IN_ALIASES_PATH, encType: 'application/json', signal: options?.signal, errorContext: 'change sign-in aliases' });
          },
          [asyncFetcher]
        )
      }
    },
    // The session account's own domain and its DNS records.
    domains: {
      get: useCallback(async (options?: { signal?: AbortSignal }) => {
        await requireThingtimeCapability(DOMAINS_FEATURE, DOMAINS_VERSION);
        options?.signal?.throwIfAborted();
        return getJson(DOMAINS_PATH, options);
      }, [getJson]),
      change: useCallback(async (body: DomainChange, options?: { signal?: AbortSignal }) => {
        await requireThingtimeCapability(DOMAINS_FEATURE, DOMAINS_VERSION);
        options?.signal?.throwIfAborted();
        return asyncFetcher.submit(body, { action: DOMAINS_PATH, encType: 'application/json', signal: options?.signal, errorContext: 'change your DNS records' });
      }, [asyncFetcher])
    },
    settings: {
      connectorProtections: useCallback(async (expectedActor: string, signal?: AbortSignal) => {
        await requireThingtimeCapability(CONNECTOR_PROTECTIONS_FEATURE, CONNECTOR_PROTECTIONS_VERSION);
        signal?.throwIfAborted();
        return getJson(CONNECTOR_PROTECTIONS_PATH, { expectedActor, signal, expectedApiOrigin: window.location.origin });
      }, [getJson]),
      setConnectorProtections: useCallback(async (expectedActor: string, confirmations: ConnectorConfirmationPatch, signal?: AbortSignal) => {
        await requireThingtimeCapability(CONNECTOR_PROTECTIONS_FEATURE, CONNECTOR_PROTECTIONS_VERSION);
        signal?.throwIfAborted();
        return asyncFetcher.submit({ confirmations }, {
          action: CONNECTOR_PROTECTIONS_PATH, expectedActor, signal, expectedApiOrigin: window.location.origin,
          characterId: character?.id, errorContext: 'save Thingtime connector confirmations'
        });
      }, [asyncFetcher, character?.id]),
      lopuPrompt: useCallback(async (options?: { signal?: AbortSignal }) => getJson('/api/v1/settings/lopu-prompt', options), []),
      setLopuPrompt: useCallback(async (args: Record<string, unknown>) => {
        await requireThingtimeCapability('api.settings-lopu-prompt', '1.0.0');
        return asyncFetcher.submit(args, { action: '/api/v1/settings/lopu-prompt', errorContext: 'save Lopu instructions' });
      }, [asyncFetcher]),
      // Public so the GitHub conflict resolver can read the same ordered model
      // waterfall as the admin UI without inheriting an admin browser session.
			prConflictResolverModelWaterfall: useCallback(async () => {
        await requireThingtimeCapability('api.settings-pr-conflict-auto-resolver-model-waterfall', '1.2.0');
        return getJson('/api/v1/settings/pr-conflict-auto-resolver-model-waterfall');
      }, []),
			// Lopu's stored chat defaults ({ model, effort, speed }); public GET, admin POST (admin.setLopuChatDefaults)
			lopuChatDefaults: useCallback(async () => getJson('/api/v1/settings/lopu-chat-defaults'), []),
			// Thingtime.LopuAccess ({ requireVerification, allowByoUnverified, starterCredits,
			// lowBalanceWarningCredits }); public GET, admin POST (admin.setLopuAccess)
			lopuAccess: useCallback(async (options?: { signal?: AbortSignal }) => getJson('/api/v1/settings/lopu-access', options), [])
    },
    // the `ai-model` catalog Lopu thinks with (public; { models, defaults, providers }
    // + for a signed-in viewer their Secure Vault providers as metadata only:
    // vaultProviders: [{ id, name, kind, model, endpointHost, available, reason? }], vault: { configured })
    ai: {
      models: useCallback(async () => {
        const owner = actionActor.current;
        const result = await getJson('/api/v1/ai/models');
        // The signed desktop's loopback route contributes the redacted plan
        // catalogue. A website or another desktop cannot expose these records.
        if (typeof window !== 'undefined' && window.location.hostname === '127.0.0.1' && owner && !character && planeRef.current === 'home') {
          try {
            await requireThingtimeCapability('api.ai-chatgpt-plan', '1.2.0');
            const plan = await fetch('/api/v1/ai/chatgpt-plan', { credentials: 'same-origin', cache: 'no-store', headers: {
              'X-Thingtime-Expected-Actor': owner, 'X-Thingtime-Expected-User': owner, [EXPECTED_DATA_PLANE_HEADER]: 'home'
            } });
            if (plan.ok) {
              const status = await plan.json();
              if (status.storageMode === 'device' && status.deviceChatAvailable === true && actionActor.current === owner && planeRef.current === 'home' && Array.isArray(status.accounts)) {
                return { ...result, vaultProviders: [...(result.vaultProviders ?? []), ...status.accounts.filter((account: any) => typeof account?.id === 'string').map((account: any) => ({
                  id: account.id, name: `ChatGPT plan · this device · ${account.id.slice(-8)} · ${account.label}`, kind: 'openai', model: account.model, endpointHost: 'api.openai.com',
                  available: account.connected === true && !!account.model, planChatEligible: account.connected === true && !!account.model,
                  realtimeModels: []
                }))] };
              }
            }
          } catch { /* Keep the ordinary model catalogue usable during device loss. */ }
        }
        if (result?.vaultProviders?.some((provider: { planChatEligible?: boolean }) => provider.planChatEligible === true)) {
          try { await requireThingtimeCapability('api.ai-models', '1.9.0'); }
          catch { return { ...result, vaultProviders: result.vaultProviders.map(({ planChatEligible: _hint, ...provider }: any) => provider) }; }
        }
        return result;
      }, [getJson, character]),
      complete: useCallback(async (input: AiCompletionInput) => {
        for (const [feature, minimum] of Object.entries(AI_COMPLETION_REQUIREMENTS)) await requireThingtimeCapability(feature, minimum);
        return asyncFetcher.submit(input, { action: '/api/v1/ai/complete', errorContext: 'complete text with your selected AI connections' });
      }, [asyncFetcher]),
      // the model picker's Check Models: send ONE selectable model or provider
      // connection "Live? Y/N" ({ model } | { providerId }); throws a
      // ThingtimeApiError on a refusal (403/402 access gate, 429 busy or rate
      // limited with Retry-After) — lopuModelCheck.ts maps both into answers
      checkModel: useCallback(async (target: AiModelCheckTarget, options?: { signal?: AbortSignal; expectedActor?: string }): Promise<AiModelCheckOutcome> => {
        for (const [feature, minimum] of Object.entries(AI_MODEL_CHECK_REQUIREMENTS)) await requireThingtimeCapability(feature, minimum);
        return asyncFetcher.submit(target, { action: '/api/v1/ai/models/check', signal: options?.signal, expectedActor: options?.expectedActor, errorContext: 'check that model' });
      }, [asyncFetcher])
    },
    admin: {
      aiModels: useCallback(async () => getJson('/api/v1/admin/ai/models'), []),
      // { id, enabled } toggles one catalog model; { seed: true } re-runs the catalog upsert;
      // { probe: true } re-checks the provider keys (fresh providers.<p>.verified + the re-projected list)
      setAiModel: useCallback(
        async (args: { id?: string; enabled?: boolean; seed?: boolean; probe?: boolean; sync?: boolean; provider?: string; allowAll?: boolean; autoAllowNewModels?: boolean }) => {
          await requireThingtimeCapability('api.admin-ai-models', '1.4.0');
          return asyncFetcher.submit(args, { action: '/api/v1/admin/ai/models', errorContext: 'update the Lopu model catalog' });
        },
        [asyncFetcher]
      ),
      setLopuChatDefaults: useCallback(
        async (args: { model?: string | null; effort?: string | null; speed?: string | null }) =>
          asyncFetcher.submit(
            { model: args?.model ?? null, effort: args?.effort ?? null, speed: args?.speed ?? null },
            { action: '/api/v1/settings/lopu-chat-defaults', errorContext: 'save the Lopu chat defaults' }
          ),
        [asyncFetcher]
      ),
      // Thingtime.LopuAccess — who may use Lopu and what a new account starts with
      setLopuAccess: useCallback(
        async (args: { requireVerification?: boolean; allowByoUnverified?: boolean; starterCredits?: number; lowBalanceWarningCredits?: number }) =>
          asyncFetcher.submit(args, { action: '/api/v1/settings/lopu-access', errorContext: 'save the Lopu access settings' }),
        [asyncFetcher]
      ),
      // { userId, verified } — the per-account Lopu verified flag (meta.lopuVerified)
      setUserLopuAccess: useCallback(
        async (args: { userId: string; verified: boolean }) =>
          asyncFetcher.submit(
            { userId: args?.userId, verified: args?.verified },
            { action: '/api/v1/admin/users/lopu-access', errorContext: `${args?.verified ? 'verify' : 'unverify'} Lopu access` }
          ),
        [asyncFetcher]
      ),
      // Admin → Lopu accounts: rows { user, balanceMicros, month, lifetime, pendingRequest }, cursor-paged
      lopuAccounts: useCallback(
        async (args?: { q?: string; cursor?: string; limit?: number }, options?: { signal?: AbortSignal }) =>
          getJson(`/api/v1/admin/lopu/accounts${toQuery(args)}`, options),
        []
      ),
      // grant / adjust credits ({ userId, credits, entry, reason }), approve a
      // request ({ ...same, requestId }) or decline one ({ requestId, decline: true, reason })
      lopuCredits: useCallback(
        async (args: {
          userId?: string;
          credits?: number;
          entry?: 'grant' | 'topup' | 'adjust' | 'refund';
          reason?: string;
          requestId?: string;
          decline?: boolean;
        }) => asyncFetcher.submit(args, { action: '/api/v1/admin/lopu/credits', errorContext: 'update Lopu credits' }),
        [asyncFetcher]
      ),
      integrations: useCallback(async () => getJson('/api/v1/admin/integrations'), []),
      integrationAction: useCallback(
        async (args: Record<string, unknown>) =>
          asyncFetcher.submit(args, { action: '/api/v1/admin/integrations', errorContext: 'manage integration policy' }),
        [asyncFetcher]
      ),
      ciControl: useCallback(
				async (args?: { limit?: number }, options?: { signal?: AbortSignal }) => getJson(`/api/v1/admin/ci${toQuery(args)}`, options),
        []
      ),
      mongodbConnections: useCallback(async (args: { cursor?: string; limit?: number }, scope: { expectedActor: string; expectedApiOrigin: string; capabilityTransport: CapabilityTransport; signal?: AbortSignal }) => {
        await requireThingtimeCapability('api.admin-mongodb-connections', '1.1.0', scope.expectedApiOrigin, { ...scope.capabilityTransport, signal: scope.signal });
        return getJson(`/api/v1/admin/mongodb/connections${toQuery(args)}`, { expectedActor: scope.expectedActor, expectedApiOrigin: scope.expectedApiOrigin, signal: scope.signal });
      }, [getJson]),
      ciPreviewRetention: useCallback(async (scope: { expectedActor: string; expectedApiOrigin: string; capabilityTransport: CapabilityTransport; signal?: AbortSignal }) => {
        await requireThingtimeCapability('api.admin-ci-preview-retention', PREVIEW_RETENTION_REQUIREMENTS['api.admin-ci-preview-retention'], scope.expectedApiOrigin, { ...scope.capabilityTransport, signal: scope.signal });
        const requestScope = { expectedActor: scope.expectedActor, expectedApiOrigin: scope.expectedApiOrigin, signal: scope.signal };
        return getJson('/api/v1/admin/ci/preview-retention', requestScope);
      }, []),
      setCiPreviewRetention: useCallback(async (args: Record<string, unknown>, scope: { expectedActor: string; expectedApiOrigin: string; capabilityTransport: CapabilityTransport; signal?: AbortSignal }) => {
        await requireThingtimeCapability('api.admin-ci-preview-retention', PREVIEW_RETENTION_REQUIREMENTS['api.admin-ci-preview-retention'], scope.expectedApiOrigin, { ...scope.capabilityTransport, signal: scope.signal });
        const requestScope = { expectedActor: scope.expectedActor, expectedApiOrigin: scope.expectedApiOrigin, signal: scope.signal };
        return asyncFetcher.submit(args, { ...requestScope, action: '/api/v1/admin/ci/preview-retention', errorContext: 'save preview retention rules' });
      }, [asyncFetcher]),
      ciCredentials: useCallback(async (options?: { signal?: AbortSignal }) => getJson('/api/v1/admin/ci/credentials', options), []),
      ciFeatureStacks: useCallback(async (options?: { signal?: AbortSignal }) => getJson('/api/v1/admin/ci/stacks', options), []),
      ciStackChat: useCallback(async (runId: string) => getJson(`/api/v1/admin/ci/stacks/chat${toQuery({ runId })}`), []),
      sendCiStackQuestion: useCallback(async (args: Record<string, unknown>) => asyncFetcher.submit(args, { action: '/api/v1/admin/ci/stacks/chat', errorContext: 'ask Lopu about a stack run' }), [asyncFetcher]),
      mutateCiFeatureStack: useCallback(
        async (args: Record<string, unknown>) =>
          asyncFetcher.submit(args, { action: '/api/v1/admin/ci/stacks', errorContext: 'manage Feature Stacks' }),
        [asyncFetcher]
      ),
      mutateCiCredential: useCallback(
        async (args: Record<string, unknown>) =>
          asyncFetcher.submit(args, { action: '/api/v1/admin/ci/credentials', errorContext: 'manage Lopu credential waterfall' }),
        [asyncFetcher]
      ),
      reconcileCiControl: useCallback(
        async () => asyncFetcher.submit({}, { action: '/api/v1/admin/ci/reconcile', errorContext: 'reconcile CI control data' }),
        [asyncFetcher]
      ),
      dispatchCiWorkflow: useCallback(
        async (args: { workflow: string; ref?: string; inputs?: Record<string, unknown> }) =>
          asyncFetcher.submit(args, { action: '/api/v1/admin/ci/dispatch', errorContext: `dispatch ${args.workflow}` }),
        [asyncFetcher]
      ),
      setCiAutomationPolicy: useCallback(
        async (args: { workflow: string; executionProvider: string; enabled?: boolean }) =>
          asyncFetcher.submit(args, { action: '/api/v1/admin/ci/automations', errorContext: `update ${args.workflow} execution provider` }),
        [asyncFetcher]
      ),
      setCiPreviewPolicy: useCallback(
        async (args: { prNumber: number; environment: 'develop' | 'production'; enabled: boolean; acknowledgeProductionData?: boolean }) =>
          asyncFetcher.submit(args, { action: '/api/v1/admin/ci/previews', errorContext: `update ${args.environment} PR preview` }),
        [asyncFetcher]
      ),
      setPrConflictResolverModelWaterfall: useCallback(
				async (waterfall) => {
          await requireThingtimeCapability('api.settings-pr-conflict-auto-resolver-model-waterfall', '1.2.0');
          return asyncFetcher.submit({ waterfall }, { action: '/api/v1/settings/pr-conflict-auto-resolver-model-waterfall' });
        },
        [asyncFetcher]
      ),
      rateLimits: useCallback(async () => getJson('/api/v1/admin/rate-limits'), []),
      setRateLimits: useCallback(async (endpoints) => asyncFetcher.submit({ endpoints }, { action: '/api/v1/admin/rate-limits' }), [asyncFetcher]),
			// A private, cursor-paged projection for the Developer → Deployment
			// peers explorer. This intentionally differs from /api/v1/peers,
			// whose HMAC + Ed25519 protocol is for deployments only.
			peers: useCallback(
				async (args?: { cursor?: string; limit?: number }, options?: { signal?: AbortSignal }) =>
					getJson(`/api/v1/admin/peers${toQuery(args)}`, options),
				[]
			),
      users: useCallback(async (args) => getJson(`/api/v1/admin/users${toQuery(args)}`), []),
      setAdmin: useCallback(
        async (args) => asyncFetcher.submit({ userId: args?.userId, admin: args?.admin }, { action: '/api/v1/admin/set-admin' }),
        [asyncFetcher]
      ),
      setUserPublicUploads: useCallback(
        async (args: { userId: string; enabled: boolean; scope?: 'public' | 'private' | 'all' }) =>
          asyncFetcher.submit(
            { userId: args?.userId, enabled: args?.enabled, scope: args?.scope ?? 'public' },
            {
              action: '/api/v1/admin/users/public-uploads',
              errorContext: `${args?.enabled ? 'approve' : 'withhold'} ${args?.scope ?? 'public'} uploads`
            }
          ),
        [asyncFetcher]
      ),
      moderation: useCallback(async () => getJson('/api/v1/admin/moderation'), []),
      // One flagged Thing with where it is used and its related Things.
      moderationSubject: useCallback(async (args: { id: string }, options?: ThingRequestOptions) => {
        await requireThingtimeCapability('api.admin-moderation', '1.1.0');
        return getJson(`/api/v1/admin/moderation?${new URLSearchParams({ subject: args.id })}`, options);
      }, [getJson]),
      moderationReview: useCallback(
        async (args) =>
          asyncFetcher.submit(
            { action: 'review', attachmentId: args?.attachmentId, verdict: args?.verdict, targetKind: args?.targetKind },
            { action: '/api/v1/admin/moderation' }
          ),
        [asyncFetcher]
      ),
      moderationSweep: useCallback(async () => asyncFetcher.submit({ action: 'sweep' }, { action: '/api/v1/admin/moderation' }), [asyncFetcher]),
      moderationSettings: useCallback(
        async (args) => asyncFetcher.submit({ action: 'settings', settings: args?.settings }, { action: '/api/v1/admin/moderation' }),
        [asyncFetcher]
      ),
      migrations: useCallback(async () => {
        await requireThingtimeCapability('api.admin-migrations', '1.5.0');
        return getJson('/api/v1/admin/migrations');
      }, []),
			migrationDiagnostic: useCallback(
				async (args, options?: { signal?: AbortSignal }) => getJson(`/api/v1/admin/migrations/diagnostic${toQuery({ id: args?.id })}`, options),
				[]
			),
      migrationsRun: useCallback(
        async (args) => {
          await requireThingtimeCapability('api.admin-migrations-run', args?.migration === 'provision-relational-acl-validator' && args?.dryRun ? '1.7.0' : '1.6.0');
          return asyncFetcher.submit(
            { migration: args?.migration, dryRun: args?.dryRun, confirm: args?.confirm },
            {
              action: '/api/v1/admin/migrations/run',
              errorContext: args?.dryRun ? `preview migration ${args?.migration}` : `run migration ${args?.migration}`
            }
          );
        },
        [asyncFetcher]
      ),
      usersOverview: useCallback(
        async (args?: { q?: string; limit?: number; cursor?: string }, options?: { signal?: AbortSignal }) =>
          getJson(`/api/v1/admin/users/overview${toQuery(args)}`, options),
        []
      ),
      apps: useCallback(
        async (args?: { q?: string; limit?: number; cursor?: string }, options?: { signal?: AbortSignal }) =>
          getJson(`/api/v1/admin/apps${toQuery(args)}`, options),
        []
      ),
      revokeApp: useCallback(
        async (args: { clientId: string; revoked: boolean }) =>
          asyncFetcher.submit({ clientId: args?.clientId, revoked: args?.revoked }, { action: '/api/v1/admin/apps/revoke' }),
        [asyncFetcher]
      ),
      subscription: useCallback(
        async (args: { subjectType: 'user' | 'app'; subjectId: string }) => getJson(`/api/v1/admin/subscriptions${toQuery(args)}`),
        []
      ),
      setSubscription: useCallback(
        async (args: {
          subjectType: 'user' | 'app';
          subjectId: string;
          tier?: string;
          tierVersionId?: string;
          overrides?: Record<string, number | null> | null;
          note?: string;
          clear?: boolean;
        }) => {
          // Per-account item-count allowance overrides arrived in 1.2.0.
          if (args.overrides && TIER_ALLOWANCE_FIELDS.some((field) => field in args.overrides!)) await requireThingtimeCapability('api.admin-subscriptions', '1.2.0');
          if (args.overrides && FEATURE_LIMIT_FIELDS.some((field) => field in args.overrides!)) await requireThingtimeCapability('api.admin-subscriptions', '1.3.0');
          if (args.overrides && 'dnsRecords' in args.overrides) await requireThingtimeCapability('api.admin-subscriptions', '1.4.0');
          return asyncFetcher.submit(args, { action: '/api/v1/admin/subscriptions' });
        },
        [asyncFetcher]
      ),
      tiers: useCallback(async () => getJson('/api/v1/admin/tiers'), []),
      setTier: useCallback(
        async (args: {
          action: 'create' | 'update-draft' | 'create-version' | 'publish' | 'archive';
          versionId?: string;
          tier?: Record<string, unknown>;
        }) => {
          // Tier revisions carrying item-count allowances need 1.2.0.
          const quotas = args.tier?.quotas;
          if (quotas && typeof quotas === 'object' && TIER_ALLOWANCE_FIELDS.some((field) => field in quotas)) await requireThingtimeCapability('api.admin-tiers', '1.2.0');
          if (quotas && typeof quotas === 'object' && FEATURE_LIMIT_FIELDS.some((field) => field in quotas)) await requireThingtimeCapability('api.admin-tiers', '1.3.0');
          if (quotas && typeof quotas === 'object' && 'dnsRecords' in quotas) await requireThingtimeCapability('api.admin-tiers', '1.4.0');
          return asyncFetcher.submit(args, { action: '/api/v1/admin/tiers' });
        },
        [asyncFetcher]
      ),
      links: useCallback(
        async (args: { userId?: string; targetId?: string; linkKind?: 'account' | 'app' }) => getJson(`/api/v1/admin/links${toQuery(args)}`),
        []
      ),
      setLink: useCallback(
        async (args: { action: 'add' | 'remove'; linkKind: 'account' | 'app'; userId: string; targetId: string }) =>
          asyncFetcher.submit(args, { action: '/api/v1/admin/links' }),
        [asyncFetcher]
      )
    },
    // Lopu 🦄 conversations (session only) — see /docs/api lopu. The model
    // catalog is v1.ai.models() above.
    lopu: {
      chats: {
        list: useCallback(async (options?: { signal?: AbortSignal }) => getJson('/api/v1/lopu/chats', options), []),
        // providerId = one of the viewer's Secure Vault providers (v1.ai.models()
        // → vaultProviders[].id); null clears it back to the catalog model
        create: useCallback(
          async (args?: { title?: string; model?: string; effort?: string; speed?: string; providerId?: string | null; accessMode?: 'ask' | 'full'; management?: 'client' | 'server' }) => {
            if (typeof args?.providerId === 'string' && args.providerId.startsWith('chatgpt-plan-')) await requireThingtimeCapability('api.lopu-chats', '1.7.0');
            if (args?.accessMode) await requireThingtimeCapability('api.lopu-chats', '1.6.0');
            if (args?.management) await requireThingtimeCapability('api.lopu-chats', '1.5.0');
            return asyncFetcher.submit(args || {}, { action: '/api/v1/lopu/chats', errorContext: 'start a Lopu chat' });
          },
          [asyncFetcher]
        ),
        update: useCallback(
          async (args: { chatId: string; title?: string; model?: string; effort?: string; speed?: string; providerId?: string | null; accessMode?: 'ask' | 'full'; management?: 'client' | 'server'; archived?: boolean }) => {
            if (typeof args.providerId === 'string' && args.providerId.startsWith('chatgpt-plan-')) await requireThingtimeCapability('api.lopu-chats-update', '1.6.1');
            if (args.accessMode) await requireThingtimeCapability('api.lopu-chats-update', '1.5.0');
            if (args.management) {
              await requireThingtimeCapability('api.lopu-chats', '1.5.0');
              await requireThingtimeCapability('api.lopu-chats-update', '1.4.0');
            }
            if (args.archived !== undefined) {
              await requireThingtimeCapability('api.lopu-chats', '1.4.0');
              await requireThingtimeCapability('api.lopu-chats-update', '1.3.0');
            }
            return asyncFetcher.submit(args, { action: '/api/v1/lopu/chats/update', errorContext: 'update a Lopu chat' });
          },
          [asyncFetcher]
        ),
        delete: useCallback(
          async (args: { chatId: string }) =>
            asyncFetcher.submit({ chatId: args?.chatId }, { action: '/api/v1/lopu/chats/delete', errorContext: 'delete a Lopu chat' }),
          [asyncFetcher]
        )
      },
      // the streamed turn — returns the RAW Response (NDJSON body); read it
      // with readNdjson from components/Lopu/lopuChatStream
      reply: useCallback(async (body: LopuReplyBody, options?: { signal?: AbortSignal }) => postLopuReply(body, {
        ...options, ownerId: actionActor.current, dataPlane: planeRef.current
      }), []),
      // direct voice (design note §6.1): the provider-minted five-minute
      // realtime credential for one of the viewer's own Secure Vault
      // providers (v1.ai.models() → vaultProviders[].realtimeModels); a
      // refusal throws the route's error shape (400 with the reason)
      voiceSession: useCallback(
        async (args: { providerId: string; model?: string | null; effort?: string | null; textResponse?: boolean }, options?: { signal?: AbortSignal }) => {
          await requireThingtimeCapability('api.lopu-voice-session', '1.2.0');
          return asyncFetcher.submit(args, { action: '/api/v1/lopu/voice/session', errorContext: 'start direct voice', signal: options?.signal });
        },
        [asyncFetcher]
      ),
      // the viewer's Lopu account (verified flag, credits, usage — design note
      // "Lopu verified access, usage accounting and credits" §3); session only
      account: {
        get: useCallback(async (options?: { signal?: AbortSignal }) => getJson('/api/v1/lopu/account', options), []),
        // ledger rows + the usage rows of the same window, newest first, cursor-paged (limit ≤ 100)
        history: useCallback(
          async (args?: { cursor?: string | null; limit?: number }, options?: { signal?: AbortSignal }) =>
            getJson(`/api/v1/lopu/account/history${toQuery({ cursor: args?.cursor ?? undefined, limit: args?.limit })}`, options),
          []
        ),
        // { credits: 0.5..1000, note? } — one pending request at a time (409)
        requestTopup: useCallback(
          async (args: { credits: number; note?: string }) =>
            asyncFetcher.submit({ credits: args?.credits, ...(args?.note ? { note: args.note } : {}) }, { action: '/api/v1/lopu/account/topup-request', errorContext: 'request Lopu credits' }),
          [asyncFetcher]
        )
      }
    },
    mongodb: {
      capabilities: useCallback(async () => getJson('/api/v1/mongodb/raw-results'), []),
      rawResults: useCallback(
        async (args, options?: { signal?: AbortSignal }) =>
          asyncFetcher.submit(args, { action: '/api/v1/mongodb/raw-results', signal: options?.signal }),
        [asyncFetcher]
      ),
      // session data-endpoint override (thin-frontend mode): which MongoDB the
      // data plane uses for this browser session
      endpoint: {
        get: useCallback(async () => {
          await requireAccountCollectionCapability('api.mongodb-endpoint');
          return getJson('/api/v1/mongodb/endpoint');
        }, []),
        set: useCallback(
          async (args?: { url?: string; savedId?: string; reset?: boolean }) => {
            await requireAccountCollectionCapability('api.mongodb-endpoint');
            const body = args?.savedId ? { savedId: args.savedId } : args?.reset ? { reset: true } : { url: args?.url };
            // Reset/selection is the recovery path for a stale data source.
            const ret = asyncFetcher.submit(body, { action: '/api/v1/mongodb/endpoint', expectedDataPlane: null });
            ret.then(announceTimelineScopeChange).catch(() => {});
            // the data plane just moved — cached feeds/lists are stale, so
            // refresh root data the same way login/logout do
            ret.then(refreshRootData).catch(() => {});
            return ret;
          },
          [asyncFetcher]
        )
      },
      // the signed-in user's saved endpoints (persisted server-side)
      endpoints: {
        list: useCallback(async () => {
          await requireAccountCollectionCapability('api.mongodb-endpoints');
          return getJson('/api/v1/mongodb/endpoints');
        }, []),
        add: useCallback(
          async (args?: { name?: string; url?: string }) => {
            await requireAccountCollectionCapability('api.mongodb-endpoints');
            return asyncFetcher.submit({ name: args?.name, url: args?.url }, { action: '/api/v1/mongodb/endpoints' });
          },
          [asyncFetcher]
        ),
        remove: useCallback(
          async (args?: { id?: string }) => {
            await requireAccountCollectionCapability('api.mongodb-endpoints');
            const ret = asyncFetcher.submit({ id: args?.id }, { action: '/api/v1/mongodb/endpoints', method: 'DELETE', expectedDataPlane: null });
            ret.then(announceTimelineScopeChange).catch(() => {});
            // removing the session's active endpoint clears the override
            ret.then(refreshRootData).catch(() => {});
            return ret;
          },
          [asyncFetcher]
        )
      }
    },
    // cross-deployment account links (Settings → Linked deployments)
    deploymentLinks: {
      list: useCallback(async () => {
        await requireAccountCollectionCapability('api.deployment-links');
        return getJson('/api/v1/deployment-links');
      }, []),
      link: useCallback(
        async (args?: {
          baseUrl?: string;
          name?: string;
          token?: string;
          username?: string;
          password?: string;
          challenge?: string;
          code?: string;
        }) => {
          await requireAccountCollectionCapability('api.deployment-links');
          return asyncFetcher.submit(args || {}, { action: '/api/v1/deployment-links' });
        },
        [asyncFetcher]
      ),
      update: useCallback(
        async (args?: { id?: string; name?: string; syncMode?: string; pathRules?: unknown }) => {
          await requireAccountCollectionCapability('api.deployment-links');
          return asyncFetcher.submit(args || {}, { action: '/api/v1/deployment-links', method: 'PATCH' });
        },
        [asyncFetcher]
      ),
      remove: useCallback(
        async (args?: { id?: string }) => {
          await requireAccountCollectionCapability('api.deployment-links');
          return asyncFetcher.submit({ id: args?.id }, { action: '/api/v1/deployment-links', method: 'DELETE' });
        },
        [asyncFetcher]
      ),
      sync: useCallback(
        async (args?: { id?: string; dryRun?: boolean }) => {
          await requireAccountCollectionCapability('api.deployment-links-sync');
          const ret = asyncFetcher.submit(args || {}, { action: '/api/v1/deployment-links/sync' });
          // a pull may have rewritten local things — refresh like login does
          ret.then((result: any) => {
            if (result?.report && !result.report.dryRun && result.report.pulled > 0) refreshRootData();
          }).catch(() => {});
          return ret;
        },
        [asyncFetcher]
      ),
      mintToken: useCallback(
        async () => asyncFetcher.submit({}, { action: '/api/v1/deployment-links/token' }),
        [asyncFetcher]
      )
    },
		attachments: {
			// "download all" ZIP manifests: what a post/folder/media archive would
			// hold (count, bytes, paths) without streaming any bytes. The download
			// itself is a plain navigation to attachmentArchiveUrl().
			archive: {
				manifest: useCallback(async (args: { id: string; key?: string; sharedRoot?: string }, options?: { signal?: AbortSignal }) => {
					await requireThingtimeCapability('api.attachment-archive', ATTACHMENT_ARCHIVE_REQUIREMENTS['api.attachment-archive']);
					return getJson(attachmentArchiveUrl(args.id, { key: args.key, sharedRoot: args.sharedRoot, manifest: true }), options);
				}, [])
			},
			uploads: {
				create: useCallback(
					async (
						args: {
							requestId: string;
							filename: string;
							contentType: string;
							sizeBytes: number;
							purpose?: AttachmentUploadPurpose;
							livePhoto?: { pairId: string; role: 'photo' | 'motion' };
						},
						options?: ThingRequestOptions
					) => {
						await requireSharedContentCapability('api.attachment-uploads', options);
						if (args?.livePhoto) {
							await requireThingtimeCapability('api.attachment-uploads', '1.12.0', options?.expectedApiOrigin ?? window.location.origin);
							await requireThingtimeCapability('api.attachment-upload-complete', '1.9.0', options?.expectedApiOrigin ?? window.location.origin);
						}
            await requireSharedContentCapability('api.attachment-upload-complete', options);
						const ret = asyncFetcher.submit(
							{
								requestId: args?.requestId,
								filename: args?.filename,
								contentType: args?.contentType,
								sizeBytes: args?.sizeBytes,
								...(args?.purpose ? { purpose: args.purpose } : {}),
								...(args?.livePhoto ? { livePhoto: args.livePhoto } : {})
							},
							{
								action: '/api/v1/attachments/uploads',
								...options,
								errorContext: 'prepare a file upload'
							}
						);
						ret.then(refreshRootData).catch(() => {});
						return ret;
					},
					[asyncFetcher]
				),
				parts: useCallback(
					async (args: { uploadId: string; parts: Array<{ partNumber: number; checksumSha256: string }> }, options?: { signal?: AbortSignal }) =>
						asyncFetcher.submit(
							{ uploadId: args?.uploadId, parts: args?.parts },
							{
								action: '/api/v1/attachments/uploads/parts',
								signal: options?.signal,
								errorContext: 'prepare file upload parts'
							}
						),
					[asyncFetcher]
				),
				complete: useCallback(
					async (args: { uploadId: string }, options?: ThingRequestOptions) => {
            await requireSharedContentCapability('api.attachment-upload-complete', options);
						const ret = asyncFetcher.submit(
							{ uploadId: args?.uploadId },
							{
								action: '/api/v1/attachments/uploads/complete',
								...options,
								errorContext: 'verify a file upload'
							}
						);
						ret.then(refreshRootData).catch(() => {});
						return ret;
					},
					[asyncFetcher]
				),
				abort: useCallback(
					async (args: { uploadId: string }, options?: ThingRequestOptions) => {
						const ret = asyncFetcher.submit(
							{ uploadId: args?.uploadId },
							{
								action: '/api/v1/attachments/uploads/abort',
								...options,
								errorContext: 'cancel a file upload'
							}
						);
						ret.then(refreshRootData).catch(() => {});
						return ret;
					},
					[asyncFetcher]
				)
			},
			remove: useCallback(
				async (args: { id: string; targetId?: string }, options?: ThingRequestOptions) => {
					const ret = asyncFetcher.submit(
						{ id: args?.id, ...(args.targetId ? { targetId: args.targetId } : {}) },
						{ action: '/api/v1/attachments/delete', ...options, errorContext: args.targetId ? 'delete an attached file' : 'remove a draft file' }
					);
					ret.then(refreshRootData).catch(() => {});
					return ret;
				},
				[asyncFetcher]
			),
			// mint a READY linked-attachment draft from an external media URL — it
			// binds/orders/deletes like an upload but its bytes stay on the original
			// site (duplicates allowed; unbound mints expire in 24h)
			link: useCallback(
				async (args: { url: string; purpose?: 'post' | 'comment'; mediaKind?: 'image' | 'video' | 'file' }, options?: ThingRequestOptions) => {
          await requireSharedContentCapability('api.attachment-link', options);
					const ret = asyncFetcher.submit(
						{
							url: args?.url,
							...(args?.purpose && args.purpose !== 'post' ? { purpose: args.purpose } : {}),
							...(args?.mediaKind ? { mediaKind: args.mediaKind } : {})
						},
						{ action: '/api/v1/attachments/link', errorContext: 'add linked media', ...options }
					);
					ret.then(refreshRootData).catch(() => {});
					return ret;
				},
				[asyncFetcher]
			),
			// owner display metadata on a ready attachment (media page + lightbox
			// text) — omit a field to keep it, null/'' clears it
			annotate: useCallback(
				async (args: { id: string; filenamePreview?: string | null; title?: string | null; description?: string | null }, options?: ThingRequestOptions) => {
          await requireSharedContentCapability('api.attachment-annotate', options);
					return asyncFetcher.submit(
						{
							id: args?.id,
							...(args && 'filenamePreview' in args ? { filenamePreview: args.filenamePreview } : {}),
							...(args && 'title' in args ? { title: args.title } : {}),
							...(args && 'description' in args ? { description: args.description } : {})
						},
						{ action: '/api/v1/attachments/annotate', errorContext: 'save media details', ...options }
					);
        },
				[asyncFetcher]
			)
		},
    // Subspaces — Reddit-style communities (api/utils/subspaces). Reads are
    // plain GETs (guest-visible); every mutation goes through the fetcher so
    // failures surface through the shared API-failure path.
    subspaces: {
      embeds: useCallback(async (args: { id: string; region: 'sidebar' | 'feed'; cursor?: string }) => {
        await requireThingtimeCapability('api.subspaces-embeds', '1.0.0');
        return getJson(`/api/v1/subspaces/embeds${toQuery(args)}`);
      }, [getJson]),
      mutateEmbed: useCallback(async (body: Record<string, unknown>) => {
        await requireThingtimeCapability('api.subspaces-embeds', '1.0.0');
        return asyncFetcher.submit(body, { action: '/api/v1/subspaces/embeds', errorContext: 'update subspace embedded Things' });
      }, [asyncFetcher]),
      // sort: new (default, cursor-paged) | members | active (ranked over a
      // bounded window, offset-paged; rows under active carry recentPostCount
      // — a private subspace's only for its members). `anon: 1` keeps
      // logged-out requests edge-cacheable, mirroring feed / trending
      list: useCallback(
        async (args?: { q?: string; mine?: boolean; sort?: 'new' | 'members' | 'active'; cursor?: string; limit?: number; anon?: 1 }) =>
          getJson(`/api/v1/subspaces${toQuery({ q: args?.q, mine: args?.mine ? 1 : undefined, sort: args?.sort, cursor: args?.cursor, limit: args?.limit, anon: args?.anon })}`),
        []
      ),
      get: useCallback(async (args: { slug?: string; id?: string }) => getJson(`/api/v1/subspaces/get${toQuery(args)}`), []),
      create: useCallback(async (body: Record<string, unknown>) => { await requireSubspaceCollectionCapability('create'); return asyncFetcher.submit(body, { action: '/api/v1/subspaces', errorContext: 'create the subspace' }); }, [asyncFetcher]),
      update: useCallback(
        async (body: Record<string, unknown>) => {
          if (['rules','flairs','userFlairs','removalReasons'].some(field => body[field] !== undefined)) await requireSubspaceCollectionCapability('update');
          if (body.mediaPresentation !== undefined) await requireSubspaceImagePresentation();
          else if (body.newSlug !== undefined) await requireThingtimeCapability('api.subspaces-update', '1.5.0');
          return asyncFetcher.submit(body, { action: '/api/v1/subspaces/update', errorContext: 'save the subspace settings' });
        },
        [asyncFetcher]
      ),
      // join answers { joined, pending }: a PRIVATE subspace files a join
      // request (pending: true) for the mods' Requests queue; leave cancels it
      join: useCallback(async (args: { slug?: string; id?: string }) => asyncFetcher.submit(args, { action: '/api/v1/subspaces/join', errorContext: 'join the subspace' }), [asyncFetcher]),
      leave: useCallback(async (args: { slug?: string; id?: string }) => asyncFetcher.submit(args, { action: '/api/v1/subspaces/leave', errorContext: 'leave the subspace' }), [asyncFetcher]),
      // pending=1 → join requests, approvalRequests=1 → posting-approval
      // requests (both moderator-only, newest first)
      members: useCallback(
        async (args: { slug?: string; id?: string; role?: string; banned?: boolean; pending?: boolean; approvalRequests?: boolean; cursor?: string; limit?: number }) =>
          getJson(
            `/api/v1/subspaces/members${toQuery({
              ...args,
              banned: args?.banned ? 1 : undefined,
              pending: args?.pending ? 1 : undefined,
              approvalRequests: args?.approvalRequests ? 1 : undefined
            })}`
          ),
        []
      ),
      // actions: add | remove | approve | unapprove | ban (reason shown to the
      // user, banDays, and a private mod-log `note`) | unban | role |
      // accept | deny (the Requests queue) | request-approval (self — an
      // active member of a restricted subspace asks for posting rights)
      mutateMember: useCallback(
        async (body: Record<string, unknown>) => {
          if (body.action === 'userFlair') await requireSubspaceCollectionCapability('members');
          return asyncFetcher.submit(body, { action: '/api/v1/subspaces/members', errorContext: 'update the member' });
        },
        [asyncFetcher]
      ),
      requestApproval: useCallback(
        async (args: { slug?: string; id?: string }) =>
          asyncFetcher.submit({ ...args, action: 'request-approval' }, { action: '/api/v1/subspaces/members', errorContext: 'request posting approval' }),
        [asyncFetcher]
      ),
      // user flair beside a member's name: no userId → your own (a template
      // id, or custom text + optional emoji/color; neither clears); mods may
      // name anyone
      setUserFlair: useCallback(
        async (args: { slug?: string; id?: string; userId?: string; username?: string; flairId?: string | null; text?: string | null; emoji?: string | null; color?: string | null }) => {
          await requireSubspaceCollectionCapability('members');
          return asyncFetcher.submit({ ...args, action: 'userFlair' }, { action: '/api/v1/subspaces/members', errorContext: 'set the flair' });
        },
        [asyncFetcher]
      ),
      // remove: reason (free text) and/or reasonId (one of the subspace's
      // removalReasons — title — message become the stored reason, the free
      // text rides along as a note) or ruleIndex (cites a rule the same way,
      // 0-based); the author is notified; a second remove on a removed post
      // is a no-op
      moderate: useCallback(
        async (body: { id: string; action: string; reason?: string; reasonId?: string | null; ruleIndex?: number | null; value?: boolean; flairId?: string | null }) =>
          asyncFetcher.submit(body, { action: '/api/v1/subspaces/moderate', errorContext: 'moderate the post' }),
        [asyncFetcher]
      ),
      modlog: useCallback(async (args: { slug?: string; id?: string; cursor?: string; limit?: number }) => getJson(`/api/v1/subspaces/modlog${toQuery(args)}`), []),
      // report a post (or a comment — resolved to its root post) to the
      // subspace's mods: reason (a rule title / removal-reason id / free
      // text, ≤120) + optional note (≤500); a repeat by the same reporter
      // refreshes their row (updated: true)
      report: useCallback(
        async (body: { id: string; reason: string; note?: string | null }) => asyncFetcher.submit(body, { action: '/api/v1/subspaces/report', errorContext: 'report the post' }),
        [asyncFetcher]
      ),
      // the mods' Reports queue: reports grouped by post (status open |
      // resolved, offset cursor); moderator-only
      reports: useCallback(
        async (args: { slug?: string; id?: string; status?: 'open' | 'resolved'; cursor?: string; limit?: number }) => getJson(`/api/v1/subspaces/reports${toQuery(args)}`),
        []
      ),
      // dismiss every open report on a post (the post stays); remove /
      // approve through `moderate` settle them implicitly
      dismissReports: useCallback(
        async (body: { postId: string; slug?: string; id?: string }) =>
          asyncFetcher.submit({ ...body, action: 'dismiss' }, { action: '/api/v1/subspaces/reports', errorContext: 'dismiss the reports' }),
        [asyncFetcher]
      ),
      feed: useCallback(
        async (args: { slug?: string; id?: string; sort?: string; range?: string; cursor?: string; limit?: number; includeRemoved?: boolean }) => {
          await requireSubspaceCollectionCapability('feed');
          return getJson(`/api/v1/subspaces/feed${toQuery({ ...args, includeRemoved: args?.includeRemoved ? 1 : undefined })}`);
        },
        []
      ),
      // owner-only lifecycle: hand the subspace to an active member / delete
      // it (posts survive as plain posts) after retyping the slug
      transfer: useCallback(
        async (body: { slug?: string; id?: string; userId?: string; username?: string }) => {
          await requireSubspaceCollectionCapability('transfer');
          return asyncFetcher.submit(body, { action: '/api/v1/subspaces/transfer', errorContext: 'transfer the subspace' });
        },
        [asyncFetcher]
      ),
      delete: useCallback(
        async (body: { slug?: string; id?: string; confirmSlug: string }) =>
          asyncFetcher.submit(body, { action: '/api/v1/subspaces/delete', errorContext: 'delete the subspace' }),
        [asyncFetcher]
      )
    },
    disconnectDevice: useCallback(async (deviceId: string, options: ThingRequestOptions) => {
      await requireThingtimeCapability('api.devices-disconnect', '1.0.0', options.expectedApiOrigin);
      return asyncFetcher.submit({ deviceId }, {
        action: '/api/v1/devices/disconnect', ...options, errorContext: 'unpair the device'
      });
    }, [asyncFetcher]),
    deleteDevice: useCallback(async (deviceId: string, options: ThingRequestOptions) => {
      await requireThingtimeCapability('api.devices-disconnect', '1.1.0', options.expectedApiOrigin);
      return asyncFetcher.submit({ deviceId, deleteDevice: true }, {
        action: '/api/v1/devices/disconnect', ...options, errorContext: 'delete the device'
      });
    }, [asyncFetcher]),
    deviceFolders: {
      inspect: useCallback(async (deviceId?: string, options?: ThingRequestOptions, cursor?: string) => {
        await requireThingtimeCapability('api.devices-folders', '1.0.0', options?.expectedApiOrigin);
        return getJson(`/api/v1/devices/folders${toQuery({ deviceId, cursor })}`, options);
      }, [getJson]),
      resolve: useCallback(async (body: { deviceId: string; connectionId?: string; name?: string }, options?: ThingRequestOptions) => {
        await requireThingtimeCapability('api.devices-folders', '1.0.0', options?.expectedApiOrigin);
        return asyncFetcher.submit(body, { action: '/api/v1/devices/folders', ...options, errorContext: 'open the device folder' });
      }, [asyncFetcher])
    },
    things: {
      acl: {
        list: useCallback(async (args: { id: string; family?: 'run'; cursor?: string; limit?: number }, options?: ThingRequestOptions) => {
          await requireThingtimeCapability('api.things-acl', args.family ? '1.1.0' : '1.0.0', options?.expectedApiOrigin);
          return getJson(`/api/v1/things/acl${toQuery(args)}`, options);
        }, [getJson]),
        add: useCallback(async (args: { id: string; family?: 'run'; entries: string[]; expectedAclRevision?: string | null }, options?: ThingRequestOptions) => {
          await requireThingtimeCapability('api.things-acl', args.family ? '1.1.0' : '1.0.0', options?.expectedApiOrigin);
          return asyncFetcher.submit({ ...args, operation: 'add' }, { ...options, action: '/api/v1/things/acl', errorContext: 'add Thing access' });
        }, [asyncFetcher]),
        remove: useCallback(async (args: { id: string; family?: 'run'; entries: string[]; expectedAclRevision?: string | null }, options?: ThingRequestOptions) => {
          await requireThingtimeCapability('api.things-acl', args.family ? '1.1.0' : '1.0.0', options?.expectedApiOrigin);
          return asyncFetcher.submit({ ...args, operation: 'remove' }, { ...options, action: '/api/v1/things/acl', errorContext: 'remove Thing access' });
        }, [asyncFetcher])
      },
      shareItems: {
        list: useCallback(async (args: { root: string; cursor?: string }, options?: ThingRequestOptions) => {
          await requireThingtimeCapability('api.things-share-items', '1.0.0', options?.expectedApiOrigin);
          return getJson(`/api/v1/things/share-items${toQuery(args)}`, options);
        }, [getJson]),
        apply: useCallback(async (args: { root: string; requestId: string; changes: ShareChange[] }, options?: ThingRequestOptions) => {
          await requireThingtimeCapability('api.things-share-items', '1.0.0', options?.expectedApiOrigin);
          return asyncFetcher.submit(args, { ...options, action: '/api/v1/things/share-items', errorContext: 'save what is included' });
        }, [asyncFetcher])
      },
      pins: {
        get: useCallback(async (args: { path: string[]; cursor?: string; revision?: string }, options?: ThingRequestOptions): Promise<ThingBrowserPins> => {
          const actor = options?.expectedActor ?? actionActor.current, plane = options?.expectedDataPlane ?? planeRef.current;
          const origin = options?.expectedApiOrigin ?? window.location.origin;
          const generation = rootIdentity.read().generation;
          const guard = () => {
            options?.signal?.throwIfAborted();
            const identity = rootIdentity.read();
            if (identity.pending || identity.generation !== generation || actionActor.current !== actor || planeRef.current !== plane) throw new DOMException('Account changed', 'AbortError');
          };
          guard();
          await requireThingtimeCapability('api.things-pins', THING_BROWSER_PIN_REQUIREMENTS['api.things-pins'], origin);
          await requireActiveThingtimeCapability('api.things-pins', THING_BROWSER_PIN_REQUIREMENTS['api.things-pins'], origin);
          guard();
          const result = await getJson(`/api/v1/things/pins${toQuery({ ...args, path: JSON.stringify(args.path) })}`, { ...options, expectedActor: actor, expectedDataPlane: plane, expectedApiOrigin: origin });
          guard();
          return result;
        }, [getJson]),
        update: useCallback(async (args: ThingBrowserPinChange, options?: ThingRequestOptions): Promise<ThingBrowserPins> => {
          const actor = options?.expectedActor ?? actionActor.current, plane = options?.expectedDataPlane ?? planeRef.current;
          const origin = options?.expectedApiOrigin ?? window.location.origin;
          const generation = rootIdentity.read().generation;
          const guard = () => {
            options?.signal?.throwIfAborted();
            const identity = rootIdentity.read();
            if (identity.pending || identity.generation !== generation || actionActor.current !== actor || planeRef.current !== plane) throw new DOMException('Account changed', 'AbortError');
          };
          guard();
          await requireThingtimeCapability('api.things-pins', THING_BROWSER_PIN_REQUIREMENTS['api.things-pins'], origin);
          await requireActiveThingtimeCapability('api.things-pins', THING_BROWSER_PIN_REQUIREMENTS['api.things-pins'], origin);
          guard();
          const result = await asyncFetcher.submit(args, { action: '/api/v1/things/pins', ...options, expectedActor: actor, expectedDataPlane: plane, expectedApiOrigin: origin, errorContext: 'save pins' });
          guard();
          return result;

        }, [asyncFetcher])
      },
      export: useCallback(async (args: { ids: string[]; key?: string; includeChildren?: boolean; includeDependencies?: boolean; includeFiles?: boolean; includeLinks?: boolean }, options?: { signal?: AbortSignal }) => {
        return withExportDeadline(async signal => {
          await requireSharedContentCapability('api.things-export');
          if (args.includeFiles !== false) await requireThingtimeCapability('api.attachment-content', '1.11.0');
          signal.throwIfAborted();
          return asyncFetcher.submit(args, { action: '/api/v1/things/export', signal, errorContext: 'export Things' });
          // The server may prepare a large export until the host ends the request.
        }, options?.signal, HOST_REQUEST_MS);
      }, [asyncFetcher]),
      import: useCallback(async (args: { manifest: unknown; files?: Record<string, string>; folderId?: string | null }, options?: { signal?: AbortSignal }) => {
        await requireSharedContentCapability('api.things-import');
        return asyncFetcher.submit(args, { action: '/api/v1/things/import', signal: options?.signal, errorContext: 'import Things' });
      }, [asyncFetcher]),
      // scope: 'subspaces' narrows the page to posts from the viewer's ACTIVE
      // subspaces (the "🪐 My subspaces" chip); default all
      feed: useCallback(async (args) => {
        await requireSharedContentCapability('api.things-feed');
        return getJson(`/api/v1/things/feed${toQuery(args)}`);
      }, []),
      // the explore board — public trending posts; `anon: 1` keeps logged-out
      // requests edge-cacheable, mirroring feed
      trending: useCallback(async (args?: { anon?: 1 }) => getJson(`/api/v1/things/trending${toQuery(args)}`), []),
			reveal: useCallback(
				async (args: { thingId: string; reference: string; password: string }, options?: { signal?: AbortSignal }) =>
					asyncFetcher.submit(
						{ thingId: args?.thingId, reference: args?.reference, password: args?.password },
						{ action: '/api/v1/things/reveal', signal: options?.signal, errorContext: 'reveal a protected value' }
					),
				[asyncFetcher]
			),
      // structured search — POST carries the condition tree (read-only despite
      // the verb); see /docs/api things-search. Anonymous simple searches
      // (anon flag set, no condition tree) go over the GET form instead so
      // Vercel's edge can cache the logged-out view (`anon=1` responses depend
      // only on the URL). `mode` is meaningless without conditions, so the GET
      // URL drops it to keep cache keys stable.
      search: useCallback(
        async (args, options?: ThingRequestOptions) => {
          const expectedDataPlane = options?.expectedDataPlane === undefined ? planeRef.current : options.expectedDataPlane;
          if (expectedDataPlane) await requireThingtimeCapability('api.mongodb-endpoint', '1.1.0');
          if (options?.expectedActor) await requireThingtimeCapability('api.actions-run', '1.7.0');
          const { conditions, mode, ...rest } = args || {};
          await requireSharedContentCapability('api.things-search', options);
          if (args?.libraryArchive !== undefined) await requireLibraryArchiveCapability('api.things-search', '1.7.0', options?.expectedApiOrigin);
          if (rest.anon && !conditions && rest.near === undefined) {
            return getJson(`/api/v1/things/search${toQuery(rest)}`, { ...options, expectedDataPlane });
          }
          return asyncFetcher.submit(args || {}, { action: '/api/v1/things/search', ...options, expectedDataPlane });
        },
        [asyncFetcher]
      ),
      userPosts: useCallback(async (args) => {
        await requireSharedContentCapability('api.things-user');
        await requireThingtimeCapability('api.attachment-content', '1.8.0');
        return getJson(`/api/v1/things/user${toQuery(args)}`);
      }, []),
			// commentSort: 'top' | 'new' | 'old' re-orders the shipped comment page
			// of the post projection (PostCard's Top / New / Old menu); omit for
			// the default page. key: a hidden thing's secret link key (?key= on
			// /post pages) — lets anyone holding the link view the unlisted thing.
			// sharedRoot scopes a dependency read to an authorized composition.
			get: useCallback(
				async (args, options?: ThingRequestOptions) => {
          const expectedDataPlane = options?.expectedDataPlane === undefined ? planeRef.current : options.expectedDataPlane;
          const ownerId = options?.expectedActor ?? actionActor.current;
          const generation = rootIdentity.read().generation, origin = typeof window === 'undefined' ? null : window.location.origin;
          const guard = () => {
            options?.signal?.throwIfAborted();
            const current = rootIdentity.read();
            if (current.pending || current.generation !== generation || actionActor.current !== ownerId ||
                planeRef.current !== expectedDataPlane || window.location.origin !== origin)
              throw new DOMException('Account changed', 'AbortError');
          };
          const storageScope = origin && !character && !options?.characterId && ownerId && expectedDataPlane === 'home' &&
            options?.storageMode !== 'cloud' && !args?.key && !args?.sharedRoot && !args?.commentProjection && !args?.commentSort &&
            (!options?.expectedApiOrigin || options.expectedApiOrigin === origin)
            ? { apiOrigin: origin, ownerId, dataPlane: expectedDataPlane } : null;
          let replica: Awaited<ReturnType<typeof import('../storage/thingReplicas.client').readStoredThing>> = null;
          if (storageScope && typeof args?.id === 'string') {
            try { replica = await (await import('../storage/thingReplicas.client')).readStoredThing(storageScope, args.id, guard); }
            catch { guard(); /* Browser storage may be unavailable; normal cloud reads still work. */ }
          }
          if (replica && navigator.onLine === false) {
            guard(); return structuredClone(replica.response);
          }
          try {
            if (options?.expectedActor) await requireThingtimeCapability('api.actions-run', '1.7.0');
            if (expectedDataPlane) await requireThingtimeCapability('api.mongodb-endpoint', '1.1.0');
            await requireSharedContentCapability('api.things', options);
            await requireSharedContentCapability('api.attachment-content', options);
            const cloud = await getJson(`/api/v1/things${toQuery({ id: args?.id, commentProjection: args?.commentProjection ? true : undefined, commentSort: args?.commentSort, key: args?.key, sharedRoot: args?.sharedRoot })}`, { ...options, expectedDataPlane });
            if (replica && cloud?.ok === true && cloud.thing?.id === args?.id &&
                (!replica.policy.policy.cloudSync || replica.pendingMutation)) {
              guard(); return structuredClone(replica.response);
            }
            return cloud;
          } catch (error) {
            if (replica && error instanceof ThingtimeApiError && (error.status === null || error.status >= 500)) {
              guard(); return structuredClone(replica.response);
            }
            throw error;
          }
        },
				[getJson, character]
			),
      list: useCallback(
        async (args, options?: ThingRequestOptions) => {
          const expectedDataPlane = options?.expectedDataPlane === undefined ? planeRef.current : options.expectedDataPlane;
          if (expectedDataPlane) await requireThingtimeCapability('api.mongodb-endpoint', '1.1.0');
          if (options?.expectedActor) await requireThingtimeCapability('api.actions-run', '1.7.0');
          await requireSharedContentCapability('api.things', options);
          if (args?.libraryArchive !== undefined) await requireLibraryArchiveRead(options?.expectedApiOrigin);
          return getJson(
            `/api/v1/things${toQuery({
              target: args?.target,
              commentProjection: args?.commentProjection ? true : undefined,
              key: args?.key,
              thingtime: args?.thingtime,
              folder: args?.folder,
              cursor: args?.cursor,
              limit: args?.limit,
              // session-auth data browser: narrow own-things to ONE app's namespace
              appId: args?.appId,
              builderApp: args?.builderApp,
              libraryArchive: args?.libraryArchive
            })}`, { ...options, expectedDataPlane }
          );
        },
        []
      ),
      archive: useCallback(async (args: { id: string }, options?: { signal?: AbortSignal }) => {
        await requireThingtimeCapability('api.things', '1.17.0');
        return getJson(`/api/v1/things${toQuery({ id: args.id, archive: true })}`, options);
      }, []),
      update: useCallback(
        async (args, options?: ThingRequestOptions) => {
          await requireMediaSizeWriteCapability(args?.crystal, 'update', requireThingtimeCapability);
          const expectedDataPlane = options?.expectedDataPlane === undefined ? planeRef.current : options.expectedDataPlane;
          const expectedActor = options?.expectedActor ?? args?.expectedActor;
          const storageOwner = expectedActor ?? actionActor.current, generation = rootIdentity.read().generation;
          const origin = typeof window === 'undefined' ? null : window.location.origin;
          const guard = () => {
            options?.signal?.throwIfAborted();
            const current = rootIdentity.read();
            if (current.pending || current.generation !== generation || actionActor.current !== storageOwner ||
                planeRef.current !== expectedDataPlane || window.location.origin !== origin)
              throw new DOMException('Storage scope changed', 'AbortError');
          };
          if (usesExpandedAuthoredCollections(args?.thingtime,args?.crystal)) await requireAuthoredCollectionCapability(options?.expectedApiOrigin);
          if (usesExpandedWebpageAuthoring(args?.crystal?.blocks)) {
            await requireThingtimeCapability('api.things', EXPANDED_WEBPAGE_AUTHORING_REQUIREMENTS['api.things'], options?.expectedApiOrigin);
            await requireThingtimeCapability('api.things-update', EXPANDED_WEBPAGE_AUTHORING_REQUIREMENTS['api.things-update'], options?.expectedApiOrigin);
          }
          if (hasPostMediaStyling(args?.crystal?.mediaLayout)) await requireActiveThingtimeCapability('api.things-update', POST_MEDIA_STYLE_REQUIREMENTS['api.things-update'], options?.expectedApiOrigin);
          if (postThingReferences(args?.crystal?.thing).length) await requireActiveThingtimeCapability('api.things-update', '1.38.0', options?.expectedApiOrigin);
          if (args?.crystal?.width === 'full') await requireActiveThingtimeCapability('api.things-update', POST_FULL_WIDTH_REQUIREMENTS['api.things-update'], options?.expectedApiOrigin);
          if (args?.crystal?.renderArgs !== undefined || args?.crystal?.thingFrame === 'bare') await requireActiveThingtimeCapability('api.things-update', POST_DESIGN_REQUIREMENTS['api.things-update'], options?.expectedApiOrigin);
          let confirmStorageCloudWrite: (() => Promise<string | null | undefined>) | undefined;
          let storageApiOrigin = origin;
          if (origin && typeof args?.id === 'string' && !character && !options?.characterId && storageOwner &&
            expectedDataPlane === 'home' && options?.storageMode !== 'cloud' &&
            (!options?.expectedApiOrigin || options.expectedApiOrigin === origin)) {
            const replicas = await import('../storage/thingReplicas.client');
            const storageScope = { apiOrigin: origin, ownerId: storageOwner, dataPlane: expectedDataPlane };
            if (typeof window.indexedDB !== 'undefined') {
              try {
                const local = await replicas.queueStoredThingUpdate(storageScope, args, guard);
                if (local) return local;
              } catch (error) {
                if (!(error instanceof replicas.ReplicaLookupUnavailable)) throw error;
              }
            }
            confirmStorageCloudWrite = async () => {
              const bridge = getElectronBridge();
              if (bridge) {
                if (!bridge.getInfo) throw new Error('The selected API server is unavailable.');
                const info = await bridge.getInfo();
                guard();
                storageApiOrigin = selectedDesktopApiOrigin(origin, info);
                if (!storageApiOrigin) throw new Error('The selected API server changed.');
              }
              return replicas.checkGenericCloudThingUpdate({
                ...storageScope, apiOrigin: storageApiOrigin ?? origin, rendererOrigin: origin,
              }, args.id, guard, () => {
                rootIdentity.changed(); refreshRootData();
              }, options?.signal);
            };
          }
          if (sharedContentWrite(args)) await requireSharedContentCapability('api.things-update', options);
          if (usesSourceInputReferences(args?.crystal)) await requireThingtimeCapability('api.things-update', SOURCE_INPUT_REFERENCE_REQUIREMENTS['api.things-update'], options?.expectedApiOrigin);
          if (usesComponentArgumentBindings(args?.crystal)) await requireThingtimeCapability('api.things-update', COMPONENT_ARGUMENT_BINDING_REQUIREMENTS['api.things-update'], options?.expectedApiOrigin);
          if (usesAuthoredControls(args?.crystal)) await requireThingtimeCapability('api.things-update', AUTHORED_CONTROL_REQUIREMENTS['api.things-update'], options?.expectedApiOrigin);
          const activationMinimum = usesPassiveSource(args?.crystal) ? PASSIVE_SOURCE_REQUIREMENTS['api.things-update']
            : actionActivationWriteMinimum(args?.crystal, 'api.things-update');
          if (activationMinimum) await requireThingtimeCapability('api.things-update', activationMinimum, options?.expectedApiOrigin);
          if (usesMapPointsSource(args?.crystal)) await requireThingtimeCapability('api.things-update', MAP_POINTS_SOURCE_REQUIREMENTS['api.things-update'], options?.expectedApiOrigin);
          if (usesPageCollections(args?.crystal)) await requireThingtimeCapability('api.things-update', PAGE_COLLECTION_REQUIREMENTS['api.things-update'], options?.expectedApiOrigin);
          if (usesFolderSearch(args?.crystal)) await requireThingtimeCapability('api.things-update', FOLDER_SEARCH_REQUIREMENTS['api.things-update'], options?.expectedApiOrigin);
          if (usesListWindows(args?.crystal)) await requireThingtimeCapability('api.things-update', LIST_WINDOW_REQUIREMENTS['api.things-update'], options?.expectedApiOrigin);
          if (usesBuilderParity(args?.crystal)) await requireThingtimeCapability('api.things-update', BUILDER_PARITY_REQUIREMENTS['api.things-update'], options?.expectedApiOrigin);
          if (usesExpandedTemplateBlocks(args?.crystal?.blocks)) await requireThingtimeCapability('api.things-update', EXPANDED_TEMPLATE_BLOCK_REQUIREMENTS['api.things-update'], options?.expectedApiOrigin);
          if (usesMarkerOverlap(args?.crystal)) await requireThingtimeCapability('api.things-update', MARKER_OVERLAP_REQUIREMENTS['api.things-update'], options?.expectedApiOrigin);

          if (args?.expectedAclRevision !== undefined) await requireThingtimeCapability('api.things-acl', '1.0.0', options?.expectedApiOrigin);
          if (args?.thingtime !== undefined) await requireThingtimeCapability('api.things-update', args?.thingtime?.includes('reaction') ? '1.15.1' : '1.15.0');
          // a quick-box comment gaining the post shape (formatting, attachments)
          if (args?.thingtime?.includes('post') && args.thingtime.includes('comment')) await requireThingtimeCapability('api.things-update', '1.39.0', options?.expectedApiOrigin);
          if (args?.thingtime?.includes('reaction')) await requireThingtimeCapability('api.things', '1.46.2');
          if (isBuilderThing(args)) await requireThingtimeCapability('api.things', '1.46.0');
          if (usesPdfBlocks(args?.crystal)) { await requireThingtimeCapability('api.things', PDF_BUILDER_REQUIREMENTS['api.things']); await requireThingtimeCapability('api.things-update', PDF_BUILDER_REQUIREMENTS['api.things-update']); }
          if (hasRenderComponent(args?.crystal)) await requireThingtimeCapability('api.things', THING_PRESENTATION_REQUIREMENTS['api.things']);
          if (args?.crystal?.configurationVersion !== undefined && args?.crystal?.localRootId !== undefined) await requireThingtimeCapability('api.things', FILE_SYNC_REQUIREMENTS['api.things']);
          if (args?.crystal?.title !== undefined || args?.crystal?.thing?.kind === 'thing-collection') await requireThingtimeCapability('api.things', '1.27.0');
          if (Array.isArray(args?.attachmentIds) && args.attachmentIds.length > 25) await requireThingtimeCapability('api.things', '1.19.0');
          else if (args?.geo !== undefined) await requireThingtimeCapability('api.things', '1.18.0');
          if (Array.isArray(args?.crystal?.steps) && args.crystal.steps.some((step: { op?: string }) => step?.op === 'lookup')) await requireThingtimeCapability('api.things', '1.20.0');
          if (hasLiveSourceBinding(args?.crystal)) await requireThingtimeCapability('api.things', '1.37.0');
          else if (args?.crystal?.source) await requireThingtimeCapability('api.things', '1.30.0');
          if (args?.crystal?.inputs?.some?.((input: { type?: string }) => input?.type === 'json')) await requireThingtimeCapability('api.things-update', '1.10.0');
          if (args?.crystal?.appData === true || (args?.crystal && browserActionMinimumVersion(args.crystal) === '1.51.0')) await requireThingtimeCapability('api.things-update', '1.41.0');
          else if (args?.crystal && browserActionMinimumVersion(args.crystal) === '1.40.0') await requireThingtimeCapability('api.things-update', '1.18.0');
          else if (args?.crystal && browserActionMinimumVersion(args.crystal) === '1.11.0') await requireThingtimeCapability('api.things', '1.32.0');
          else if (args?.crystal?.runtime === 'browser') await requireThingtimeCapability('api.things', browserActionMinimumVersion(args.crystal) === '1.9.0' ? '1.30.0' : browserActionMinimumVersion(args.crystal) === '1.8.0' ? '1.29.0' : '1.28.0');
          if (expectedActor) await requireThingtimeCapability('api.actions-run', '1.7.0');
          const expectedStoragePolicyRevision = options?.storageMode === 'cloud'
            ? args?.expectedStoragePolicyRevision : await confirmStorageCloudWrite?.();
          let writeOrigin = options?.expectedApiOrigin, writeActor = expectedActor;
          if (expectedStoragePolicyRevision !== undefined) {
            if (!origin || !storageOwner || character || options?.characterId || expectedDataPlane !== 'home' ||
                (writeOrigin && writeOrigin !== origin))
              throw new DOMException('Storage scope changed', 'AbortError');
            for (const [feature, minimum] of Object.entries(THING_STORAGE_CLOUD_WRITE_REQUIREMENTS))
              await requireThingtimeCapability(feature, minimum, storageApiOrigin ?? origin);
            guard();
            writeOrigin = storageApiOrigin ?? origin;
            writeActor = storageOwner;
          }
          options?.signal?.throwIfAborted();
          return asyncFetcher.submit(
            {
              id: args?.id,
              ...(args?.thingtime !== undefined ? { thingtime: args.thingtime } : {}),
              geo: args?.geo,
              crystal: args?.crystal,
              ...(args?.expectedUpdatedAt !== undefined ? { expectedUpdatedAt: args.expectedUpdatedAt } : {}),
              ...(args?.expectedAclRevision !== undefined ? { expectedAclRevision: args.expectedAclRevision } : {}),
              ...(expectedStoragePolicyRevision !== undefined ? { expectedStoragePolicyRevision } : {}),
              ...(args?.replaceCrystal === true ? { replaceCrystal: true } : {}),
              ...(args?.needsReview ? { needsReview: true } : {}),
              acl: args?.acl,
              visibility: args?.visibility,
              tags: args?.tags,
              tokenAcl: args?.tokenAcl,
              // move support — only send folderId when the caller provides it
              // (undefined must stay "leave it where it is", null = root)
              ...(args && 'folderId' in args ? { folderId: args.folderId } : {}),
              // attachment sync — only send when the caller provides it (the
              // full desired order: every bound id plus any newly uploaded
              // ready drafts to bind; removals are rejected server-side)
              ...(args && 'attachmentIds' in args ? { attachmentIds: args.attachmentIds } : {})
            },
            { action: '/api/v1/things', method: 'PATCH', expectedActor: writeActor, expectedDataPlane,
              expectedApiOrigin: writeOrigin, signal: options?.signal, ownerEdit: options?.ownerEdit }
          );
        },
        [asyncFetcher, character]
      ),
      // what waits for this person's approval, and the approval of exactly what was shown
      review: useCallback(async (ids: string[]): Promise<{ documents: ReviewedDocument[]; missing: boolean }> => {
        await requireThingtimeCapability('api.things-review', '1.0.0');
        const documents: ReviewedDocument[] = [];
        for (let at = 0; at < ids.length; at += 100) documents.push(...(await getJson(`/api/v1/things/review${toQuery({ ids: ids.slice(at, at + 100).join(',') })}`)).documents);
        return { documents, missing: documents.length < ids.length };
      }, [getJson]),
      approve: useCallback(async (shown: { id: string; hash: string }[]) => {
        await requireThingtimeCapability('api.things-review', '1.0.0');
        for (const documents of usedPartsRequests(shown))
          await asyncFetcher.submit({ documents }, { action: '/api/v1/things/review', ownerEdit: await usedPartsHash(documents), errorContext: 'approve these changes' });
      }, [asyncFetcher]),
      renameLibrary: useCallback(async (args: { id: string; displayTitle: string; expectedUpdatedAt?: string }) => {
        await requireThingtimeCapability('api.things', '1.27.0');
        return asyncFetcher.submit(args, { action: '/api/v1/things', method: 'PATCH' });
      }, [asyncFetcher]),
      describeActions: useCallback(async (args: { id: string }, options?: ThingRequestOptions) => {
        await requireLibraryArchiveCapability('api.things-actions', '1.1.0', options?.expectedApiOrigin);
        return getJson(`/api/v1/things/actions${toQuery(args)}`, options);
      }, [getJson]),
      runAction: useCallback(async (args: { id: string; action: 'archive' | 'restore' }, options?: ThingRequestOptions) => {
        await requireLibraryArchiveCapability('api.things-actions', '1.1.0', options?.expectedApiOrigin);
        return asyncFetcher.submit(args, { ...options, action: '/api/v1/things/actions' });
      }, [asyncFetcher]),
      // Multi-select library operations — see /docs/api things-bulk.
      bulk: useCallback(
        async (args, options?: ThingRequestOptions) => {
          await requireSharedContentCapability('api.things-bulk', options);
          if (args?.op === 'archive' || args?.op === 'restore')
            await requireLibraryArchiveCapability('api.things-bulk', '1.9.0', options?.expectedApiOrigin);
          return asyncFetcher.submit(
            {
              op: args?.op,
              ids: args?.ids,
              folderId: args?.folderId ?? null,
              // share op only — omitted entirely for move/copy/delete
              ...(args && 'acl' in args ? { acl: args.acl } : {}),
              ...(args?.recursive ? { recursive: true } : {})
            },
            { ...options, action: '/api/v1/things/bulk' }
          );
        },
        [asyncFetcher]
      ),
      upsert: useCallback(
        async (args) => {
          if (sharedContentWrite(args)) { await requireSharedContentCapability('api.things'); await requireSharedContentCapability('api.things-update'); }
          if (usesExpandedWebpageAuthoring(args?.crystal?.blocks))
            await requireThingtimeCapability('api.things', EXPANDED_WEBPAGE_AUTHORING_REQUIREMENTS['api.things']);
          if (usesSourceInputReferences(args?.crystal)) await requireThingtimeCapability('api.things', SOURCE_INPUT_REFERENCE_REQUIREMENTS['api.things']);
          if (usesComponentArgumentBindings(args?.crystal)) await requireThingtimeCapability('api.things', COMPONENT_ARGUMENT_BINDING_REQUIREMENTS['api.things']);
          const activationMinimum = usesPassiveSource(args?.crystal) ? PASSIVE_SOURCE_REQUIREMENTS['api.things']
            : actionActivationWriteMinimum(args?.crystal, 'api.things');
          if (activationMinimum) await requireThingtimeCapability('api.things', activationMinimum);
          if (usesMapPointsSource(args?.crystal)) await requireThingtimeCapability('api.things', MAP_POINTS_SOURCE_REQUIREMENTS['api.things']);
          if (usesPageCollections(args?.crystal)) await requireThingtimeCapability('api.things', PAGE_COLLECTION_REQUIREMENTS['api.things']);
          if (usesFolderSearch(args?.crystal)) await requireThingtimeCapability('api.things', FOLDER_SEARCH_REQUIREMENTS['api.things']);
          if (usesListWindows(args?.crystal)) await requireThingtimeCapability('api.things', LIST_WINDOW_REQUIREMENTS['api.things']);
          if (usesBuilderParity(args?.crystal)) await requireThingtimeCapability('api.things', BUILDER_PARITY_REQUIREMENTS['api.things']);
          if (usesExpandedTemplateBlocks(args?.crystal?.blocks)) await requireThingtimeCapability('api.things', EXPANDED_TEMPLATE_BLOCK_REQUIREMENTS['api.things']);
          if (usesMarkerOverlap(args?.crystal)) await requireThingtimeCapability('api.things', MARKER_OVERLAP_REQUIREMENTS['api.things']);
          if (args?.thingtime?.includes('reaction')) await requireThingtimeCapability('api.things', '1.46.2');
          if (isBuilderThing(args)) await requireThingtimeCapability('api.things', '1.46.0');
          if (usesPdfBlocks(args?.crystal)) { await requireThingtimeCapability('api.things', PDF_BUILDER_REQUIREMENTS['api.things']); await requireThingtimeCapability('api.things-update', PDF_BUILDER_REQUIREMENTS['api.things-update']); }
          if (hasRenderComponent(args?.crystal)) await requireThingtimeCapability('api.things', THING_PRESENTATION_REQUIREMENTS['api.things']);
          await requireMediaSizeWriteCapability(args?.crystal, 'upsert', requireThingtimeCapability);
          return asyncFetcher.submit(
            {
              id: args?.id,
              thingtime: args?.thingtime,
              crystal: args?.crystal,
              acl: args?.acl,
              visibility: args?.visibility,
              targetId: args?.targetId,
              tags: args?.tags,
              tokenAcl: args?.tokenAcl
            },
            { action: '/api/v1/things', method: 'PUT' }
          );
        },
        [asyncFetcher]
      ),
      reactionsRecent: useCallback(async () => getJson('/api/v1/things/reactions-recent'), []),
      create: useCallback(
        async (args, options?: ThingRequestOptions) => {
          if (hasPostMediaStyling(args?.mediaLayout ?? args?.crystal?.mediaLayout)) await requireActiveThingtimeCapability('api.things', POST_MEDIA_STYLE_REQUIREMENTS['api.things'], options?.expectedApiOrigin);
          if (postThingReferences(args?.thing ?? args?.crystal?.thing).length) await requireActiveThingtimeCapability('api.things', '1.78.0', options?.expectedApiOrigin);
          if ((args?.width ?? args?.crystal?.width) === 'full') await requireActiveThingtimeCapability('api.things', POST_FULL_WIDTH_REQUIREMENTS['api.things'], options?.expectedApiOrigin);
          if (args?.renderArgs !== undefined || args?.crystal?.renderArgs !== undefined || (args?.thingFrame ?? args?.crystal?.thingFrame) === 'bare') await requireActiveThingtimeCapability('api.things', POST_DESIGN_REQUIREMENTS['api.things'], options?.expectedApiOrigin);
          await requireMediaSizeWriteCapability(args?.crystal, 'create', requireThingtimeCapability);
          const expectedDataPlane = options?.expectedDataPlane === undefined ? planeRef.current : options.expectedDataPlane;
          const expectedActor = options?.expectedActor ?? args?.expectedActor;
          if (usesExpandedAuthoredCollections(args?.thingtime,args?.crystal)) await requireAuthoredCollectionCapability(options?.expectedApiOrigin);
          if (sharedContentWrite(args)) await requireSharedContentCapability('api.things', options);
          if (usesSourceInputReferences(args?.crystal)) await requireThingtimeCapability('api.things', SOURCE_INPUT_REFERENCE_REQUIREMENTS['api.things'], options?.expectedApiOrigin);
          if (usesComponentArgumentBindings(args?.crystal)) await requireThingtimeCapability('api.things', COMPONENT_ARGUMENT_BINDING_REQUIREMENTS['api.things'], options?.expectedApiOrigin);
          if (usesAuthoredControls(args?.crystal)) await requireThingtimeCapability('api.things', AUTHORED_CONTROL_REQUIREMENTS['api.things'], options?.expectedApiOrigin);
          if (usesExpandedWebpageAuthoring(args?.crystal?.blocks))
            await requireThingtimeCapability('api.things', EXPANDED_WEBPAGE_AUTHORING_REQUIREMENTS['api.things'], options?.expectedApiOrigin);
          const activationMinimum = usesPassiveSource(args?.crystal) ? PASSIVE_SOURCE_REQUIREMENTS['api.things']
            : actionActivationWriteMinimum(args?.crystal, 'api.things');
          if (activationMinimum) await requireThingtimeCapability('api.things', activationMinimum, options?.expectedApiOrigin);
          if (usesMapPointsSource(args?.crystal)) await requireThingtimeCapability('api.things', MAP_POINTS_SOURCE_REQUIREMENTS['api.things'], options?.expectedApiOrigin);
          if (usesPageCollections(args?.crystal)) await requireThingtimeCapability('api.things', PAGE_COLLECTION_REQUIREMENTS['api.things'], options?.expectedApiOrigin);
          if (usesFolderSearch(args?.crystal)) await requireThingtimeCapability('api.things', FOLDER_SEARCH_REQUIREMENTS['api.things'], options?.expectedApiOrigin);
          if (usesListWindows(args?.crystal)) await requireThingtimeCapability('api.things', LIST_WINDOW_REQUIREMENTS['api.things'], options?.expectedApiOrigin);
          if (usesBuilderParity(args?.crystal)) await requireThingtimeCapability('api.things', BUILDER_PARITY_REQUIREMENTS['api.things'], options?.expectedApiOrigin);
          if (usesExpandedTemplateBlocks(args?.crystal?.blocks)) await requireThingtimeCapability('api.things', EXPANDED_TEMPLATE_BLOCK_REQUIREMENTS['api.things'], options?.expectedApiOrigin);
          if (usesMarkerOverlap(args?.crystal)) await requireThingtimeCapability('api.things', MARKER_OVERLAP_REQUIREMENTS['api.things'], options?.expectedApiOrigin);

          if (args?.thingtime?.includes('reaction')) await requireThingtimeCapability('api.things', '1.46.2');
          if (isBuilderThing(args)) await requireThingtimeCapability('api.things', '1.46.0');
          if (usesPdfBlocks(args?.crystal)) { await requireThingtimeCapability('api.things', PDF_BUILDER_REQUIREMENTS['api.things']); await requireThingtimeCapability('api.things-update', PDF_BUILDER_REQUIREMENTS['api.things-update']); }
          if (args?.renderComponent !== undefined || hasRenderComponent(args?.crystal)) await requireThingtimeCapability('api.things', THING_PRESENTATION_REQUIREMENTS['api.things']);
          if (args?.thingtime?.includes('file-sync')) await requireThingtimeCapability('api.things', FILE_SYNC_REQUIREMENTS['api.things']);
          if (args?.thing?.kind === 'thing-collection' || args?.crystal?.thing?.kind === 'thing-collection') await requireThingtimeCapability('api.things', '1.27.0');
					if (Array.isArray(args?.attachmentIds) && args.attachmentIds.length > 25) await requireThingtimeCapability('api.things', '1.19.0');
          else if (args?.geo !== undefined) await requireThingtimeCapability('api.things', '1.18.0');
          if (Array.isArray(args?.crystal?.steps) && args.crystal.steps.some((step: { op?: string }) => step?.op === 'lookup')) await requireThingtimeCapability('api.things', '1.20.0');
          if (hasLiveSourceBinding(args?.crystal)) await requireThingtimeCapability('api.things', '1.37.0');
          else if (args?.crystal?.source) await requireThingtimeCapability('api.things', '1.30.0');
          if (args?.crystal?.inputs?.some?.((input: { type?: string }) => input?.type === 'json')) await requireThingtimeCapability('api.things', '1.33.0');
          if (args?.crystal?.appData === true || (args?.crystal && browserActionMinimumVersion(args.crystal) === '1.51.0')) await requireThingtimeCapability('api.things', '1.81.0');
          else if (args?.crystal && browserActionMinimumVersion(args.crystal) === '1.40.0') await requireThingtimeCapability('api.things', '1.49.0');
          else if (args?.crystal && browserActionMinimumVersion(args.crystal) === '1.11.0') await requireThingtimeCapability('api.things', '1.32.0');
          else if (args?.crystal?.runtime === 'browser') await requireThingtimeCapability('api.things', browserActionMinimumVersion(args.crystal) === '1.9.0' ? '1.30.0' : browserActionMinimumVersion(args.crystal) === '1.8.0' ? '1.29.0' : '1.28.0');
          if (expectedActor) await requireThingtimeCapability('api.actions-run', '1.7.0');
          const payload = buildThingCreateRequestPayload(args);
					const attachmentIds = args?.attachmentIds;
					const ret = withPostRequestDeadline(signal => asyncFetcher.submit(payload, { action: '/api/v1/things', errorContext: 'publish your post', signal, expectedActor, expectedDataPlane, expectedApiOrigin: options?.expectedApiOrigin }), 30_000, options?.signal);
					if (Array.isArray(attachmentIds) && attachmentIds.length > 0) {
						ret.then(refreshRootData).catch(() => {});
					}
					return ret;
        },
        [asyncFetcher]
      ),
      react: useCallback(
        async (args) => {
          await requireThingtimeCapability('api.things-react', '1.2.1');
          return asyncFetcher.submit({ id: args?.id, emoji: args?.emoji ?? null }, { action: '/api/v1/things/react', errorContext: 'save your reaction' });
        },
        [asyncFetcher]
      ),
      // toggle a private "add to my library" save on any visible thing
      save: useCallback(async (args) => {
        await requireThingtimeCapability('api.things-save', '1.2.0');
        return asyncFetcher.submit({ id: args?.id }, { action: '/api/v1/things/save' });
      }, [asyncFetcher]),
      // the viewer's Saved library — posts they bookmarked, newest-saved-first
      saved: useCallback(async (args?: { cursor?: string; limit?: number }) => getJson(`/api/v1/things/saved${toQuery(args)}`), []),
      // author-only: who viewed one of my posts and how many times (paged)
      viewers: useCallback(async (args: { postId: string; sort?: 'recent' | 'views'; cursor?: string | null; limit?: number }) => {
        await requireThingtimeCapability('api.things-views', VIEW_STATS_REQUIREMENTS['api.things-views']);
        return getJson(`/api/v1/things/views${toQuery({ postId: args.postId, sort: args.sort, cursor: args.cursor || undefined, limit: args.limit })}`);
      }, [getJson]),
      // cast/move/remove the caller's vote on a visible poll thing
      vote: useCallback(
        async (args: { id: string; optionIndex: number }) => {
          await requireThingtimeCapability('api.things-vote', '1.2.0');
          return asyncFetcher.submit({ id: args?.id, optionIndex: args?.optionIndex }, { action: '/api/v1/things/vote', errorContext: 'save your vote' });
        },
        [asyncFetcher]
      ),
      // up/down vote (the separate focused reaction kind): 'up' | 'down' casts
      // or flips, the same direction again clears, null clears
      updown: useCallback(
        async (args: { id: string; direction: 'up' | 'down' | null }) => {
          await requireThingtimeCapability('api.things-updown', '1.2.0');
          return asyncFetcher.submit({ id: args?.id, direction: args?.direction ?? null }, { action: '/api/v1/things/updown', errorContext: 'save your vote' });
        },
        [asyncFetcher]
      ),
      comment: useCallback(
        // simple text comments send { id, text }; rich comments add
				// type/images/listing/thing/mediaLayout/tags/attachments — comments share the post schema
        async (args) => {
          if (hasPostMediaStyling(args?.mediaLayout)) await requireActiveThingtimeCapability('api.things-comment', POST_MEDIA_STYLE_REQUIREMENTS['api.things-comment']);
          await requireSharedContentCapability('api.things-comment');
					const attachmentIds = args?.attachmentIds;
					const ret = asyncFetcher.submit(
						buildThingCommentRequestPayload(args),
						{ action: '/api/v1/things/comment', ...(args?.characterId ? { characterId: args.characterId, expectedActor: args.characterId } : {}) }
					);
					if (Array.isArray(attachmentIds) && attachmentIds.length > 0) {
						ret.then(refreshRootData).catch(() => {});
					}
					return ret;
        },
        [asyncFetcher]
      ),
      share: useCallback(
        async (args) => {
          await requireSharedContentCapability('api.things-share');
          return asyncFetcher.submit(
            // tags: the quote caption's harvested inline #hashtags — merged
            // server-side with the tags carried from the original post
            { id: args?.id, text: args?.text, tags: args?.tags, acl: args?.acl, visibility: args?.visibility },
            { action: '/api/v1/things/share' }
          );
        },
        [asyncFetcher]
      ),
			remove: useCallback(
				async (args: { id?: string; expectedUpdatedAt?: string }, options?: ThingRequestOptions) => {
					await requireThingtimeCapability('api.things', '1.12.0', options?.expectedApiOrigin);
					const ret = asyncFetcher.submit({ id: args?.id, expectedUpdatedAt: args?.expectedUpdatedAt }, { action: '/api/v1/things', method: 'DELETE', ...options });
					ret.then(refreshRootData).catch(() => {});
					return ret;
				},
				[asyncFetcher]
			)
    },
    // "Login with Thingtime" grants — the user's connected apps
    oauth: {
      grants: useCallback(async () => getJson('/api/v1/oauth/grants'), []),
      revokeGrant: useCallback(
        async (args) => asyncFetcher.submit({ clientId: args?.clientId }, { action: '/api/v1/oauth/grants/revoke' }),
        [asyncFetcher]
      )
    },
    // third-party app connections (Reddit, YouTube, Mastodon, …) — link
    // external accounts, browse their feeds, manage AI feed filters
    connections: {
      providers: useCallback(async (options?: ThingRequestOptions) => { await requireThingtimeCapability('api.connections-providers', '2.0.0'); return getJson('/api/v1/connections/providers', options); }, [getJson]),
      list: useCallback(async (options?: ThingRequestOptions, includeNamed = false) => {
        await requireThingtimeCapability('api.connections', includeNamed ? '2.3.0' : '2.0.0', options?.expectedApiOrigin);
        if (includeNamed) await requireActiveThingtimeCapability('api.connections', '2.3.0', options?.expectedApiOrigin);
        return getJson('/api/v1/connections' + (includeNamed ? '?includeNamed=1&includeServiceOperations=1' : ''), options);
      }, [getJson]),
      connect: useCallback(
        async (args) => { await requireThingtimeCapability('api.connections', args?.named ? '2.1.0' : '2.0.0'); return asyncFetcher.submit({
          provider: args?.provider, fields: args?.fields, named: args?.named, expectedOwnerId: args?.expectedOwnerId
        }, { action: '/api/v1/connections', expectedApiOrigin: args?.expectedApiOrigin }); },
        [asyncFetcher]
      ),
      unlink: useCallback(async (args) => {
        await requireThingtimeCapability('api.connections-unlink', args?.named ? '2.1.0' : '2.0.0');
        return asyncFetcher.submit({ id: args?.id, expectedOwnerId: args?.expectedOwnerId },
          { action: '/api/v1/connections/unlink', expectedApiOrigin: args?.expectedApiOrigin });
      }, [asyncFetcher]),
      useNamed: useCallback(async (args) => {
        // Each operation negotiates the version that introduced it (YouTube 1.2.0, Gemini 1.3.0).
        const namedVersion = namedOperationMinimumVersion(String(args.operation));
        await requireThingtimeCapability('api.connections-named', namedVersion, args.expectedApiOrigin);
        await requireActiveThingtimeCapability('api.connections-named', namedVersion, args.expectedApiOrigin);
        return asyncFetcher.submit({ id: args.id, operation: args.operation, resourceId: args.resourceId, pageToken: args.pageToken, expectedOwnerId: args.expectedOwnerId },
          { action: '/api/v1/connections/named', expectedActor: args.expectedOwnerId, expectedApiOrigin: args.expectedApiOrigin });
      }, [asyncFetcher]),
      // SSO account linking: begin returns the provider's authorize URL — send
      // the browser there; the callback lands back on /connections
      oauthBegin: useCallback(
        async (args) => {
          const version = args?.browserReturn ? BROWSER_RETURN_VERSION : args?.named ? '2.2.0' : '2.0.0';
          await requireThingtimeCapability('api.connections-oauth-begin', version, args?.expectedApiOrigin);
          if (args?.named || args?.browserReturn) {
            await requireThingtimeCapability('api.connections-oauth-callback', version, args?.expectedApiOrigin);
            await requireActiveThingtimeCapability('api.connections-oauth-begin', version, args?.expectedApiOrigin);
            await requireActiveThingtimeCapability('api.connections-oauth-callback', version, args?.expectedApiOrigin);
          }
          return asyncFetcher.submit({
            provider: args?.provider, expectedOwnerId: args?.expectedOwnerId, named: args?.named, browserReturn: args?.browserReturn
          }, { action: '/api/v1/connections/oauth/begin', expectedApiOrigin: args?.expectedApiOrigin,
            expectedActor: args?.browserReturn ? args.expectedOwnerId : undefined,
            expectedDataPlane: args?.expectedDataPlane, signal: args?.signal });
        },
        [asyncFetcher]
      ),
      oauthCollect: useCallback((args) => asyncFetcher.submit({
        returnId: args.returnId, expectedOwnerId: args.expectedOwnerId
      }, { action: '/api/v1/connections/oauth/callback', expectedActor: args.expectedOwnerId,
        expectedApiOrigin: args.expectedApiOrigin, expectedDataPlane: args.expectedDataPlane, signal: args.signal }), [asyncFetcher]),
      // the Thingtime-managed virtual YouTube subscription list
      youtubeSearch: useCallback(async (args) => getJson(`/api/v1/connections/youtube/search${toQuery({ q: args?.q })}`), []),
      youtubeChannels: useCallback(
        async (args) =>
          asyncFetcher.submit(
            { ...(args && 'add' in args ? { add: args.add } : {}), ...(args?.remove ? { remove: args.remove } : {}) },
            { action: '/api/v1/connections/youtube/channels' }
          ),
        [asyncFetcher]
      ),
      feed: useCallback(
        async (args) => {
          await requireThingtimeCapability('api.connections-feed', '2.0.0');
          return getJson(
            `/api/v1/connections/feed${toQuery({
              connection: args?.connection,
              cursor: args?.cursor,
              limit: args?.limit,
              sync: args?.sync,
              deepen: args?.deepen
            })}`
          ); },
        []
      ),
      filters: useCallback(async (options?: ThingRequestOptions) => { await requireThingtimeCapability('api.connections-filters', '2.0.0'); return getJson('/api/v1/connections/filters', options); }, [getJson]),
      saveFilter: useCallback(
        async (args) => {
          await requireThingtimeCapability('api.connections-filters', '2.0.0');
          return asyncFetcher.submit(
            { id: args?.id, name: args?.name, prompt: args?.prompt, action: args?.action, enabled: args?.enabled },
            { action: '/api/v1/connections/filters' }
          ); },
        [asyncFetcher]
      ),
      removeFilter: useCallback(
        async (args) => { await requireThingtimeCapability('api.connections-filters', '2.0.0'); return asyncFetcher.submit({ id: args?.id, remove: true }, { action: '/api/v1/connections/filters' }); },
        [asyncFetcher]
      )
    },
    // first-party browsing of app namespaces (what has each app stored for me)
    apps: {
      list: useCallback(async () => getJson('/api/v1/apps'), []),
      storage: useCallback(async (args: { clientId: string }) => getJson(`/api/v1/apps/storage${toQuery({ clientId: args?.clientId })}`), []),
      setStorage: useCallback(
        async (args: {
          clientId: string;
          action: 'set-tier' | 'set-default-user-cap' | 'set-user-cap';
          tier?: string;
          tierVersionId?: string;
          allowanceBytes?: number | null;
          userIds?: string[];
        }) => asyncFetcher.submit(args, { action: '/api/v1/apps/storage' }),
        [asyncFetcher]
      ),
      dataSummary: useCallback(async () => getJson('/api/v1/apps/data-summary'), []),
      dataShared: useCallback(
        async (args) =>
          getJson(
            `/api/v1/apps/data/shared${toQuery({
              appId: args?.appId,
              thingtime: args?.thingtime,
              cursor: args?.cursor,
              limit: args?.limit
            })}`
          ),
        []
      ),
      dataDeleteAll: useCallback(
        async (args) => asyncFetcher.submit({ appId: args?.appId }, { action: '/api/v1/apps/data/delete-all' }),
        [asyncFetcher]
      )
    },
    groups: {
      // audience groups (custom visibility) + the picker's prefill sources
      list: useCallback(async () => getJson('/api/v1/groups'), []),
      create: useCallback(
        async (args) => asyncFetcher.submit({ name: args?.name, memberIds: args?.memberIds }, { action: '/api/v1/groups' }),
        [asyncFetcher]
      ),
      update: useCallback(
        async (args) =>
          asyncFetcher.submit(
            {
              id: args?.id,
              ...(args && 'name' in args ? { name: args.name } : {}),
              ...(args && 'memberIds' in args ? { memberIds: args.memberIds } : {})
            },
            { action: '/api/v1/groups', method: 'PATCH' }
          ),
        [asyncFetcher]
      ),
      updateMembers: groupMemberBatches,
      createWithMembers: useCallback(async (args: { name: string; description?: string; memberIds: string[] }) => {
        const actor = actionActor.current, plane = planeRef.current, origin = window.location.origin;
        const generation = rootIdentity.read().generation;
        const guard = () => {
          const identity = rootIdentity.read();
          if (identity.pending || identity.generation !== generation || actionActor.current !== actor || planeRef.current !== plane || window.location.origin !== origin)
            throw new DOMException('Account or API origin changed', 'AbortError');
        };
        if (!actor) throw new DOMException('Sign in before editing a group', 'AbortError');
        guard();
        await requireThingtimeCapability('api.groups', args.description ? '1.3.0' : '1.2.0', origin);
        guard();
        const options = { action: '/api/v1/groups', expectedActor: actor, expectedDataPlane: plane, expectedApiOrigin: origin };
        const created = await asyncFetcher.submit({ name: args.name, ...(args.description ? { description: args.description } : {}) }, options);
        const groupId = created?.group?.id;
        if (!groupId) throw new Error('Group creation outcome is uncertain. Check the original account before retrying.');
        try {
          guard();
          const result = args.memberIds.length ? await groupMemberBatches({ id: groupId, addMemberIds: args.memberIds }, { actor, plane, origin, guard }) : null;
          guard();
          return { group: { ...created.group, memberCount: result?.membership?.memberCount ?? 0 } };
        } catch (error) {
          if (error instanceof Error && error.name !== 'AbortError') (error as any).groupId = groupId;
          throw error;
        }
      }, [asyncFetcher, groupMemberBatches]),
      remove: useCallback(
        async (args) => asyncFetcher.submit({ id: args?.id }, { action: '/api/v1/groups', method: 'DELETE' }),
        [asyncFetcher]
      ),
      audienceSources: useCallback(async () => getJson('/api/v1/groups/audience-sources'), [])
    },
    tokens: {
      // personal access tokens (Settings → Token minter) — the mint response
      // carries the token string exactly once
      list: useCallback(async () => getJson('/api/v1/tokens'), []),
      mint: useCallback(
        async (args) => {
          // The read fence is a 1.2.0 addition: never let an older origin
          // silently mint a token that reads more than the owner chose.
          if (args?.sandboxReads === true) await requireThingtimeCapability('api.tokens', '1.2.0');
          // Feature capabilities (Lopu, Actions) on a PAT are a 1.3.0 addition; agents.publish is 1.4.0, notifications.send 1.5.0.
          if (patScopesIncludeCapability(Array.isArray(args?.scopes) ? args.scopes : [])) await requireThingtimeCapability('api.tokens', args.scopes.includes('notifications.send') ? '1.5.0' : args.scopes.includes('agents.publish') ? '1.4.0' : '1.3.0');
          return asyncFetcher.submit(
            {
              name: args?.name,
              scopes: args?.scopes,
              expiresInMs: args?.expiresInMs ?? null,
              maxUses: args?.maxUses ?? null,
              onlyCreatedThings: args?.onlyCreatedThings === true,
              ...(args?.sandboxReads === true ? { sandboxReads: true } : {}),
              visibility: args?.visibility ?? 'all',
              allowGet: args?.allowGet === true
            },
            { action: '/api/v1/tokens' }
          );
        },
        [asyncFetcher]
      ),
      revoke: useCallback(async (args) => asyncFetcher.submit({ id: args?.id }, { action: '/api/v1/tokens/revoke' }), [asyncFetcher]),
      // Agent token requests (owner side): list open/recent asks and decide one.
      requests: {
        list: useCallback(async (args?: { request?: string | null; signal?: AbortSignal }) => {
          await requireThingtimeCapability('api.tokens-requests', '1.0.0');
          const query = args?.request ? `?request=${encodeURIComponent(args.request)}` : '';
          return getJson(`/api/v1/tokens/requests${query}`, args?.signal ? { signal: args.signal } : undefined);
        }, [getJson]),
        decide: useCallback(async (args: Record<string, unknown>) => {
          // Approvals send ticked rule and scope lists (1.1.0); a deny works on any 1.x.
          await requireThingtimeCapability('api.tokens-requests', args?.decision === 'approve' ? '1.1.0' : '1.0.0');
          return asyncFetcher.submit(args, { action: '/api/v1/tokens/requests' });
        }, [asyncFetcher])
      }
    },
    algorithms: {
      search: useCallback(async (args = {}) => {
        await requireThingtimeCapability('api.algorithms-search', '1.0.0');
        return getJson(`/api/v1/algorithms/search${toQuery(args)}`);
      }, []),
      list: useCallback(async () => {
        await requireAccountCollectionCapability('api.algorithms');
        return getJson('/api/v1/algorithms');
      }, []),
      // share-link preview (identity + training size only, never weights)
      getShared: useCallback(
        async (args) => getJson(`/api/v1/algorithms/shared?id=${encodeURIComponent(args?.id || '')}`),
        []
      ),
      create: useCallback(
        async (args) => {
          const { name, emoji, branchFrom, events, description, filter } = args;
          await requireAccountCollectionCapability('api.algorithms');
          // an older server would save the algorithm without its filter
          if (filter !== undefined) await requireThingtimeCapability('api.algorithms', '1.3.0');
          return asyncFetcher.submit({ name, emoji, branchFrom, events, description, filter }, { action: '/api/v1/algorithms' });
        },
        [asyncFetcher]
      ),
      update: useCallback(
        async (args) => {
          await requireAccountCollectionCapability('api.algorithms-update');
          if (args?.filter !== undefined) await requireThingtimeCapability('api.algorithms-update', '1.3.0');
          return asyncFetcher.submit({ id: args?.id, name: args?.name, emoji: args?.emoji, shared: args?.shared, listed: args?.listed, description: args?.description, filter: args?.filter }, { action: '/api/v1/algorithms/update' });
        },
        [asyncFetcher]
      ),
      remove: useCallback(
        async (args: { id: string }, options?: ThingRequestOptions) => {
          await requireAccountCollectionCapability('api.algorithms-delete');
          const ret = asyncFetcher.submit({ id: args?.id }, { action: '/api/v1/algorithms/delete', ...options });
          // deleting the active algorithm clears the server-side pointer —
          // refresh so the feed doesn't keep requesting a dead algorithm
          ret.then(refreshRootData).catch(() => {});
          return ret;
        },
        [asyncFetcher]
      ),
      setActive: useCallback(
        async (args) => {
          if (isDefaultAlgorithm(args?.algorithmId)) await requireThingtimeCapability('api.algorithms-active', '1.1.0');
          const ret = asyncFetcher.submit({ algorithmId: args?.algorithmId ?? null }, { action: '/api/v1/algorithms/active' });
          ret.then(refreshRootData).catch(() => {});
          return ret;
        },
        [asyncFetcher]
      ),
      track: useCallback(
        async (args) => {
          await requireAccountCollectionCapability('api.algorithms-track');
          return asyncFetcher.submit({ algorithmId: args?.algorithmId, events: args?.events }, { action: '/api/v1/algorithms/track' });
        },
        [asyncFetcher]
      )
    },
    social: {
      // counts + viewer relationship state for a profile ({ username | userId })
      relationships: useCallback(async (args) => getJson(`/api/v1/users/relationships${toQuery(args)}`), []),
      // paged lists: { username | userId, type: followers|following|friends|requests, limit, before }
      connections: useCallback(async (args) => getJson(`/api/v1/users/connections${toQuery(args)}`), []),
      // toggle (or explicitly set with follow: boolean) a one-way follow
      follow: useCallback(
        async (args) =>
					asyncFetcher.submit({ userId: args?.userId, username: args?.username, follow: args?.follow }, { action: '/api/v1/users/follow' }),
        [asyncFetcher]
      ),
      // friendship state machine: intent request|cancel|accept|decline|unfriend
      friend: useCallback(
        async (args) =>
					asyncFetcher.submit({ userId: args?.userId, username: args?.username, intent: args?.intent }, { action: '/api/v1/users/friend' }),
        [asyncFetcher]
      )
    },
    users: {
      // badges beside people's names: list is public; candidates/assign/unassign
      // are admin only; setVisibility is the recipient's own choice
      badges: {
        list: useCallback(async (args: { userIds: string[]; includeHidden?: boolean }) => listUserBadges(args, character ? { characterId: character.id } : undefined), [character]),
        candidates: useCallback(
          async (args: { q?: string; cursor?: string }): Promise<UserBadgeCandidatesResponse> => {
            await requireThingtimeCapability('api.user-badges', '1.1.0');
            return getJson(`/api/v1/users/badges${toQuery({ ...args, candidates: 1 })}`);
          },
          [getJson]
        ),
        assign: useCallback(
          async (args: { userId?: string; username?: string; badgeId: string }) => {
            await requireThingtimeCapability('api.user-badges', '1.0.0');
            return asyncFetcher.submit({ ...args, action: 'assign' }, { action: '/api/v1/users/badges', errorContext: 'assign the badge' });
          },
          [asyncFetcher]
        ),
        unassign: useCallback(
          async (args: { userId?: string; username?: string; badgeId?: string; id?: string }) => {
            await requireThingtimeCapability('api.user-badges', '1.0.0');
            return asyncFetcher.submit({ ...args, action: 'unassign' }, { action: '/api/v1/users/badges', errorContext: 'remove the badge' });
          },
          [asyncFetcher]
        ),
        setVisibility: useCallback(
          async (args: { id: string; hidden: boolean }) => {
            await requireThingtimeCapability('api.user-badges', '1.0.0');
            return asyncFetcher.submit({ ...args, action: 'visibility' }, { action: '/api/v1/users/badges', errorContext: 'change your badge' });
          },
          [asyncFetcher]
        )
      }
    },
    notifications: {
      list: useCallback(async (args?: Record<string, unknown>) => {
        if (args?.history) await requireThingtimeCapability('api.notifications-list', args.id ? DONT_SHOW_AGAIN_LINK_REQUIREMENTS['api.notifications-list'] : '1.4.0');
        return getJson(`/api/v1/notifications${toQuery(args)}`);
      }, []),
      markRead: useCallback(
				async (args) => asyncFetcher.submit(args?.all ? { all: true } : { ids: args?.ids }, { action: '/api/v1/notifications/read' }),
        [asyncFetcher]
      ),
      settings: {
        get: useCallback(async () => getJson('/api/v1/notifications/settings'), []),
				set: useCallback(async (args) => asyncFetcher.submit({ prefs: args?.prefs }, { action: '/api/v1/notifications/settings' }), [asyncFetcher])
      }
    },
    profile: {
      get: useCallback(async (args) => getJson(`/api/v1/users/profile${toQuery(args)}`), []),
      // day-bucketed viewer-visible thing counts for the profile heatmap ({ username })
      activity: useCallback(async (args) => getJson(`/api/v1/users/activity${toQuery(args)}`), []),
      // public people search (the /search People rail)
      search: useCallback(async (args) => getJson(`/api/v1/users/search${toQuery(args)}`), []),
      update: useCallback(
        async (args) => {
					const body: Record<string, unknown> = {};
					for (const key of [
						'displayName',
						'bio',
						'avatarUrl',
						'bannerUrl',
						'avatarAttachmentId',
						'bannerAttachmentId',
						'avatarPresentation',
						'bannerPresentation',
						'avatarPresentationSource',
						'bannerPresentationSource',
						'birthday',
						'hideEmailOnProfile',
						'viewReporting'
					] as const) {
						if (Object.prototype.hasOwnProperty.call(args || {}, key)) body[key] = args?.[key];
					}
					if ('viewReporting' in body) await requireThingtimeCapability('api.users-profile', VIEW_STATS_REQUIREMENTS['api.users-profile']);
					else if ('avatarPresentation' in body || 'bannerPresentation' in body) await requireThingtimeCapability('api.users-profile', '1.2.0');
					const ret = asyncFetcher.submit(body, { action: '/api/v1/users/profile' });
          ret.then(refreshRootData).catch(() => {});
          return ret;
        },
        [asyncFetcher]
      )
    },
    themes: {
      list: useCallback(async () => getJson('/api/v1/themes'), []),
      getShared: useCallback(async (args) => getJson(`/api/v1/themes/shared?id=${encodeURIComponent(args?.id || '')}`), []),
      // public gallery list (no id → every public theme, newest first). The
      // arg is optional: callers that want the server default call this with
      // no arguments at all.
      listShared: useCallback(
        async (args?: { limit?: number }) =>
          getJson(`/api/v1/themes/shared${args?.limit ? `?limit=${encodeURIComponent(args.limit)}` : ''}`),
        []
      ),
      save: useCallback(
        async (args) => {
          const { id, name, theme, visibility } = args;
          await requireThingtimeCapability('api.themes', THEME_CAPABILITY_REQUIREMENTS['api.themes']);
          return asyncFetcher.submit({ id, name, theme, visibility }, { action: '/api/v1/themes' });
        },
        [asyncFetcher]
      ),
      remove: useCallback(async (args: { id: string }, options?: ThingRequestOptions) => asyncFetcher.submit({ id: args?.id }, { action: '/api/v1/themes/delete', ...options }), [asyncFetcher]),
      setActive: useCallback(
        async (args) => {
          const ret = asyncFetcher.submit({ themeId: args?.themeId ?? null }, { action: '/api/v1/themes/active' });
          ret.then(refreshRootData).catch(() => {});
          return ret;
        },
        [asyncFetcher]
      )
    },
    schemas: {
      list: useCallback(async () => getJson('/api/v1/schemas'), []),
      get: useCallback(async (id) => getJson(`/api/v1/schemas${toQuery({ id })}`), []),
      // paginated UGC schema browsing — { q, sort, cursor, limit, library, mine }
      browse: useCallback(async (args) => getJson(`/api/v1/schemas/browse${toQuery(args)}`), [])
    },
    components: {
      // paginated component browsing — { q, sort, cursor, limit, lib, category, library, mine }
      browse: useCallback(async (args) => { await requireThingtimeCapability('api.components-browse', CONTENT_EXECUTION_READ_REQUIREMENTS['api.components-browse']); return getJson(`/api/v1/components/browse${toQuery(args)}`); }, [getJson])
      // creation rides the unified path: things.create({ thingtime: ['component'], crystal })
    },
    actions: {
      // execute one action inside its capability + budget envelope.
      // The body comes from the shared pure builder rather than an inline key
      // list: `source` is a security control (it narrows server-side
      // resolution to actions the viewer owns — execute.ts ownedOnly), and an
      // inline list silently dropped it, disarming the delegated ttAction
      // path in every browser while the API-level battery stayed green.
      run: useCallback(async (args, options?: { signal?: AbortSignal }) => {
        const actor = actionActor.current;
        const expectedPlane = planeRef.current;
        const origin = window.location.origin;
        await requireSharedContentCapability('api.actions-run', { expectedApiOrigin: origin });
        if (actionActor.current !== actor) throw new Error('The active account changed. Run the action again.');
        const response = await asyncFetcher.submit(buildActionRunBody({ ...args, execution: 'browser' }), { action: '/api/v1/actions/run', expectedActor: actor, expectedDataPlane: expectedPlane, signal: options?.signal });
        const retained = await retainActionOutcomeRecovery(response, actor, expectedPlane, recovery => enqueueActionOutcomeRecovery(origin, recovery));
        if (actionActor.current !== actor) throw new Error('The account changed during the Action request. Check History in the original account before running it again.');
        if (planeRef.current !== expectedPlane) throw new Error('The database changed during the Action request. Check History in the original database before running it again.');
        options?.signal?.throwIfAborted();
        return finishBrowserAction(retained, createBrowserActionHost(() => actionActor.current, undefined, undefined, args?.source === 'activation' ? {
          signal: options?.signal, expectedDataPlane: expectedPlane, currentDataPlane: () => planeRef.current
        } : undefined, typeof args?.page === 'string' ? args.page : undefined));
      }, [asyncFetcher]),
      // your own run records — { action, limit }
      runs: useCallback(async (args) => getJson(`/api/v1/actions/runs${toQuery(args)}`), []),
      // what other people's runs of your Action may touch
      runScope: {
        get: useCallback(async (args: { action: string }, options?: ThingRequestOptions) => {
          await requireThingtimeCapability('api.actions-run-scope', '2.0.0', options?.expectedApiOrigin);
          return getJson(`/api/v1/actions/run-scope${toQuery(args)}`, options);
        }, [getJson]),
        save: useCallback(async (args: { action: string; program: string; expectedRevision: string | null; scope: RunScope; load?: boolean; keep?: boolean }, options?: ThingRequestOptions) => {
          await requireThingtimeCapability('api.actions-run-scope', '2.0.0', options?.expectedApiOrigin);
          return asyncFetcher.submit(args, { ...options, action: '/api/v1/actions/run-scope', ownerEdit: await usedPartsHash([{ id: args.action, hash: args.program }]), errorContext: 'save run access' });
        }, [asyncFetcher])
      }
      // creation rides the unified path: things.create({ thingtime: ['action'], crystal })
    },
    waitlist: {
      join: useCallback(async (args) => asyncFetcher.submit({ email: args?.email }, { action: '/api/v1/waitlist' }), [asyncFetcher])
    }
  };

  const backupWorkspaceRequest = useCallback(async (query: Record<string, unknown> | null, command: BackupWorkspaceCommand | null, options: ThingRequestOptions) => {
    const identity = rootIdentity.read();
    const actor = actionActor.current;
    const origin = options?.expectedApiOrigin;
    const check = () => {
      options?.signal?.throwIfAborted();
      if (!actor || options?.expectedActor !== actor || options?.expectedDataPlane !== 'home' || planeRef.current !== 'home' ||
          !origin || new URL(origin).origin !== origin || identity.pending || rootIdentity.read().generation !== identity.generation ||
          actionActor.current !== actor || character) throw Error('The backup account, origin or authorization changed.');
    };
    check();
    for (const [feature, minimum] of Object.entries(BACKUP_WORKSPACE_REQUIREMENTS)) await requireThingtimeCapability(feature, minimum, origin);
    check();
    const payload = command?.action === 'review' ? { ...command, selection: { snapshotId: command.selection.snapshotId, sourceRootId: command.selection.sourceRootId, destination: { id: command.selection.destination.id, revision: command.selection.destination.revision } } } : command;
    const result = payload ? await asyncFetcher.submit(payload, { ...options, action: BACKUP_WORKSPACE_PATH, errorContext: 'manage this backup operation' }) :
      await getJson(BACKUP_WORKSPACE_PATH + toQuery(query!), options);
    check();
    if (result?.ok !== true) throw Error('The backup response is unavailable or changed.');
    return result;
  }, [asyncFetcher, getJson, character]);
  const getBackupWorkspaceCatalog = useCallback((query: { snapshotCursor?: string; jobCursor?: string }, options: ThingRequestOptions): Promise<BackupWorkspaceCatalog & { ok: true }> =>
    backupWorkspaceRequest({ ...query, view: 'catalog' }, null, options), [backupWorkspaceRequest]);
  const getBackupWorkspaceEntries = useCallback((query: { id: string; cursor?: string }, options: ThingRequestOptions): Promise<BackupWorkspacePage<BackupWorkspaceEntry> & { ok: true }> =>
    backupWorkspaceRequest({ ...query, view: 'snapshot' }, null, options), [backupWorkspaceRequest]);
  const getBackupWorkspaceJob = useCallback((query: { id: string }, options: ThingRequestOptions): Promise<{ ok: true; job: BackupJobView }> =>
    backupWorkspaceRequest({ ...query, view: 'job' }, null, options), [backupWorkspaceRequest]);
  const getBackupWorkspaceReview = useCallback((query: { id: string }, options: ThingRequestOptions): Promise<{ ok: true; review: BackupWorkspaceReview }> =>
    backupWorkspaceRequest({ ...query, view: 'review' }, null, options), [backupWorkspaceRequest]);
  const sendBackupWorkspaceCommand = useCallback((command: BackupWorkspaceCommand, options: ThingRequestOptions): Promise<{ ok: true; job: BackupJobView }> =>
    backupWorkspaceRequest(null, command, options), [backupWorkspaceRequest]);
  // Diagnostics remain owner-private and home-pinned, including a desktop
  // renderer whose selected authenticated API is a different origin.
  const deviceDiagnosticsRequest = useCallback(async (query: Record<string, string> | null, command: Record<string, unknown> | null, options: ThingRequestOptions) => {
    const identity = rootIdentity.read(), actor = actionActor.current, origin = options.expectedApiOrigin;
    const check = () => {
      options.signal?.throwIfAborted();
      if (!actor || options.expectedActor !== actor || actionActor.current !== actor || character || options.expectedDataPlane !== 'home' || planeRef.current !== 'home' ||
        !origin || new URL(origin).origin !== origin || identity.pending || rootIdentity.read().generation !== identity.generation) throw new DeviceDebugScopeError();
    };
    check();
    try {
      await requireActiveThingtimeCapability('api.devices-diagnostics', DEVICE_DIAGNOSTIC_REQUIREMENTS['api.devices-diagnostics'], origin);
      check();
      return command ? await asyncFetcher.submit(command, { ...options, action: '/api/v1/devices/diagnostics', errorContext: 'manage private device activity' }) :
        await getJson('/api/v1/devices/diagnostics' + toQuery(query || {}), options);
    } finally { check(); }
  }, [asyncFetcher, getJson, character]);
  const ret = { v1, getBackupWorkspaceCatalog, getBackupWorkspaceEntries, getBackupWorkspaceJob, getBackupWorkspaceReview, sendBackupWorkspaceCommand, deviceDiagnosticsRequest };

  return ret;
}
