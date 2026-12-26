// Draws the page and reacts to clicks.
import * as storage from "./storage.js";
import * as camera from "./camera.js";
import * as areaTool from "./areas.js";
import * as watch from "./watch.js";
import * as watchLog from "./watchlog.js";
import { dismiss, findAlerts, notDismissed } from "./alerts.js";
import { doubtAbout, isLongEnough, isResting, lengthOf } from "./visits.js";
import { describe } from "./detector.js";
import { canDetect, isSameAnimal, labelFor, needsMore, NOT_OURS, whoIsIt } from "./recognizer.js";

const $ = (id) => document.getElementById(id);
const VERB = { eat: "ate", poop: "pooped" };
const DOUBT = { // why a food visit may not have been a meal, see visits.js
  rest: "It was lying still for some of the time.",
  pacing: "It kept moving around near the bowl.",
  long: "It stayed longer than most meals.",
};
const PLACE = { eat: "at the food area", toilet: "at the toilet area", stranger: "seen by the camera" }; // for visits the camera saw

let pets = [];
let strays = []; // how the animals look that you said are not yours
let groups = []; // { id, name }, pets that share a room
let room = null; // id of the group this device's camera watches, or null for all pets
let events = [];
let watches = []; // when a camera was watching
let dismissed = storage.getDismissed(); // alerts you closed on this device
let fresh = false; // false while the data may be out of date
let areas = storage.getAreas(room);
let newPhotos = []; // for the pet being added
let newGroups = [];
const openPhotos = new Set(); // ids of pets whose photo list is open
const closed = new Set(storage.getClosed()); // parts of the page you closed on this device
const drafts = new Map(); // pet id -> note being typed, so redrawing never loses it

// ---------- Helpers ----------

// Builds an element. Text is set as plain text, so a pet name can never run as code.
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

// Lets a part of the page be closed and opened by its title, and remembers which.
function makeFold(details, name) {
  details.open = !closed.has(name);
  details.ontoggle = () => {
    if (details.open) closed.delete(name);
    else closed.add(name);
    storage.saveClosed([...closed]);
  };
  return details;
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
const roomPets = () => [...pets.filter((pet) => room === null || pet.group_ids.includes(room)), notOurs()];

// "cat", or "dog" if you only have dogs.
const animal = () => (pets.some(({ species }) => species === "dog") && !pets.some(({ species }) => species === "cat") ? "dog" : "cat");

// Stands in for a pet, so an animal that isn't yours can be recognized and chosen the same way.
const notOurs = () => ({ id: NOT_OURS, name: `Not our ${animal()}`, examples: strays });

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
      ? [el("p", { className: "hint" }, "5 or more photos help the app tell pets apart, and notice one that isn't yours. Try front, both sides and back.")] : []));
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
    ? sections.flatMap(({ name, members }) => (groups.length
      ? [makeFold(el("details", { className: "fold" },
        el("summary", {}, el("h3", {}, name), el("span", {}, members.length)), ...members.map(petCard)), `room ${name}`)]
      : members.map(petCard)))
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
    const same = petId === NOT_OURS // one answer is enough for every visit of the same stray
      ? waitingStrangers().filter((other) => other.id !== event.id && isSameAnimal(other.looks, event.looks)) : [];
    for (const each of [event, ...same]) await storage.setVisitPet(each, petId);
    say(petId === NOT_OURS ? "Thanks. The app will remember that this one isn't yours."
      : "Thanks. The app will use this to recognize your pets better.");
  })();
  const current = [...pets, notOurs()].find((pet) => pet.id === event.pet_id);
  const guess = !current && pets.find((pet) => pet.id === event.guess);
  const couldBe = (pet) => canDetect(pet) && (event.group_id === null || pet.group_ids.includes(event.group_id));
  const inGroup = pets.filter((pet) => couldBe(pet) || pet === current);
  const stranger = event.doubt === "stranger"; // it may be a pet from another group too
  const choices = [...(inGroup.length && !stranger ? inGroup : pets.filter(canDetect)), notOurs()];
  const unsure = !current && !stranger && event.doubt; // it may not have been a meal
  const who = el("select", { ariaLabel: "Which pet was this?", onchange: () => {
    who.blur(); // done choosing, so the list may be drawn again
    setPet(choices.find(({ id }) => String(id) === who.value).id);
  } },
    ...(current ? [] : [el("option", { value: "", disabled: true, selected: true }, unsure ? "Who ate?" : "Which pet?")]),
    ...choices.map((pet) => el("option", { value: pet.id, selected: pet.id === current?.id }, pet.name)));
  return [
    who,
    " ",
    el("strong", { className: event.type }, PLACE[event.type]),
    ` for ${howLong(event.seconds)}`,
    ...(stranger && !current ? [el("p", { className: "hint" },
      `It doesn't look like any of your pets. Is it your ${animal()}?`)] : []),
    ...(unsure ? [el("p", { className: "hint" }, `${DOUBT[event.doubt]} Was it eating?`)] : []),
    ...(guess ? [el("button", { className: "guess", onclick: () => setPet(guess.id) }, unsure ? `${guess.name} ate` : `It's ${guess.name}`)] : []),
    ...(unsure ? [el("button", { className: "guess", onclick: guard(() => storage.deleteEvent(event.id)) }, "Not eating")] : []),
    ...(stranger && !current ? [
      el("button", { className: "guess", onclick: () => setPet(NOT_OURS) }, notOurs().name),
      el("button", { className: "guess", onclick: () => startNewPet(event.photo) }, "Add as a new pet")] : []),
  ];
}

