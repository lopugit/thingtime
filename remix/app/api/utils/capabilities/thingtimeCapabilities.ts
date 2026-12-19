import { projectRuntimeCapabilities, type NativeCapabilitySnapshot, type CapabilityOperation } from './runtimeAvailability';
import { apiEndpointDocs, apiSharedFeatureVersions } from '../../../docs/apiDocs';
import { capabilitySatisfies, THINGTIME_CAPABILITY_MANIFEST_PATH } from './capabilityContract';
import { gatewayDescriptor } from '../deployment/environmentGateway';
import { GET_LAYER_FEATURE, GET_LAYER_SUFFIX, getLayerRefusedFamily } from '../http/getLayerContract';

export { THINGTIME_CAPABILITY_MANIFEST_PATH } from './capabilityContract';

const SEMVER = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/;

// Root-path (non-/api/v1) endpoints whose `-docs` twin is also routed to the
// API catch-all in nitro.config.ts, so the manifest must list that twin too.
export const ROOT_DOCS_TWIN_IDS: ReadonlySet<string> = new Set(['apple-app-association', 'seo-robots', 'seo-sitemap', 'social-card', 'environment-gateway']);

export type ThingtimeCapabilityManifest = {
 schemaVersion: 1;
 origin: string;
 gateway: ReturnType<typeof gatewayDescriptor>;
 features: Record<string, { version: string }>;
 operations: CapabilityOperation[];
 registeredFeatures?: Record<string, { version: string }>;
 runtime?: { provider: 'sqlite'; ready: boolean };
};

export const thingtimeCapabilityManifest = (origin: string, runtime?: NativeCapabilitySnapshot): ThingtimeCapabilityManifest => {
  const normalizedOrigin = new URL(origin).origin;
  const features: Record<string, { version: string }> = Object.fromEntries([
    ['api.capabilities', { version: '1.3.0' }],
    ...Object.entries(apiSharedFeatureVersions).map(([feature, version]) => [feature, { version }]),
    ...apiEndpointDocs.map((doc) => [`api.${doc.id}`, { version: doc.featureVersion ?? '1.0.0' }])
  ]);
  for (const feature of Object.values(features)) {
    if (!SEMVER.test(feature.version)) throw new Error('Invalid API capability version');
  }
  const operations = [
    {
      feature: 'api.capabilities',
      methods: ['GET', 'HEAD', 'OPTIONS'],
      path: THINGTIME_CAPABILITY_MANIFEST_PATH
    },
    ...apiEndpointDocs.flatMap((doc) => [
      { feature: `api.${doc.id}`, methods: doc.methods, path: doc.endpoint },
      ...(doc.endpoint.startsWith('/api/v1/') || ROOT_DOCS_TWIN_IDS.has(doc.id)
        ? [{ feature: `api.${doc.id}`, methods: ['apple-app-association', 'social-card', 'environment-gateway'].includes(doc.id) ? ['GET', 'POST'] : ['GET'], path: doc.docsEndpoint }]
        : []),
      // The -get layer twin (http/getLayer.ts) of every documented v1 route,
      // except the credential-entry families it deliberately refuses.
      ...(doc.endpoint.startsWith('/api/v1/') && !getLayerRefusedFamily(doc.endpoint.replace(/^\/api\//, ''))
        ? [{ feature: GET_LAYER_FEATURE, methods: ['GET', 'HEAD', 'OPTIONS'], path: `${doc.endpoint}${GET_LAYER_SUFFIX}` }]
        : [])
    ])
  ];
  return {
    schemaVersion: 1,
    origin: normalizedOrigin,
    gateway: runtime ? null : gatewayDescriptor(),
    ...(runtime ? projectRuntimeCapabilities(features, operations, runtime) : { features, operations })
  };
};

export { capabilitySatisfies };
