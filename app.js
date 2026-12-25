// Draws the page and reacts to clicks.
import * as storage from "./storage.js";
import * as camera from "./camera.js";
import * as areaTool from "./areas.js";
import * as watch from "./watch.js";
import * as watchLog from "./watchlog.js";
import { findAlerts } from "./alerts.js";
import * as emailer from "./emailer.js";
import { isLongEnough } from "./visits.js";
import { describe } from "./detector.js";
import { canDetect, labelFor, needsMore, whoIsIt } from "./recognizer.js";

const $ = (id) => document.getElementById(id);
const VERB = { eat: "ate", poop: "pooped" };
const PLACE = { eat: "at the food area", toilet: "at the toilet area" }; // for visits the camera saw

let pets = [];
let groups = []; // { id, name }, pets that share a room
let room = null; // id of the group this device's camera watches, or null for all pets
let events = [];
let watches = []; // when a camera was watching
let settings = {}; // shared by all devices
let fresh = false; // false while the data may be out of date
let areas = storage.getAreas(room);
let newPhotos = []; // for the pet being added
let newGroups = [];
const openPhotos = new Set(); // ids of pets whose photo list is open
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

function howLong(seconds) {
  if (seconds < 60) return `${seconds} s`;
  const rest = seconds % 60;
  return `${Math.floor(seconds / 60)} min${rest ? ` ${rest} s` : ""}`;
}

