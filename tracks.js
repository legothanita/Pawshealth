// Follows each animal from one look to the next, so its name can stay on it.
import { sameness } from "./detector.js";

const FORGET = 2500; // an animal gone this long is treated as a new one when it returns

export class Tracks {
  all = [];

  // Gives every pet in the picture a "track", which remembers what we know about it.
  update(now, pets) {
    this.all = this.all.filter((track) => now - track.lastSeen <= FORGET);
    const matched = pairUp(pets, this.all, 0.1);
    for (const pet of pets) {
      let track = matched.get(pet);
      if (!track) {
        track = { species: {}, matches: new Map(), confirmed: null, lastCompared: 0, compared: 0, isStranger: false };
        this.all.push(track);
      }
      track.box = pet.box;
      track.lastSeen = now;
      track.species[pet.species] = (track.species[pet.species] ?? 0) + pet.score;
      pet.track = track;
    }
  }
}

// Pairs each pet with the item whose box overlaps it most. Every item is used once.
export function pairUp(pets, items, minimum) {
  const pairs = pets
    .flatMap((pet) => items.map((item) => ({ pet, item, match: sameness(pet.box, item.box) })))
    .filter(({ match }) => match >= minimum)
    .sort((a, b) => b.match - a.match);
  const result = new Map();
  const used = new Set();
  for (const { pet, item } of pairs) {
    if (result.has(pet) || used.has(item)) continue;
    result.set(pet, item);
    used.add(item);
  }
  return result;
}
