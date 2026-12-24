// Saves pets and activity in this browser's own database (IndexedDB).
// Nothing is sent to a server. To sync between devices later, only this file changes.

const WEEK = 7 * 24 * 60 * 60 * 1000;
const MAX_SAMPLES = 20; // remembered looks per pet

const database = new Promise((resolve, reject) => {
  const open = indexedDB.open("pawshealth", 1);
  open.onupgradeneeded = () => {
    const db = open.result;
    db.createObjectStore("pets", { keyPath: "id", autoIncrement: true });
    const events = db.createObjectStore("events", { keyPath: "id", autoIncrement: true });
    events.createIndex("created_at", "created_at");
    events.createIndex("pet_id", "pet_id");
  };
  open.onsuccess = () => resolve(open.result);
  open.onerror = () => reject(open.error);
});
database.catch(() => {}); // reported by run() below, when something is first read

// Runs one all-or-nothing change, or a read, and returns the result of the request.
async function run(stores, mode, action) {
  try {
    const db = await database;
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(stores, mode);
      const request = action(tx);
      tx.oncomplete = () => resolve(request?.result);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  } catch (err) {
    throw new Error(err?.name === "QuotaExceededError"
      ? "This browser is out of storage space."
      : "This browser can't save records. Private windows can cause this, so try a normal one.");
  }
}

export const getPets = () => run(["pets"], "readonly", (tx) => tx.objectStore("pets").getAll());

export async function addPet({ name, species, photo }) {
  const cleanName = name.trim();
  if (!cleanName) throw new Error("Please give your pet a name.");
  // Ask the browser not to clear these records when it needs space.
  navigator.storage?.persist?.().catch(() => {});
  return run(["pets"], "readwrite", (tx) =>
    tx.objectStore("pets").add({ name: cleanName, species, photo, created_at: Date.now() }));
}

// Removes the pet together with all of its activity.
export const deletePet = (id) => run(["pets", "events"], "readwrite", (tx) => {
  tx.objectStore("pets").delete(id);
  tx.objectStore("events").index("pet_id").openCursor(IDBKeyRange.only(id)).onsuccess = ({ target }) => {
    if (!target.result) return;
    target.result.delete();
    target.result.continue();
  };
});

// The last 7 days, newest first.
export async function getEvents() {
  const recent = await run(["events"], "readonly", (tx) =>
    tx.objectStore("events").index("created_at").getAll(IDBKeyRange.lowerBound(Date.now() - WEEK)));
  return recent.reverse();
}

// Activity you add with a button.
export const addEvent = ({ pet_id, type, note }) => run(["events"], "readwrite", (tx) =>
  tx.objectStore("events").add({ pet_id, type, note: note.trim(), source: "manual", created_at: Date.now() }));

// A visit the camera saw. "seconds" is how long it lasted and "looks" describes the pet's appearance.
// pet_id is null when the app isn't sure. "guess" is then its best idea, and you decide.
export const addVisit = ({ pet_id, guess, type, start, seconds, photo, looks }) => run(["events"], "readwrite", (tx) =>
  tx.objectStore("events").add({
    pet_id, guess, type, seconds, photo, looks, note: "", source: "camera", created_at: start,
  }));

// You said which pet this visit was. Remember how it looked, so the next guess is better.
export const setVisitPet = (eventId, petId) => run(["pets", "events"], "readwrite", (tx) => {
  const events = tx.objectStore("events");
  const pets = tx.objectStore("pets");
  events.get(eventId).onsuccess = ({ target: { result: event } }) => {
    if (!event) return;
    events.put({ ...event, pet_id: petId });
    pets.get(petId).onsuccess = ({ target: { result: pet } }) => {
      if (pet) pets.put({ ...pet, samples: [...(pet.samples ?? []), event.looks].slice(-MAX_SAMPLES) });
    };
  };
});

export const deleteEvent = (id) => run(["events"], "readwrite", (tx) => tx.objectStore("events").delete(id));

// You named a pet on the live video. Remember how it looked.
export const addSample = (petId, looks) => run(["pets"], "readwrite", (tx) => {
  const pets = tx.objectStore("pets");
  pets.get(petId).onsuccess = ({ target: { result: pet } }) => {
    if (pet) pets.put({ ...pet, samples: [...(pet.samples ?? []), looks].slice(-MAX_SAMPLES) });
  };
});

// Where the food and toilet are in the picture: { eat: box, toilet: box }.
export function getAreas() {
  try {
    return JSON.parse(localStorage.getItem("areas")) ?? {};
  } catch {
    return {};
  }
}

export function saveAreas(areas) {
  try {
    localStorage.setItem("areas", JSON.stringify(areas));
  } catch { /* they still work until the page is closed */ }
}