// "1 day 3 h", or "5 min" when testing with a short wait
function longWait(ms) {
  if (ms < 24 * 3600000) return ago(Date.now() - ms).replace(" ago", "").replace("just now", "less than 1 min");
  const hours = Math.floor(ms / 3600000);
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? "" : "s"}${hours % 24 ? ` ${hours % 24} h` : ""}`;
}

// For example "20 min ago. Today: 3 times, 12 min 5 s"
function summary(pet, types) {
  const own = events.filter((e) => e.pet_id === pet.id && types.includes(e.type)); // newest first
  if (!own.length) return "nothing in 7 days";
  const today = own.filter((e) => new Date(e.created_at).toDateString() === new Date().toDateString());
  const seconds = today.reduce((sum, e) => sum + (e.seconds ?? 0), 0);
  const count = today.length === 1 ? "once" : `${today.length} times`;
  return ago(own[0].created_at)
    + (today.length ? `. Today: ${count}${seconds ? `, ${howLong(seconds)}` : ""}` : "");
}

// The pets the camera on this device can be looking at.
const roomPets = () => (room === null ? pets : pets.filter((pet) => pet.group_ids.includes(room)));

// Fills a group menu, and returns the id behind a menu's choice.
function fillGroups(menu, noneText, chosen) {
  menu.replaceChildren(el("option", { value: "" }, noneText),
    ...groups.map((group) => el("option", { value: group.id }, group.name)));
  menu.value = chosen ?? "";
  if (menu.selectedIndex < 0) menu.value = "";
}
const chosenGroup = (menu) => groups.find(({ id }) => String(id) === menu.value)?.id ?? null;

// ---------- Drawing ----------

function petCard(pet) {
  const note = el("input", { placeholder: "Note (optional)", maxLength: 200, ariaLabel: `Note for ${pet.name}`, value: drafts.get(pet.id) ?? "" });
  note.dataset.pet = pet.id;
  note.oninput = () => drafts.set(pet.id, note.value);
  const log = (type) => guard(async () => {
    await storage.addEvent({ pet_id: pet.id, type, note: note.value });
    drafts.delete(pet.id);
    drawPets();
    say(`Saved: ${pet.name} ${VERB[type]}.`);
  });
  const remove = guard(async () => {
    if (!confirm(`Remove ${pet.name} and all of their photos and records?`)) return;
    await storage.deletePet(pet.id);
  });
  const photos = pet.examples.filter((example) => example.image);

  return el("div", { className: "pet" },
    el("div", { className: "pet-top" },
      photos.length
        ? el("img", { className: "avatar", src: photos[0].image, alt: "" })
        : el("div", { className: "avatar", ariaHidden: "true" }, [...pet.name][0].toUpperCase()),
      el("div", { className: "pet-info" },
        el("strong", {}, pet.name),
        el("p", {}, `Ate: ${summary(pet, ["eat"])}`),
        el("p", {}, `Toilet: ${summary(pet, ["poop", "toilet"])}`)),
      el("button", { className: "quiet", onclick: remove, ariaLabel: `Remove ${pet.name}` }, "Remove")),
    el("div", { className: "pet-log" },
      note,
      el("button", { className: "eat", onclick: log("eat") }, "Ate"),
      el("button", { className: "poop", onclick: log("poop") }, "Pooped")),
    ...(groups.length ? [el("div", { className: "pet-groups", role: "group", ariaLabel: `Groups for ${pet.name}` },
      ...groupBoxes(pet.group_ids, guard((ids) => storage.setPetGroups(pet.id, ids)), pet.id))] : []),
    photoList(pet, photos));
}

// One checkbox per group, because a pet can live in several rooms. onChange gets the ids of the ticked ones.
function groupBoxes(chosen, onChange, key) {
  const boxes = groups.map((group) => {
    const box = el("input", { type: "checkbox", checked: chosen.includes(group.id) });
    box.dataset.pet = `${key} ${group.id}`; // keeps the focus here when the list is redrawn
    box.onchange = () => onChange(groups.filter((_, i) => boxes[i].checked).map(({ id }) => id));
    return box;
  });
  return groups.map((group, i) => el("label", {}, boxes[i], group.name));
}

function photoList(pet, photos) {
  const list = el("details", { open: openPhotos.has(pet.id) },
    el("summary", {}, `Photos (${photos.length})`),
    photoRow(photos.map(({ image }) => image), pet.name, guard((i) => storage.deletePhoto(photos[i].id))),
    el("div", { className: "row" },
      el("button", { onclick: () => pickPhotos((images) => storage.addPhotos(pet.id, images)) }, "Add photos"),
      el("button", { onclick: guard(() => storage.addPhotos(pet.id, [camera.photoFromVideo($("video"))])) }, "Take photo from camera")),
    ...(canDetect(pet) && photos.length < 5
      ? [el("p", { className: "hint" }, "5 or more photos help the app tell similar pets apart. Try front, both sides and back.")] : []));
  list.ontoggle = () => (list.open ? openPhotos.add(pet.id) : openPhotos.delete(pet.id));
  return list;
}

// Small pictures, each with a button to remove it.
const photoRow = (images, name, onRemove) => el("div", { className: "photos" }, ...images.map((image, i) =>
  el("div", {},
    el("img", { src: image, alt: `Photo ${i + 1} of ${name}` }),
    el("button", { type: "button", onclick: () => onRemove(i), ariaLabel: `Remove photo ${i + 1} of ${name}` }, "×"))));

// Opens the file chooser, then passes the chosen photos to the action.
let usePhotos = null;
function pickPhotos(action) {
  usePhotos = action;
  $("photo-files").value = "";
  $("photo-files").click();
}
$("photo-files").onchange = guard(async (event) => {
  const images = [];
  for (const file of event.target.files) images.push(await camera.photoFromFile(file));
  if (images.length) await usePhotos(images);
});

function drawPets() {
  const typingFor = document.activeElement?.dataset.pet; // another device may update the list while you type
  // Pets under the names of their groups, then the ones without a group. Each pet is listed once.
  const byGroups = new Map();
  for (const group of [...groups, null]) {
    for (const pet of pets) {
      const own = groups.filter(({ id }) => pet.group_ids.includes(id));
      if ((own[0] ?? null) !== group) continue;
      const name = own.map((each) => each.name).join(" + ") || "No group";
      byGroups.set(name, [...(byGroups.get(name) ?? []), pet]);
    }
  }
  const sections = [...byGroups].map(([name, members]) => ({ name, members }));
  $("pets").replaceChildren(...(pets.length
    ? sections.flatMap(({ name, members }) =>
      [...(groups.length ? [el("h3", {}, name)] : []), ...members.map(petCard)])
    : [el("p", { className: "empty" }, "No pets yet. Add your first one below.")]));
  if (typingFor) $("pets").querySelector(`[data-pet="${CSS.escape(typingFor)}"]`)?.focus();
}

function drawGroups() {
  fillGroups($("camera-group"), "All pets", room);
  $("camera-group-pick").hidden = !groups.length;
  $("new-pet-groups").replaceChildren(...groupBoxes(newGroups, (ids) => (newGroups = ids), "new"));
  $("new-pet-groups").hidden = !groups.length;

  // Don't replace a name while it is being changed.
  const typing = document.activeElement ?? document.body;
  if (typing.matches("#group-list input") && typing.value !== typing.defaultValue) return;
  $("group-list").replaceChildren(...groups.map((group) => {
    const name = el("input", { defaultValue: group.name, maxLength: 40, ariaLabel: `Name of group ${group.name}` });
    name.onchange = async () => {
      try {
        await storage.renameGroup(group.id, name.value);
      } catch (err) {
        name.value = group.name;
        say(err.message, true);
      }
    };
    const remove = guard(async () => {
      if (!confirm(`Delete the group ${group.name}? Its pets and their records stay.`)) return;
      await storage.deleteGroup(group.id);
    });
    return el("div", { className: "group" }, name,
      el("button", { type: "button", className: "quiet", onclick: remove, ariaLabel: `Delete group ${group.name}` }, "Delete"));
  }));
}

// What the camera saw, with a way to say or correct which pet it was.
function visitText(event) {
  const setPet = (petId) => guard(async () => {
    await storage.setVisitPet(event, petId);
    say("Thanks. The app will use this to recognize your pets better.");
  })();
  const current = pets.find((pet) => pet.id === event.pet_id);
  const guess = !current && pets.find((pet) => pet.id === event.guess);
  const couldBe = (pet) => canDetect(pet) && (event.group_id === null || pet.group_ids.includes(event.group_id));
  const inGroup = pets.filter((pet) => couldBe(pet) || pet === current);
  const choices = inGroup.length ? inGroup : pets.filter(canDetect); // its pets may have moved to another group
  const who = el("select", { ariaLabel: "Which pet was this?", onchange: () => setPet(choices.find(({ id }) => String(id) === who.value).id) },
    ...(current ? [] : [el("option", { value: "", disabled: true, selected: true }, "Which pet?")]),
    ...choices.map((pet) => el("option", { value: pet.id, selected: pet === current }, pet.name)));
  return [
    current && choices.length === 1 ? current.name : who,
    " ",
    el("strong", { className: event.type }, PLACE[event.type]),
    ` for ${howLong(event.seconds)}`,
    ...(guess ? [el("button", { className: "guess", onclick: () => setPet(guess.id) }, `It's ${guess.name}`)] : []),
  ];
}

