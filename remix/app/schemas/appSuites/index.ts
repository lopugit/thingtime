import { deviceScriptsSuite } from './deviceScripts';
import { macMenuBarSuite } from './macMenuBar';
// The installable APP suites — whole apps rebuilt as behaviour suites
// (schemas + components + actions + data + pages). Importing this module
// registers them, so every consumer that materialises, seeds, installs, or
// lists suites imports from HERE and iterates ALL_SUITES: the demo originals
// keep `demo-` slugs, the apps get `app-` slugs (behaviourSuites.suiteSlug).

import { BEHAVIOUR_SUITES, registerAppSuite, type BehaviourSuite } from '../behaviourSuites.ts';
import { pokeworldSuite } from './pokeworld.ts';
import { starsalignSuite } from './starsalign.ts';
import { dustedSuite } from './dusted.ts';
import { thingmonSuite } from './thingmon.ts';
import { snapquestSuite } from './snapquest.ts';
import { branchwoodSuite } from './branchwood.ts';
import { webStandardsSuite } from './webStandards';
import { mediaToolsSuite } from './mediaTools';
import { gardenSuite } from './garden.ts';
import { agentTasksSuite } from './agentTasks';
import { thingtimeSuite } from './thingtime';

registerAppSuite(pokeworldSuite);
registerAppSuite(starsalignSuite);
registerAppSuite(dustedSuite);
registerAppSuite(thingmonSuite);
registerAppSuite(snapquestSuite);
registerAppSuite(branchwoodSuite);
registerAppSuite(gardenSuite);
registerAppSuite(webStandardsSuite);
registerAppSuite(agentTasksSuite);
registerAppSuite(macMenuBarSuite);
registerAppSuite(deviceScriptsSuite);
registerAppSuite(mediaToolsSuite);
registerAppSuite(thingtimeSuite);

export const APP_SUITE_LIST: BehaviourSuite[] = [pokeworldSuite, starsalignSuite, dustedSuite, thingmonSuite, snapquestSuite, branchwoodSuite, gardenSuite, webStandardsSuite, agentTasksSuite, mediaToolsSuite, macMenuBarSuite, deviceScriptsSuite, thingtimeSuite];

export const ALL_SUITES: BehaviourSuite[] = [...BEHAVIOUR_SUITES, ...APP_SUITE_LIST];

export { pokeworldSuite, starsalignSuite, dustedSuite, thingmonSuite, snapquestSuite, branchwoodSuite, gardenSuite };
