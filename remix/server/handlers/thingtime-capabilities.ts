import { nativeHomeCapabilitySnapshot } from '../utils/nativeHomeCapabilities';
import { defineHandler } from 'nitro/h3';

import {
  THINGTIME_CAPABILITY_MANIFEST_PATH,
  thingtimeCapabilityManifest
} from '../../app/api/utils/capabilities/thingtimeCapabilities';
import { pilotBuild } from '../../app/api/utils/deployment/pilotBuild';
import { getRequestOrigin } from '../../app/api/utils/health/statusTarget';

export default defineHandler(async (event) => {
  const method = event.req.method.toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
  }
  const origin = getRequestOrigin(event.req);
  const availability = await nativeHomeCapabilitySnapshot(origin);
  const body = method === 'HEAD' ? null : JSON.stringify(thingtimeCapabilityManifest(origin, availability));
  return new Response(body, {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      // Alias ownership is mutable. A CDN/browser must not pin an old owner.
      'Cache-Control': 'private, no-store',
      'Access-Control-Allow-Origin': '*',
      'X-Thingtime-Capability-Manifest': THINGTIME_CAPABILITY_MANIFEST_PATH
    }
  });
};

export default defineHandler(event => capabilityManifestResponse(event.req));
