# ORBIT shop app — Android and iPhone

The app shows your live online shop (the same website ORBIT publishes), with its own icon, name, colours,
splash screen and an offline page. Products, prices and settings you publish from ORBIT show in the app at
once — you only send a new store version when the app itself changes (name, icon, version).

GitHub builds both apps for you — no Mac and no Android Studio needed.

## 1 · The repository (once)
1. GitHub → **New repository** → name `shop-app` → **Private** → Create.
2. Upload everything in this folder (keep the hidden `.github` folder).
3. In ORBIT → Online Shop → Settings → **📱 Mobile app**: check the name and the app id, then **Send to GitHub**.
   ORBIT writes `app.json` and `assets/icon.png` (from your shop logo) and GitHub starts a build.
   The GitHub token used for the shop needs access to this repository too (Contents: read and write,
   Actions: read and write).

Without store keys you get **test builds** (Actions → the latest run → Artifacts):
- `android-app` → `app-debug.apk` — install it on an Android phone to try the app.
- `iphone-app` → a simulator build (iPhones only install apps through TestFlight / the App Store).

## 1b · Download from your shop (Android, no store needed)
Add the repository secret **`SHOP_PAGES_TOKEN`** = your GitHub token (the one in ORBIT, with Contents "Read and write"
on the `shop` repository). After each build, GitHub copies the Android app to the shop website (`app/` folder) and the
shop shows **“Get the app → Download the Android app”**. Customers allow "install from browser" once.
The website repository is `shop`; for another name add the repository variable `SHOP_REPO`.
iPhones cannot install apps from websites (Apple's rule): iPhone customers get the App Store link (when published) or
"Add to Home Screen".
Tip: until the Android key exists (step 2) the download is a test build; after the key is added, customers must
uninstall the test build once before installing the signed one.

## 2 · Google Play
1. Make a Google Play developer account (play.google.com/console, one-time USD 25, identity check takes a few days).
2. GitHub → Actions → **Make the Android key** → Run workflow → type `NEW`. Download `android-key` from the run,
   add the 4 values as repository secrets (Settings → Secrets and variables → Actions → New repository secret):
   `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`.
   **Keep `upload.jks` and its password in a safe place** (password manager), then delete the download.
3. Run **Build the shop app** → download `app-release.aab`.
4. Play Console → Create app → upload this first `.aab` by hand (Testing → Internal testing), fill in the store
   listing, the privacy policy link (your shop's policies page), content rating and data-safety form.
5. Optional, automatic uploads afterwards: Play Console → Setup → API access → create a service account with
   "Release manager" rights → add its JSON key as the secret `PLAY_SERVICE_ACCOUNT_JSON`. While the app is still a
   draft in Play, add the repository variable `PLAY_STATUS` = `draft`.

## 3 · Apple App Store
1. Apple Developer Program (developer.apple.com, USD 99 a year; a company needs a D-U-N-S number).
2. App Store Connect → Apps → **+** → New app, with the same bundle id as `id` in app.json.
3. App Store Connect → Users and Access → Integrations → **App Store Connect API** → generate a key with the
   **Admin** role (needed so Apple can sign the app in the cloud). Download the `.p8` file (only once!).
4. Repository secrets: `ASC_KEY_ID` (Key ID), `ASC_ISSUER_ID` (Issuer ID), `APPLE_TEAM_ID` (Membership → Team ID),
   `ASC_KEY_P8_BASE64` (the .p8 file as base64: on Windows PowerShell
   `[Convert]::ToBase64String([IO.File]::ReadAllBytes("AuthKey_XXXX.p8"))`, on a Mac `base64 -i AuthKey_XXXX.p8`).
5. Run **Build the shop app** — the build goes to **TestFlight**. Test it, then submit it for review in App Store
   Connect (screenshots, description, privacy details, support link).

Apple asks for apps that are more than a website: the app has its own icon, splash, offline page, native back
button and status bar, opens WhatsApp / phone / maps in their apps and keeps the cart; describe it in the review
notes as "the mobile shopping app of <shop name>".

## Every new version
ORBIT → 📱 Mobile app → **New version** (raises the build number) → Send to GitHub. Both stores need a higher build
number for every upload.

## Files
- `app.json` — name, app id (never change after the first store upload), shop address, colours, version, build.
- `assets/icon.png` — 1024×1024 icon (ORBIT makes it from the shop logo).
- `scripts/configure.mjs` — Capacitor settings, offline page, icon and splash pictures.
- `scripts/native.mjs` — version numbers, Android signing, iPhone store settings.
- `.github/workflows/build-app.yml` — the builds; `make-android-key.yml` — the Android key (once).
- Secrets are only kept in GitHub's encrypted secrets — never in these files.
