# VeloRoute — Virtual Cycling for Smart Trainers

A virtual cycling app — available as both a **Native macOS App** (SwiftUI + Apple MapKit Metal 3D + CoreBluetooth) and a **Web App** (Mac / Windows / Linux / iPad) — that turns your outdoor `.gpx` rides into interactive indoor workouts with Bluetooth control for **Saris H3**, **Wahoo KICKR / CORE**, **Zwift Hub / Hub One**, and other FTMS smart trainers.

**Now you can ride the exact routes you want, customized to you, just by uploading your `.gpx` file.** Want to relive the same intensity as your favorite outdoor group ride? Now you can. Want to dial it back for an easy-paced Coffee Ride? Now you can.

![VeloRoute Virtual Cycling](docs/screenshot.jpg)

---

## Features

- **Ride Together (Live Multi-User Group Rides — Web):** Ride any `.gpx` route live with up to **8 friends** from anywhere via a single `#room=` invite link — no accounts, no database, synchronized 5-second countdown, live map & elevation markers, **Keep Together** group pacing, and automatic 200 m start/end privacy trimming.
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
- **Optional Street View Overlay:** Supports free **Mapillary** tokens or **Google Street View** API keys in Settings.

---

## Native macOS App (Recommended on Mac — No Install Required)

For the lowest CPU and memory usage on **macOS 14+** (Apple Silicon & Intel Macs), download the standalone native **SwiftUI + Apple MapKit 3D + CoreBluetooth** app — **no Xcode, no Chrome, and no Node.js required**:

