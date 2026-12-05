// Constants for the `-get` layer (see getLayer.ts). Kept dependency-free so
// the docs registry, Nitro config and browser code can import them.
export const GET_LAYER_SUFFIX = '-get';
export const GET_LAYER_FEATURE = 'api.get-layer';
export const GET_LAYER_VERSION = '1.0.0';
export const GET_LAYER_PAYLOAD_PARAM = 'payload';

// Route families whose requests carry raw credentials or belong to browser
// ceremonies (sign-in, registration, passkeys, OAuth codes, vault secrets,
// connection strings, signed webhooks). A URL is the wrong transport for those
// secrets: it lands in logs, history and referrers. They stay on their normal
// routes. Everything else answers at its -get twin.
export const GET_LAYER_REFUSED_PREFIXES = [
  'v1/auth/',
  'v1/login',
  'v1/oauth/',
  'v1/fedcm/',
  'v1/credentials/',
  'v1/passwords',
  'v1/vault/',
  'v1/mongodb/',
  'v1/deployment-links',
  'v1/integrations/',
  'v1/crypto'
] as const;

export const getLayerRefusedFamily = (targetPath: string): string | null =>
  GET_LAYER_REFUSED_PREFIXES.find((prefix) => targetPath === prefix.replace(/\/$/, '') || targetPath.startsWith(prefix)) ?? null;
