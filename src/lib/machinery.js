import { functionVetoed, moduleVetoed } from './portalSettings.js';

/* Machinery is kept in CMMS 2 (Worker CMMS) and only linked to from here.

   WHICH TILES THE FC PORTAL SHOWS is the office's, on the 555 Team page:
   System Setting -> Portal View & Function has a Machinery row with a switch
   per portal, and under it Diesel Usage Record, Machine Service & Maintenance
   and Machinery breakdown. They are stored in shared_portal_settings as
   modules.machinery and actions.machinery.{fuel,service,breakdown} (the FC
   Portal column for this portal). Only an explicit OFF hides one, the rule
   every switch on that screen follows, so a database nobody has saved the
   row on shows all three. The keys are spelled in PORTAL_MODULES /
   MACHINERY_FUNCTIONS in mjm-ai-system/scan/scan_system_setting.html too.
   Change one, change the other.

   CMMS 2's own Worker CMMS setting (the Nursery row) ALSO decides: a module
   it has not ticked for the Nursery is not shown here either (machineryTiles'
   second argument), and Worker CMMS hides it too once the tile is pressed. */
export const MACHINERY_SYSTEM = 'nursery';
export const MACHINERY_BASE = 'https://mjmelon.github.io/MJM-Machinery-Portal/worker/';
export const MACHINERY_KEY = 'machinery';

/* In CMMS 2's own order: the key is its module key and the System Setting
   function key alike, the path its Worker CMMS route. */
export const MACHINERY_MODULES = [
  { key: 'fuel', path: '/app/fuel', icon: 'fuel', fg: 'text-amber-600', tint: 'bg-amber-100', titleKey: 'dash.machFuel' },
  { key: 'service', path: '/app/service', icon: 'tool', fg: 'text-sky-600', tint: 'bg-sky-100', titleKey: 'dash.machService' },
  { key: 'breakdown', path: '/app/breakdown', icon: 'warning', fg: 'text-rose-600', tint: 'bg-rose-100', titleKey: 'dash.machBreakdown' },
];

export const machineryUrl = (path) => `${MACHINERY_BASE}?from=${MACHINERY_SYSTEM}#${path}`;

/* The tiles this portal shows: none when the Machinery row is off, otherwise
   every module whose own switch is not off. No answer (company null) is no
   veto, so all three.

   AND only the modules CMMS 2's own Worker CMMS setting opens for the Nursery
   (`cmmsModules`, the keys its Nursery row ticks, handed back by
   worker-cmms-check — lib/workerCmmsAccess.js). Both sides have to allow a
   module: CMMS 2 unticking Machinery breakdown for the Nursery hides the tile
   here too. null (no answer yet, or an older CMMS 2) is no veto. */
export function machineryTiles(company, cmmsModules = null) {
  if (moduleVetoed(company, MACHINERY_KEY)) return [];
  return MACHINERY_MODULES.filter((m) =>
    !functionVetoed(company, MACHINERY_KEY, m.key) &&
    (!Array.isArray(cmmsModules) || cmmsModules.includes(m.key)));
}
