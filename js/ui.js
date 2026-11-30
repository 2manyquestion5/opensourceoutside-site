/*
  ui.js: everything drawn on top of the 3D world, as plain HTML (see index.html).

    quest box     top left: what to do now (from quests.js)
    backpack      bottom right: 28 slots, the wagon, your run energy. Click a slot to use it.
    dialog        bottom middle: people talking, things you can act on
    toast         short messages ("Fixed!")
    XP popups     "+25 Woodcutting", floating up
    skills        K: your levels
    map           M: everywhere you've been

  Other files call these through the `ui` object, e.g. ui.toast("Hi").
*/

import { save, SKILLS, level, xpForLevel, BACKPACK_SLOTS, WAGON_SLOTS } from "./state.js";
import { questBox, checkQuest } from "./quests.js";
import { WATER_LEVEL, TOWN, heightAt, onRoad } from "./land.js";
import { CHUNK } from "./world.js";
import { you } from "./you.js";
import { useItem } from "./actions.js";
import { logsAvailable } from "./build.js";

const $ = function (id) { return document.getElementById(id); };

const ICONS = { board: "🛹", axe: "🪓", log: "🪵", sapling: "🌱", bread: "🍞" };
const NAMES = { board: "Skateboard (B)", axe: "Axe", log: "Log", sapling: "Sapling", bread: "Bread" };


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
  $("quest-title").textContent = q.title;
  $("quest-text").textContent = q.text;
  $("tally").textContent = save.fixed.length + " fixed, " + save.mapped.length + " on your map";

  const slots = $("slots");
  if (slots.children.length !== BACKPACK_SLOTS) {
    slots.replaceChildren();
    for (let i = 0; i < BACKPACK_SLOTS; i++) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "slot";
      b.addEventListener("click", function () { if (save.inv[i]) useItem(save.inv[i]); });
      slots.appendChild(b);
    }
  }
  save.inv.forEach(function (thing, i) {
    const b = slots.children[i];
    b.textContent = thing ? ICONS[thing] : "";
    b.title = thing ? NAMES[thing] : "Empty";
    b.setAttribute("aria-label", b.title);
  });
  $("wagon-line").hidden = !you.wagon;
  if (you.wagon) $("wagon-line").textContent = "Wagon: " + you.wagon.data.logs + " / " + WAGON_SLOTS + " logs";
  $("board-button").setAttribute("aria-pressed", you.mode === "board" ? "true" : "false");
  if (!$("skills-screen").hidden) drawSkills();
}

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
    li.title = Math.floor(save.xp[skill]) + " XP, next level at " + to;
    list.appendChild(li);
  });
}

function toggleSkills() {
  const s = $("skills-screen");
  s.hidden = !s.hidden;
  if (!s.hidden) drawSkills();
}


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

function openMap() { drawMap(); $("save-note").textContent = ""; $("map-screen").hidden = false; }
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
$("map-button").addEventListener("click", openMap);
$("close-map").addEventListener("click", closeMap);
$("skills-button").addEventListener("click", toggleSkills);
$("close-skills").addEventListener("click", toggleSkills);

export const ui = {
  showDialog: showDialog, hideDialog: hideDialog, toast: toast, xpPopup: xpPopup,
  refresh: refresh, updateEnergy: updateEnergy, toggleSkills: toggleSkills, prompt: prompt,
  toggleMap: toggleMap, closeMap: closeMap,
  closeAll: function () { hideDialog(); closeMap(); $("skills-screen").hidden = true; $("build-screen").hidden = true; },
};
