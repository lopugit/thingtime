import { fileURLToPath } from 'node:url';
import { APPLE_APP_ASSOCIATION_PATH } from './app/api/utils/auth/appleAppAssociation';
import { selectPilotBuild } from './app/api/utils/deployment/pilotBuild';
import { defineNitroConfig } from 'nitro/config';
import { generateRoutePreviews } from './scripts/generate-route-previews.mjs';

import { apiV1DocsRouteKeys, apiV1GetRouteKeys, apiV1RouteKeys } from './app/docs/apiDocs.ts';
import {
  CHATGPT_AUTHORIZATION_SERVER_METADATA_PATH,
  CHATGPT_CAPABILITY_MANIFEST_PATH,
  CHATGPT_PROTECTED_RESOURCE_METADATA_PATH
} from './app/api/utils/chatgpt/pluginCore.ts';
import { THINGTIME_CAPABILITY_MANIFEST_PATH } from './app/api/utils/capabilities/thingtimeCapabilities.ts';
import { ROBOTS_PATH, SITEMAP_PATH } from './app/api/utils/seo/sitemapCore.ts';

// Extract the actual browser route tree without importing/executing its pages.
generateRoutePreviews();

const publicDir = fileURLToPath(new URL('./dist', import.meta.url));
const embedDir = fileURLToPath(new URL('./dist/embed', import.meta.url));
const designDocsDir = fileURLToPath(new URL('../docs/design', import.meta.url));

const apiHandler = './server/routes/api/[...].ts';
const chatGptDiscoveryHandler = './server/routes/chatgpt-discovery.ts';
const thingtimeCapabilitiesHandler = './server/handlers/thingtime-capabilities.ts';
// Each documented route also has a `-get` twin (app/api/utils/http/getLayer.ts).
const apiRoutes = [...apiV1RouteKeys, ...apiV1DocsRouteKeys, ...apiV1GetRouteKeys];
const desktopMiddleware = /^node[_-]middleware$/.test(process.env.NITRO_PRESET ?? '');

export default defineNitroConfig({
  serverDir: 'server',
  replace: { __THINGTIME_DEPLOYMENT_PILOT__: JSON.stringify(selectPilotBuild(process.env)) },
  // Electron owns the HTTP socket; Nitro's middleware preset assumes another
  // host serves public assets unless explicitly enabled. Keep cloud defaults.
  ...(desktopMiddleware ? { serveStatic: true } : {}),
  // Keep the Windows N-API addon on disk instead of feeding its .node file to
  // Rolldown's JavaScript loader. The desktop build stages the host package.
  ...(desktopMiddleware && process.platform === 'win32' ? { rolldownConfig: { external: ['@resvg/resvg-js'] } } : {}),
  modules: ['workflow/nitro'],
  compatibilityDate: '2026-07-02',
  // Browser image engines can be reached through shared schema imports. Do not
  // instantiate their WASM while the API runner is starting.
  wasm: { lazy: true },
  routes: {
    ...Object.fromEntries(apiRoutes.map((route) => [`/api/${route}`, apiHandler])),
    [THINGTIME_CAPABILITY_MANIFEST_PATH]: thingtimeCapabilitiesHandler,
    [`${THINGTIME_CAPABILITY_MANIFEST_PATH}-docs`]: apiHandler,
    '/social-card-docs': apiHandler,
    [APPLE_APP_ASSOCIATION_PATH]: './server/handlers/apple-app-association.ts',
    [`${APPLE_APP_ASSOCIATION_PATH}-docs`]: './server/routes/api/[...].ts',
    // Crawler discovery lives at the well-known root paths; their -docs twins
    // are served by the API catch-all like every other documented endpoint.
    [ROBOTS_PATH]: './server/handlers/robots.ts',
    [`${ROBOTS_PATH}-docs`]: './server/routes/api/[...].ts',
    [SITEMAP_PATH]: './server/handlers/sitemap.ts',
    [`${SITEMAP_PATH}-docs`]: './server/routes/api/[...].ts',
    [CHATGPT_PROTECTED_RESOURCE_METADATA_PATH]: chatGptDiscoveryHandler,
    [CHATGPT_AUTHORIZATION_SERVER_METADATA_PATH]: chatGptDiscoveryHandler,
    [CHATGPT_CAPABILITY_MANIFEST_PATH]: chatGptDiscoveryHandler
  },
  // One key: a duplicate `serverAssets` literal silently dropped the shell
  // mount (the last key wins), leaving the page route on its client fallback.
  serverAssets: [
    // The Vite shell copied by sync:nitro-template. Nitro's default assets:server
    // mount resolves to <rootDir>/assets (which does not exist here), so the page
    // catch-all reads the shell through this explicit assets:shell mount instead.
    { baseName: 'shell', dir: 'server/assets' },
    {
      baseName: 'client',
      dir: publicDir,
      pattern: 'index.html'
    }
  ],
  publicAssets: [
    {
      baseURL: '/embed',
      dir: embedDir,
      // The SDK uses a stable copy-paste URL; revalidate it frequently so an
      // old browser cache cannot pin an incompatible protocol for a year.
      maxAge: 60 * 5
    },
    {
      baseURL: '/',
      dir: publicDir,
      maxAge: 60 * 60 * 24 * 365
    },
    {
      baseURL: '/docs/design-bundles',
      dir: designDocsDir,
      maxAge: 60 * 60
    }
  ]
});
