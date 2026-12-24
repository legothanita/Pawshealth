// Draws the page and reacts to clicks.
import * as storage from "./storage.js";
import * as camera from "./camera.js";

const $ = (id) => document.getElementById(id);
const VERB = { eat: "ate", poop: "pooped" };

let pets = [];
let events = [];
let newPhoto = null;
const drafts = new Map(); // pet id -> note being typed, so redrawing never loses it

// ---------- Helpers ----------

// Builds an element. Text is set as plain text, so a pet name can never run as code.
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

let messageTimer;
function say(text, isError = false) {
  $("message").textContent = text;
  $("message").className = isError ? "error" : "";
  $("message").hidden = false;
  clearTimeout(messageTimer);
  messageTimer = setTimeout(() => ($("message").hidden = true), isError ? 8000 : 3000);
}

// Runs an action and shows any problem to the user.
const guard = (action) => async (event) => {
  try {
    await action(event);
  } catch (err) {
    say(err.message, true);
  }
};

function ago(ms) {
  const minutes = Math.floor((Date.now() - ms) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 48 * 60) return `${Math.floor(minutes / 60)} h ago`;
  return `${Math.floor(minutes / 1440)} days ago`;
}

function lastTime(pet, type) {
  const event = events.find((e) => e.pet_id === pet.id && e.type === type); // newest first
  return event ? ago(event.created_at) : "nothing in 7 days";
}

// ---------- Drawing ----------

function petCard(pet) {
  const note = el("input", { placeholder: "Note (optional)", maxLength: 200, ariaLabel: `Note for ${pet.name}`, value: drafts.get(pet.id) ?? "" });
  note.oninput = () => drafts.set(pet.id, note.value);
  const log = (type) => guard(async () => {
    await storage.addEvent({ pet_id: pet.id, type, note: note.value });
    drafts.delete(pet.id);
    await refresh();
    say(`Saved: ${pet.name} ${VERB[type]}.`);
  });
  const remove = guard(async () => {
    if (!confirm(`Remove ${pet.name} and all of their records?`)) return;
    await storage.deletePet(pet.id);
    await refresh();
  });

  return el("div", { className: "pet" },
    el("div", { className: "pet-top" },
      pet.photo
        ? el("img", { className: "avatar", src: pet.photo, alt: "" })
        : el("div", { className: "avatar", ariaHidden: "true" }, [...pet.name][0].toUpperCase()),
      el("div", { className: "pet-info" },
        el("strong", {}, pet.name),
        el("p", {}, `Ate: ${lastTime(pet, "eat")}`),
        el("p", {}, `Pooped: ${lastTime(pet, "poop")}`)),
      el("button", { className: "quiet", onclick: remove, ariaLabel: `Remove ${pet.name}` }, "Remove")),
    el("div", { className: "pet-log" },
      note,
      el("button", { className: "eat", onclick: log("eat") }, "Ate"),
      el("button", { className: "poop", onclick: log("poop") }, "Pooped")));
}

function drawPets() {
  $("pets").replaceChildren(...(pets.length
    ? pets.map(petCard)
    : [el("p", { className: "empty" }, "No pets yet. Add your first one below.")]));
}

function drawEvents() {
  if (!events.length) {
    $("events").replaceChildren(el("p", { className: "empty" }, "Press Ate or Pooped on a pet and it will show up here."));
    return;
  }
  const names = new Map(pets.map((pet) => [pet.id, pet.name]));
  const parts = [];
  let day;
  let list;
  for (const event of events) {
    const when = new Date(event.created_at);
    if (when.toDateString() !== day) {
      day = when.toDateString();
      list = el("ul");
      parts.push(el("h3", {}, when.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })), list);
    }
    const undo = guard(async () => {
      await storage.deleteEvent(event.id);
      await refresh();
    });
    list.append(el("li", {},
      el("time", {}, when.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })),
      el("span", { className: "what" },
        `${names.get(event.pet_id)} `,
        el("strong", { className: event.type }, VERB[event.type]),
        event.note ? `: ${event.note}` : ""),
      el("button", { className: "quiet", onclick: undo }, "Delete")));
  }
  $("events").replaceChildren(...parts);
}

async function refresh() {
  [pets, events] = await Promise.all([storage.getPets(), storage.getEvents()]);
  drawPets();
  drawEvents();
}

// ---------- Camera ----------

function showCamera(on) {
  $("camera-off").hidden = on;
  $("camera-toggle").textContent = on ? "Stop camera" : "Start camera";
  if (!on) $("camera-pick").hidden = true;
}

async function startCamera(deviceId) {
  showCamera(false);
  const track = await camera.start($("video"), deviceId);
  showCamera(true);
  track.onended = () => {
    camera.stop($("video"));
    showCamera(false);
    say("The camera was disconnected.", true);
  };
  const cameras = await camera.list();
  $("camera-list").replaceChildren(...cameras.map((device, i) =>
    el("option", { value: device.deviceId }, device.label || `Camera ${i + 1}`)));
  $("camera-list").value = track.getSettings().deviceId;
  $("camera-pick").hidden = cameras.length < 2;
}

$("camera-toggle").onclick = guard(async () => {
  if (camera.isOn()) {
    camera.stop($("video"));
    showCamera(false);
  } else {
    await startCamera();
  }
});
$("camera-list").onchange = guard((event) => startCamera(event.target.value));

// ---------- Add a pet ----------

function setPhoto(dataUrl) {
  newPhoto = dataUrl;
  $("photo-preview").hidden = !dataUrl;
  if (dataUrl) $("photo-preview").src = dataUrl;
}

$("photo-snap").onclick = guard(() => setPhoto(camera.photoFromVideo($("video"))));
$("photo-file").onchange = guard(async (event) => {
  const file = event.target.files[0];
  if (file) setPhoto(await camera.photoFromFile(file));
});

$("pet-form").onsubmit = guard(async (event) => {
  event.preventDefault();
  const form = event.target;
  await storage.addPet({ name: form.elements.name.value, species: form.elements.species.value, photo: newPhoto });
  form.reset();
  setPhoto(null);
  $("add-pet").open = false;
  await refresh();
  say("Pet saved.");
});

// ---------- Start ----------

guard(refresh)();
setInterval(() => {
  // Keeps "5 min ago" correct, but never interrupts someone using the list.
  if (!$("pets").contains(document.activeElement)) drawPets();
}, 60000);
