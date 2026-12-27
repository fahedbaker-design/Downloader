# Moodle tools · notes for assistants

- Moved out of Sketch on 2026-12-17 (user: «it serves all the apps, keep it in its own repo»; assistant C, thread «إعادة تصميم أداة سحب Moodle»). Moodle 1.0.0 = Sketch 4.79.0's `moodle-pull.js` unchanged except `VER`.
- User rule: do NOT change the Safari-style look of the pull card.
- Sketch's `moodle-pull.js` / `moodle-preview.js` are loaders of `https://fbs-moodle.web.app/…`; make changes here only.
- Test without Moodle: Playwright page at a fake host with `window.M={cfg:{wwwroot,…}}`, `/mod/assign/view.php?action=grading`, rows with `/user/view.php?id=` links and file links in any of the three forms (`/pluginfile.php/…`, `pluginfile.php?file=…`, `local/filepreview/preview.php?p=…`).

## Download manager (`downloads.js`)
- Limits: resuming and sections need HTTP 206; a file on another host needs that host's CORS permission; some sites' CSP blocks the bookmark; parts live in the storage of the site the bookmark was opened on; iPadOS suspends a hidden page.
- Scope: general, links the person picks only. No code for a particular site, no reading of video players, nothing that gets round protection.
- Test: a local server with ranges that drops the connection, refuses extra connections, changes the ETag, answers 403; compare the saved file's hash with the original.

## Log (newest first)
- 1.3.1 (2026-12-27, Claude Adam, same thread, user: «proper file icons instead of the coloured squares»): `downloads.js` draws a page with a folded corner and a sign for each kind of file.
- 1.3.0 (2026-12-27, Claude Adam, same thread, user: «I wish I could move the window to see what is under it»): both windows are dragged by their title row (`movable` in each file), the folded round button too. `moodle-pull.js` keeps its look. `downloads.js` has a new one (user, after seeing the copy of Safari's list: «balance the new design and the original one, something inspired by Apple's strong designs»): the Moodle card's shell, App Store progress rings and capsules, coloured kind tiles, and a black Dynamic Island capsule when folded.
- 1.2.0 (2026-12-27, Claude Adam, thread «Download Manager for Safari», user: «a page like the Moodle one that keeps what was cut», «split the file in 2 or 3 and download them together»): new `downloads.js`. One bookmark for both (user: «merge the two, one icon»): `moodle-pull.js` opens its own card on `/mod/assign/view.php` and loads `downloads.js` everywhere else, so existing «سحب مودل» bookmarks serve every site; one setup page, `index.html`. The user names his bookmark «Downloader». Look was Safari's own Downloads list; replaced in 1.3.0. A press on the page's download link comes into the list, and never into Safari as well (user: «one place only»); only the finished file is handed to Safari with the arrow. Tested in Chromium only, not yet on the iPad.
- 1.1.0 (2026-12-22, Claude Adam, thread «Name Moodle submission downloads clearly», user: «every file is called تسليمات, I can't tell them apart»): the ZIP is named «course - section - exercise». Exercise = its breadcrumb link, then h2 / h1, never the page's own heading («التسليمات», «Submissions»). Section = the selected Moodle group. The name field is in stage 4 from the start instead of only after the download; after a partial download « - ناقص» is added when saving.
