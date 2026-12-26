# Pawshealth

Helps busy owners see when each pet last ate and pooped, and spot when something looks wrong.
It is a plain website (HTML, CSS and JavaScript) with nothing to install or build.

## Put it online

**GitHub**

1. Sign in at <https://github.com/new>, name the repository `pawshealth`, choose **Private**, and create it.
2. On the new page, choose **uploading an existing file**.
3. Open this folder, select all the files (Cmd+A on a Mac, Ctrl+A on Windows), and drag them onto the page.
   There are no subfolders, so **choose your files** works too.
4. Press **Commit changes**.

**Vercel**

1. Go to <https://vercel.com/new> and sign in with GitHub.
2. Import the `pawshealth` repository. If it isn't listed, give Vercel access to it when prompted.
3. Leave the framework as **Other** and the build settings empty, then press **Deploy**.
4. Open the address Vercel gives you, press **Start camera**, and allow the camera.

Each later commit to GitHub updates the site by itself.

## Run it on your computer

In Terminal, go to this folder, run `python3 -m http.server 8000 --bind 127.0.0.1`, and open <http://localhost:8000>.
Opening `index.html` by double-clicking doesn't work, because browsers block the app's scripts there.

## Share between devices with Firebase

Until you do this, pets and records stay in the one browser where you added them.
These steps use Firebase's free Spark plan. Button names may differ slightly from what you see.

1. **Create a project.** Go to <https://console.firebase.google.com>, press **Create a project**, name it `pawshealth`,
   and turn Google Analytics off. Stay on the free **Spark** plan.
2. **Turn on sign-in.** Open **Authentication**, press **Get started**, choose **Email/Password**, switch on the first option and save.
3. **Create your login.** Under **Authentication > Users**, press **Add user**. Enter an email and a new password.
   Then under **Authentication > Settings > User actions**, untick **Enable create (sign-up)** so nobody else can register.
4. **Create the database.** Open **Firestore Database**, press **Create database**, pick a location near you
   (Singapore is `asia-southeast1`), and choose **production mode**.
5. **Protect it.** Open the **Rules** tab, delete what is there, paste everything from `firestore.rules`, and press **Publish**.
6. **Get your details.** Open **Project settings** (the gear), find **Your apps**, press the web icon `</>`, name it `pawshealth`,
   leave Hosting off, and press **Register app**. Copy the part from `const firebaseConfig = {` to `};`.
7. **Add them to the app.** On GitHub, open `firebase-config.js`, press the pencil, replace the line
   `const firebaseConfig = null;` with what you copied, keep the `export default` line, and commit.
8. Open your site, sign in with the user from step 3, and press **Copy to my account** to bring your existing pets.
   Sign in the same way on your phone.

The details in `firebase-config.js` are meant to be public. Never put your password in any file.

## Where your data is

- **Without Firebase:** in one browser. Clearing its site data deletes everything.
- **With Firebase:** pets, photos, records and the small picture of each visit are in your own Firebase database.
  Only your login can open them. If the internet drops, the app keeps recording and uploads later.
- Camera video always stays on the device. The food and toilet areas are remembered per device.

## Automatic detection

1. Add each cat or dog with several clear photos, 5 or more if they look alike: front, both sides and back.
   Only that pet should be in the photo. Each pet can have up to 12.
2. Press **Start camera**. Point it so the food bowl or toilet, and the space around it, is in view.
3. Press **Add food area** and drag a small box around **just the bowl**, not the floor next to it.
   Then press **Add toilet area** and drag a box around the whole toilet.
   Press the button again for each extra bowl or toilet. To remove one area, press its name under the video, such as **Food 2 ×**.
4. Leave the page open and visible, with the computer awake and the room lit.

A visit is saved when the pet has been gone for 15 seconds. If the page closes during a visit, the visit so far is
saved the next time you open the site in the same browser. Toilet visits under 5 seconds are ignored.

A food visit counts as a meal when the pet stays in one spot at the bowl for 10 seconds or more. So walking past is ignored.
The app asks you, and counts nothing until you answer, when the pet:

