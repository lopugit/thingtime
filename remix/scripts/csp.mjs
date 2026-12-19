import { builtPlatformScriptHash } from './platform-runtime.mjs';

// Single source of truth for the Content-Security-Policy.
//
// Consumed by:
// - scripts/patch-vercel-output.mjs  → production headers in .vercel/output/config.json
// - vite.config.ts                   → dev-server headers (dev variant)
// - scripts/verify-vercel-output.mjs → build-time assertions
//
// The application policy deliberately has NO 'unsafe-eval': persisted-state
// function revival was removed from ThingtimeProvider and Commander
// assignments use a data-literal parser. Opt-in smarts scoped-eval modes remain
// blocked by this policy. The repo-controlled
// design prototypes have a narrowly scoped
// compatibility policy below because their generated runtime compiles templates
// with Function; that exception never applies to the application shell.
//
// External hosts:
// - cdn.jsdelivr.net       @monaco-editor/react default loader (scripts, css, fonts)
// - fonts.googleapis.com   Google Fonts stylesheet (index.html)
// - fonts.gstatic.com      Google Fonts font files
// - va.vercel-scripts.com  @vercel/analytics debug script (dev; harmless in prod)
// User content (posts, avatars, audio) may reference arbitrary https URLs, so
// img-src / media-src allow https:. frame-src allows 'self' (docs
// design-bundle previews) plus the exact click-to-load media players listed in
// app/utils/linkPreview/embedOrigins.mjs — never a wildcard or https:.

import { FIRST_PARTY_SSO_HUB_ORIGINS } from '../app/components/Account/ssoHubOrigins.mjs';
import { LINK_PREVIEW_FRAME_ORIGINS } from '../app/utils/linkPreview/embedOrigins.mjs';

// The virtual-hosted S3 endpoint the signed part/content URLs use. Mirrors
// api/utils/attachments/config.ts (getPrivateS3Config) without importing
// server code into this build-time script.
const privateS3Origin = () => {
	const bucket = String(process.env.THINGTIME_PRIVATE_S3_BUCKET || '').trim();
	const region = String(process.env.THINGTIME_PRIVATE_S3_REGION || '').trim();
	if (bucket && region) return `https://${bucket}.s3.${region}.amazonaws.com`;
	return `https://*.s3.${region || 'ap-southeast-2'}.amazonaws.com`;
};