function drawEvents() {
  if (!events.length) {
    $("events").replaceChildren(el("p", { className: "empty" }, "Visits the camera sees, and anything you add with Ate or Pooped, will show up here."));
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
    });
    const byCamera = event.source === "camera";
    const place = groups.find((group) => group.id === event.group_id)?.name;
    list.append(el("li", {},
      el("time", {}, when.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }), place ? ` · ${place}` : ""),
      ...(byCamera ? [el("img", { src: event.photo, alt: "What the camera saw" })] : []),
      el("div", { className: "what" }, ...(byCamera ? visitText(event) : [
        `${names.get(event.pet_id) ?? "Removed pet"} `,
        el("strong", { className: event.type }, VERB[event.type]),
        event.note ? `: ${event.note}` : ""])),
      el("button", { className: "quiet", onclick: undo }, "Delete")));
  }
  $("events").replaceChildren(...parts);
}

// Runs whenever anything was saved, here or on another device.
function show(latest) {
  const chosen = latest.groups.find(({ id }) => String(id) === storage.getCameraGroup())?.id ?? null;
  if (chosen !== room) stopWatching(); // before the pets change, so visits still going on are saved correctly
  ({ pets, groups, events, watches, settings, fresh } = latest);
  if (chosen !== room) useRoom(chosen);
  $("loading").hidden = true;
  $("home").hidden = $("tabs").hidden = false;
  drawGroups();
  drawPets();
  drawEvents();
  drawAlerts();
  drawEmailState();
  const unknown = events.filter((event) => event.pet_id === null).length;
  $("unknown").hidden = !unknown;
  $("unknown").textContent = `${unknown} ${unknown === 1 ? "visit needs" : "visits need"} you to say which pet it was. They aren't counted until you do.`;
  updateWatching();
}

