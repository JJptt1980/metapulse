# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

MetaPulse is a pure-frontend personal tracker for food points (Gemini photo/text recognition), a 7-day rolling points pool, fasting, and dose/weight/BP records. No server, no bundler. The source repo is `JJptt1980/metapulse` (git remote named origin; the GitHub account was renamed from killnopig). The app is served by GitHub Pages at https://killnopig.github.io/metapulse/, so the APK and everyone's on-device data keep the same origin. The repo name `killnopig/metapulse` is retired by GitHub and cannot be created, so the site lives in the `metapulse/` folder of the user-site repo `killnopig/killnopig.github.io` (owned by the new placeholder `killnopig` account). `.github/workflows/mirror-pages.yml` copies every push to `main` there automatically, using the secret `KILLNOPIG_PAGES_TOKEN`. Deploy by pushing `main` to origin only. A Capacitor Android wrapper lives in a separate local project, `~/metapulse-app`, which loads the Pages URL (`server.url`) and adds native plugins: Health Connect, notifications, share, and filesystem.

The full product spec is `PROMPT.md`. It is gitignored and must never be committed. The repo is public, so never commit personal health data.

## Naming

The app's user-facing name is **MetaPulse** everywhere (UI text, APK label, guide, privacy page). "Maple" is only an internal short form: the `MapleWidget` plugin, the `maple_widget` prefs, and the terminal widget's `$ maple fast` line.

## Working with the user

- Reply in Traditional Chinese. UI text must be readable at a 7th-grade level; add a short note when a term needs one.
- When the user gives new requirements or feedback, first reply with a plan. Don't edit, commit, or deploy until the user says 「可以」 or 「可以做」.
- Shell commands given to the user must be zsh-pasteable: chain with `&&`, no `#` comments.
- Minimal UI. Each tab must stay within two phone screens (about 1600px at 412px wide, with folds in their default state). Put secondary content in collapsible `fold()` sections.
- Every option, button, label, and fold summary must fit on one line. Shorten the text; CSS ellipsis is only a fallback. Explanatory text goes inside `tip()` from `ui/common.js`, which shows a one-line "ⓘ 說明" that expands on tap.

## Commands

```bash
npm test                                   # node --test tests/*.test.js
node --test tests/sync.test.js             # one file
node --test --test-name-pattern="合併" tests/   # tests whose name matches
python3 -m http.server 8000                # local preview (ES modules need http://, not file://)
```

Visual checks: headless Chrome (`--headless=new`) can't go narrower than about 500px, so to check the 412px phone width, load the page inside an iframe of that width and screenshot the wrapper. Use made-up data only and stop the local server afterwards.

There is no build or lint step. Tests import the pure modules in `js/` directly. `package.json` sets `"type":"module"`.

## Release / cache busting

- The version lives in `index.html` as `window.APP_VERSION = 'x.y.z'`. Bump it on every deploy, then commit and push `main`.
- The app checks that regex on open, on returning from background, and every 10 minutes; the badge right of the title is always shown (grey 「✓ 最新」, orange blinking 「↻ 更新」), and tapping it checks and reloads.
- Push only to origin: `git push origin main`. The "Mirror to killnopig.github.io/metapulse" workflow then copies the site to the killnopig user-site repo. Never commit to `killnopig/killnopig.github.io` by hand; Releases (and the FB post workflow) live only on `JJptt1980/metapulse`.
- After pushing, check that the mirror workflow succeeded (`gh run list -R JJptt1980/metapulse -w mirror-pages.yml -L 1`), then poll https://killnopig.github.io/metapulse/ (what the APK loads) and https://jjptt1980.github.io/metapulse/ with curl until both serve the new `APP_VERSION`; only then is the deploy done.
- `KILLNOPIG_PAGES_TOKEN` is a fine-grained token of the `killnopig` account (only `killnopig/killnopig.github.io`, Contents read/write) and expires within a year. If the mirror workflow fails with an auth error, ask the user to make a new token and update the secret.
- `index.html` builds an import map that appends `?v=APP_VERSION` to every module. **Every new module must be added to the module list in `index.html`**, or it will be served from stale cache or fail to resolve.

## Architecture