let drawnEvents = ""; // what the list shows now
let choosingSince = 0; // when a "Which pet?" menu was opened, or 0

// What the history shows: a number of days ago, "all", or "waiting" for the visits that need your answer.
let period = 0;

const BOXES = [
  { name: "Food", types: ["eat"], none: "No food records" },
  { name: "Toilet", types: ["toilet", "poop"], none: "No toilet records" },
  { name: "Other cats", types: ["stranger"] }, // only shown when there are any
];

const isWaiting = (event) => event.pet_id === null;

// 0 for today, 1 for yesterday. Counts midnights, not hours.
function daysAgo(ms) {
  const midnight = (date) => new Date(date).setHours(0, 0, 0, 0);
  return Math.round((midnight(Date.now()) - midnight(ms)) / 86400000);
}

const periodName = (value) => ({ all: "All 7 days", waiting: "Needs your answer", 0: "Today", 1: "1 day ago" }[value] ?? `${value} days ago`);

function showPeriod(value) {
  period = value;
  choosingSince = 0;
  drawEvents();
}

function drawDays() {
  const choices = [...(period === "waiting" ? ["waiting"] : []), 0, 1, 2, 3, 4, 5, 6, "all"];
  const buttons = choices.map((value) =>
    el("button", { ariaPressed: String(value === period), onclick: () => showPeriod(value) }, periodName(value)));
  const { scrollLeft } = $("days");
  $("days").replaceChildren(...buttons);
  $("days").scrollLeft = scrollLeft;
}

// Draws the list again only if something in it changed, and not while you are choosing a pet from a menu.
function drawEvents() {
  if (Date.now() - choosingSince < 60000) return;
  const latest = JSON.stringify([
    events.map(({ photo, looks, ...event }) => event),
    pets.map(({ id, name, species, group_ids }) => [id, name, species, group_ids]),
    groups, period, new Date().toDateString(),
  ]);
  if (latest === drawnEvents) return;
  drawnEvents = latest;
  if (period === "waiting" && !events.some(isWaiting)) period = 0; // all answered
  drawDays();
  if (!events.length) {
    $("events").replaceChildren(el("p", { className: "empty" }, "Visits the camera sees, and anything you add with Ate or Pooped, will show up here."));
    return;
  }
  const shown = events.filter((event) =>
    period === "all" || (period === "waiting" ? isWaiting(event) : daysAgo(event.created_at) === period));
  $("events").replaceChildren(...BOXES.flatMap(({ name, types, none }) => {
    const own = shown.filter(({ type }) => types.includes(type));
    if (!own.length && !none) return [];
    return [makeFold(el("details", { className: "fold box" },
      el("summary", {}, el("h3", {}, name), el("span", {}, own.length)),
      ...(own.length ? eventList(own) : [el("p", { className: "empty" }, `${none}.`)])), `history ${name}`)];
  }));
}

