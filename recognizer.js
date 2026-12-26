// Works out which of your pets the camera is looking at.
import * as detector from "./detector.js";

// With several cats (or dogs), a name is only certain when both of these are true, and the match is good (see CLEARLY_FAMILIAR).
const MIN_EXAMPLES = 3;  // photos, plus times you told the app who it was, for each of them
const CLEAR_WIN = 0.1;    // how much better the best match must be than the second best

// An animal that looks less like your pets than this may not be yours, so you are asked. Tried with photos of 158 cats:
// other views of the same cat were usually about 0.65, and other cats about 0.2 to 0.4.
const FAMILIAR = 0.4;
const CLEARLY_FAMILIAR = 0.5; // needed to be certain with several pets, and to stop looking like a stranger
const SAME = 0.6;           // two views this alike are probably the same animal
const ENOUGH_LOOKS = 3;     // don't call an animal a stranger before this many looks

export const NOT_OURS = "not-ours"; // takes the place of a pet's id for animals you said are not yours

const BEST = 3;             // compare with this many of the closest examples, so one odd photo matters less
const COMPARE_EVERY = 1000; // milliseconds
const NEW_WEIGHT = 0.3;     // how much one look changes the average, so one bad view matters less

const fromPhoto = new Map(); // example id -> description of that photo

export const needsMore = (pet) => Math.max(0, MIN_EXAMPLES - pet.examples.length);

export const canDetect = (pet) => pet.species === "cat" || pet.species === "dog";

// The pets this animal could be. The detector often mistakes cats for dogs and the other way
// round, so its opinion only counts if you have both, and only if it is nearly always the same.
function choicesFor(track, allPets) {
  const pets = allPets.filter(canDetect);
  const { cat = 0, dog = 0 } = track.species;
  const catShare = cat / (cat + dog);
  if (catShare > 0.2 && catShare < 0.8) return pets;
  const sameKind = pets.filter((pet) => pet.species === (catShare >= 0.8 ? "cat" : "dog"));
  return sameKind.length ? sameKind : pets;
}

// Compares the animal with what we know about each pet, and updates its track.
export async function compare(track, takePicture, allPets, now) {
  const choices = choicesFor(track, allPets);
  const strays = allPets.filter((pet) => pet.id === NOT_OURS && pet.examples.length);
  const isOnlyChoice = choices.length < 2 && !strays.length && choices.every(needsMore);
  if (track.confirmed || isOnlyChoice || now - track.lastCompared < COMPARE_EVERY) return;
  track.lastCompared = now;
  track.compared++;
  const looks = detector.describe(takePicture());
  for (const pet of [...choices, ...strays]) {
    const scores = [];
    for (const example of pet.examples) {
      const known = await looksOf(example);
      if (known) scores.push(similarity(looks, known));
    }
    if (!scores.length) {
      track.matches.delete(pet.id);
      continue;
    }
    // The examples of strays are of different animals, so only the closest one counts.
    const best = scores.sort((a, b) => b - a).slice(0, pet.id === NOT_OURS ? 1 : BEST);
    const match = best.reduce((sum, score) => sum + score, 0) / best.length;
    const before = track.matches.get(pet.id) ?? match;
    track.matches.set(pet.id, before + (match - before) * NEW_WEIGHT);
  }
  const closest = Math.max(0, ...choices.map((pet) => track.matches.get(pet.id) ?? 0));
  track.isStranger = track.compared >= ENOUGH_LOOKS && !choices.some(needsMore)
    && closest < (track.isStranger ? CLEARLY_FAMILIAR : FAMILIAR);
}

// Returns { pet, sure, stranger }. pet is missing when there is nothing to go on yet.
// stranger: true means it doesn't look like any of your pets, and pet is then only the closest one.
export function whoIsIt(track, allPets) {
  const confirmed = allPets.find((pet) => pet.id === track.confirmed) ?? track.visitor;
  if (confirmed) return { pet: confirmed, sure: true };
  const choices = choicesFor(track, allPets);
  const ranked = choices
    .filter((pet) => track.matches.has(pet.id))
    .map((pet) => ({ pet, match: track.matches.get(pet.id) }))
    .sort((a, b) => b.match - a.match);
  const closest = ranked[0]?.match ?? 0;
  const stray = track.matches.get(NOT_OURS) ?? 0;
  if (stray >= SAME && stray - closest >= CLEAR_WIN) return { pet: allPets.find(({ id }) => id === NOT_OURS), sure: true };

  if (track.isStranger) return { pet: ranked[0]?.pet, sure: false, stranger: true };
  if (choices.length === 1) return { pet: choices[0], sure: stray < SAME || closest > stray };

  const sure = ranked.length > 1 && !choices.some(needsMore)
    && closest >= CLEARLY_FAMILIAR && closest - ranked[1].match >= CLEAR_WIN;
  return { pet: ranked[0]?.pet, sure };
}

export const isSameAnimal = (looks, others) => Boolean(looks && others) && similarity(looks, others) >= SAME;

// "Mochi" when certain, "Mochi?" for a guess, otherwise the kind of animal.
export function labelFor(track, allPets) {
  const { pet, sure, stranger } = whoIsIt(track, allPets);
  if (pet && !stranger) return sure ? pet.name : `${pet.name}?`;
  const kind = choicesFor(track, allPets).every(({ species }) => species === "dog") ? "Dog" : "Cat";
  return stranger ? `New ${kind.toLowerCase()}?` : kind;
}

// Studies photos it hasn't seen yet, with short breaks so the page stays usable.
export async function studyPhotos(allPets) {
  const pets = allPets.filter(canDetect);
  for (const example of pets.flatMap((pet) => pet.examples)) {
    if (example.looks || fromPhoto.has(example.id)) continue;
    await looksOf(example);
    await new Promise((resolve) => setTimeout(resolve));
  }
}

// Returns null for a damaged photo.
async function looksOf(example) {
  if (example.looks) return example.looks;
  if (!fromPhoto.has(example.id)) {
    const image = new Image();
    image.src = example.image;
    try {
      await image.decode();
    } catch {
      fromPhoto.set(example.id, null);
      return null;
    }
    const [found] = detector.findPets(image);
    fromPhoto.set(example.id, detector.describe(found ? detector.crop(image, found.box) : image));
  }
  return fromPhoto.get(example.id);
}

function similarity(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
}
