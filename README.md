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

## Where your data is

Records, photos and video stay in the browser you use. Nobody else who opens the site can see them.
This also means:

- Your phone and your computer each have their own separate records.
- Clearing the browser's site data deletes them. Safari may also clear them if you don't open the site for a week,
  so Chrome is the safer choice.

## Automatic detection

1. Add each cat or dog, with a clear photo.
2. Press **Start camera**. Point it so the food bowl or toilet, and the space around it, is in view.
3. Press **Mark food area** and drag a box around the spot where your pet stands to eat. Do the same for the toilet.
4. Leave the page open and visible, with the computer awake and the room lit.

A visit is saved when the pet has been gone for 15 seconds. Visits under 5 seconds are ignored.

The name is shown on each pet. With one pet, it appears straight away. With several cats, the app has to learn who is who:

- **Mochi?** in yellow is a guess. **Mochi** in green is certain.
- Tap a cat on the video, or press **Name the pet on screen**, and choose its name.
  Do this at least 3 times for each cat, from different angles.
- Correcting a visit under **Last 7 days** teaches the app too.

The app keeps asking when two cats look too similar to be certain.

What it can't do: see a pet inside a covered toilet, tell poop from pee, know whether food was really eaten,
or detect animals other than cats and dogs.

The first start downloads the detector (about 35 MB) from jsDelivr and Google. Video is never uploaded.

## Build plan

1. **Skeleton (done).** Live camera, pet profiles with photos, and records you add by pressing a button.
2. **Camera detection (this version).** Finds cats and dogs, times each visit to the food and toilet areas, and learns who is who.
3. **Abnormality alerts.** The app learns each pet's usual pattern and warns you when it changes.

## Files

```
index.html       The page
style.css        How it looks
app.js           Draws the page, handles clicks
storage.js       Saves and loads records
camera.js        Webcam and photos
areas.js         Draws the food and toilet areas on the video
detector.js      Finds cats and dogs in the video
tracks.js        Follows each pet from one look to the next
visits.js        Works out when a visit starts and how long it lasts
recognizer.js    Works out which pet it was
watch.js         Runs the detection while the camera is on
alerts.js        (Step 3) spots unusual patterns
```

Pawshealth can point out a change in habits. It can't diagnose illness, so call your vet if you're worried.
