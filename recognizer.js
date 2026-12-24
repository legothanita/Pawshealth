// Decides which of your pets the camera saw.
import * as detector from "./detector.js";

// With several cats (or dogs), the app asks you until both of these are true.
const MIN_CONFIRMED = 3; // visits you have confirmed for each of them
const CLEAR_WIN = 0.1;   // how much better the best match must be than the second best

const fromPhoto = new Map(); // pet id -> description of the profile photo

export const canDetect = (pet) => pet.species === "cat" || pet.species === "dog";

// Returns { pet, looks, unsure }, or null when there is nobody to choose from.
export async function whoIsIt(visit, allPets) {
  const looks = detector.describe(visit.picture);
  const pets = allPets.filter(canDetect);
  const species = (visit.species.cat ?? 0) >= (visit.species.dog ?? 0) ? "cat" : "dog";
  const sameKind = pets.filter((pet) => pet.species === species);
  const choices = sameKind.length ? sameKind : pets;
  if (!choices.length) return null;
  if (choices.length === 1) return { pet: choices[0], looks, unsure: false };

  const ranked = [];
  for (const pet of choices) {
    const examples = [...(pet.samples ?? []), ...(await photoExample(pet))];
    ranked.push({ pet, match: Math.max(-1, ...examples.map((example) => similarity(looks, example))) });
  }
  ranked.sort((a, b) => b.match - a.match);
  const stillLearning = choices.some((pet) => (pet.samples?.length ?? 0) < MIN_CONFIRMED);
  return { pet: ranked[0].pet, looks, unsure: stillLearning || ranked[0].match - ranked[1].match < CLEAR_WIN };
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
