/*
  state.js: everything the game remembers about YOU. Kept in the browser's own storage
  (localStorage), so it's still there next visit. Nothing is sent anywhere.

    save.fixed     ids of things you fixed
    save.mapped    things you put on your map: { id, type, x, z }
    save.explored  chunk keys you've been near ("cx,cz")
    save.cut       ids of trees you cut down
    save.planted   trees you planted: { x, z, at } (at = when, in ms)
    save.inv       your backpack: 28 slots, each null or a thing ("axe", "log", "sapling", "bread")
    save.wagon     logs in the bike wagon
    save.xp        experience per skill
    save.quest     how far the baker's quest is (a step number)

  The world itself (land, roads, trees) is NOT saved: it's recalculated from the seed.
  Only your changes to it are.
*/

import { ui } from "./ui.js";

const SAVE_KEY = "oso-save-2";

export const BACKPACK_SLOTS = 28;
export const MAX_LOGS_CARRIED = 4;    // logs are heavy: 4 in your backpack...
export const WAGON_SLOTS = 20;        // ...20 in the bike wagon

export const save = loadSave();

function loadSave() {
  const fresh = {
    fixed: [], mapped: [], explored: [], cut: [], planted: [],
    inv: new Array(BACKPACK_SLOTS).fill(null), wagon: 0,
    xp: { skating: 0, biking: 0, running: 0, woodcutting: 0, planting: 0, fixing: 0 },
    quest: 0,
  };
  try {
    const data = JSON.parse(localStorage.getItem(SAVE_KEY));
    // Anything missing in an older save gets the fresh value.
    if (data) return Object.assign(fresh, data, { xp: Object.assign(fresh.xp, data.xp) });
  } catch (e) {}
  return fresh;
}

export function store() {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) {}
  ui.refresh();
}


/* ===== Inventory ===== */

export function count(thing) {
  return save.inv.filter(function (s) { return s === thing; }).length;
}

export function has(thing) { return count(thing) > 0; }

// Put something in the first empty slot. Returns false if the backpack is full.
export function give(thing) {
  const free = save.inv.indexOf(null);
  if (free < 0) return false;
  save.inv[free] = thing;
  store();
  return true;
}

// Take `n` of something out. Returns how many were actually taken.
export function take(thing, n) {
  let taken = 0;
  for (let i = 0; i < save.inv.length && taken < (n || 1); i++) {
    if (save.inv[i] === thing) { save.inv[i] = null; taken++; }
  }
  store();
  return taken;
}


/* ===== Skills =====
   XP goes up with everything you do. The level follows from the XP: each level needs a bit
   more than the one before (level 2 at 40 XP, level 5 at 640, level 10 at 3240). */
export const SKILLS = {
  skating: "Skating",
  biking: "Biking",
  running: "Running",
  woodcutting: "Woodcutting",
  planting: "Planting",
  fixing: "Fixing",
};

export function xpForLevel(level) { return Math.round(40 * Math.pow(level - 1, 2)); }

export function level(skill) {
  let l = 1;
  while (save.xp[skill] >= xpForLevel(l + 1)) l++;
  return l;
}

// The one place XP is given. Shows a "+25 Woodcutting" popup, and a toast on a new level.
export function gainXp(skill, amount) {
  const before = level(skill);
  save.xp[skill] += amount;
  ui.xpPopup("+" + Math.round(amount) + " " + SKILLS[skill]);
  if (level(skill) > before) ui.toast(SKILLS[skill] + " level " + level(skill) + "!");
  store();
}

// For XP that trickles in (distance skated, time running): collect fractions, give whole points.
const trickle = {};
export function trickleXp(skill, amount) {
  trickle[skill] = (trickle[skill] || 0) + amount;
  if (trickle[skill] >= 10) {
    gainXp(skill, Math.floor(trickle[skill]));
    trickle[skill] -= Math.floor(trickle[skill]);
  }
}