// Records under the day they belong to.
function eventList(records) {
  const names = new Map(pets.map((pet) => [pet.id, pet.name]));
  const parts = [];
  let day;
  let list;
  for (const event of records) {
    const when = new Date(event.created_at);
    if (when.toDateString() !== day) {
      day = when.toDateString();
      list = el("ul");
      parts.push(el("h4", {}, when.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })), list);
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
  return parts;
}

makeFold($("history"), "history");

$("events").addEventListener("focusin", ({ target }) => (choosingSince = target.matches("select") ? Date.now() : 0));
$("events").addEventListener("focusout", () => {
  choosingSince = 0;
  setTimeout(drawEvents, 1000); // not at once, or a button you are pressing would be replaced first
});

let restored = false; // whether visits from a closed page were saved

// Runs whenever anything was saved, here or on another device.
function show(latest) {
  const chosen = latest.groups.find(({ id }) => String(id) === storage.getCameraGroup())?.id ?? null;
  if (chosen !== room) stopWatching(); // before the pets change, so visits still going on are saved correctly
  ({ pets, strays, groups, events, watches, fresh } = latest);
  if (chosen !== room) useRoom(chosen);
  $("loading").hidden = true;
  $("home").hidden = $("tabs").hidden = false;
  drawGroups();
  drawPets();
  drawEvents();
  drawAlerts();
  const unknown = events.filter(isWaiting).length;
  $("unknown").hidden = !unknown;
  $("unknown").replaceChildren(
    `${unknown} ${unknown === 1 ? "visit needs" : "visits need"} your answer, and nothing is counted until then. `,
    el("button", { onclick: () => showPeriod("waiting") }, "Answer"));
  updateWatching();
  if (!restored && (fresh || pets.length)) {
    restored = true;
    guard(restoreUnfinished)();
  }
}

// ---------- Alerts ----------

// Strangers you haven't answered about yet, newest first.
const waitingStrangers = () => events.filter(({ doubt, pet_id }) => doubt === "stranger" && pet_id === null);

// Pets with no record for a day, and one alert for all the strangers you haven't answered about.
function allAlerts() {
  const strangers = waitingStrangers();
  return [
    ...(strangers.length ? [{ key: "strangers", strangers, last: strangers[0].created_at }] : []),
    ...findAlerts(pets, events, watches, Date.now()),
  ];
}

function drawAlerts() {
  const alerts = allAlerts();
  $("alert-count").hidden = !alerts.length;
  $("alert-count").textContent = alerts.length;
  document.title = alerts.length ? `(${alerts.length}) Pawshealth` : "Pawshealth";
  $("alert-list").replaceChildren(
    ...(alerts.length ? alerts.map(alertCard) : [el("p", { className: "empty" }, pets.length
      ? "Nothing to worry about. An alert appears here when a pet has no eating or toilet record for a day."
      : "Add a pet on the Home tab first.")]),
    el("p", { className: "hint" }, "The camera can't tell poop from pee, so any toilet visit it sees counts. "
      + "Call a vet soon if a pet hasn't eaten for a day, and right away if it strains in the toilet with little or nothing coming out."));
  drawBanner(alerts);
}

const headline = ({ pet, area, since, strangers }) => (strangers
  ? `Is this your ${animal()}? One that isn't on your list was seen ${ago(strangers[0].created_at)}`
  : `${pet.name}: no ${area === "eat" ? "eating" : "toilet visit"} recorded for ${longWait(Date.now() - since)}`);