- was lying still for about a minute or more, so it may have been sleeping
- stayed near the bowl for 30 seconds or more but kept moving around
- stayed longer than 15 minutes

Press **Mochi ate** or **Not eating** under **History**. If an ordinary visit is wrong, press **Delete**.

The name is shown on each pet. With one pet, it appears straight away. With several cats, the app has to learn who is who:

- **Mochi?** with a thin box is a guess. **Mochi** with a thick box is certain.
- Tap a cat on the video, or press **Name the pet on screen**, and choose its name.
  Each pet needs at least 3 examples, counting photos and names you gave. More is better.
- Correcting a visit under **History** teaches the app too.

The app keeps asking when two cats look too similar to be certain.

### Cats that aren't yours

When a cat doesn't look like any of your pets, the app shows its picture and asks if it is yours. Choose your cat's name,
**Not our cat**, or **Add as a new pet**. The question also waits under **History** and on the **Alerts** tab.
Nothing it did is counted for your pets until you answer. After **Not our cat**, the app tries to recognize it next time.

This needs at least 3 photos of each of your pets. A stray that looks a lot like your own cat may not be noticed. In that
case press **Name the pet on screen**, or the name in the list, and choose **Not our cat**.

What it can't do: see a pet inside a covered toilet, tell poop from pee, know whether food was really eaten (a pet sitting awake at the bowl looks the same),
or detect animals other than cats and dogs.

The first start downloads the detector (about 35 MB) from jsDelivr and Google. Video is never uploaded.

## Groups, for pets in different rooms

1. Under **My pets > Groups**, add a group for each room, such as Living room and Bedroom. You can rename or delete them there.
2. On each pet, tick every group it goes to. A pet that visits both rooms gets both ticks.
3. On the device in each room, set **This camera watches** to that room. Each device remembers its own choice,
   and each group has its own food and toilet areas.

The camera then only looks for pets in that group, so pets from other rooms are never suggested. With one cat in a group,
it is named straight away. If two rooms are watched at once, use one device with a camera in each room.
A camera set to **All pets** looks for every pet.

## History

**History** keeps the last 7 days, with food and toilet records in separate boxes. Choose **Today**, **1 day ago**, up to
**6 days ago**, or **All 7 days**. Press **Answer** to see only the visits the app has a question about.

Press a title, such as **History**, **Food** or a room under **My pets**, to close it. Press it again to open it. Each device
remembers what you closed.

## Alerts

The **Alerts** tab shows each pet with no eating record, or no toilet record, for 24 hours or more. The number of
alerts is on the tab. The site only checks while it is open.

A new alert also appears in a bar at the top of the page, on every device where the site is open. **Dismiss** hides it on
that device. It comes back after a day if the pet still has no record. The Alerts tab keeps showing it meanwhile.

Each alert also says how long the camera watched that area in the last day, and how many visits still need your answer,
because either can mean a visit was missed. The camera can't tell poop from pee, so any toilet visit counts.

## Build plan

1. **Skeleton (done).** Live camera, pet profiles with photos, and records you add by pressing a button.
2. **Camera detection (done).** Finds cats and dogs, times each visit to the food and toilet areas, and learns who is who.
3. **Abnormality alerts (started).** Warns after a day without eating or toilet visits. Next, the app learns each pet's usual pattern and warns you when it changes.

## Files

```
index.html       The page
style.css        How it looks
app.js           Draws the page, handles clicks
storage.js       The one place the app saves to and loads from
local.js         Saves in this browser
cloud.js         Saves in Firebase
firebase-config.js   Your Firebase details
firestore.rules  Paste into Firebase to protect your data
camera.js        Webcam and photos
areas.js         Draws the food and toilet areas on the video
detector.js      Finds cats and dogs in the video
tracks.js        Follows each pet from one look to the next
visits.js        Works out when a visit starts and how long it lasts
recognizer.js    Works out which pet it was
watch.js         Runs the detection while the camera is on
watchlog.js      Remembers when the camera was watching
alerts.js        Finds pets with no record for a day
```

Pawshealth can point out a change in habits. It can't diagnose illness, so call your vet if you're worried.
