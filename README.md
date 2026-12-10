# Been There

A travel map for the places you've visited and the trails you've hiked. One map for the USA, one for the rest of the world.

![Been There on desktop, with sample pins](docs/screenshot.png)

- **Drop a pin** on an exact spot, or **mark a whole state or country** as visited without one.
- **Trails** have their own layer with distance and difficulty, and the totals add up.
- **Photos** on any entry. Entries with photos show up on the map as little photo bubbles.
- **Tiny countries** (Vatican City, Monaco, San Marino…) and Washington DC get tappable dots when you zoom in.
- **Light and night modes**, a searchable list, and backup/import.
- **One account everywhere:** sign in on the desktop app and on your phone and the same map syncs to both. Without an account, everything is saved on the device.

## How it's built

| Part | Tech |
| --- | --- |
| Interface and maps | Plain JavaScript, [D3](https://d3js.org) (map projections, zoom), [TopoJSON](https://github.com/topojson/topojson-client) shapes from [us-atlas](https://github.com/topojson/us-atlas) and [world-atlas](https://github.com/topojson/world-atlas), bundled with [Vite](https://vite.dev) |
| Desktop apps (Mac, Windows, Linux) | [Tauri 2](https://v2.tauri.app), a Rust shell around the system's own web view (installers are a few MB) |
| Phone | The same app published to GitHub Pages as an installable web app (add it to your home screen) |
| Accounts, sync, photo storage | [Supabase](https://supabase.com): email sign-in, a Postgres table protected by Row Level Security, and a private storage bucket |
| Builds | GitHub Actions: installers for every desktop platform, and the web version on every push |

The code is small: `src/main.js` is the app, `src/store.js` is everything about saving and syncing, `supabase/schema.sql` is the whole backend.

## 1. Set up accounts (once, about 10 minutes)

The app works without this, but each device keeps its own map. To sync:

1. Create a free project at [supabase.com](https://supabase.com).
2. In the project, open **SQL Editor → New query**, paste everything from [`supabase/schema.sql`](supabase/schema.sql) and press **Run**.
3. Open **Authentication → Sign In / Providers → Email**. For a personal app you can turn off **Confirm email** so new accounts work right away. If you leave it on, also set **Authentication → URL Configuration → Site URL** to your web app address from step 3 below, so the confirmation link opens somewhere useful.
4. Press **Connect** at the top of the project (or open **Settings → API Keys**) and copy the **Project URL** and the **publishable key** (`sb_publishable_…`; older projects call it the anon key, which also works). This key is meant to be public; the Row Level Security rules in the schema are what keep each person's map private. Never use the secret or service_role key here.
5. In this GitHub repo, go to **Settings → Secrets and variables → Actions → New repository secret** and add:
   - `VITE_SUPABASE_URL`: the Project URL
   - `VITE_SUPABASE_PUBLISHABLE_KEY`: the publishable key

## 2. Get the desktop app

1. Go to the **Actions** tab, choose **Desktop apps**, and press **Run workflow**. It takes about 15 minutes.
2. Open **Releases** (right side of the repo page) and download:
   - **Mac:** the `.dmg` (works on Apple Silicon and Intel)
   - **Windows:** the `.msi` or `-setup.exe`
   - **Linux:** the `.AppImage` or `.deb`
3. First launch: the app isn't signed with a paid Apple or Microsoft certificate yet, so your computer will warn you.
   - **Mac:** if it says the app "can't be opened", open **System Settings → Privacy & Security**, scroll down and press **Open Anyway**. If it says the app is "damaged", run `xattr -cr "/Applications/Been There.app"` in Terminal, then open it.
   - **Windows:** on the blue SmartScreen box, press **More info → Run anyway**.

To publish a new version later, bump `version` in `src-tauri/tauri.conf.json` and `package.json`, then run the workflow again.

## 3. Get it on your phone

1. In the repo, open **Settings → Pages** and set **Source** to **GitHub Actions**.
2. Run the **Web app** workflow from the Actions tab (it also runs on every push to `main`).
3. Open `https://<your-username>.github.io/<repo-name>/` on your phone:
   - **iPhone:** Safari → Share → **Add to Home Screen**
   - **Android:** Chrome → ⋮ → **Install app** (or **Add to Home screen**)

It opens full screen like any other app and keeps working offline.

## Moving your map from the Claude version

In the Been There page inside Claude, open the list and press **Copy backup**. In this app, open the list, press **Import** and paste. Pins, state visits, notes and trail details come across; photos need adding again.

## Working on the code

```bash
npm install
npm run dev          # web version at http://localhost:5173
npm run tauri dev    # desktop app (needs Rust and the Tauri prerequisites for your OS)
```

Tauri prerequisites: https://v2.tauri.app/start/prerequisites/. Put your Supabase values in a `.env` file (see `.env.example`) to test syncing locally.

## Ideas for later

- Native iPhone and Android builds with `npx tauri ios init` / `npx tauri android init` (needs Xcode and an Apple developer account for the App Store, or Android Studio).
- Search for a place by name instead of tapping the map.
- Sign-in with Google or GitHub.
- Year-in-review stats.

## License

MIT
