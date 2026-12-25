// Turns "a pet is in this area right now" into visits with a start and a length.
import { shared } from "./detector.js";
import { pairUp } from "./tracks.js";

const MIN_STAY = 5000;  // shorter toilet visits are just a pet walking past
const MAX_GAP = 15000;  // a pet may look away or be hidden this long and it is still one visit

// The camera can't see eating itself. A meal is a pet that stays in one spot at the bowl and keeps moving a little.
const MIN_MEAL = 10000;          // in one spot for less than this is walking past or having a sniff
const SHORT_LOSS = 5000;         // the camera can lose a pet this long without it counting as leaving the spot
const PACING = 30000;            // near the bowl this long but never in one spot: ask
const MAX_MEAL = 15 * 60 * 1000; // longer than most meals: ask
const CALM_DOWN = 30000;         // how slowly "liveliness" follows what the pet does
const RESTING = 0.15;            // liveliness below this is lying still. It takes about a minute to get there

export class VisitTracker {
  active = [];

  constructor(onFinish) {
    this.onFinish = onFinish;
  }

  // pets: what the camera sees now. areas: { eat: [box, ...], toilet: [box, ...] }.
  update(now, pets, areas) {
    this.finish((visit) => now - visit.lastSeen > MAX_GAP || !areas[visit.type].includes(visit.area));

    for (const [type, boxes] of Object.entries(areas)) {
      const areaOf = new Map(); // each pet that is in an area of this type
      for (const pet of pets) {
        const area = areaFor(pet.box, boxes);
        if (area) areaOf.set(pet, area);
      }
      const matched = this.match(areaOf, this.active.filter((visit) => visit.type === type));

      for (const [pet, area] of areaOf) {
        let visit = matched.get(pet);
        if (!visit) {
          visit = { type, start: now, lastSeen: now, bestScore: 0, spot: null, longestStay: 0, liveliness: 1, rested: 0 };
          this.active.push(visit);
        }
        visit.area = area;
        see(visit, pet, now);
      }
    }
  }

  // Finds which open visit each pet is continuing.
  match(areaOf, open) {
    const matched = new Map();
    // A pet the camera kept following is on the same visit, even if it moved to another bowl.
    for (const pet of areaOf.keys()) {
      const visit = pet.track && open.find(({ lastTrack }) => lastTrack === pet.track);
      if (visit) matched.set(pet, visit);
    }
    // Otherwise only look in the same area, because a pet at another bowl may be another pet.
    const taken = new Set(matched.values());
    for (const area of new Set(areaOf.values())) {
      const newcomers = [...areaOf.keys()].filter((pet) => !matched.has(pet) && areaOf.get(pet) === area);
      const waiting = open.filter((visit) => !taken.has(visit) && visit.area === area);
      pairUp(newcomers, waiting, 0).forEach((visit, pet) => matched.set(pet, visit));
    }
    return matched;
  }

  // Ends the visits that match the test, or every visit if there is no test.
  finish(test = () => true) {
    const ended = this.active.filter(test);
    this.active = this.active.filter((visit) => !ended.includes(visit));
    ended.filter((visit) => isLongEnough(visit) || doubtAbout(visit)).forEach((visit) => this.onFinish(visit));
  }
}

export const isLongEnough = (visit) => (visit.type === "eat"
  ? visit.longestStay >= MIN_MEAL : visit.lastSeen - visit.start >= MIN_STAY);

// How long the visit was in milliseconds, without the time spent lying still.
export const lengthOf = (visit) => visit.lastSeen - visit.start - visit.rested;

export const isResting = (visit) => visit.type === "eat" && visit.liveliness < RESTING;

// Why this may not have been a meal, or null if it looked like one. You are asked about these.
export function doubtAbout(visit) {
  if (visit.type !== "eat") return null;
  if (visit.rested > 0) return "rest";
  if (visit.longestStay < MIN_MEAL) return lengthOf(visit) >= PACING ? "pacing" : null;
  return lengthOf(visit) > MAX_MEAL ? "long" : null;
}

function see(visit, pet, now) {
  if (visit.type === "eat") followMeal(visit, pet, now);
  visit.lastSeen = now;
  visit.box = pet.box;
  visit.lastTrack = pet.track;
  if (!visit.track?.confirmed) visit.track = pet.track; // who it is, see recognizer.js
  if (pet.score > visit.bestScore) {
    visit.bestScore = pet.score;
    visit.picture = pet.takePicture(); // keep the clearest view, to tell which pet it is
  }
}

// Notices whether the pet stays in one spot, and whether it lies still there.
function followMeal(visit, pet, now) {
  const passed = now - visit.lastSeen;
  const { box } = pet;
  const { spot } = visit;
  const left = !spot || passed > SHORT_LOSS
    || Math.abs(box.x + box.w / 2 - spot.x) > box.w * 0.35 || Math.abs(box.y + box.h / 2 - spot.y) > box.h * 0.35;
  if (left) visit.spot = { x: box.x + box.w / 2, y: box.y + box.h / 2, since: now };
  visit.longestStay = Math.max(visit.longestStay, now - visit.spot.since);

  // One twitch barely changes liveliness, so a sleeping pet that twitches is still resting.
  const keep = Math.exp(-Math.min(passed, SHORT_LOSS) / CALM_DOWN);
  visit.liveliness = visit.liveliness * keep + (pet.moved || left ? 1 - keep : 0);
  if (isResting(visit)) visit.rested += passed;
}

// The area the pet is most inside. At least 40% of the pet is in it, or the pet covers 40% of it.
function areaFor(pet, boxes) {
  const inside = (area) => shared(pet, area) / Math.min(pet.w * pet.h, area.w * area.h);
  return boxes.filter((area) => inside(area) >= 0.4).sort((a, b) => inside(b) - inside(a))[0];
}
