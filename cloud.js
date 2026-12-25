// Saves everything in your own Firebase database, so all your devices show the same thing.
// Photos are kept inside the database, because Firebase's file storage needs a paid plan.
import config from "./firebase-config.js";

const SDK = "https://www.gstatic.com/firebasejs/13.5.1";
const WEEK = 7 * 24 * 60 * 60 * 1000;
const PATIENCE = 15000; // how long to wait for the database before suggesting what is wrong

export const isSetUp = Boolean(config);

let fs; // Firestore functions
let auth;
let authTools;
let db;
let userId;
let showProblem = () => {};

// Calls onUser with the signed-in person's { uid, email }, or null when signed out.
export async function connect(onUser, onProblem) {
  showProblem = onProblem;
  let app;
  try {
    [app, authTools, fs] = await Promise.all(
      ["app", "auth", "firestore"].map((part) => import(`${SDK}/firebase-${part}.js`)));
  } catch {
    throw new Error("Firebase could not be loaded. Check your internet connection, then refresh the page.");
  }
  const project = app.initializeApp(config);
  auth = authTools.getAuth(project);
  // Keep a copy on the device, so the page opens fast and keeps recording if the internet drops.
  db = fs.initializeFirestore(project, {
    localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() }),
  });
  authTools.onAuthStateChanged(auth, onUser);
}

export async function signIn(email, password) {
  try {
    await authTools.signInWithEmailAndPassword(auth, email, password);
  } catch (err) {
    const reasons = {
      "auth/too-many-requests": "Too many tries. Wait a few minutes, then try again.",
      "auth/network-request-failed": "Can't reach Firebase. Check your internet connection.",
      "auth/operation-not-allowed": "Turn on Email/Password under Authentication in Firebase first.",
      "auth/configuration-not-found": "Turn on Email/Password under Authentication in Firebase first.",
      "auth/api-key-not-valid.-please-pass-a-valid-api-key.": "The details in firebase-config.js are not right. Copy them from Firebase again.",
    };
    throw new Error(reasons[err.code] ?? "That email and password don't match a user in Firebase.");
  }
}

export async function signOut() {
  const uploaded = await Promise.race([
    fs.waitForPendingWrites(db).then(() => true),
    new Promise((resolve) => setTimeout(resolve, 5000, false)),
  ]);
  if (!uploaded) throw new Error("Some records aren't uploaded yet. Connect to the internet, then sign out.");
  await authTools.signOut(auth);
  await fs.terminate(db);
  await fs.clearIndexedDbPersistence(db).catch(() => {}); // fails harmlessly if another tab is open
}

const all = (kind) => fs.collection(db, "users", userId, kind);
const one = (kind, id) => fs.doc(db, "users", userId, kind, id);

// Calls callback with { pets, examples, events, watches, settings, groups, fresh } now, and again whenever any device
// changes something. fresh is false while showing the copy on this device, which may be out of date.
export function start(callback, uid) {
  userId = uid;
  const data = {};
  const fresh = {};
  const slow = setTimeout(() => showProblem(
    "Still waiting for your database. Check the internet, and that you created the Firestore database."), PATIENCE);
  const sources = {
    pets: all("pets"),
    examples: all("examples"),
    events: fs.query(all("events"), fs.where("created_at", ">=", Date.now() - WEEK)),
    watches: fs.query(all("watches"), fs.where("end", ">=", Date.now() - WEEK)),
    settings: all("settings"),
    groups: all("groups"),
  };
  for (const [kind, source] of Object.entries(sources)) {
    fs.onSnapshot(source, { includeMetadataChanges: true }, (result) => {
      const isFresh = !result.metadata.fromCache;
      if (data[kind] && fresh[kind] === isFresh && !result.docChanges().length) return; // nothing to show
      fresh[kind] = isFresh;
      data[kind] = result.docs.map((doc) => unpack(doc.id, doc.data()));
      if (Object.keys(sources).some((name) => !data[name])) return;
      clearTimeout(slow);
      callback({ ...data, fresh: Object.values(fresh).every(Boolean) });
    }, (err) => {
      clearTimeout(slow);
      explain(err);
    });
  }
}

