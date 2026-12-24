// Keeps a record of when the camera was really watching, so alerts can say when it wasn't.
import * as storage from "./storage.js";

const SAVE_EVERY = 5 * 60 * 1000;
const BREAK = 60 * 1000; // no look for this long means the computer slept or the page was hidden

let current = null; // { id, areas, lastLook, lastSave }

// Call after every look at the camera.
export async function note(now, areaNames) {
  const areas = [...areaNames].sort();
  if (current && (now - current.lastLook > BREAK || String(current.areas) !== String(areas))) await stop();
  if (!areas.length) return;
  if (!current) {
    const me = { areas, lastLook: now, lastSave: now };
    current = me;
    me.id = storage.addWatch({ start: now, end: now, areas });
    await me.id;
    return;
  }
  current.lastLook = now;
  if (now - current.lastSave >= SAVE_EVERY) {
    current.lastSave = now;
    await storage.extendWatch(await current.id, now);
  }
}

export async function stop() {
  const ended = current;
  current = null;
  if (ended && ended.lastLook > ended.lastSave) await storage.extendWatch(await ended.id, ended.lastLook);
}
