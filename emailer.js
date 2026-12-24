// Emails alerts through EmailJS (emailjs.com) while this page is open on any of your devices.
// The three EmailJS ids are typed in on the Alerts tab and kept in your account, not in these files.
import { pickDue } from "./alerts.js";
import * as storage from "./storage.js";

const SEND_URL = "https://api.emailjs.com/api/v1.0/email/send";
const TRY_AGAIN = 30 * 60 * 1000; // after a failed email

let busy = false;

export async function sendTest(ids) {
  await send(ids, "Pawshealth email alerts are on",
    "This is a test. You will get an email like this when a pet has no eating or toilet record for a day.");
}

// Emails the alerts that haven't been emailed yet. "write" turns alerts into { subject, message }.
export async function sendDue(alerts, settings, write) {
  const ids = settings.email;
  const known = settings.sent?.alerts ?? {};
  if (busy || !ids?.on || !pickDue(alerts, known, Date.now()).due.length) return;
  busy = true;
  try {
    // Mark them as sent first, in one step that only one device can win, so you get one email and not one per device.
    let due = [];
    await storage.updateSetting("sent", (sent) => {
      const picked = pickDue(alerts, sent?.alerts ?? {}, Date.now());
      due = picked.due;
      return { alerts: picked.after };
    });
    if (!due.length) return;
    try {
      const { subject, message } = write(due);
      await send(ids, subject, message);
    } catch (err) {
      const retryAt = Date.now() + TRY_AGAIN;
      await storage.updateSetting("sent", (sent) => {
        const alertsSent = { ...sent?.alerts };
        for (const { key } of due) if (alertsSent[key]) alertsSent[key] = { ...alertsSent[key], next: retryAt };
        return { alerts: alertsSent };
      });
      throw err;
    }
  } finally {
    busy = false;
  }
}

async function send({ service, template, key }, subject, message) {
  let response;
  try {
    response = await fetch(SEND_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        service_id: service, template_id: template, user_id: key, template_params: { subject, message },
      }),
    });
  } catch {
    throw new Error("The alert email could not be sent. Check your internet connection.");
  }
  if (!response.ok) throw new Error(`EmailJS could not send the email: ${(await response.text()).slice(0, 200)}`);
}
