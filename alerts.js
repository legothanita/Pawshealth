// Finds pets with no eating or toilet record for a day or more. Only looks at records, draws nothing.

const ALERT_AFTER_MINUTES = 24 * 60; // to test, change 24 * 60 to 1, then change it back

const ALERT_AFTER = ALERT_AFTER_MINUTES * 60 * 1000;
const DAY = 24 * 60 * 60 * 1000;
export const WEEK = 7 * DAY; // the app loads this much history

const CHECKS = [
  { area: "eat", types: ["eat"] },
  { area: "toilet", types: ["poop", "toilet"] }, // the camera can't tell poop from pee
];

// Returns [{ key, pet, area, last, since, unnamed, watched }], longest wait first.
//   last: time of the latest record, or null if there is none in 7 days
//   since: when the wait started
//   unnamed: visits since then that nobody has named yet, any of which may be this pet
//   watched: how long a camera watched that area during the last day, in milliseconds
export function findAlerts(pets, events, watches, now) {
  const alerts = [];
  for (const pet of pets) {
    for (const { area, types } of CHECKS) {
      const records = events.filter((event) => types.includes(event.type));
      const own = records.filter((event) => event.pet_id === pet.id).map(endOf);
      const last = own.length ? Math.max(...own) : null;
      const since = last ?? Math.max(pet.created_at, now - WEEK);
      if (now - since < ALERT_AFTER) continue;
      const unnamed = records.filter((event) => event.pet_id === null && couldSee(event, pet) && endOf(event) > since).length;
      const times = watches.filter((watch) => watch.areas.includes(area) && couldSee(watch, pet));
      alerts.push({ key: `${pet.id} ${area}`, pet, area, last, since, unnamed, watched: covered(times, now - DAY, now) });
    }
  }
  return alerts.sort((a, b) => a.since - b.since);
}

// The alerts to show at the top of the page. A dismissed one comes back after a day if it is still going on,
// or as soon as a newer record starts a new wait. dismissed: { [key]: { last, until } }
export const notDismissed = (alerts, dismissed, now) => alerts.filter(({ key, last }) =>
  !dismissed[key] || (last ?? 0) > (dismissed[key].last ?? 0) || now >= dismissed[key].until);

export function dismiss(alerts, dismissed, now) {
  const recent = Object.entries(dismissed).filter(([, { until }]) => now < until);
  return Object.fromEntries([...recent, ...alerts.map(({ key, last }) => [key, { last, until: now + DAY }])]);
}

// A camera set to a group only looks for the pets in it. One without a group looks for all pets.
const couldSee = (record, pet) => record.group_id == null || pet.group_ids.includes(record.group_id);

const endOf = (event) => event.created_at + (event.seconds ?? 0) * 1000;

// Total time between from and to, counting overlapping cameras once.
function covered(watches, from, to) {
  let total = 0;
  let reached = from;
  for (const { start, end } of [...watches].sort((a, b) => a.start - b.start)) {
    const begin = Math.max(start, reached);
    const finish = Math.min(end, to);
    if (finish <= begin) continue;
    total += finish - begin;
    reached = finish;
  }
  return total;
}
