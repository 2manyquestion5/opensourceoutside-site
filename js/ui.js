/*
  ui.js: everything drawn on top of the 3D world, as plain HTML (see index.html).

    minimap       top left: the land around you, live. Click it for the big map (M).
    quest line    under the minimap: the quest step you're on
    side panel    bottom right, with tabs: Inventory (I), Skills (K), Quest (J), Craft (C)
    menu          top right: how everything works, and settings
    dialog        bottom middle: people talking, things you can act on
    toast         short messages ("Fixed!")
    XP popups     "+25 Woodcutting", floating up

  Other files call these through the `ui` object, e.g. ui.toast("Hi").
*/

import { save, SKILLS, level, xpForLevel, BACKPACK_SLOTS, BELT_SLOTS, WAGON_SLOTS } from "./state.js";
import { questBox, checkQuest } from "./quests.js";
import { WATER_LEVEL, TOWN, heightAt, onRoad, surfaceAt } from "./land.js";
import { ITEMS, UNLOCKS } from "./items.js";
import { CHUNK } from "./world.js";
import { you } from "./you.js";
import { useItem } from "./actions.js";
import { drawCraft } from "./build.js";
import { wornOnMap, sendCrew } from "./osos.js";

const $ = function (id) { return document.getElementById(id); };

let tab = "inventory";   // which tab of the side panel is showing


/* ===== Dialog and toast ===== */

// Show the dialog box with a name, a line of text and buttons: [{ label, run, main }].
function showDialog(name, text, actions) {
  $("dialog-name").textContent = name;
  $("dialog-text").textContent = text;
  const row = $("dialog-actions");
  row.replaceChildren();
  actions.forEach(function (a) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "button" + (a.main ? " button-main" : "");
    b.textContent = a.label;
    b.addEventListener("click", a.run);
    row.appendChild(b);
  });
  $("dialog").hidden = false;
}

function hideDialog() { $("dialog").hidden = true; }

let toastTimer = null;
function toast(text) {
  const t = $("toast");
  t.textContent = text;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { t.classList.remove("show"); }, 1800);
}

// "+25 Woodcutting": a small label that floats up and fades (the animation is in style.css).
function xpPopup(text) {
  const p = document.createElement("p");
  p.className = "xp-popup";
  p.textContent = text;
  $("xp-popups").appendChild(p);
  setTimeout(function () { p.remove(); }, 1600);
}


/* ===== Refresh: redraw the quest box and the backpack from the save ===== */
function refresh() {
  checkQuest();
  const q = questBox();
  $("quest-line").textContent = "📜 " + q.title;
  $("quest-title").textContent = q.title;
  $("quest-text").textContent = q.text;
  $("tally").textContent = save.fixed.length + " fixed, " + save.mapped.length + " on your map";
  if (tab === "skills") drawSkills();
  if (tab === "craft") drawCraft($("craft-list"), $("craft-note"));

  const slots = $("slots");
  const total = BACKPACK_SLOTS + (save.hasBelt ? BELT_SLOTS : 0);   // the belt row shows once you have the belt
  if (slots.children.length !== total) {
    slots.replaceChildren();
    for (let i = 0; i < total; i++) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = i >= BACKPACK_SLOTS ? "slot belt" : "slot";
      b.addEventListener("click", function () { if (save.inv[i]) useItem(save.inv[i]); });
      slots.appendChild(b);
    }
  }
  save.inv.forEach(function (thing, i) {
    const b = slots.children[i];
    if (!b) return;
    b.textContent = thing ? ITEMS[thing].icon : "";
    b.title = thing ? ITEMS[thing].name + ": " + ITEMS[thing].about : "Empty";
    b.setAttribute("aria-label", b.title);
  });
  $("board-line").hidden = !save.boardParts.length;
  $("board-line").textContent = "Board: " + save.boardParts.map(function (p) { return ITEMS[p].name; }).join(", ");
  $("wagon-line").hidden = !you.wagon;
  if (you.wagon) $("wagon-line").textContent = "Wagon: " + you.wagon.data.logs + " / " + WAGON_SLOTS + " logs";
}

// Show one tab of the side panel. Pressing the key of the tab that's already open does nothing.
function showTab(name) {
  tab = name;
  document.querySelectorAll(".tab").forEach(function (t) { t.setAttribute("aria-selected", t.dataset.tab === name ? "true" : "false"); });
  ["inventory", "skills", "quest", "craft"].forEach(function (n) { $("tab-" + n).hidden = n !== name; });
  refresh();
}
document.querySelectorAll(".tab").forEach(function (t) { t.addEventListener("click", function () { showTab(t.dataset.tab); }); });