// ---------- Alerts ----------

function drawAlerts() {
  const alerts = findAlerts(pets, events, watches, Date.now());
  $("alert-count").hidden = !alerts.length;
  $("alert-count").textContent = alerts.length;
  document.title = alerts.length ? `(${alerts.length}) Pawshealth` : "Pawshealth";
  $("alert-list").replaceChildren(
    ...(alerts.length ? alerts.map(alertCard) : [el("p", { className: "empty" }, pets.length
      ? "Nothing to worry about. An alert appears here when a pet has no eating or toilet record for a day."
      : "Add a pet on the Home tab first.")]),
    el("p", { className: "hint" }, "The camera can't tell poop from pee, so any toilet visit it sees counts. "
      + "Call a vet soon if a pet hasn't eaten for a day, and right away if it strains in the toilet with little or nothing coming out."));
  if (fresh) guard(() => emailer.sendDue(alerts, settings, writeEmail))();
}

const headline = ({ pet, area, since }) =>
  `${pet.name}: no ${area === "eat" ? "eating" : "toilet visit"} recorded for ${longWait(Date.now() - since)}`;

function writeEmail(alerts) {
  return {
    subject: `Pawshealth: ${headline(alerts[0])}${alerts.length > 1 ? `, and ${alerts.length - 1} more` : ""}`,
    message: [
      ...alerts.map((alert) => `${headline(alert)}.${alert.unnamed
        ? ` Visits since then that still need a name: ${alert.unnamed}.` : ""}`),
      "If the camera was off, a visit may have been missed. Open Pawshealth to check or to add a record.",
      "Call a vet soon if a pet really hasn't eaten for a day, and right away if it strains in the toilet with little or nothing coming out.",
    ].join("\n\n"),
  };
}

function drawEmailState() {
  const ids = settings.email;
  $("email-state").textContent = `Email alerts: ${ids?.on ? "on" : "off"}`;
  $("email-off").hidden = !ids?.on;
  for (const input of $("email-form").querySelectorAll("input")) {
    if (!input.value && document.activeElement !== input) input.value = ids?.[input.name] ?? "";
  }
}

$("email-form").onsubmit = guard(async (event) => {
  event.preventDefault();
  const { service, template, key } = event.target.elements;
  const ids = { service: service.value.trim(), template: template.value.trim(), key: key.value.trim(), on: true };
  await emailer.sendTest(ids); // only turned on if this works
  await storage.updateSetting("email", () => ids);
  say("Test email sent. Check your inbox, and the spam folder too.");
});
$("email-off").onclick = guard(async () => {
  await storage.updateSetting("email", (ids) => ({ ...ids, on: false }));
  say("Email alerts are off.");
});

