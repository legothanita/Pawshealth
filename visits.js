// Turns "a pet is in this area right now" into visits with a start and a length.
import { sameness, shared } from "./detector.js";

const MIN_STAY = 5000;  // shorter visits are just a pet walking past
const MAX_GAP = 15000;  // a pet may look away or be hidden this long and it is still one visit

export class VisitTracker {
  active = [];

  constructor(onFinish) {
    this.onFinish = onFinish;
  }

  // pets: what the camera sees now. areas: { eat: box, toilet: box }, either may be missing.
  update(now, pets, areas) {
    this.finish((visit) => now - visit.lastSeen > MAX_GAP || !areas[visit.type]);

    for (const [type, area] of Object.entries(areas)) {
      const inside = pets.filter((pet) => isInside(pet.box, area));
      const open = this.active.filter((visit) => visit.type === type);

      // Match each pet to the visit whose last position is closest to it.
      const pairs = inside
        .flatMap((pet) => open.map((visit) => ({ pet, visit, match: sameness(pet.box, visit.box) })))
        .sort((a, b) => b.match - a.match);
      const usedPets = new Set();
      const usedVisits = new Set();
      for (const { pet, visit } of pairs) {
        if (usedPets.has(pet) || usedVisits.has(visit)) continue;
        usedPets.add(pet);
        usedVisits.add(visit);
        see(visit, pet, now);
      }

      for (const pet of inside) {
        if (usedPets.has(pet)) continue;
        const visit = { type, start: now, species: {}, bestScore: 0 };
        see(visit, pet, now);
        this.active.push(visit);
      }
    }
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
  visit.species[pet.species] = (visit.species[pet.species] ?? 0) + pet.score;
  if (pet.score > visit.bestScore) {
    visit.bestScore = pet.score;
    visit.picture = pet.takePicture(); // keep the clearest view, to tell which pet it is
  }
}

// At least 40% of the pet is in the area, or the pet covers 40% of the area.
function isInside(pet, area) {
  return shared(pet, area) / Math.min(pet.w * pet.h, area.w * area.h) >= 0.4;
}
