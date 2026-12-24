// Saves pets and activity in this browser's own database (IndexedDB).
// Nothing is sent to a server. To sync between devices later, only this file changes.

const WEEK = 7 * 24 * 60 * 60 * 1000;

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

// source is "manual" for now. Step 2 will add "camera".
export const addEvent = ({ pet_id, type, note }) => run(["events"], "readwrite", (tx) =>
  tx.objectStore("events").add({ pet_id, type, note: note.trim(), source: "manual", created_at: Date.now() }));

export const deleteEvent = (id) => run(["events"], "readwrite", (tx) => tx.objectStore("events").delete(id));