function alertCard(alert) {
  const { pet, area, last, since, unnamed, watched } = alert;
  const eating = area === "eat";
  const log = (type) => guard(async () => {
    await storage.addEvent({ pet_id: pet.id, type, note: "" });
    say(`Saved: ${pet.name} ${VERB[type]}.`);
  });
  const when = new Date(since).toLocaleString(undefined, { weekday: "long", hour: "2-digit", minute: "2-digit" });
  const hours = Math.round(watched / 3600000);
  const place = eating ? "food" : "toilet";
  return el("div", { className: "alert" },
    el("strong", {}, headline(alert)),
    el("p", {}, last ? `Last record: ${when}.` : "There is no record in the last 7 days, or since you added this pet."),
    ...(unnamed ? [el("p", { className: "maybe" },
      `${unnamed} ${place} ${unnamed === 1 ? "visit" : "visits"} since then still ${unnamed === 1 ? "needs" : "need"} a name, so ${pet.name} may have been there. Name ${unnamed === 1 ? "it" : "them"} on the Home tab.`)] : []),
    ...(hours < 23 ? [el("p", { className: "maybe" },
      `The camera watched the ${place} area for ${hours < 1 ? "less than 1 h" : `about ${hours} h`} of the last 24 h, so a visit may have been missed.`)] : []),
    el("div", { className: "row" },
      el("button", { className: eating ? "eat" : "poop", onclick: log(eating ? "eat" : "poop") },
        eating ? `${pet.name} ate just now` : `${pet.name} pooped just now`)));
}

function openTab(name) {
  const alertsOpen = name === "alerts";
  $("tab-home").ariaSelected = String(!alertsOpen);
  $("tab-alerts").ariaSelected = String(alertsOpen);
  $("alerts").hidden = !alertsOpen;
  $("home").classList.toggle("away", alertsOpen);
  $("home").inert = alertsOpen;
}
$("tab-home").onclick = () => openTab("home");
$("tab-alerts").onclick = () => openTab("alerts");

// ---------- Camera ----------

function showCamera(on) {
  $("camera-off").hidden = on;
  $("camera-toggle").textContent = on ? "Stop camera" : "Start camera";
  $("area-buttons").hidden = !on;
  if (!on) {
    $("camera-pick").hidden = true;
    areaTool.cancel();
  }
  updateWatching();
}

// Match the box to the camera's shape, so drawn areas line up with the picture.
$("video").onresize = () => {
  const { videoWidth, videoHeight } = $("video");
  if (videoWidth) $("video").parentElement.style.aspectRatio = `${videoWidth} / ${videoHeight}`;
};

