/* ORBIT shop app — after `npx cap add android|ios`: version numbers, Android signing, iPhone store settings.
   node scripts/native.mjs android | ios
   Android signing uses these environment values (GitHub secrets in the build): ANDROID_KEYSTORE_PATH,
   ANDROID_KEYSTORE_PASSWORD, ANDROID_KEY_ALIAS, ANDROID_KEY_PASSWORD. Without them a test (debug) build is made. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), P = f => path.join(ROOT, f);
const app = JSON.parse(fs.readFileSync(P('app.json'), 'utf8')), which = process.argv[2];
const edit = (f, fn) => { const s = fs.readFileSync(P(f), 'utf8'), t = fn(s); if (t === s) console.warn('unchanged: ' + f); fs.writeFileSync(P(f), t); };

if (which === 'android') {
  const g = fs.existsSync(P('android/app/build.gradle.kts')) ? 'android/app/build.gradle.kts' : 'android/app/build.gradle', kts = g.endsWith('.kts');
  edit(g, s => s.replace(/versionCode\s*=?\s*\d+/, m => m.replace(/\d+$/, String(app.build))).replace(/versionName\s*=?\s*"[^"]*"/, m => m.replace(/"[^"]*"$/, '"' + app.version + '"')));
  if (process.env.ANDROID_KEYSTORE_PATH) {
    const block = kts
      ? `\nandroid {\n    signingConfigs {\n        create("orbit") {\n            storeFile = file(System.getenv("ANDROID_KEYSTORE_PATH"))\n            storePassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")\n            keyAlias = System.getenv("ANDROID_KEY_ALIAS")\n            keyPassword = System.getenv("ANDROID_KEY_PASSWORD")\n        }\n    }\n    buildTypes { getByName("release") { signingConfig = signingConfigs.getByName("orbit") } }\n}\n`
      : `\nandroid {\n    signingConfigs {\n        orbit {\n            storeFile file(System.getenv("ANDROID_KEYSTORE_PATH"))\n            storePassword System.getenv("ANDROID_KEYSTORE_PASSWORD")\n            keyAlias System.getenv("ANDROID_KEY_ALIAS")\n            keyPassword System.getenv("ANDROID_KEY_PASSWORD")\n        }\n    }\n    buildTypes { release { signingConfig signingConfigs.orbit } }\n}\n`;
    edit(g, s => s.includes('signingConfigs.orbit') || s.includes('getByName("orbit")') ? s : s + block);
    console.log('android: release signing on');
  } else console.log('android: no signing key — a test build (debug APK) will be made');
  console.log(`android: version ${app.version} (${app.build})`);
}

if (which === 'ios') {
  const pbx = 'ios/App/App.xcodeproj/project.pbxproj';
  edit(pbx, s => s.replace(/MARKETING_VERSION = [^;]+;/g, `MARKETING_VERSION = ${app.version};`).replace(/CURRENT_PROJECT_VERSION = [^;]+;/g, `CURRENT_PROJECT_VERSION = ${app.build};`)
    .replace(/TARGETED_DEVICE_FAMILY = [^;]+;/g, 'TARGETED_DEVICE_FAMILY = "1,2";'));
  const plist = 'ios/App/App/Info.plist';
  edit(plist, s => {
    const add = (k, v) => s.includes('<key>' + k + '</key>') ? s : s.replace(/<\/dict>\s*<\/plist>\s*$/, `\t<key>${k}</key>\n\t${v}\n</dict>\n</plist>\n`);
    s = add('ITSAppUsesNonExemptEncryption', '<false/>');          /* only standard HTTPS: no export questions at every upload */
    s = add('LSApplicationQueriesSchemes', '<array>\n\t\t<string>whatsapp</string>\n\t\t<string>tel</string>\n\t\t<string>mailto</string>\n\t</array>');
    return s.replace(/(<key>CFBundleDisplayName<\/key>\s*<string>)[^<]*(<\/string>)/, `$1${String(app.shortName || app.name).replace(/[<&]/g, '')}$2`);
  });
  console.log(`ios: version ${app.version} (${app.build})`);
}