const directives = ({ dev = false } = {}) => ({
	'default-src': ["'self'"],
	'script-src': [
		"'self'",
		'https://cdn.jsdelivr.net',
		'https://va.vercel-scripts.com',
		// Native property maps: fixed Google SDK hosts; no inline/eval exception.
		'https://maps.googleapis.com',
		'https://maps.gstatic.com',
		// srcdoc inherits this policy. Authorize only the exact shipped renderer,
		// already permitted as a same-origin external script. Never arbitrary
		// inline code, blob scripts, eval, or caller-supplied program source.
		...(!dev && builtPlatformScriptHash() ? [builtPlatformScriptHash()] : []),
		// Dev only: @vitejs/plugin-react injects an inline react-refresh preamble.
		...(dev ? ["'unsafe-inline'"] : [])
	],
	// Emotion/Chakra inject inline <style> tags at runtime; 'unsafe-inline' for
	// styles is required until style nonces/hashes are wired through Emotion.
	'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com', 'https://cdn.jsdelivr.net'],
	'font-src': ["'self'", 'data:', 'https://fonts.gstatic.com', 'https://cdn.jsdelivr.net'],
	'img-src': ["'self'", 'data:', 'blob:', 'https:'],
	'media-src': ["'self'", 'data:', 'blob:', 'https:'],
	'connect-src': [
		"'self'",
		// AutoLoginPopup uses the selected data environment's first-party hub
		// for FedCM even on foreign preview origins. Chrome checks its config
		// and endpoint requests against this page's connect-src. Both built-in
		// authorities can be selected independently of the deployment URL;
		// custom hub overrides must still satisfy the deployed policy.
		...FIRST_PARTY_SSO_HUB_ORIGINS,
		// Opt-in incoming mail uses a token-paired loopback adapter. Keep this
		// fixed origin; never permit arbitrary localhost ports or network hosts.
		'http://127.0.0.1:17879',
		'https://cdn.jsdelivr.net',
		// Direct-to-S3 attachment uploads: the composer PUTs signed multipart
		// parts straight at the private bucket (attachments/privateS3), so the
		// bucket origin must be connectable or every upload dies at the browser
		// with "The file could not reach storage." Exact origin when the build
		// env carries the bucket config; regional wildcard fallback otherwise
		// (local/preview builds without the sensitive env).
		privateS3Origin(),
		// Opt-in direct voice uses a provider-minted short-lived credential.
		// Keep production scoped to the one supported realtime host; never
		// allow arbitrary wss: origins or user-supplied provider URLs here.
		'wss://api.x.ai',
		'https://maps.googleapis.com',
		'https://mapsresources-pa.googleapis.com',
		'https://maps.gstatic.com',
		'https://csi.gstatic.com',
		// The native map SDK and stylesheet are self-hosted by Vite. Mapbox GL JS
		// fetches styles, tiles, glyphs and telemetry from these service origins.
		'https://api.mapbox.com',
		'https://events.mapbox.com',
		// Dev only: Vite HMR websocket (separate port) + analytics debug beacons.
		...(dev ? ['ws:', 'wss:', 'https://va.vercel-scripts.com'] : [])
	],
	'worker-src': ["'self'", 'blob:'],
	// Link-preview players (YouTube, Vimeo, …) load only after the viewer
	// presses play, rebuilt from a parsed provider id (mediaProviders.ts).
	'frame-src': ["'self'", ...LINK_PREVIEW_FRAME_ORIGINS],
	'object-src': ["'none'"],
	'base-uri': ["'self'"],
	'form-action': ["'self'"]
});

const serialize = (dirs) =>
	Object.entries(dirs)
		.map(([name, values]) => `${name} ${values.join(' ')}`)
		.join('; ');

export const buildCsp = (opts = {}) => serialize(directives(opts));

export const prodCsp = buildCsp();
export const devCsp = buildCsp({ dev: true });

// The Limitless MCP Lab embeds the exact, server-served MCP App HTML in a
// sandboxed srcdoc iframe. srcdoc inherits the parent document's CSP, so the
// review app's one inline module needs an exact hash on this route. Keep the
// exception hash-only: never broaden the application policy with
// 'unsafe-inline'. pluginLimitlessCore.test.ts proves this hash still matches
// renderThingtimeMcpUi() whenever the embedded app changes.
export const mcpLabScriptHash = "'sha256-u2nxr8dImPCLSxjUCevujlU4SLEOkXAjG27WMv0X58w='";
export const mcpLabCsp = serialize({
	...directives(),
	'script-src': [...directives()['script-src'], mcpLabScriptHash]
});

// The static prototype bundles under /docs/design-bundles are repo-controlled
// generated pages. Their Design Components runtime compiles templates with
// Function and loads pinned React/Babel UMD assets from unpkg, so this path gets
// a narrowly scoped compatibility exception. Do not reuse it for app routes.
export const designBundlesCsp = serialize({
	...directives(),
	'script-src': ["'self'", "'unsafe-inline'", "'unsafe-eval'", 'https://unpkg.com'],
	'connect-src': ["'self'", 'https://unpkg.com'],
	// Opaque-origin sandbox: generated runtime code cannot reach Thingtime's
	// cookies/storage even when a prototype is opened directly. Static bundle
	// responses expose CORS so relative component fetches still work.
	sandbox: ['allow-scripts', 'allow-forms', 'allow-modals', 'allow-popups', 'allow-downloads']
});