async function startCamera(deviceId) {
  camera.stop($("video"));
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

// ---------- Automatic detection ----------

// Starts or stops watching, depending on what is set up, and says what is missing.
function updateWatching() {
  const missing = !camera.isOn() ? "Start the camera to detect visits automatically."
    : !roomPets().some(canDetect) ? (room === null
      ? "Add a cat or dog to detect visits automatically."
      : `Put a cat or dog in ${groups.find(({ id }) => id === room).name} to detect visits automatically.`)
    : null;
  if (missing) {
    stopWatching();
    $("status").textContent = missing;
    areaTool.show($("layer"), camera.isOn() ? areas : {}, []);
  } else if (!watch.isWatching()) {
    $("status").textContent = "Getting the pet detector ready. The first time can take a minute.";
    areaTool.show($("layer"), areas, []);
    watch.start($("video"), {
      getAreas: () => areas,
      getPets: roomPets,
      onLook: showLook,
      onVisit: guard(saveVisit),
      onError: (err) => {
        $("status").textContent = "Detection is off.";
        say(err.message, true);
      },
    });
  }
}

// Saves visits that are still going on, for the pets and group being watched until now.
function stopWatching() {
  if (watch.isWatching()) {
    watch.stop();
    guard(watchLog.stop)();
  }
  onScreen = [];
  $("name-pet").hidden = $("naming").hidden = true;
}

// Points this device's camera at another group. Call stopWatching first, and updateWatching after.
function useRoom(id) {
  room = id;
  areas = storage.getAreas(room);
}

$("camera-group").onchange = () => {
  const id = chosenGroup($("camera-group"));
  areaTool.cancel();
  stopWatching();
  storage.saveCameraGroup(id);
  useRoom(id);
  updateWatching();
};

let onScreen = []; // the pets in the latest look

function showLook(seen, visits) {
  const choices = roomPets();
  onScreen = seen;
  guard(() => watchLog.note(Date.now(), Object.keys(areas), room))();
  areaTool.show($("layer"), areas, seen.map((pet) =>
    ({ box: pet.box, text: labelFor(pet.track, choices), sure: whoIsIt(pet.track, choices).sure })));
  $("name-pet").hidden = !seen.length || choices.filter(canDetect).length < 2;
  const now = visits.filter(isLongEnough).map((visit) =>
    `${labelFor(visit.track, choices)} ${PLACE[visit.type]} for ${howLong(Math.round((visit.lastSeen - visit.start) / 1000))}`);
  $("status").textContent = now.length ? `${now.join(". ")}.` : Object.keys(areas).length
    ? "Watching for your pets." : "Mark the food or toilet area to record visits.";
}

// Asks who a pet on the video is, and remembers how it looks.
function askName(seen) {
  const picture = seen.takePicture();
  const close = () => ($("naming").hidden = true);
  const choose = (pet) => guard(async () => {
    close();
    const missing = needsMore(pet) - 1; // this one counts too
    seen.track.confirmed = pet.id;
    await storage.addLooks(pet.id, describe(picture));
    say(missing > 0
      ? `Got it. Name ${pet.name} ${missing} more time${missing === 1 ? "" : "s"}, from other angles, or add more photos.`
      : `Got it. That's ${pet.name}.`);
  });
  $("naming").replaceChildren(
    el("img", { src: picture.toDataURL("image/jpeg", 0.8), alt: "The pet to name" }),
    el("span", {}, "Who is this?"),
    ...roomPets().filter(canDetect).map((pet) => el("button", { onclick: choose(pet) }, pet.name)),
    el("button", { className: "quiet", onclick: close }, "Cancel"));
  $("naming").hidden = false;
}

$("name-pet").onclick = () => {
  const pet = onScreen.find(({ track }) => !whoIsIt(track, roomPets()).sure) ?? onScreen[0];
  if (pet) askName(pet);
};

// Tapping a pet on the video does the same.
$("video").parentElement.addEventListener("pointerdown", (event) => {
  if (event.currentTarget.classList.contains("drawing") || roomPets().filter(canDetect).length < 2) return;
  const r = event.currentTarget.getBoundingClientRect();
  const x = (event.clientX - r.left) / r.width;
  const y = (event.clientY - r.top) / r.height;
  const pet = onScreen.find(({ box: b }) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h);
  if (pet) askName(pet);
});

async function saveVisit(visit) {
  if (!roomPets().some(canDetect)) return;
  const { pet, sure } = whoIsIt(visit.track, roomPets());
  await storage.addVisit({
    pet_id: sure ? pet.id : null, // not counted for any pet until you choose
    guess: pet?.id ?? null,
    group_id: room,
    type: visit.type,
    start: visit.start,
    seconds: Math.round((visit.lastSeen - visit.start) / 1000),
    photo: visit.picture.toDataURL("image/jpeg", 0.8),
    looks: describe(visit.picture),
  });
}

const markArea = (type, name) => guard(async () => {
  say(`Drag a box on the video around the spot where your pet stands to use the ${name}.`);
  const box = await areaTool.draw($("video").parentElement, $("layer"), type);
  if (!box) return;
  areas = { ...areas, [type]: box };
  storage.saveAreas(areas, room);
  updateWatching();
});
$("mark-eat").onclick = markArea("eat", "food bowl");
$("mark-toilet").onclick = markArea("toilet", "toilet");
$("clear-areas").onclick = () => {
  areas = {};
  storage.saveAreas(areas, room);
  updateWatching();
};

// ---------- Add a pet ----------

function setPhotos(images) {
  if (images.length > storage.MAX_PHOTOS) throw new Error(`A pet can have up to ${storage.MAX_PHOTOS} photos.`);
  newPhotos = images;
  $("photo-preview").replaceChildren(...photoRow(images, "your new pet", (i) =>
    setPhotos(images.filter((_, other) => other !== i))).children);
}

$("photo-snap").onclick = guard(() => setPhotos([...newPhotos, camera.photoFromVideo($("video"))]));
$("photo-pick").onclick = () => pickPhotos((images) => setPhotos([...newPhotos, ...images]));

$("pet-form").onsubmit = guard(async (event) => {
  event.preventDefault();
  const form = event.target;
  await storage.addPet({
    name: form.elements.name.value,
    species: form.elements.species.value,
    group_ids: newGroups.filter((id) => groups.some((group) => group.id === id)),
    photos: newPhotos,
  });
  form.reset();
  setPhotos([]);
  newGroups = [];
  drawGroups();
  $("add-pet").open = false;
  say("Pet saved.");
});

// ---------- Groups ----------

$("group-form").onsubmit = guard(async (event) => {
  event.preventDefault();
  const { name } = event.target.elements;
  await storage.addGroup(name.value);
  say(`Added ${name.value.trim()}. Now tick this group on each pet that goes there.`);
  event.target.reset();
});

// ---------- Dark mode ----------

const showTheme = () => ($("theme").ariaChecked = String(document.documentElement.dataset.theme === "dark"));
$("theme").onclick = () => {
  const theme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = theme;
  storage.saveTheme(theme);
  showTheme();
};
showTheme();

// ---------- Start ----------

function showUser(user) {
  $("login").hidden = Boolean(user);
  $("loading").hidden = !user;
  $("account").hidden = !user;
  $("email").textContent = user?.email ?? "";
  if (user) guard(offerCopy)();
  else $("home").hidden = $("tabs").hidden = $("alerts").hidden = true;
}

$("login").onsubmit = guard(async (event) => {
  event.preventDefault();
  const { email, password } = event.target.elements;
  await storage.signIn(email.value, password.value);
  event.target.reset();
});

$("sign-out").onclick = guard(async () => {
  camera.stop($("video"));
  showCamera(false); // saves visits that are still going on
  await storage.signOut();
  location.reload();
});

// Offers to move the pets that were saved in this browser before Firebase was set up.
async function offerCopy() {
  const saved = await storage.petsToCopy();
  $("copy").hidden = !saved;
  if (saved) {
    $("copy-text").textContent = `This browser still has pets from before you signed in: ${saved.map((pet) => pet.name).join(", ")}. `
      + "Copy them, with their photos and records, to your account?";
  }
}
$("copy-yes").onclick = guard(async () => {
  $("copy-yes").disabled = true;
  try {
    await storage.copyToCloud();
    $("copy").hidden = true;
    say("Copied. Your other devices will show them too.");
  } finally {
    $("copy-yes").disabled = false;
  }
});
$("copy-no").onclick = () => {
  storage.skipCopy();
  $("copy").hidden = true;
};

if (storage.usesCloud) $("where").textContent = "Video stays on this device. Records and visit pictures sync to your account.";

guard(() => storage.open({
  onChange: show,
  onUser: showUser,
  onProblem: (text) => say(text, true),
}))();

setInterval(() => {
  // Keeps "5 min ago" correct, but never interrupts someone using the list.
  if (!$("pets").contains(document.activeElement)) drawPets();
  if (!$("alert-list").contains(document.activeElement)) drawAlerts();
}, 60000);
