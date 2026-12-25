// Looks at the camera twice a second and reports finished visits.
import * as detector from "./detector.js";
import { compare, studyPhotos } from "./recognizer.js";
import { Tracks } from "./tracks.js";
import { VisitTracker } from "./visits.js";

const LOOK_EVERY = 500; // milliseconds

let current = null; // the watch in progress
let screenLock = null;

export const isWatching = () => current !== null;

// getAreas: () => areas.  getPets: () => your pets.  onLook: (pets, visits).  onVisit: (visit).  onError: (error).
export async function start(video, { getAreas, getPets, onLook, onVisit, onError }) {
  const me = { tracker: new VisitTracker(onVisit) };
  const tracks = new Tracks();
  const movement = new detector.Movement();
  current = me;
  try {
    await detector.load();
    await studyPhotos(getPets());
    if (current !== me) return;
    keepScreenOn();
    while (current === me) {
      const now = Date.now();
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
        onLook(pets, me.tracker.active);
      }
      await new Promise((resolve) => setTimeout(resolve, Math.max(100, now + LOOK_EVERY - Date.now())));
    }
  } catch (err) {
    if (current === me) stop();
    onError(err);
  }
}

// Visits that are still going on are saved with the time so far.
export function stop() {
  const { tracker } = current ?? {};
  current = null;
  screenLock?.release().catch(() => {});
  screenLock = null;
  tracker?.finish();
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
