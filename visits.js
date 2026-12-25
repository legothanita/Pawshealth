// Turns "a pet is in this area right now" into visits with a start and a length.
import { shared } from "./detector.js";
import { pairUp } from "./tracks.js";

const MIN_STAY = 5000;  // shorter visits are just a pet walking past
const MAX_GAP = 15000;  // a pet may look away or be hidden this long and it is still one visit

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
          visit = { type, start: now, bestScore: 0 };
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
    ended.filter(isLongEnough).forEach((visit) => this.onFinish(visit));
  }
}

export const isLongEnough = (visit) => visit.lastSeen - visit.start >= MIN_STAY;

function see(visit, pet, now) {
  visit.lastSeen = now;
  visit.box = pet.box;
  visit.lastTrack = pet.track;
  if (!visit.track?.confirmed) visit.track = pet.track; // who it is, see recognizer.js
  if (pet.score > visit.bestScore) {
    visit.bestScore = pet.score;
    visit.picture = pet.takePicture(); // keep the clearest view, to tell which pet it is
  }
}

// The area the pet is most inside. At least 40% of the pet is in it, or the pet covers 40% of it.
function areaFor(pet, boxes) {
  const inside = (area) => shared(pet, area) / Math.min(pet.w * pet.h, area.w * area.h);
  return boxes.filter((area) => inside(area) >= 0.4).sort((a, b) => inside(b) - inside(a))[0];
}
