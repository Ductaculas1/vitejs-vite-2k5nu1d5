# Duckie's OSRS Tracker

A personal Old School RuneScape progress tracker. Live player stats, boss kill counts,
clue and collection-log progress, weekly/monthly XP gains, goals, gear loadouts, and timers.
Data comes from the [Wise Old Man](https://wiseoldman.net) API. Your tracker data (goals,
gear, timers, manually entered stats) is saved in your browser on your device.

---

## Run it on StackBlitz (easiest — no install)

StackBlitz runs a real dev server in your browser, so the live player lookup works there
(it does **not** work inside Claude, where the network is sandboxed).

1. Go to **https://stackblitz.com** and sign in (free, GitHub login works).
2. Click **Create** → choose a **Vite** + **React** (JavaScript) starter, OR drag this whole
   folder into the editor to upload it.
3. If you used the starter, replace its files with the ones in this project:
   `package.json`, `vite.config.js`, `index.html`, `src/main.jsx`, `src/App.jsx`,
   and `public/icon.svg`.
4. StackBlitz installs dependencies and starts the preview automatically. You'll see the
   tracker on the right.

The preview has a URL like `https://<id>.stackblitz.io`. That's your live app.

## Put it on your iPhone home screen

1. Open the StackBlitz **preview URL** in Safari on your iPhone (tap the "open in new tab"
   arrow in the StackBlitz preview to get the bare URL, then paste it into Safari).
2. Tap the **Share** button → **Add to Home Screen**.
3. It installs with the duck icon and opens fullscreen, like a native app.

> For a permanent, faster URL you can also deploy free to **Vercel** or **Netlify**:
> push this folder to a GitHub repo, import it, and they build it automatically. Same
> "Add to Home Screen" steps apply to the deployed URL.

---

## Run it locally (optional)

```bash
npm install
npm run dev
```

Then open the printed `localhost` URL.

---

## How the data works

- **Player / Gains / Logs** tabs read live from Wise Old Man.
  - **Look up** reads WOM's cached snapshot (fast, light on their servers).
  - **Update from hiscores** forces a fresh pull and registers new players. Use it
    sparingly — WOM is a free community project and asks not to be hammered.
- **Stats / Goals / Gear / Timers** are yours, stored locally via `localStorage`.
- "Use in tracker" on the Player tab copies a looked-up account's XP into your Stats,
  so your Goals progress reflects a real account.

## Notes & limits

- Only players ranked on the hiscores appear. A boss/clue/collection stat shows up only
  once you've been ranked for it.
- The hiscores expose the collection-log **count**, not the per-item breakdown.
- Combat Achievement points/tier aren't published by the hiscores or WOM; the Bosses view
  is the closest proxy since most CA tasks are kill-count based.