// Shows alerts at the top of the page, whichever part of it you are looking at.
function drawBanner(alerts) {
  const waiting = notDismissed(alerts, dismissed, Date.now());
  const isFirstLook = !fresh && performance.now() < 10000; // the copy on this device may be out of date
  $("banner").hidden = !waiting.length || isFirstLook || !$("alerts").hidden;
  if ($("banner").hidden) return;
  const lines = waiting.slice(0, 2).map(headline);
  if (waiting.length > 2) lines.push(`And ${waiting.length - 2} more`);
  const text = lines.join("\n");
  if ($("banner-text").innerText !== text) $("banner-text").innerText = text; // so it is only read aloud once
}

$("banner-open").onclick = () => {
  openTab("alerts");
  scrollTo(0, 0);
};
$("banner-dismiss").onclick = () => {
  dismissed = dismiss(allAlerts(), dismissed, Date.now());
  storage.saveDismissed(dismissed);
  drawAlerts();
};

function strangerCard(alert) {
  const { strangers } = alert;
  return el("div", { className: "alert" },
    el("strong", {}, headline(alert)),
    el("div", { className: "row" }, ...strangers.slice(0, 5).map(({ photo }) => el("img", { src: photo, alt: "What the camera saw" }))),
    el("p", {}, `${strangers.length === 1 ? "1 visit waits" : `${strangers.length} visits wait`} for your answer, and nothing is counted until then.`),
    el("div", { className: "row" }, el("button", { onclick: () => {
      openTab("home");
      $("history").open = true;
      showPeriod("waiting");
      $("unknown").scrollIntoView();
    } }, "Answer")));
}

function alertCard(alert) {
  if (alert.strangers) return strangerCard(alert);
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
      `${unnamed} ${place} ${unnamed === 1 ? "visit" : "visits"} since then still ${unnamed === 1 ? "needs" : "need"} your answer, so ${pet.name} may have been there. Answer on the Home tab.`)] : []),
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
  drawAlerts();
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
  if (videoWidth) $("video").parentElement.style.setProperty("--shape", videoWidth / videoHeight);
};

async function startCamera(deviceId) {
  // Pressing twice would open the camera twice, and one of them could never be turned off.
  $("camera-toggle").disabled = $("camera-list").disabled = true;
  try {
    await openCamera(deviceId);
  } finally {
    $("camera-toggle").disabled = $("camera-list").disabled = false;
  }
}

