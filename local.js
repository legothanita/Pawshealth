// Saves everything in this browser only (IndexedDB). Used until Firebase is set up.
// local.js and cloud.js have the same functions, so storage.js can use either one.

const KINDS = ["pets", "examples", "events", "watches", "settings", "groups"];

let database = null;
let onData = () => {};

function connect() {
  database ??= new Promise((resolve, reject) => {
    const open = indexedDB.open("pawshealth", 5);
    open.onupgradeneeded = ({ oldVersion }) => {
      const tx = open.transaction;
      if (oldVersion < 1) {
        open.result.createObjectStore("pets", { keyPath: "id", autoIncrement: true });
        const events = open.result.createObjectStore("events", { keyPath: "id", autoIncrement: true });
        events.createIndex("created_at", "created_at");
        events.createIndex("pet_id", "pet_id");
      }
      if (oldVersion < 2) {
        const examples = open.result.createObjectStore("examples", { keyPath: "id", autoIncrement: true });
        examples.createIndex("pet_id", "pet_id");
        if (oldVersion === 1) moveOldPhotos(tx.objectStore("pets"), examples);
      }
      if (oldVersion < 3) open.result.createObjectStore("watches", { keyPath: "id", autoIncrement: true });
      if (oldVersion < 4) open.result.createObjectStore("settings", { keyPath: "id" });
      open.result.createObjectStore("groups", { keyPath: "id", autoIncrement: true });
    };
    open.onsuccess = () => {
      open.result.onversionchange = () => open.result.close();
      resolve(open.result);
    };
    open.onblocked = () => reject(new Error("Close any other Pawshealth tabs, then refresh this page."));
    open.onerror = () => reject(open.error);
  });
  return database;
}

// Earlier versions kept one photo, and the learned looks, inside the pet itself.
function moveOldPhotos(pets, examples) {
  pets.openCursor().onsuccess = ({ target: { result: cursor } }) => {
    if (!cursor) return;
    const { photo, samples = [], ...pet } = cursor.value;
    if (photo) examples.add({ pet_id: pet.id, image: photo, created_at: pet.created_at });
    for (const looks of samples) examples.add({ pet_id: pet.id, looks, created_at: pet.created_at });
    cursor.update(pet);
    cursor.continue();
  };
}

// Runs one all-or-nothing change, or a read, and returns the result of the request.
async function run(kinds, mode, action) {
  try {
    const db = await connect();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(kinds, mode);
      const request = action(tx);
      tx.oncomplete = () => resolve(request?.result);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  } catch (err) {
    if (err?.message.startsWith("Close any other")) throw err;
    throw new Error(err?.name === "QuotaExceededError"
      ? "This browser is out of storage space."
      : "This browser can't save records. Private windows can cause this, so try a normal one.");
  }
}

const readAll = (kind) => run([kind], "readonly", (tx) => tx.objectStore(kind).getAll());

// Everything saved here, as { pets, examples, events, watches, settings, groups }.
export async function everything() {
  const lists = await Promise.all(KINDS.map(readAll));
  return Object.fromEntries(KINDS.map((kind, i) => [kind, lists[i]]));
}

// fresh: true means nothing newer can exist elsewhere, which is always so here.
const report = async () => onData({ ...(await everything()), fresh: true });

export async function start(callback) {
  onData = callback;
  await report();
}

// Returns the new id.
export async function add(kind, data) {
  const id = await run([kind], "readwrite", (tx) => tx.objectStore(kind).add(data));
  await report();
  return id;
}

export async function addPet(pet, images) {
  // Ask the browser not to clear these records when it needs space.
  navigator.storage?.persist?.().catch(() => {});
  await run(["pets", "examples"], "readwrite", (tx) => {
    tx.objectStore("pets").add(pet).onsuccess = ({ target }) => {
      for (const image of images) {
        tx.objectStore("examples").add({ pet_id: target.result, image, created_at: pet.created_at });
      }
    };
  });
  await report();
}

export async function change(kind, id, changes) {
  await run([kind], "readwrite", (tx) => {
    tx.objectStore(kind).get(id).onsuccess = ({ target: { result } }) => {
      if (result) tx.objectStore(kind).put({ ...result, ...changes });
    };
  });
  await report();
}

// Changes one setting in a single step. update(old) returns the new value, and old may be undefined.
export async function updateSetting(id, update) {
  await run(["settings"], "readwrite", (tx) => {
    const settings = tx.objectStore("settings");
    settings.get(id).onsuccess = ({ target }) => settings.put({ ...update(target.result), id });
  });
  await report();
}

export async function remove(kind, id) {
  await run([kind], "readwrite", (tx) => tx.objectStore(kind).delete(id));
  await report();
}

// Removes the pet together with its photos and activity.
export async function removePet(id) {
  await run(KINDS, "readwrite", (tx) => {
    tx.objectStore("pets").delete(id);
    for (const kind of ["examples", "events"]) {
      tx.objectStore(kind).index("pet_id").openCursor(IDBKeyRange.only(id)).onsuccess = ({ target }) => {
        if (!target.result) return;
        target.result.delete();
        target.result.continue();
      };
    }
  });
  await report();
}