**Pure logic** (`js/*.js`, unit-tested, no DOM):
- `config.js`: all tunable coefficients (`POINTS`, `BUDGET`, `PORTION`, `FASTING`, `LONGTERM`). Change numbers here, not inline.
- `points.js`:
  - Points: `protein×4/50 + carb×4/40 + fat×9/35 − fiber/5`, never below 0, rounded to 0.5.
  - `budget().low` (`lowBudget`): set when the goal gives fewer daily points than the minimum (`SAFETY.minKcalM/F`, 1500/1200 kcal). It only warns: `lowBudgetCard` (`ui/pace.js`) on the today tab lets the user pick `profile.lowChoice` `'min'` (use the minimum) or `'keep'` (stay; asks again if the budget drops 3+ points below `lowKeepPts`), changeable in settings. Never raise the budget without the user choosing it.
  - BMR/TDEE; 7-day rolling pool `(TDEE×7 − weekly deficit)/40`; daily floor `BMR/40`; exercise refund.
- `units.js`, `foods.js`: serving/gram/fist conversion and food-library search.
- `fasting.js`: current fast, the 「依施打週期」 week table (`hybridWeek`; days 1–7 editable by the user in `S.prefs.hybridDays`, read through `hybridCfg`; it is a rule of thumb, not clinical evidence, and the UI says so), stages shifted by big meals, end/percent, hybrid-mode suggestion, eating window.
  - Fasting comes only from the user's own fast records (`S.fasts`): 「開始斷食」 adds an open record, 「結束斷食」 (or 「現在吃，結束斷食」 when saving a meal) closes it. Nothing starts or ends a fast automatically, and meals never create fast segments. The user dislikes being forced; keep it that way.
  - Not fasting = 「進食中」; the eating window starts at the last fast's end (`currentFast`). Eating several meals in a window is still one window.
  - Saving a new meal always asks 「現在吃」 or 「先存，等一下吃」 (`pending` meals don't count until eaten).
  - All fast and meal history lives in one sheet, 「斷食與飲食記錄」 (`openJournal` in `ui/fasting.js`, built from `periods()`): fast blocks and eating blocks alternate, oldest at the top and now at the bottom (it opens scrolled to the bottom; the user wants top-to-bottom = earlier-to-later everywhere). The today tab only shows today's meals plus links to it. Gaps between fasts with no meals show as 「空白」 (a hint to add a meal, never forced). Two fasts less than 30 minutes apart with no meal between are merged into one record (`mergeFasts`, run by `tidyFasts()` when the today tab or the sheet opens); the user asked for this. In the sheet, long-press a block and drag it onto another block of the same type to merge (`dragMerge`, `mergeTwoFasts`, `fastsBetween`), with a confirm bar and a 6-second undo. Fast records are edited with `openFastEditor` (checked by `checkFast`). Charts, the weekly report and the AI summary use only these records (`dailyFastDetail`). Old days can be turned into records once via `guessFasts` (the user ticks which to keep; undo in settings).
- `longterm.js`: EMA of daily kcal ÷ BMR. `messages.js` holds the hourly fasting texts.
- `records.js`, `migrate.js`: dose/body/BP helpers and import from the old "dose-tracker-sync" app's backup.
  - Two records are the same only if they have the same `sid` and the same date.
- `sync.js`: merge two states by id (newer `ts` wins), with tombstones in `S.deleted` and `activity` merged by date. The merged collections are listed in `COLS` (entries, meals, foodLibrary, fasts, medLog, exercise, symptoms, labs, periods, watch); a new synced collection must be added there.
- `sync.js` also has `backupReminder` (today-tab "too long without backup" banner).
- `omron.js`: parses Omron CSV files and builds an import plan via `planMeasurements`. Undo shares `metapulse-v1-undo` with Health Connect.
- `undo.js`: every import (Health Connect, Omron CSV, Omron screenshot) goes through `applyImport`, which saves the pre-import `{entries, activity}` plus `imp` (what that import added/filled). `undoImport` removes only that import; records the user added or edited afterwards stay. Never restore the whole snapshot.
- `summary.js`: builds the plain-text data summary for AI, including daily food stats and fasting hours (`dailyFast`).
- `report.js`: `doctorReport`, the 4/8/12-week visit report for the doctor (charts tab 「回診報告」); with 「給 AI」 ticked it goes between the AI prompt and the full `buildSummary`.
- `safety.js`: reminders only, never blocking (numbers in `config.js` `SAFETY`):
  - `hypoAlert`: meds ticked 「這是降血糖藥」 (`m.glucose`) while fasting past the med time or 16 h; `m.fastOk` = asked the doctor about taking it fasting.
  - `doseIncrease`: 14 days after a dose increase, 「依施打週期」 suggests 16:8 and marks 「加量」; a user-arranged week (`hybridDays`) is only marked.
  - `fastLossAlert` + `WARNING_SIGNS` (body tab), `waterHint`, `omadWarn`, `lowProteinMeal`, `strengthCount` (`STRENGTH` types).
  - Side effects: `S.symptoms`, one record per day with id `sx<date>` (0–3 per item), UI in `ui/symptoms.js`.
- Protein target: `proteinGoal` in `points.js` multiplies the adjusted body weight (ideal weight at BMI 22 + 0.4 × excess) by `proteinPerKg`.
- `gemini.js`: Interactions API with a JSON schema, falling back to `generateContent`.
  - The API that worked is remembered in `L.geminiApiOk`. `FOOD_SCHEMA` is shared by photo and text input.
- `ledger.js`: the points "passbook". Per day: budget = pool/7 + exercise refund, left = budget − eaten; the balance sums `left` over a window chosen in `S.prefs.weekStart` (rolling 7 days / from Sunday / from Monday). Days with no records count for nothing (no budget, no savings); today always counts, and a day covered entirely by a fast record counts as logged with 0 eaten. The weekly line shows no numbers until 3 logged days. `allActivity(S)` combines watch or Health Connect activity with manual `S.exercise` without double counting (see `watch.js`) (kcal = MET × kg × hours, types in `config.js` `EXERCISES`).
- `notify.js`: local notifications (native only). ID ranges: meds 7000+ (ongoing, cleared by 「已服用」), dose day 7100, test 7199, fasting 7200–7239, med re-reminders 7300–7449 (every 30 min, up to 3, until 「已服用」). Fasting reminders come from `fastNotes()` in `fasting.js` (frequency and quiet hours live in `L.notify`).
- `widget.js`: builds the home-screen widget data (fast start/end, stages, `WIDGET_MESSAGES` / `WIDGET_EATING` from `messages.js`, terminal bar symbols) and hands it to the APK's `MapleWidget` plugin on every change and when the page is hidden.
- `lines.js`: the card/widget fuel line, pep-talk lines (the fasting card uses `soupText`, not the hourly messages) and eating lines. Each is a head × tail combination, one per 30 seconds (`STEP`), with no repeats within a fast (each segment needs heads × tails ≥ its minutes × 2; `tests/lines.test.js` checks this). The order is shuffled per fast-start date. The today tab swaps the text every 30 s with `tickLines()` instead of re-rendering. `widget.js` precomputes a `timeline` for the APK: APK 1.1.0+ (`fastApk`, asked once via `MapleWidget.version()`) flips every 30 s and shows the next 64 slots, so the web sends 30 s slots for the next 6 hours; older APKs (1.0.x, including the test builds 1.0.10/1.0.11) flip every 2 minutes and get 2-minute slots up to hour 30.
- `sounds.js`: user-chosen start/end sounds stored on the device in IndexedDB `metapulse-sounds` (≤2MB each), never in the repo.
- `health.js`: reads Health Connect through `@capgo/capacitor-health`. Only active in the native APK (`isNative`).

- `periods.js` / `ui/periods.js`: menstrual periods (`S.periods`, synced; ids `pd<date>-<random>` so a re-added date isn't eaten by an old tombstone; dedup by date). Only shown when 性別 is 女: a 「經期」 card on the body tab (`periodCard`; settings only says where it is). Average cycle from the last 6 gaps within 15–45 days, else 28 days / 5 days (`config.js` `PERIOD`); predicts the next 3. The weight chart paints vertical pink bands (`xbands` in `refPlugin`): period, the week before, and predictions. Estimates only, never medical advice.

- `watch.js` / `ui/watch.js`: one daily watch summary per date (`S.watch`, synced, id `w<date>`; each record has its own `ts`, and `mergeStates` compares that, not the whole state's). Missing fields stay missing (never 0). `upto` = minute of the day the data reaches, `off` = minutes not worn. The watch, Health Connect (`S.activity`) and manual exercise (`S.exercise`) are stored separately and never overwrite each other; `moves()` compares them only when counting: a day with watch `kcal` ignores Health Connect, and manual exercise adds only the minutes the watch missed. Use `allActivity()`, never add `S.activity` and `S.exercise` by hand. Watch blood-pressure estimates are not imported. Records arrive through the 「備案同步」 channel.

- `plateau.js`: 「停滯期」 compare. `plateauCompare` puts the last 4 weeks next to the 4 weeks before (weight change within each window, daily food on logged days, fasting, exercise, strength, dose, side effects); `plateauText` adds an AI prompt asking only about recent changes. The charts tab 「回診報告」 card has the button 「停滯期：問 AI 怎麼突破」; when `plateau` is true the today tab shows a one-line bar (✕ hides it for 7 days, `L.plateauHide`), both via `askPlateau` in `ui/aishare.js`.

- `foodpack.js`: the optional built-in food database (「內建食物庫」), an install pack the user downloads from the 常用 tab of 記一餐 (`data/tw-foods.json`, about 200 KB, built by `tools/build-tw-foods.py` from the FDA 食品營養成分資料集, 政府資料開放授權條款第1版; credit the source wherever it shows). Stored on the device in IndexedDB `metapulse-foodpack`, never synced or backed up. Rows are per 100 g; `packItem` makes a gram-based meal item. Remove it in settings → 常用食物庫.

- `relaycore.js` / `relay.js` / `ui/relay.js`: backup sync when Drive fails (settings 「備案同步」, off until the user sets a sync password). PBKDF2 → AES-GCM key and ntfy topic; only changed records (diff against `L.relay.snap`), gzip, encrypted, 3000-char chunks; outbox `L.relay.out` sent to every host in `L.relay.hosts` (default ntfy.envs.net + ntfy.adminforge.de), retried every 2 min for up to 12 h; polling reads every host and dedups by chunk id. Never send diagnostics.
  - `eats.js`: meal times for the user's own Mac. Off by default (`L.relay.eats`, switch 「用餐時間也傳給 Mac」, shown only when a relay host's hostname ends with `.ts.net`), sent only to those hosts and whether or not Drive is linked. Payload `{ eats: [{ id, group, at, name } | { id, del: 1 }] }`; never put it in `meals`, and phones ignore it. `L.relay.eatsSent[host]` is updated only after a whole batch succeeds.
  - `relayBody` in `relay.js` (diff: `bodyDiff` in `relaycore.js`): new weight/BP/body-fat entries of the last 7 days go out at once as normal `{ entries }`, even when Drive is linked, but only if every relay host ends with `.ts.net`. No switch. `L.relay.body` holds what was already queued.

**State** (`state.js`, `storage.js`):
- `S` holds synced records in localStorage key `metapulse-v1`: entries, meals, foodLibrary, fasts, medLog, exercise, activity, profile, prefs (incl. `meds`, `weekStart`), deleted, ts. `L` holds device-only settings in `metapulse-local`: API key, theme, fx toggles, fold state, notification settings. The default theme is light; it follows the system only if the user picked "auto" themselves (`L.themeChosen`). Undo lives in `metapulse-v1-undo`.
- Always mutate `S` and then call `commit()`. It records deletions as tombstones, saves, and triggers a Drive push.
- `replaceState(n, fromRemote)` swaps in a whole state.

**Drive** (`drive.js`):
- Uses GSI token client with `drive.appdata` scope. The app's file is `metapulse.json`.
- `pullAndMerge` and `pushRemote` always merge through `sync.js` before writing; they never overwrite. `readRemote` must succeed first: if the cloud file can't be read, nothing is written (`drivePending` stays set, the user is told). A file that is really broken is first saved as `metapulse-broken-<time>.json`, then replaced.

**UI** (`js/ui/*`):
- Hand-built DOM with `h()` from `ui/common.js`, which also provides `fold`, `section`, `openSheet`, `toast`, and `kvTable`.
- `app.js` wires the four bottom tabs (飲食運動 = `today.js`, 身體 = `log.js`, 圖表 = `charts.js`, 設定 = `settings.js`) and re-renders on state changes.
- The settings tab does not re-render on `commit()`; controls inside it must redraw their own section (e.g. `fastModeBody(redraw)`).
- Palettes: `L.palette` → `data-pal` on `<html>` (`warm` default, `cool`, `relief` 「陶瓷浮雕」, `cyber`). `relief` is one CSS block at the end of `index.html` with two shadow tokens, `--up` (raised) and `--in` (sunk); its dark variables are written twice (picked dark / follow system). Big numbers go through `stone()` in `ui/common.js`, which draws porcelain digit images only in `relief`. The user decided: thick and white, no reflections, no text shadows.
- `ui/fx.js` effects are all original: CSS, SVG gears, Web Audio, and `speechSynthesis`. Don't add copyrighted audio or images. (`assets/zawarudo.m4a` is original: generated with macOS `say -v "Grandpa (中文（台灣）)"` and `afconvert`, so it may stay.)
- Chart.js is lazy-loaded from cdnjs in `ui/charts.js`.
- Back gesture: the APK's `MainActivity` (`OnBackPressedCallback`) calls `window.__mpBack()` (`app.js`), which uses `backLayer()` in `ui/common.js`. Order: user-opened folds inside the sheet → the sheet → user-opened folds on the page → back to the today tab → 「再滑一次就離開」 toast (a second swipe within 2s exits). Any new overlay must hook into this chain, or a swipe closes the app.

## Landing page (`landing/`)

A separate promotional page (`index.html`, `style.css`, `main.js`, `og.png`) at `/metapulse/landing/`. Landing tasks must not touch the app itself and need no `APP_VERSION` bump. Its spec is `LANDING_PROMPT.md`, which, like `PROMPT.md`, is gitignored and never committed. The copy is public, so it must stay conservative:
- No weight-loss claims, "燃脂", "肝醣耗盡", drug or injection names. Meds appear only as 「用藥與注射提醒」.
- Points, calories, and nutrients are always 「估算」, and every mock screen is labelled 「示意畫面，非真實資料」.

## Hard constraints

- Only touch localStorage keys `metapulse-v1`, `metapulse-local`, and `metapulse-v1-undo`. Other apps share the origin (e.g. `dosetrack-v1-sync`); never read or write their keys.
- The old app's Drive file `dose-tracker-sync.json` is **read-only**: never write, modify, or delete it. Don't modify `~/dose-tracker-sync` or `~/dose-tracker-sync-app`.
- Never store photos in localStorage. Images are shrunk and sent straight to Gemini; optional thumbnails are 200px.
- The app is not a medical device. Wording may remind or suggest, never instruct.
- The user's own sound files (e.g. JoJo mp3s) must never enter the repo; they are only loaded through the in-app custom-sound feature.
- Never copy the user's real health data to temporary or served locations (test harnesses, local servers). Use made-up data for tests.

## Android APK (`~/metapulse-app`)

Build with Java 21. Android Studio's bundled JBR is Java 25 and Gradle fails with "Unsupported class file major version 69":

```bash
export JAVA_HOME=~/Library/Java/JavaVirtualMachines/jbr-21.0.11/Contents/Home && cd ~/metapulse-app && npx cap sync android && cd android && ./gradlew assembleDebug
```

Web-only changes need no rebuild, because the APK loads the Pages URL. Bump `versionCode` / `versionName` in `android/app/build.gradle` for each new APK.

Release signing: the keystore and `keystore.properties` live in `~/metapulse-app/release/` (gitignored; the user must back them up). `./gradlew assembleRelease` signs with it when the file exists. Moving a phone from the debug APK to the release APK requires uninstalling first (different signature).

Official APK releases are published as GitHub Releases in this repo, with tags like `apk-1.0.0` and `MetaPulse.apk` attached (the landing page links to `releases/latest/download/MetaPulse.apk`). Publishing a non-prerelease `apk-*` Release triggers `.github/workflows/fb-post.yml`, which posts the release notes plus the landing link to the JJptt Facebook Page (Graph API page id 1466948699840024, via the Meta app "Maple"). The Page ID and token live only in the repo Secrets `FB_PAGE_ID` / `FB_PAGE_TOKEN` and are never committed. The workflow can also be run by hand from the Actions tab (dry run by default). `.github/workflows/fb-custom.yml` posts any text (plus an optional public image URL) to the same Page by hand; it is also used to post JJptt updates for the JJptt sessions, because the token lives only here.

Official APK release steps (all before publishing, because publishing posts right away):
1. Write Release notes as public copy: plain words, what's new, following the landing-page wording rules. Install/migration notes go in brackets at the end.
2. Make the post image `fb.png` (1080×1080): an unused GB子 photo on the left, the version and 2–4 highlights on the right, a small mock labelled 「示意畫面，非真實資料」, and 「MetaPulse 看板娘 GB子（AI 生成）」 at the bottom left. GB子 photos are shared with JJptt: pick from and update `~/.claude/projects/-Users-taiwanpapi-JJptt/memory/fb-gbko-photos.md` (never reuse one). Download the photo from the page album and render with headless Chrome in a temp folder; the photo never enters the repo.
3. Attach `fb.png` to the Release (the workflow posts it as a photo post; without it the post is text plus link preview), then publish.

Home-screen widgets: `FastingWidget` (normal), `FastingTermWidget` (terminal style, 4×2) and `FastingSmallWidget` (terminal, labelled 3×2) share `FastingWidget.compute()`, which reads the JSON the web wrote through `MapleWidgetPlugin` into SharedPreferences `maple_widget`. The countdown runs on a system `Chronometer`; everything else is recomputed only on app updates or about every 30 minutes. Terminal bar symbols come from the web (`termBar`), so changing them needs no APK rebuild. Health Connect permissions are declared in `android/app/src/main/AndroidManifest.xml`.
