// Keeps a record of when the camera was really watching, so alerts can say when it wasn't.
import * as storage from "./storage.js";

const SAVE_EVERY = 5 * 60 * 1000;
const BREAK = 60 * 1000; // no look for this long means the computer slept or the page was hidden

let current = null; // { id, areas, groupId, lastLook, lastSave }

// Call after every look at the camera. groupId is the group being watched, or null for all pets.
export async function note(now, areaNames, groupId) {
  const areas = [...areaNames].sort();
  if (current && (now - current.lastLook > BREAK || current.groupId !== groupId
    || String(current.areas) !== String(areas))) await stop();
  if (!areas.length) return;
  if (!current) {
    const me = { areas, groupId, lastLook: now, lastSave: now };
    current = me;
    me.id = storage.addWatch({ start: now, end: now, areas, group_id: groupId });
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