1. **Download:** Click **[Download VeloRoute-macOS.zip (Latest Release)](https://github.com/tluong-mr/veloroute/releases/latest/download/VeloRoute-macOS.zip)** *(~660 KB)*.
2. **Install:** Double-click `VeloRoute-macOS.zip` to unzip, then drag **`VeloRoute.app`** into your **`/Applications`** folder.
3. **First launch:** Double-click **`VeloRoute.app`** and allow Bluetooth when prompted.
   - *macOS Gatekeeper note:* Because this free open-source app isn't notarized with a paid Apple Developer account, macOS may say `"VeloRoute" cannot be opened` the first time you launch it. Open **System Settings → Privacy & Security**, scroll down, and click **Open Anyway** once — it will open normally every time after that.

<details>
<summary><strong>Build from Source (Developers Only — requires Xcode)</strong></summary>

```bash
git clone https://github.com/tluong-mr/veloroute.git
cd veloroute
bash macos/build-app.sh
```

Or open `macos/Package.swift` directly in Xcode.

</details>

---

## Web App (Mac / Windows / Linux / iPad)

### Hosted (Zero Install)
- **Desktop (Chrome / Edge):** Open **https://tluong-mr.github.io/veloroute/** directly — uploaded `.gpx` routes are saved locally in your browser.
- **iPad:** Open **https://tluong-mr.github.io/veloroute/** inside **Bluefy – Web BLE Browser** (free on the App Store; Safari on iOS/iPadOS does not support Web Bluetooth).

### Requirements (Local Web Server)

- **Node.js** (v18+ recommended, zero npm dependencies required)
- **Google Chrome** or **Microsoft Edge** (Safari and Firefox do not support Web Bluetooth)
- Internet connection for satellite/terrain map tiles

---

## First-Time Setup (Installing Node.js)

VeloRoute runs locally on your computer using **Node.js** (a free runtime). You only need to install it once:

### macOS
1. Go to **https://nodejs.org/** and click the green **LTS** button to download the macOS installer (`.pkg`).
2. Double-click the downloaded `.pkg` file and click **Continue** / **Install** through the wizard.

### Windows
1. Go to **https://nodejs.org/** and click the green **LTS** button to download the Windows installer (`.msi`).
2. Double-click the downloaded `.msi` file and click **Next** through the defaults, then **Install**.

---

## Quick Start

1. **Download VeloRoute:**
   - Click the green **`<> Code`** button at the top of this GitHub page → **Download ZIP**, then unzip the folder. *(Or run `git clone https://github.com/tluong-mr/veloroute.git` in a terminal.)*
2. **Launch the app:**
   - **macOS:** Double-click **`Launch VeloRoute.command`** in Finder. *(If macOS asks for permission the first time, right-click it → **Open** → **Open**.)*
   - **Windows:** Double-click **`Launch VeloRoute.bat`**.
   - **Terminal (Mac/Windows/Linux):**
     ```bash
     cd veloroute
     npm start
     ```
3. Open **http://localhost:5173** in **Google Chrome** or **Microsoft Edge** (Safari and Firefox do not support Web Bluetooth).

### Stopping VeloRoute
- Close the Terminal / Command Prompt window that opened when you launched the app, **or** press **`Ctrl + C`** inside that window.
- *(macOS tip: if a background server is still running on port 5173, run `lsof -ti:5173 | xargs kill` in Terminal.)*

---

## Connecting Your Smart Trainer & Heart Rate Monitor

1. Power on your trainer and make sure it is **not** currently connected to another app (e.g., Zwift, Rouvy, Saris, or Wahoo app on your phone).
2. Click **Connect Trainer** in the top bar and select your trainer from Chrome's Bluetooth picker — VeloRoute automatically detects **Saris H3 / Hammer**, **Wahoo KICKR / CORE** (FTMS + legacy CPS), **Zwift Hub / Hub One**, and any FTMS trainer.
3. *(Optional)* Click **HR** to pair a Bluetooth heart rate strap or watch.
   - **Garmin Fenix / Forerunner tip:** On your watch, open *Sensors & Accessories → Wrist Heart Rate → Broadcast Heart Rate* and press **Start** so the watch actively displays **"Broadcasting"** (if needed, temporarily toggle **Phone** off on the watch so your phone doesn't hold the BLE connection).
4. Start pedaling — the ride automatically starts once power is detected, or click **▶ Start Ride**.

### Supported Heart Rate Monitors (Bluetooth BLE Only — No ANT+)

VeloRoute uses **Web Bluetooth (`0x180D`)**, so **ANT+ only sensors are not supported**. Any standard Bluetooth Low Energy (BLE) heart rate monitor works out of the box, including:

- **Chest & Arm Straps:** Wahoo TICKR / TICKR X / TICKR FIT, Polar H10 / H9 / Verity Sense, Garmin HRM-Pro / HRM-Dual, Scosche Rhythm, and generic Bluetooth straps from Amazon (CooSpo, Magene, XOSS, Powr Labs, etc.).
- **Smartwatches with BLE HR Broadcast:** Garmin Fenix / Forerunner / Epix (with *Broadcast Heart Rate* enabled), Coros, and Polar watches.
- **Not supported natively:** ANT+ only straps (no Bluetooth) and Apple Watch (requires a third-party BLE bridge app such as HeartCast or ECHO).

> **Tip:** Make sure chest strap contacts are moistened and the monitor is not currently connected to another app on your phone.

---

## Managing Your Route Library

Click **Routes** in the top bar to open the Route Library:

- **Add routes via UI:** Click **+ Add GPX** or drag-and-drop one or more `.gpx` files (from Strava, Garmin Connect, or RideWithGPS) onto the dropzone — or drop a `.gpx` file anywhere on the app window.
- **Add routes via Finder:** Copy `.gpx` files directly into `public/routes/` and click **Routes** to refresh.
- **Switch, rename, or delete routes:** Search or sort by newest, longest, most climbing, or name, then click **Ride Route**, **Rename**, or **Delete**.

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

## Uploading Your Ride to Strava

1. When you finish riding, click **Export** in the right-hand control panel (before clicking **Reset** or closing the tab) to download `VeloRoute_YYYY-MM-DD.gpx`.
2. Open **https://www.strava.com/upload/select** (or click **`+` → Upload activity → File** on Strava web).
3. Upload the downloaded `.gpx` file, confirm the activity type is **Virtual Ride**, and click **Save & View**.

---

## Project Structure

```text
veloroute/
├── macos/                     # Native macOS App (SwiftUI + MapKit 3D + CoreBluetooth)
│   ├── Package.swift          # SwiftPM package (macOS 14+)
│   ├── build-app.sh           # Builds & ad-hoc signs standalone VeloRoute.app
│   └── Sources/VeloRoute/
│       ├── VeloRouteApp.swift
│       ├── ContentView.swift      # SwiftUI HUD, elevation chart, BLE & route sheets
│       ├── MapKitView.swift       # Native Apple MapKit Metal 3D satellite chase-cam
│       ├── BluetoothManager.swift # CoreBluetooth FTMS, Wahoo legacy & BLE HR
│       ├── RideEngine.swift       # 10 Hz ride loop, ERG/SIM control & persistence
│       ├── GPXModels.swift        # GPX parser, smoothing, ghost & Strava export
│       └── Physics.swift          # Cycling power-to-speed physics & zones
├── Launch VeloRoute.command   # Double-clickable macOS web launcher
├── Launch VeloRoute.bat       # Double-clickable Windows web launcher
├── package.json
├── server.mjs                 # Zero-dependency local HTTP server & /api/routes
├── index.html                 # Main web cockpit UI & modals
├── styles.css                 # Translucent cycling HUD & library styles
├── public/
│   └── routes/                # Persistent GPX route collection
└── src/
    ├── app.js                 # Web app loop, HUD updates, state & shortcuts
    ├── ftms.js                # Web Bluetooth controller (Saris H3, Wahoo, Zwift, FTMS & HR)
    ├── gpx.js                 # GPX parser, smoothing, ghost interpolation & GPX export
    ├── physics.js             # Real-time cycling power-to-speed physics & zones
    ├── mapView.js             # MapLibre GL 3D satellite chase-cam map
    ├── streetView.js          # Optional Mapillary / Google Street View overlay
    ├── elevationChart.js      # Interactive canvas elevation & power profile
    ├── routeLibrary.js        # Route picker modal, search, sort & upload
    ├── routeStore.js          # Dual-mode /api/routes + IndexedDB route persistence
    ├── ticker.js              # Background-tab Web Worker timer & physics substepper
    ├── sharedRoute.js         # Privacy-safe GPX trimming & 3,000-point route sharing
    ├── riders.js              # Live peer state validation, interpolation & staleness
    ├── keepTogether.js        # Smooth Keep Together group-pacing & rejoin logic
    ├── room.js                # Peer-to-peer ride room protocol (no DB / no host)
    ├── roomUi.js              # Ride Together modal, rider panel & countdown overlay
    ├── supabaseTransport.js   # Supabase Realtime Broadcast transport & auto-reconnect
    └── config.js              # Public Supabase URL & publishable key
```

---

## Ride Together (Group Rides with Friends — Web)

Up to **8 riders** can open one invite link and ride the exact same `.gpx` route together live on the 3D map from anywhere in the world — no accounts, no logins, and no route database required. *(Web app only: Chrome, Edge, or Bluefy on iPad.)*

### How to Ride With Friends
1. Open **[https://tluong-mr.github.io/veloroute/](https://tluong-mr.github.io/veloroute/)** (or your local server) and load any `.gpx` route.
2. Click **Ride Together** in the top bar, enter your name, choose your options:
   - **Keep Together (on by default):** Smoothly paces riders of different fitness levels so everyone stays in one group (stragglers > 100 m behind get a gradual catch-up boost without slowing the front group).
   - **Hide first & last 200 m (on by default):** Trims the start and finish of the route before sharing to protect home locations.
3. Click **Create Ride**, then click **Copy Invite Link** and send the `#room=CODE` URL to your friends.
4. Once everyone is in the lobby, **anyone** can click **Start Ride** (or press `Space`) to trigger a synchronized 5-second countdown.
5. **Rejoin & Reconnect:** If someone reloads or loses Wi-Fi mid-ride, they can keep riding and automatically reconnect or rejoin the main group.

### Privacy & What Is Shared
- **Peer-to-peer only:** Routes are sent directly between riders over Supabase Realtime Broadcast and are never stored on a server.
- **Cleaned GPX:** Historical power, heart rate, cadence, and timestamps are stripped before sharing; routes are evenly sampled to at most 3,000 points.
- **Live telemetry:** Anyone with the invite link can join and see rider names, route positions, and live watts. **Live heart rate never leaves your device.**

### Self-Hosting / Supabase Setup
1. Create a free [Supabase](https://supabase.com/) project (keep **Allow public access to channels** enabled under **Realtime → Settings**).
2. Add your Project URL and **publishable** key (`sb_publishable_...` — never a secret or service-role key) to `src/config.js`.
3. When `SUPABASE_URL` is configured, the **Ride Together** button appears automatically.

### Developer Testing
- Run the unit test suite (`40` tests):
  ```bash
  npm test
  ```
- Simulate a smart trainer without Bluetooth hardware using `?sim=<watts>` (e.g. `http://localhost:5173/?sim=200`). Open a normal window and an Incognito window with different wattages to test two riders side by side.