// /authorize must additionally never render inside a frame (UI-redress
// hardening) — same policy plus frame-ancestors 'none'.
export const authorizeCsp = `${prodCsp}; frame-ancestors 'none'`;

// Dedicated opaque-origin document for opted-in library demos. The app shell
// keeps its original policy. No credentials, same-origin fetches, navigation,
// popups, forms or top-level access are granted to downloaded packages.
export const librarySandboxCsp = serialize({
  'default-src': ["'none'"],
  'script-src': ["'self'", "'unsafe-inline'", 'https://esm.sh', 'blob:'],
  'worker-src': ['blob:'],
  'connect-src': ['https://esm.sh', 'https://api.github.com', 'https://api.open-meteo.com', 'https://pokeapi.co', 'https://jsonplaceholder.typicode.com', 'https://openlibrary.org', 'https://hacker-news.firebaseio.com', 'https://rickandmortyapi.com', 'https://api.tvmaze.com'],
  'style-src': ["'unsafe-inline'"], 'img-src': ['data:', 'blob:'], 'font-src': ['data:'],
  'frame-src': ["'self'"], 'base-uri': ["'none'"], 'form-action': ["'none'"], sandbox: ['allow-scripts']
});

// Official map SDKs in a separate opaque-origin document, with per-provider
// srcdoc policies further restricting this union. No account cookies/storage.
export const librarySdkCsp = serialize({
 'default-src': ["'none'"],
 'script-src': ["'self'", "'unsafe-inline'", "'unsafe-eval'", 'blob:', 'https://api.mapbox.com', 'https://maps.googleapis.com', 'https://maps.gstatic.com'],
 'connect-src': ['https://api.mapbox.com', 'https://events.mapbox.com', 'https://*.googleapis.com', 'https://*.gstatic.com', 'https://*.google.com', 'data:', 'blob:'],
 'style-src': ["'unsafe-inline'", 'https://api.mapbox.com', 'https://fonts.googleapis.com'],
 'img-src': ['data:', 'blob:', 'https://api.mapbox.com', 'https://*.googleapis.com', 'https://*.gstatic.com', 'https://*.google.com', 'https://*.googleusercontent.com'],
 'font-src': ['data:', 'https://fonts.gstatic.com'], 'worker-src': ['blob:'],
 'frame-src': ["'self'"], 'base-uri': ["'none'"], 'form-action': ["'none'"], sandbox: ['allow-scripts']
});

// Generic Web Platform runtime: no application authority or network. Compiled
// declarative JavaScript is a terminable Blob worker, never eval in the app.
// allow-forms enables native validation/submit events; form-action still denies
// navigation. The embedding component additionally requires allowFormEvents.
export const platformRuntimeCsp = serialize({
 'default-src': ["'none'"], 'script-src': ["'self'", 'blob:'],
 'worker-src': ['blob:'], 'connect-src': ['data:', 'blob:'],
 'style-src': ["'unsafe-inline'"], 'img-src': ['data:', 'blob:'],
 'media-src': ['data:', 'blob:'], 'font-src': ['data:'],
 'base-uri': ["'none'"], 'form-action': ["'none'"], sandbox: ['allow-scripts', 'allow-forms']
});

// Drafts have an opaque origin: even an already signed-in browser cannot read
// account cookies/storage. Only the shipped classic script loads; no data egress.
export const draftPreviewCsp = "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'none'; img-src 'none'; font-src 'none'; media-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; sandbox allow-scripts allow-downloads";

// Trusted secure-context WebCodecs worker. No authored scripts, child workers,
// remote codec imports or network requests are permitted in this worker.
export const mediaWorkerCsp = serialize({
 'default-src': ["'none'"], 'script-src': ["'self'", "'wasm-unsafe-eval'"],
 'connect-src': ["'none'"], 'worker-src': ["'none'"]
});