/* ===== Minimap =====
   A small square of the land around you, drawn from the same formulas as the world itself:
   one coloured block per 4 × 4 units, 45 × 45 blocks (180 units across). North is up.
   Redrawn a few times a second by game.js, not every frame. */
const MINI_COLOURS = { road: "#3a3150", paving: "#c9bba0", water: "#2f5d84", grass: "#6c9c4c" };
function drawMinimap() {
  const ctx = $("minimap").getContext("2d");
  if (!save.hasMap) {   // no map yet: Open Source Outside gives it to you
    ctx.fillStyle = "#19122c";
    ctx.fillRect(0, 0, 180, 180);
    ctx.fillStyle = "#f5dd86";
    ctx.font = "bold 14px Overpass, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("No map yet", 90, 86);
    ctx.fillText("Visit Open Source Outside", 90, 106);
    return;
  }
  const cell = 4, n = 45, half = n * cell / 2;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const x = you.x - half + i * cell, z = you.z - half + j * cell;
      let c = MINI_COLOURS[surfaceAt(x, z)];
      if (c === MINI_COLOURS.grass && heightAt(x, z) > 9) c = "#8b8299";
      ctx.fillStyle = c;
      ctx.fillRect(i * 4, j * 4, 4, 4);
    }
  }
  ctx.fillStyle = "#f5dd86";
  ctx.fillRect(86, 86, 8, 8);   // you, in the middle
}


/* ===== Menu ===== */
function toggleMenu() { $("menu-screen").hidden = !$("menu-screen").hidden; }
$("menu-button").addEventListener("click", toggleMenu);

/* On a phone the side panel (backpack, skills, quest, craft) would cover half the screen, so it
   starts closed (the "collapsed" class, which only does anything on small screens: see style.css)
   and the 🎒 button next to Menu opens and closes it. */
$("panel-toggle").addEventListener("click", function () {
  const collapsed = $("side-panel").classList.toggle("collapsed");
  $("panel-toggle").setAttribute("aria-expanded", String(!collapsed));
});
$("close-menu").addEventListener("click", toggleMenu);
$("fullscreen-button").addEventListener("click", function () {
  if (document.fullscreenElement) document.exitFullscreen();
  else if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(function () {});
});
$("reset-button").addEventListener("click", function () {
  if (!confirm("Start over? Your backpack, skills, builds and quest will be gone.")) return;
  try { localStorage.removeItem("oso-save-3"); } catch (e) {}
  location.reload();
});

// The run energy bar changes every frame, so it's updated separately (cheap).
function updateEnergy() {
  $("energy-fill").style.width = you.energy + "%";
}

// The F hint at the bottom ("F: Ride the horse"). null hides it.
let lastPrompt = null;
function prompt(text) {
  if (text === lastPrompt) return;
  lastPrompt = text;
  $("prompt").hidden = !text;
  if (text) $("prompt").textContent = text;
}


/* ===== Skills screen ===== */
function drawSkills() {
  const list = $("skills-list");
  list.replaceChildren();
  Object.keys(SKILLS).forEach(function (skill) {
    const l = level(skill);
    const from = xpForLevel(l), to = xpForLevel(l + 1);
    const li = document.createElement("li");
    li.innerHTML = '<span class="skill-name"></span><span class="skill-level"></span><span class="skill-bar"><span></span></span>';
    li.querySelector(".skill-name").textContent = SKILLS[skill];
    li.querySelector(".skill-level").textContent = "Level " + l;
    li.querySelector(".skill-bar span").style.width = Math.round((save.xp[skill] - from) / (to - from) * 100) + "%";
    li.title = Math.floor(save.xp[skill]) + " XP, next level at " + to + ". Click to see what you unlock.";
    li.className = "skill" + (skill === openSkill ? " open" : "");
    li.addEventListener("click", function () { openSkill = openSkill === skill ? null : skill; drawSkills(); });
    list.appendChild(li);
    // Clicked: what this skill unlocks, level by level. Ticked = you have it.
    if (skill === openSkill) {
      const more = document.createElement("li");
      more.className = "unlocks";
      more.innerHTML = "<p>" + Math.floor(save.xp[skill]) + " XP · next level at " + to + "</p>";
      UNLOCKS[skill].forEach(function (u) {
        const p = document.createElement("p");
        p.textContent = (l >= u[0] ? "✓ " : "🔒 ") + "Level " + u[0] + ": " + u[1];
        p.className = l >= u[0] ? "got" : "locked";
        more.appendChild(p);
      });
      list.appendChild(more);
    }
  });
}
let openSkill = null;   // the skill clicked open in the Skills tab



/* ===== The map screen =====
   Drawn on a flat 2D canvas: every explored chunk, coloured by what's there, plus what you
   put on the map, plus you. */