async function openCamera(deviceId) {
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
      onStranger: guard(saveStranger),
      onError: (err) => {
        $("status").textContent = "Detection has a problem. Trying again.";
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
  keepUnfinished([]);
  onScreen = [];
  $("name-pet").hidden = $("naming").hidden = true;
}

// Points this device's camera at another group. Call stopWatching first, and updateWatching after.
function useRoom(id) {
  room = id;
  areas = storage.getAreas(room);
  showAreaList();
}

$("camera-group").onchange = () => {
  const id = chosenGroup($("camera-group"));
  areaTool.cancel();
  stopWatching();
  storage.saveCameraGroup(id);
  useRoom(id);
  updateWatching();
};

// The kinds of area this camera has: "eat", "toilet", both or none.
const markedTypes = () => Object.keys(areas).filter((type) => areas[type].length);

let onScreen = []; // the pets in the latest look

function showLook(seen, visits) {
  const choices = roomPets();
  onScreen = seen;
  if (visits.length !== openVisits.length || Date.now() - keptAt > KEEP_EVERY) keepUnfinished(visits);
  guard(() => watchLog.note(Date.now(), markedTypes(), room))();
  areaTool.show($("layer"), areas, seen.map((pet) =>
    ({ box: pet.box, text: labelFor(pet.track, choices), sure: whoIsIt(pet.track, choices).sure })));
  $("name-pet").hidden = !seen.length;
  const stranger = seen.find(({ track }) => !track.asked && whoIsIt(track, choices).stranger);
  if (stranger && $("naming").hidden) askAboutStranger(stranger);
  const now = visits.filter(isLongEnough).map((visit) => `${labelFor(visit.track, choices)} ${isResting(visit)
    ? "resting near the food" : `${PLACE[visit.type]} for ${howLong(Math.round(lengthOf(visit) / 1000))}`}`);
  $("status").textContent = now.length ? `${now.join(". ")}.` : markedTypes().length
    ? "Watching for your pets." : "Add a food or toilet area to record visits.";
}

// Asks who a pet on the video is, and remembers how it looks.
function askName(seen, isStranger = false) {
  const picture = seen.takePicture();
  const close = () => ($("naming").hidden = true);
  const choose = (pet) => guard(async () => {
    close();
    const missing = needsMore(pet) - 1; // this one counts too
    seen.track.confirmed = pet.id;
    seen.track.visitor = roomPets().some(({ id }) => id === pet.id) ? null : pet; // a pet from another group
    await storage.addLooks(pet.id, describe(picture));
    say(pet.id === NOT_OURS ? "Got it. The app will remember that this one isn't yours." : missing > 0
      ? `Got it. Name ${pet.name} ${missing} more time${missing === 1 ? "" : "s"}, from other angles, or add more photos.`
      : `Got it. That's ${pet.name}.`);
  });
  $("naming").replaceChildren(
    el("img", { src: picture.toDataURL("image/jpeg", 0.8), alt: "The pet to name" }),
    el("span", {}, isStranger ? `This ${animal()} doesn't look like any of your pets. Is it yours?` : "Who is this?"),
    ...(isStranger ? pets : roomPets()).filter(canDetect).map((pet) => el("button", { onclick: choose(pet) }, pet.name)),
    el("button", { onclick: choose(notOurs()) }, notOurs().name),
    ...(isStranger ? [el("button", { onclick: () => {
      close();
      startNewPet(picture.toDataURL("image/jpeg", 0.8));
    } }, "Add as a new pet")] : []),
    el("button", { className: "quiet", onclick: close }, "Cancel"));
  $("naming").hidden = false;
}

// Asks once about each stranger, even if it walks in and out of view.
const askedAbout = [];
function askAboutStranger(seen) {
  seen.track.asked = true;
  const looks = describe(seen.takePicture());
  if (askedAbout.some((other) => isSameAnimal(looks, other))) return;
  askedAbout.push(looks);
  askName(seen, true);
}

$("name-pet").onclick = () => {
  const pet = onScreen.find(({ track }) => !whoIsIt(track, roomPets()).sure) ?? onScreen[0];
  if (pet) askName(pet);
};

// Tapping a pet on the video does the same.
$("video").parentElement.addEventListener("click", (event) => {
  if (areaTool.isDrawing()) return;
  const r = event.currentTarget.getBoundingClientRect();
  const x = (event.clientX - r.left) / r.width;
  const y = (event.clientY - r.top) / r.height;
  const pet = onScreen.find(({ box: b }) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h);
  if (pet) askName(pet);
});

// Visits still going on are kept in this browser, in case the page closes before they end.
const KEEP_EVERY = 5000;
let openVisits = [];
let keptAt = 0;

function keepUnfinished(visits) {
  openVisits = visits;
  keptAt = Date.now();
  storage.saveUnfinished(visits.filter((visit) => isLongEnough(visit) || doubtAbout(visit)).map(recordOf));
}
addEventListener("pagehide", () => keepUnfinished(openVisits));

async function restoreUnfinished() {
  for (const visit of await storage.takeUnfinished()) {
    if ([null, NOT_OURS].includes(visit.guess) || pets.some(({ id }) => id === visit.guess)) await storage.addVisit(visit);
  }
}

async function saveVisit(visit) {
  if (!roomPets().some(canDetect)) return;
  const record = recordOf(visit);
  if (record.doubt === "stranger") strangerVisitEnd = visit.lastSeen;
  const saving = storage.addVisit(record);
  keepUnfinished(openVisits.filter((other) => other !== visit));
  await saving;
}

let strangerVisitEnd = 0; // when a stranger was last at the food or toilet

// Saves a stranger that has left, so you can still answer later or on another device.
async function saveStranger(sighting) {
  const record = recordOf(sighting);
  if (record.doubt !== "stranger") return; // you already said who it was
  const isKnown = strangerVisitEnd >= sighting.start // that visit already asks about it
    || waitingStrangers().some((event) => isSameAnimal(event.looks, record.looks));
  $("naming").hidden = true; // the question is in the list from now on
  if (!isKnown) await storage.addVisit(record);
}

// A visit the way storage.js saves it.
function recordOf(visit) {
  if (visit.described !== visit.picture) { // this takes a moment, so only when there is a clearer picture
    visit.described = visit.picture;
    visit.photo = visit.picture.toDataURL("image/jpeg", 0.8);
    visit.looks = looksOrNull(visit.picture);
  }
  const { pet, sure, stranger } = whoIsIt(visit.track, roomPets());
  const isStray = pet?.id === NOT_OURS;
  const doubt = stranger ? "stranger" : isStray ? null : doubtAbout(visit);
  return {
    pet_id: sure && !doubt ? pet.id : null, // not counted for any pet until you choose
    doubt,
    guess: pet?.id ?? null,
    group_id: room,
    type: visit.type,
    start: visit.start,
    seconds: Math.round(lengthOf(visit) / 1000),
    photo: visit.photo,
    looks: visit.looks,
  };
}

// The visit matters more than what it can teach, so save it even if the detector has a problem.
function looksOrNull(picture) {
  try {
    return describe(picture);
  } catch {
    return null;
  }
}

function setAreas(changed) {
  areas = changed;
  storage.saveAreas(areas, room);
  showAreaList();
  updateWatching();
}

// One button for each area, to remove only that one.
function showAreaList() {
  $("area-list").replaceChildren(...areaTool.named(areas).map(({ type, box, name }) =>
    el("button", {
      ariaLabel: `Remove ${name} area`,
      onclick: () => setAreas({ ...areas, [type]: areas[type].filter((other) => other !== box) }),
    }, `${name} ×`)));
  $("clear-areas").hidden = !markedTypes().length;
}

const markArea = (type, help) => guard(async () => {
  say(help);
  const box = await areaTool.draw($("video").parentElement, $("layer"), type);
  if (!box) return;
  setAreas({ ...areas, [type]: [...areas[type], box] });
});
$("mark-eat").onclick = markArea("eat", "Drag a small box around just the food bowl, not the floor next to it.");
$("mark-toilet").onclick = markArea("toilet", "Drag a box around the whole toilet.");
$("clear-areas").onclick = () => setAreas({ eat: [], toilet: [] });
showAreaList();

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

// Opens the form with a picture from the camera already in it.
function startNewPet(photo) {
  setPhotos([photo]);
  $("add-pet").open = true;
  $("pet-form").elements.name.focus();
  $("add-pet").scrollIntoView({ block: "center" });
}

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
  $("loading").textContent = "Loading your pets.";
  $("loading").hidden = !user;
  $("account").hidden = !user;
  $("email").textContent = user?.email ?? "";
  if (user) guard(offerCopy)();
  else $("home").hidden = $("tabs").hidden = $("alerts").hidden = $("banner").hidden = true;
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

// Until your pets are loaded, the problem also stays on the page in place of "Loading your pets."
function showProblem(text) {
  $("loading").textContent = text;
  say(text, true);
}

guard(() => storage.open({
  onChange: show,
  onUser: showUser,
  onProblem: showProblem,
}).catch((err) => showProblem(err.message)))();

setInterval(() => {
  // Keeps "5 min ago" correct, but never interrupts someone using the list.
  if (!$("pets").contains(document.activeElement)) drawPets();
  drawEvents();
  if (!$("alert-list").contains(document.activeElement)) drawAlerts();
}, 60000);
