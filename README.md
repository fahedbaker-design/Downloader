# Moodle tools

Version 1.6.0 · https://fahedbaker.web.app/downloader/

Safari bookmark tools that work inside a Moodle page with the teacher's own open session. Read-only towards Moodle. They serve every Studio app (Sketch, Check, Grade…).

- `index.html`: the setup page: the bookmark code + «نسخ» + steps.
- `moodle-pull.js`: «سحب مودل»: reads «View all submissions», downloads every file (3 at a time), and saves one ZIP in Moodle's folder format (`Name_ID_assignsubmission_file_/`). Safari-style card, bottom centre, follows light/dark; the ZIP is named «course - section - exercise» from the page, and the name can be edited in the card from the start.
- `downloads.js`: «التنزيلات», a small download manager for any page, opened by the same bookmark: `moodle-pull.js` loads it on every page that is not a Moodle exercise. Same card as «سحب مودل», with App Store progress rings; folds into a small capsule; dragged by its title. Takes the page's download links when pressed, a pasted link or the page's files; downloads a big file in 3 sections at once, keeps every part in IndexedDB and continues after a cut or a closed page.
- `moodle-preview.*`: full-screen quick review on the same page.

Deploy: push to `main` → Firebase Hosting site `fbs-moodle` (project studio-apps-305ad, secret `FIREBASE_SERVICE_ACCOUNT_STUDIO_APPS`).

Old address: `https://fbs-sketch.web.app/moodle-pull.js` is a one-line loader of this site's file, so old bookmarks keep working. Change the tool here only.