function drawMap() {
  const canvas = $("map-canvas");
  const ctx = canvas.getContext("2d");
  const size = canvas.width;
  ctx.fillStyle = "#19122c";
  ctx.fillRect(0, 0, size, size);
  const keys = save.explored.map(function (k) { return k.split(",").map(Number); });
  let minX = Math.floor(you.x / CHUNK), maxX = minX;
  let minZ = Math.floor(you.z / CHUNK), maxZ = minZ;
  keys.forEach(function (k) {
    minX = Math.min(minX, k[0]); maxX = Math.max(maxX, k[0]);
    minZ = Math.min(minZ, k[1]); maxZ = Math.max(maxZ, k[1]);
  });
  const span = Math.max(maxX - minX + 1, maxZ - minZ + 1) * CHUNK;
  const scale = size / span;
  const left = (minX + maxX + 1) / 2 * CHUNK - span / 2;
  const top = (minZ + maxZ + 1) / 2 * CHUNK - span / 2;
  const step = Math.max(2, Math.ceil(1 / scale));
  keys.forEach(function (k) {
    for (let z = k[1] * CHUNK; z < (k[1] + 1) * CHUNK; z += step) {
      for (let x = k[0] * CHUNK; x < (k[0] + 1) * CHUNK; x += step) {
        const h = heightAt(x, z);
        let c = "#6c9c4c";
        if (onRoad(x, z)) c = "#3a3150";
        else if (h < WATER_LEVEL) c = "#2f5d84";
        else if (h < WATER_LEVEL + 0.35) c = "#d9c38f";
        else if (h > 9) c = "#8b8299";
        else if (Math.hypot(x - TOWN.x, z - TOWN.z) < 64) c = "#a99dc6";
        ctx.fillStyle = c;
        ctx.fillRect(Math.floor((x - left) * scale), Math.floor((z - top) * scale), Math.ceil(step * scale), Math.ceil(step * scale));
      }
    }
  });
  save.mapped.forEach(function (m) {
    ctx.fillStyle = save.fixed.includes(m.id) ? "#89e18a" : "#f6728a";
    ctx.fillRect(Math.round((m.x - left) * scale) - 4, Math.round((m.z - top) * scale) - 4, 8, 8);
  });
  ctx.fillStyle = "#f5dd86";
  ctx.fillRect(Math.round((you.x - left) * scale) - 5, Math.round((you.z - top) * scale) - 5, 10, 10);
}

// The list under the map: each worn thing you put on it, with a button to send the OSOS crew.
function drawRequests() {
  const box = $("map-requests");
  box.textContent = "";
  wornOnMap().forEach(function (w) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "button";
    b.textContent = w.requested ? w.name + ": crew on the way" : "Send crew: " + w.name;
    b.disabled = w.requested;
    b.addEventListener("click", function () {
      if (sendCrew(w.id)) { toast("Request sent. A tractor leaves the OSOS work yard."); drawRequests(); }
    });
    box.appendChild(b);
  });
}

function openMap() {
  if (!save.hasMap) { toast("You have no map yet. Open Source Outside, north side of the square, has one for you."); return; }
  drawMap();
  drawRequests();
  $("save-note").textContent = "";
  $("map-screen").hidden = false;
}
function closeMap() { $("map-screen").hidden = true; }
function toggleMap() { if ($("map-screen").hidden) openMap(); else closeMap(); }

/* Save the map as GeoJSON: an open, standard format for map data that QGIS can read.
   Coordinates are this world's own units (x east, z south), not real-world positions. */
function saveMapFile() {
  const geojson = {
    type: "FeatureCollection",
    name: "My map of the Open Source Outside world",
    features: save.mapped.map(function (m) {
      return {
        type: "Feature",
        geometry: { type: "Point", coordinates: [m.x, -m.z] },
        properties: { kind: m.type, condition: save.fixed.includes(m.id) ? "fixed" : "worn" },
      };
    }),
  };
  const file = new Blob([JSON.stringify(geojson, null, 2)], { type: "application/geo+json" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = "my-map.geojson";
  link.click();
  URL.revokeObjectURL(link.href);
  $("save-note").textContent = "Saved as my-map.geojson. It's yours: open it in QGIS, or put it on your own server.";
}

$("save-map").addEventListener("click", saveMapFile);
$("minimap").addEventListener("click", openMap);
$("close-map").addEventListener("click", closeMap);

export const ui = {
  showDialog: showDialog, hideDialog: hideDialog, toast: toast, xpPopup: xpPopup,
  refresh: refresh, updateEnergy: updateEnergy, showTab: showTab, prompt: prompt, drawMinimap: drawMinimap,
  toggleMap: toggleMap, closeMap: closeMap,
  closeAll: function () { hideDialog(); closeMap(); $("menu-screen").hidden = true; },
};
