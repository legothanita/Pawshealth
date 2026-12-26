// Looks at the camera twice a second and reports finished visits.
import * as detector from "./detector.js";
import { compare, studyPhotos, whoIsIt } from "./recognizer.js";
import { Tracks } from "./tracks.js";
import { VisitTracker } from "./visits.js";

const LOOK_EVERY = 500; // milliseconds
const MANY_ERRORS = 10; // one bad look is skipped, this many in a row means something is wrong
const TRY_AGAIN = 10000;
const ANYWHERE = { stranger: [{ x: 0, y: 0, w: 1, h: 1 }] }; // strangers matter wherever they are

let current = null; // the watch in progress
let screenLock = null;

export const isWatching = () => current !== null;

// getAreas: () => areas.  getPets: () => your pets.  onLook: (pets, visits).  onVisit: (visit).
// onStranger: (sighting) after an animal that doesn't look like your pets has left. It is like a visit.
// onError: (error), after which it keeps trying by itself.
export async function start(video, { getAreas, getPets, onLook, onVisit, onStranger, onError }) {
  const me = { tracker: new VisitTracker(onVisit), strangers: new VisitTracker(onStranger) };
  const tracks = new Tracks();
  const movement = new detector.Movement();
  current = me;
  keepScreenOn();
  let errors = 0;
  while (current === me) {
    const now = Date.now();
    try {
      await detector.load();
      await studyPhotos(getPets());
      if (current !== me) return;
      if (video.readyState >= 2) {
        const pets = detector.findPets(video);
        tracks.update(now, pets);
        movement.look(video);
        for (const pet of pets) {
          pet.moved = movement.isIn(pet.box);
          pet.takePicture = () => detector.crop(video, pet.box);
          await compare(pet.track, pet.takePicture, getPets(), now);
        }
        if (current !== me) return;
        me.tracker.update(now, pets, getAreas());
        me.strangers.update(now, pets.filter(({ track }) => whoIsIt(track, getPets()).stranger), ANYWHERE);
        onLook(pets, me.tracker.active);
      }
      errors = 0;
    } catch (err) {
      if (current !== me) return;
      errors++;
      if (!detector.isLoaded()) errors = MANY_ERRORS; // the download failed, so there is nothing to skip
      if (errors >= MANY_ERRORS) {
        onError(err);
        detector.unload(); // start again with a new one
      }
    }
    const wait = errors >= MANY_ERRORS ? TRY_AGAIN : LOOK_EVERY;
    await new Promise((resolve) => setTimeout(resolve, Math.max(100, now + wait - Date.now())));
  }
}

// Visits that are still going on are saved with the time so far.
export function stop() {
  const { tracker, strangers } = current ?? {};
  current = null;
  screenLock?.release().catch(() => {});
  screenLock = null;
  tracker?.finish();
  strangers?.finish();
}

// A sleeping computer can't watch. Browsers drop this when the tab is hidden, so ask again after.
async function keepScreenOn() {
  try {
    const lock = await navigator.wakeLock?.request("screen");
    if (current) screenLock = lock;
    else lock?.release();
  } catch { /* not supported, or low battery */ }
}
document.addEventListener("visibilitychange", () => {
  if (current && document.visibilityState === "visible") keepScreenOn();
});
