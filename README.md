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

## Build plan

1. **Skeleton (this version).** Live camera, pet profiles with photos, and eat/poop records you add by pressing a button.
2. **Camera detection.** The browser finds cats and dogs in the video, compares them with your saved photos to
   tell which pet it is, and records visits to the food bowl and toilet areas you mark on screen.
3. **Abnormality alerts.** The app learns each pet's usual pattern and warns you when it changes.

## Files

```
index.html       The page
style.css        How it looks
app.js           Draws the page, handles clicks
storage.js       Saves and loads records
camera.js        Webcam and photos
detector.js      (Step 2) finds pets in the video
recognizer.js    (Step 2) tells which pet it is
alerts.js        (Step 3) spots unusual patterns
```

Pawshealth can point out a change in habits. It can't diagnose illness, so call your vet if you're worried.
