import {
  buildGetLayerRequest,
  getLayerErrorResponse,
  getLayerRefusedFamily,
  getLayerTargetPath,
  GET_LAYER_RESPONSE_HEADERS,
  parseGetLayerPayload,
  resolveGetLayerMethod,
  sanitizeGetLayerResponse
} from './getLayer';

// Runtime glue for the -get layer (see getLayer.ts for the contract). The
// runtime supplies route discovery and its own dispatcher, so the rebuilt
// request runs through exactly the same pipeline as a direct call — including
// fallback proxying, data-plane selection and error logging.

export type GetLinkTokenCheck = { ok: true } | { ok: false; status: number; error: string };

export type ServeGetLayerInput = {
  request: Request;
  /** Registry path without `/api/`, ending in `-get`. */
  path: string;
  signal?: AbortSignal;
  routeExists: (targetPath: string) => boolean;
  routeHasLoader: (targetPath: string) => Promise<boolean>;
  dispatch: (request: Request, targetPath: string) => Promise<Response>;
  /** Validates payload.token without spending a use. Injectable for tests. */
  checkToken?: (token: string) => Promise<GetLinkTokenCheck>;
};

const defaultCheckToken = async (token: string): Promise<GetLinkTokenCheck> => {
  const { checkGetLinkToken } = await import('../auth/patTokens');
  return checkGetLinkToken(token);
};

export const serveGetLayer = async ({ request, path, signal, routeExists, routeHasLoader, dispatch, checkToken = defaultCheckToken }: ServeGetLayerInput): Promise<Response> => {
  const incoming = request.method.toUpperCase();
  if (incoming === 'OPTIONS') {
    return new Response(null, { status: 204, headers: { ...GET_LAYER_RESPONSE_HEADERS, Allow: 'GET, HEAD, OPTIONS', 'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS' } });
  }
  if (incoming !== 'GET' && incoming !== 'HEAD') {
    return getLayerErrorResponse({ status: 405, code: 'method_not_allowed', error: 'The -get layer only speaks GET — use the normal route for other verbs.' }, { Allow: 'GET, HEAD, OPTIONS' });
  }

  const targetPath = getLayerTargetPath(path);
  if (!targetPath || !routeExists(targetPath)) {
    return getLayerErrorResponse({ status: 404, code: 'not_found', error: 'Lopu looked everywhere and found no such endpoint 🤷‍♂️' });
  }
  const refused = getLayerRefusedFamily(targetPath);
  if (refused) {
    return getLayerErrorResponse({
      status: 403,
      code: 'get_layer_refused',
      error: 'This endpoint handles passwords, sign-in ceremonies or other raw credentials, so it is not available through GET links. Use its normal route.'
    });
  }

  const url = new URL(request.url);
  const parsed = parseGetLayerPayload(url.searchParams.get('payload'));
  if (parsed.ok === false) return getLayerErrorResponse(parsed);
  const { payload } = parsed;

  if (payload.token) {
    const check = await checkToken(payload.token);
    if (check.ok === false) return getLayerErrorResponse({ status: check.status, code: check.status === 403 ? 'token_not_get_enabled' : 'invalid_token', error: check.error });
  }

  const method = resolveGetLayerMethod(payload, await routeHasLoader(targetPath));
  const forwarded = buildGetLayerRequest({ url, headers: request.headers, targetPath, payload, method, signal });
  const response = await dispatch(forwarded, targetPath);
  return sanitizeGetLayerResponse(response, targetPath, method, incoming === 'HEAD');
};
