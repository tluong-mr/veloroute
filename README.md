# VeloRoute — Virtual Cycling for Smart Trainers

A local, Rouvy-style 3D virtual cycling web app that turns your outdoor `.gpx` rides into interactive indoor workouts with **Web Bluetooth** control for **Saris H3**, **Wahoo KICKR / CORE**, **Zwift Hub / Hub One**, and other FTMS smart trainers.

---

## Features

- **3D Satellite Chase-Cam (Zero API Keys Required):** Powered by MapLibre GL with free Esri satellite imagery and 3D terrain relief, plus `3D Chase`, `2D Follow`, and `Overview` camera modes.
- **Multi-Trainer Bluetooth Control (FTMS + Wahoo Legacy):**
  - **Saris H3 / H3+** (`FTMS 0x1826`)
  - **Wahoo KICKR / CORE / SNAP / MOVE** (`FTMS 0x1826` + automatic legacy `CPS 0x1818` fallback)
  - **Zwift Hub / Hub One** (`FTMS 0x1826`)
  - **Any FTMS Trainer** (Tacx, Elite, JetBlack, etc.)
  - Optional standalone **Bluetooth Heart Rate Monitor** (`0x180D`).
- **Three Workout Modes:**
  - **ERG Replay:** Automatically sets ERG target wattage to match the smoothed power recorded in your GPX file, with an intensity slider (`50%–150%`) and smoothing window (`3s` / `10s` / `30s`).
  - **Manual ERG:** Hold any target wattage (`40W–500W`) with quick `±5W` / `±25W` adjustments.
  - **SIM Grade:** Sends live road gradient (%) from the GPX elevation to your trainer with an adjustable Trainer Difficulty slider (`25%–100%`).
- **Realistic Cycling Physics & Ghost Rider:** Virtual speed is computed from your live watts, road grade, aerodynamic drag, rolling resistance, and rider+bike weight — while racing a live **Ghost Rider** from your original outdoor ride.
- **Persistent Route Library:** Save, search, sort, and launch `.gpx` routes from `public/routes/` with mini elevation profiles.
- **Interactive Elevation Profile & GPX Export:** Click or drag anywhere on the bottom route chart to jump to any climb or segment, and export your indoor ride as a `.gpx` file for Strava.
- **Built-in Demo Trainer:** Preview and test routes without pairing a physical trainer.
- **Optional Street View Overlay:** Supports free **Mapillary** tokens or **Google Street View** API keys in Settings.

---

## Requirements

- **Node.js** (v18+ recommended, zero npm dependencies required)
- **Google Chrome** or **Microsoft Edge** (Safari and Firefox do not support Web Bluetooth)
- Internet connection for satellite/terrain map tiles

---

## Quick Start

### Option 1: Double-Click Launcher (macOS)
Double-click **`Launch VeloRoute.command`** in Finder. It starts the local server (if not already running) and opens `http://localhost:5173` in Google Chrome.

### Option 2: Terminal
```bash
cd /Users/tomluong/Documents/Projects/Cycling
npm start
```
Then open **http://localhost:5173** in Chrome or Edge.

---

## Connecting Your Smart Trainer

1. Power on your trainer and make sure it is **not** currently connected to another app (e.g., Zwift, Rouvy, Saris, or Wahoo app on your phone).
2. In the right-hand **Control Panel**, pick your trainer from the **Trainer** dropdown (`Saris H3 / H3+`, `Wahoo KICKR / CORE`, `Zwift Hub / Hub One`, or `Any FTMS Trainer`).
3. Click **Connect [Trainer]** in the top bar and select your trainer from Chrome's Bluetooth picker.
4. *(Optional)* Click **HR** to pair a Bluetooth chest strap or watch.
5. Start pedaling — the ride automatically starts once power is detected, or click **▶ Start Ride**.

> **Tip:** Want to preview a route off the bike? Click **Demo Trainer** in the top bar to simulate pedaling in any mode.

---

## Managing Your Route Library

Click **Routes** in the top bar to open the Route Library:

- **Add routes via UI:** Click **+ Add GPX** or drag-and-drop one or more `.gpx` files (from Strava, Garmin Connect, or RideWithGPS) onto the dropzone — or drop a `.gpx` file anywhere on the app window.
- **Add routes via Finder:** Copy `.gpx` files directly into `public/routes/` and click **Routes** to refresh.
- **Switch or delete routes:** Search or sort by newest, longest, most climbing, or name, then click **Ride Route** or **Delete**.

---

## Settings & Optional Street View

Click **Settings** in the top bar to configure:

- **Units:** Imperial (`mph`, `mi`, `ft`) or Metric (`km/h`, `km`, `m`)
- **FTP (Watts):** Sets your live power zone colors (`Z1`–`Z6`)
- **Rider + Bike Weight (kg):** Used by the virtual speed physics model
- **Street View (Optional):**
  - **Mapillary (Free):** Sign up at mapillary.com for a free access token and paste it in Settings, then toggle **Street View** in the top bar.
  - **Google Street View:** Paste a Google Maps API key with Street View Static API enabled.

All settings and optional keys are stored locally in your browser's `localStorage`.

---

## Keyboard Shortcuts & Controls

| Shortcut / Action | Behavior |
| --- | --- |
| `Space` | Start / Pause ride |
| `↑` / `↓` | Increase / decrease target power by `5 W` (in Manual ERG mode) |
| Click / drag bottom elevation chart | Jump to any point along the route |
| **Cam** button | Cycle `3D Chase` → `2D Follow` → `Overview` |
| **Export** button | Download your recorded indoor session as a `.gpx` file |

---

## Project Structure

```text
Cycling/
├── Launch VeloRoute.command   # Double-clickable macOS launcher
├── package.json
├── server.mjs                 # Zero-dependency local HTTP server & /api/routes
├── index.html                 # Main cockpit UI & modals
├── styles.css                 # Rouvy-style translucent HUD & library styles
├── public/
│   └── routes/                # Persistent GPX route collection
└── src/
    ├── app.js                 # Main loop, HUD updates, state & shortcuts
    ├── ftms.js                # Web Bluetooth controller (Saris H3, Wahoo, Zwift, FTMS & HR)
    ├── gpx.js                 # GPX parser, smoothing, ghost interpolation & GPX export
    ├── physics.js             # Real-time cycling power-to-speed physics & zones
    ├── mapView.js             # MapLibre GL 3D satellite chase-cam map
    ├── streetView.js          # Optional Mapillary / Google Street View overlay
    ├── elevationChart.js      # Interactive canvas elevation & power profile
    ├── routeLibrary.js        # Route picker modal, search, sort & upload
    └── simTrainer.js          # Built-in Demo Virtual Trainer
```