// Changes show on this device at once and upload in the background, so nothing waits for the internet.
function send(work) {
  work.catch(explain);
}

function explain(err) {
  showProblem(err.code === "permission-denied"
    ? "Your database refused access. Check that you published the rules from firestore.rules."
    : err.code === "resource-exhausted"
      ? "Today's free Firebase limit is used up. It resets within a day."
      : `Firebase reported a problem: ${err.code ?? err.message}`);
}

// Returns the new id.
export async function add(kind, data) {
  const place = fs.doc(all(kind));
  send(fs.setDoc(place, pack(data)));
  return place.id;
}

export async function addPet(pet, images) {
  const batch = fs.writeBatch(db);
  const place = fs.doc(all("pets"));
  batch.set(place, pet);
  for (const image of images) {
    batch.set(fs.doc(all("examples")), { pet_id: place.id, image, created_at: pet.created_at });
  }
  send(batch.commit());
}

export async function change(kind, id, changes) {
  send(fs.updateDoc(one(kind, id), pack(changes)));
}

// Changes one setting in a single step, even if two devices try at once. Needs the internet.
// update(old) returns the new value, and old may be undefined.
export async function updateSetting(id, update) {
  try {
    await fs.runTransaction(db, async (step) => {
      const old = await step.get(one("settings", id));
      step.set(one("settings", id), update(old.data()));
    });
  } catch (err) {
    throw new Error(err.code === "permission-denied"
      ? "Your database refused access. Check that you published the rules from firestore.rules."
      : "Your account could not be reached. Check your internet connection.");
  }
}

export async function remove(kind, id) {
  send(fs.deleteDoc(one(kind, id)));
}

// Removes the pet together with its photos and all of its activity.
export async function removePet(id) {
  send(fs.deleteDoc(one("pets", id)));
  for (const kind of ["examples", "events"]) {
    send(fs.getDocs(fs.query(all(kind), fs.where("pet_id", "==", id)))
      .then(({ docs }) => Promise.all(docs.map((doc) => fs.deleteDoc(doc.ref)))));
  }
}

// Copies what local.js saved. Using the same ids each time means copying twice makes no duplicates.
export async function copyFrom({ pets, examples, events, groups }, deviceName) {
  const newId = (kind, id) => `${deviceName}-${kind}-${id}`;
  const petId = (id) => (id == null ? null : newId("pets", id));
  const groupId = (id) => (id == null ? null : newId("groups", id));
  const items = [
    ...groups.map(({ id, ...group }) => ["groups", id, group]),
    ...pets.map(({ id, ...pet }) => ["pets", id, {
      ...pet, group_ids: (pet.group_ids ?? [pet.group_id]).filter((group) => group != null).map(groupId),
    }]),
    ...examples.map(({ id, ...example }) => ["examples", id, { ...example, pet_id: petId(example.pet_id) }]),
    ...events.map(({ id, ...event }) =>
      ["events", id, { ...event, pet_id: petId(event.pet_id), guess: petId(event.guess), group_id: groupId(event.group_id) }]),
  ];
  for (let i = 0; i < items.length; i += 20) {
    const batch = fs.writeBatch(db);
    for (const [kind, id, data] of items.slice(i, i + 20)) batch.set(one(kind, newId(kind, id)), pack(data));
    await batch.commit();
  }
}

// Looks are 1280 numbers. Stored as raw bytes they take far less space.
function pack({ looks, ...data }) {
  return looks ? { ...data, looks: fs.Bytes.fromUint8Array(new Uint8Array(looks.buffer, looks.byteOffset, looks.byteLength)) } : data;
}

function unpack(id, { looks, ...data }) {
  return looks ? { ...data, id, looks: new Float32Array(looks.toUint8Array().slice().buffer) } : { ...data, id };
}
