// The one place the app saves to and loads from.
// Uses your Firebase database when firebase-config.js is filled in, and this browser when it isn't.
import { WEEK } from "./alerts.js";
import * as cloud from "./cloud.js";
import * as local from "./local.js";
import { NOT_OURS } from "./recognizer.js";

const MAX_LOOKS = 20; // remembered looks per pet, besides its photos
export const MAX_PHOTOS = 12;
export const usesCloud = cloud.isSetUp;

const store = usesCloud ? cloud : local;
let data = { pets: [], examples: [], events: [], watches: [], groups: [] };

// onChange({ pets, strays, groups, events, watches, fresh }) runs now and after every change.
// onUser(user) runs when someone signs in or out.
export async function open({ onChange, onUser, onProblem }) {
  const received = (latest) => {
    data = withoutDeletedGroups(latest);
    onChange({
      pets: petsWithExamples(),
      strays: data.examples.filter((example) => example.pet_id === NOT_OURS), // views of animals that aren't yours
      groups: [...data.groups].sort((a, b) => a.created_at - b.created_at),
      events: recentEvents(),
      watches: data.watches,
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

// Pets have group_ids, a list, because a pet can live in several rooms. Visits and watches have one group_id,
// or null for "all pets". Deleted groups are left out, and older pets had a single group_id.
function withoutDeletedGroups(latest) {
  const known = new Set(latest.groups.map(({ id }) => id));
  const clean = (item) => ({ ...item, group_id: known.has(item.group_id) ? item.group_id : null });
  const cleanPet = ({ group_id, group_ids = [group_id], ...pet }) =>
    ({ ...pet, group_ids: group_ids.filter((id) => known.has(id)) });
  return {
    ...latest, pets: latest.pets.map(cleanPet), events: latest.events.map(clean), watches: latest.watches.map(clean),
  };
}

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

export function addPet({ name, species, group_ids, photos }) {
  const cleanName = name.trim();
  if (!cleanName) throw new Error("Please give your pet a name.");
  return store.addPet({ name: cleanName, species, group_ids, created_at: Date.now() }, photos);
}

// ---------- Groups: pets that share a room ----------

function groupName(name, ownId) {
  const clean = name.trim();
  if (!clean) throw new Error("Please give the group a name.");
  if (data.groups.some((group) => group.id !== ownId && group.name.toLowerCase() === clean.toLowerCase())) {
    throw new Error(`There is already a group called ${clean}.`);
  }
  return clean;
}

export const addGroup = async (name) => store.add("groups", { name: groupName(name), created_at: Date.now() });
export const renameGroup = async (id, name) => store.change("groups", id, { name: groupName(name, id) });
export const deleteGroup = (id) => store.remove("groups", id); // its pets stay
export const setPetGroups = (petId, groupIds) => store.change("pets", petId, { group_ids: groupIds });

// ---------- Pets, photos and activity ----------

export const deletePet = (id) => store.removePet(id);

export async function addPhotos(petId, images) {
  const count = data.examples.filter((example) => example.pet_id === petId && example.image).length;
  if (count + images.length > MAX_PHOTOS) throw new Error(`A pet can have up to ${MAX_PHOTOS} photos.`);
  for (const image of images) await store.add("examples", { pet_id: petId, image, created_at: Date.now() });
}

export const deletePhoto = (id) => store.remove("examples", id);

// You said who the camera saw. petId can be NOT_OURS. Remember how it looked, and forget the oldest look if there are many.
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
// doubt is why it may not count: "stranger" for an animal that doesn't look like your pets, otherwise see visits.js.
// type is "eat", "toilet", or "stranger" for a stranger that didn't visit an area.
// group_id is the group the camera was watching, or null for all pets.
export const addVisit = ({ pet_id, guess, doubt = null, group_id, type, start, seconds, photo, looks }) =>
  store.add("events", { pet_id, guess, doubt, group_id, type, seconds, photo, looks, note: "", source: "camera", created_at: start });

export async function setVisitPet(event, petId) {
  await store.change("events", event.id, { pet_id: petId });
  if (!event.looks) return;
  // If you named this visit before, that name was wrong, so forget what it taught.
  const isSame = (looks) => looks?.every((value, i) => value === event.looks[i]);
  for (const { id } of data.examples.filter(({ looks }) => isSame(looks))) await store.remove("examples", id);
  await addLooks(petId, event.looks);
}

export const deleteEvent = (id) => store.remove("events", id);

// When a camera was watching which areas: { start, end, areas: ["eat", "toilet"], group_id }.
// Alerts use this to say when a visit may simply have been missed.
export const addWatch = (watch) => store.add("watches", watch);
export const extendWatch = (id, end) => store.change("watches", id, { end });

// ---------- Moving from this browser to Firebase ----------

const remember = (key, value) => {
  try {
    if (value === undefined) return localStorage.getItem(key);
    localStorage.setItem(key, value);
  } catch { /* not remembered, which is harmless */ }
  return null;
};

function forget(key) {
  try {
    localStorage.removeItem(key);
  } catch { /* nothing was remembered */ }
}

function rememberedKeys() {
  try {
    return Object.keys(localStorage);
  } catch {
    return [];
  }
}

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

// The group this device's camera watches, as text, or "" for all pets.
export const getCameraGroup = () => remember("group") ?? "";
export const saveCameraGroup = (id) => remember("group", id === null ? "" : String(id));

// Where the food and toilets are in the picture: { eat: [box, ...], toilet: [box, ...] }. Each group has its own,
// because the camera is in another place. A new group starts with the areas marked before groups existed.
const areasKey = (groupId) => (groupId === null ? "areas" : `areas ${groupId}`);

export function getAreas(groupId) {
  let saved = null;
  try {
    saved = JSON.parse(remember(areasKey(groupId)) ?? remember("areas"));
  } catch {
    // unreadable, so start with no areas
  }
  // Before there could be several areas, each type had one box instead of a list.
  const list = (type) => [saved?.[type] ?? []].flat();
  return { eat: list("eat"), toilet: list("toilet") };
}

export const saveAreas = (areas, groupId) => remember(areasKey(groupId), JSON.stringify(areas));

// Visits still going on, kept so they are not lost if the page closes. Each open page has its own list, and holds
// a lock with the same name, so another page can tell whether it is still open.
const UNFINISHED = "unfinished ";
const pageKey = `${UNFINISHED}${Date.now()} ${Math.random()}`;
navigator.locks?.request(pageKey, () => new Promise(() => {}));

// visits: what addVisit takes.
export function saveUnfinished(visits) {
  if (visits.length) {
    remember(pageKey, JSON.stringify(visits.map((visit) => ({ ...visit, looks: visit.looks && [...visit.looks] }))));
  } else {
    forget(pageKey);
  }
}

// Returns the visits that closed pages left behind, and forgets them.
export async function takeUnfinished() {
  const found = [];
  const take = (key) => {
    const visits = JSON.parse(remember(key) ?? "[]");
    forget(key);
    found.push(...visits.map((visit) => ({ ...visit, looks: visit.looks && Float32Array.from(visit.looks) })));
  };
  for (const key of rememberedKeys().filter((name) => name.startsWith(UNFINISHED) && name !== pageKey)) {
    if (navigator.locks) await navigator.locks.request(key, { ifAvailable: true }, (lock) => lock && take(key));
    else take(key);
  }
  return found;
}

// Alerts you dismissed on this device, see alerts.js.
export function getDismissed() {
  try {
    return JSON.parse(remember("dismissed")) ?? {};
  } catch {
    return {};
  }
}

export const saveDismissed = (dismissed) => remember("dismissed", JSON.stringify(dismissed));

// Names of the parts of the page you closed on this device.
export function getClosed() {
  try {
    return JSON.parse(remember("closed")) ?? [];
  } catch {
    return [];
  }
}

export const saveClosed = (names) => remember("closed", JSON.stringify(names));

// "dark" or "light". index.html reads it before the page is drawn.
export const saveTheme = (theme) => remember("theme", theme);
