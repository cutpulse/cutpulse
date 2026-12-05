# CutPulse — Git, Railway & Google Play Store Deployment Guide

Your repository is pre-configured for **GitHub → Railway → Google Play Store (Trusted Web Activity / PWA)** with zero extra code changes required.

---

## Step 1: Connect & Push to GitHub

1. Create a new empty repository on GitHub named `cutpulse`.
2. Download/export this project ZIP, unzip it, rename the extracted folder to `cutpulse`, open a terminal inside the `cutpulse` folder, and run:

```bash
git init
git branch -M main
git add .
git commit -m "Initial CutPulse release"
git remote add origin https://github.com/<YOUR_USERNAME>/cutpulse.git
git push -u origin main
```

> `.gitignore` is already configured to exclude `.env*`, `node_modules/`, `dist/`, and Android `.keystore`/`.aab` files so secrets never leak to Git.

---

## Step 2: Deploy to Railway

1. Go to [railway.com](https://railway.com) → **New Project** → **Deploy from GitHub repo** → select your repository.
2. Railway automatically detects `railway.json` and `nixpacks.toml`:
   - Installs dependencies + Node 22 + FFmpeg
   - Runs `npm run build`
   - Starts the Express production server (`NODE_ENV=production npx tsx server.ts`)
   - Verifies health at `/api/health`
3. In Railway → **Settings → Networking**, click **Generate Domain** (or attach your custom domain) to get your HTTPS URL (e.g. `https://cutpulse.up.railway.app`).
4. In Railway → **Variables**, add:
   - `NODE_ENV=production`
   - `APP_URL=https://<your-railway-domain>`
   - *(Optional)* `GEMINI_API_KEY=<your-key>` (only needed for optional AI Publishing Kit copy; all clipping, stills, and exports run 100% locally in the browser).
5. **Authorize Railway Domain in Firebase Auth**:
   - Open [Firebase Console](https://console.firebase.google.com/) → **Authentication → Settings → Authorized domains** → click **Add domain** and add `<your-railway-domain>` so Google Sign-In works on your live Railway URL.

---

## Step 3: Package & Publish to Google Play Store (TWA)

CutPulse is already a compliant PWA (`/manifest.webmanifest`, service worker, `192×192`, `512×512`, and safe-zone `maskable` icons, plus `/privacy`, `/terms`, and `/delete-account` compliance routes).

### Option A — No-Code via PWABuilder (Fastest)
1. Visit [pwabuilder.com](https://www.pwabuilder.com/) and enter your live Railway URL (`https://<your-railway-domain>`).
2. Click **Package for Stores → Android → Generate Package**:
   - **Package ID**: `app.cutpulse.studio` (or your own reverse-domain ID)
   - **Signing key**: Select **New** (download and safely back up the `.keystore` file — never commit it to Git)
3. Download the generated **Android App Bundle (`.aab`)**.

### Option B — CLI via Google Bubblewrap
```bash
npm i -g @bubblewrap/cli
mkdir android-twa && cd android-twa
bubblewrap init --manifest="https://<your-railway-domain>/manifest.webmanifest"
bubblewrap build
```

### Connect Digital Asset Links (Removes Chrome Address Bar on Android)
1. Upload your `.aab` to [Google Play Console](https://play.google.com/console) (Internal Testing or Production track).
2. In Play Console, go to **Test and release → Setup → App signing** and copy the **SHA-256 certificate fingerprint** (App signing key).
3. In **Railway → Variables**, set:
   - `ANDROID_PACKAGE_NAME=app.cutpulse.studio` (must match your Play Console package ID)
   - `ANDROID_SHA256_CERT_FINGERPRINTS=<YOUR_SHA256_FINGERPRINT>`
4. Redeploy Railway and confirm `https://<your-railway-domain>/.well-known/assetlinks.json` returns your package name and SHA-256 fingerprint.

### Google Play Console Compliance URLs (Ready Out of the Box)
- **Privacy Policy URL**: `https://<your-railway-domain>/privacy`
- **Terms of Service URL**: `https://<your-railway-domain>/terms`
- **Account & Data Deletion URL** *(Data Safety form)*: `https://<your-railway-domain>/delete-account`
