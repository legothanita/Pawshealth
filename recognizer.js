// Works out which of your pets the camera is looking at.
import * as detector from "./detector.js";

// With several cats (or dogs), a name is only certain when both of these are true.
const MIN_CONFIRMED = 3; // times you have told the app who it was, for each of them
const CLEAR_WIN = 0.1;   // how much better the best match must be than the second best

const COMPARE_EVERY = 1000; // milliseconds
const NEW_WEIGHT = 0.3;     // how much one look changes the average, so one bad view matters less

const fromPhoto = new Map(); // pet id -> description of the profile photo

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
  if (track.confirmed || choices.length < 2 || now - track.lastCompared < COMPARE_EVERY) return;
  track.lastCompared = now;
  const looks = detector.describe(takePicture());
  for (const pet of choices) {
    const examples = [...(pet.samples ?? []), ...(await photoExample(pet))];
    if (!examples.length) continue;
    const match = Math.max(...examples.map((example) => similarity(looks, example)));
    const before = track.matches.get(pet.id) ?? match;
    track.matches.set(pet.id, before + (match - before) * NEW_WEIGHT);
  }
}

// Returns { pet, sure }. pet is missing when there is nothing to go on yet.
export function whoIsIt(track, allPets) {
  const confirmed = allPets.find((pet) => pet.id === track.confirmed);
  if (confirmed) return { pet: confirmed, sure: true };
  const choices = choicesFor(track, allPets);
  if (choices.length === 1) return { pet: choices[0], sure: true };

  const ranked = choices
    .filter((pet) => track.matches.has(pet.id))
    .map((pet) => ({ pet, match: track.matches.get(pet.id) }))
    .sort((a, b) => b.match - a.match);
  const sure = ranked.length > 1
    && choices.every((pet) => (pet.samples?.length ?? 0) >= MIN_CONFIRMED)
    && ranked[0].match - ranked[1].match >= CLEAR_WIN;
  return { pet: ranked[0]?.pet, sure };
}

// "Mochi" when certain, "Mochi?" for a guess, otherwise the kind of animal.
export function labelFor(track, allPets) {
  const { pet, sure } = whoIsIt(track, allPets);
  if (pet) return sure ? pet.name : `${pet.name}?`;
  return choicesFor(track, allPets).every(({ species }) => species === "dog") ? "Dog" : "Cat";
}

async function photoExample(pet) {
  if (!pet.photo) return [];
  if (!fromPhoto.has(pet.id)) {
    const image = new Image();
    image.src = pet.photo;
    await image.decode();
    const [found] = detector.findPets(image);
    fromPhoto.set(pet.id, detector.describe(found ? detector.crop(image, found.box) : image));
  }
  return [fromPhoto.get(pet.id)];
}

function similarity(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
}
