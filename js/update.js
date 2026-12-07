/*
  update.js: tells the player when a newer version of the site is online.

  The problem: browsers keep copies of files, and a tab can stay open for days. So somebody can be
  playing an old version without knowing it.

  How it works: every published page carries its own version in <meta name="site-version">
  (build-site.sh fills it in). This file now and then fetches the page again, straight from the
  server, and compares the two versions. Different? Then it shows the "Update available" button.
  Nothing reloads by itself: the player decides when.

  This file uses nothing from the rest of the game, so it still works if an update breaks the game.

  Built into the browser: document, window, location, fetch, DOMParser, setInterval.
  Our own names: site-version, update-button, versionOf, checkForUpdate.
*/

const CHECK_EVERY = 5 * 60 * 1000;   // 5 minutes, in milliseconds
const button = document.getElementById("update-button");

// Read the version out of a page: this one, or one we just fetched.
function versionOf(page) {
  const tag = page.querySelector('meta[name="site-version"]');
  return tag ? tag.content : "";
}

const mine = versionOf(document);

async function checkForUpdate() {
  if (!button.hidden || document.hidden) return;   // already told you, or nobody is looking
  try {
    // cache: "reload" = skip the browser's copy, ask the server, and keep the fresh answer.
    const answer = await fetch(location.pathname, { cache: "reload" });
    if (!answer.ok) return;
    const page = new DOMParser().parseFromString(await answer.text(), "text/html");
    const newest = versionOf(page);
    if (newest && newest !== mine) button.hidden = false;
  } catch (e) {}   // offline: try again next time
}

button.addEventListener("click", function () {
  if (window.oso) window.oso.store();   // save your progress first
  location.reload();
});

// "local" = the plain files on your own computer, not a published version. Nothing to check there.
if (mine !== "local") {
  checkForUpdate();
  setInterval(checkForUpdate, CHECK_EVERY);
  document.addEventListener("visibilitychange", checkForUpdate);   // you come back to the tab
}
