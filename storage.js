// The one place the app saves to and loads from.
// Uses your Firebase database when firebase-config.js is filled in, and this browser when it isn't.
import * as cloud from "./cloud.js";
import * as local from "./local.js";

const WEEK = 7 * 24 * 60 * 60 * 1000;
const MAX_LOOKS = 20; // remembered looks per pet, besides its photos
export const MAX_PHOTOS = 12;
export const usesCloud = cloud.isSetUp;

const store = usesCloud ? cloud : local;
let data = { pets: [], examples: [], events: [], watches: [], settings: [] };

// onChange({ pets, events, watches, settings, fresh }) runs now and after every change. onUser(user) runs when someone signs in or out.
export async function open({ onChange, onUser, onProblem }) {
  const received = (latest) => {
    data = latest;
    onChange({
      pets: petsWithExamples(),
      events: recentEvents(),
      watches: data.watches,
      settings: Object.fromEntries(data.settings.map((setting) => [setting.id, setting])),
      fresh: data.fresh,
    });
  };
  if (!usesCloud) return local.start(received);
  return cloud.connect((user) => {
    onUser(user);
    if (user) cloud.start(received, user.uid);
  }, onProblem);
}

export const { signIn, signOut } = cloud;

function petsWithExamples() {
  const byAge = (a, b) => a.created_at - b.created_at;
  const examples = [...data.examples].sort(byAge);
  return [...data.pets].sort(byAge).map((pet) => ({
    ...pet,
    // Each example is a photo (image) or a view from the camera that you named (looks).
    examples: examples.filter((example) => example.pet_id === pet.id),
  }));
}

// The last 7 days, newest first.
function recentEvents() {
  const start = Date.now() - WEEK;
  return data.events.filter((event) => event.created_at >= start).sort((a, b) => b.created_at - a.created_at);
}

export function addPet({ name, species, photos }) {
  const cleanName = name.trim();
  if (!cleanName) throw new Error("Please give your pet a name.");
  return store.addPet({ name: cleanName, species, created_at: Date.now() }, photos);
}

export const deletePet = (id) => store.removePet(id);

export async function addPhotos(petId, images) {
  const count = data.examples.filter((example) => example.pet_id === petId && example.image).length;
  if (count + images.length > MAX_PHOTOS) throw new Error(`A pet can have up to ${MAX_PHOTOS} photos.`);
  for (const image of images) await store.add("examples", { pet_id: petId, image, created_at: Date.now() });
}

export const deletePhoto = (id) => store.remove("examples", id);

// You said who the camera saw. Remember how it looked, and forget the oldest look if there are many.
export async function addLooks(petId, looks) {
  const old = data.examples
    .filter((example) => example.pet_id === petId && example.looks)
    .sort((a, b) => b.created_at - a.created_at)
    .slice(MAX_LOOKS - 1);
  await store.add("examples", { pet_id: petId, looks, created_at: Date.now() });
  for (const { id } of old) await store.remove("examples", id);
}

// Activity you add with a button.
export const addEvent = ({ pet_id, type, note }) =>
  store.add("events", { pet_id, type, note: note.trim(), source: "manual", created_at: Date.now() });

// A visit the camera saw. "seconds" is how long it lasted and "looks" describes the pet's appearance.
// pet_id is null when the app isn't sure. "guess" is then its best idea, and you decide.
export const addVisit = ({ pet_id, guess, type, start, seconds, photo, looks }) =>
  store.add("events", { pet_id, guess, type, seconds, photo, looks, note: "", source: "camera", created_at: start });

export async function setVisitPet(event, petId) {
  await store.change("events", event.id, { pet_id: petId });
  await addLooks(petId, event.looks);
}

export const deleteEvent = (id) => store.remove("events", id);

// When a camera was watching which areas: { start, end, areas: ["eat", "toilet"] }.
// Alerts use this to say when a visit may simply have been missed.
export const addWatch = (watch) => store.add("watches", watch);
export const extendWatch = (id, end) => store.change("watches", id, { end });

// Settings shared by all your devices: "email" (EmailJS ids) and "sent" (alerts already emailed).
export const updateSetting = (id, update) => store.updateSetting(id, update);

// ---------- Moving from this browser to Firebase ----------

const remember = (key, value) => {
  try {
    if (value === undefined) return localStorage.getItem(key);
    localStorage.setItem(key, value);
  } catch { /* not remembered, which is harmless */ }
  return null;
};

// The pets saved in this browser before Firebase was set up, or null if there is nothing to copy.
export async function petsToCopy() {
  if (remember("copied")) return null;
  const saved = await local.everything();
  return saved.pets.length ? saved.pets : null;
}

export async function copyToCloud() {
  const device = remember("device") ?? crypto.randomUUID().slice(0, 8);
  remember("device", device);
  await cloud.copyFrom(await local.everything(), device);
  skipCopy();
}

export const skipCopy = () => remember("copied", "yes");

// ---------- Settings for this device ----------

// Where the food and toilet are in the picture: { eat: box, toilet: box }.
export function getAreas() {
  try {
    return JSON.parse(remember("areas")) ?? {};
  } catch {
    return {};
  }
}

export const saveAreas = (areas) => remember("areas", JSON.stringify(areas));

// "dark" or "light". index.html reads it before the page is drawn.
export const saveTheme = (theme) => remember("theme", theme);
