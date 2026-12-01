/*
  state.js: everything the game remembers about YOU. Kept in the browser's own storage
  (localStorage), so it's still there next visit. Nothing is sent anywhere.

    save.fixed     ids of things you fixed
    save.mapped    things you put on your map: { id, type, x, z }
    save.explored  chunk keys you've been near ("cx,cz")
    save.cut       ids of trees you cut down
    save.planted   trees you planted: { x, z, at } (at = when, in ms)
    save.inv       your backpack: 28 slots, each null or a thing ("board", "axe", "log", ...)
    save.wagons    wagons you built: { id, x, z, angle, logs }
    save.built     skate things you built: { id, type, x, z, angle }
    save.bikes     bikes you've ridden, where you left them: id → { x, z, angle, colour }
    save.taken     ids of boards and poles you picked up (so they don't lie there again)
    save.boardParts  parts fitted to your board ("oak_deck", "bearings", "trucks", "soft_wheels")
    save.fires     campfires you built: { id, x, z }
    save.xp        experience per skill
    save.quest     how far the baker's quest is (a step number)
    save.hasMap    true once Open Source Outside has given you the map
    save.requests  worn things on your map you sent the OSOS crew to fix: { id, x, z }

  The world itself (land, roads, trees) is NOT saved: it's recalculated from the seed.
  Only your changes to it are.
*/

import { ui } from "./ui.js";

const SAVE_KEY = "oso-save-3";

export const BACKPACK_SLOTS = 28;     // anything goes in, until it's full
export const WAGON_SLOTS = 20;
export const BELT_SLOTS = 6;        // the work belt: 6 more slots, for tools only
export const BELT_ITEMS = ["board", "axe", "pickaxe", "pole"];   // what the belt takes        // a wagon holds 20 logs on top of that

export const save = loadSave();

function loadSave() {
  const fresh = {
    fixed: [], mapped: [], explored: [], cut: [], planted: [],
    inv: new Array(BACKPACK_SLOTS + BELT_SLOTS).fill(null),   // slots 0-27 backpack, 28-33 belt
    wagons: [], built: [], bikes: {}, taken: [], nextId: 1, boardParts: [], fires: [],
    xp: { skating: 0, biking: 0, running: 0, woodcutting: 0, planting: 0, fixing: 0, mining: 0, fishing: 0, firemaking: 0, flying: 0, animals: 0 },
    quest: 0,
    hasMap: false,   // the navigation map from Open Source Outside (unlocks M and the minimap)
    requests: [],
    litter: [], q2: 0, hasBelt: false, shirt: false, tractorKey: false,   // the OSOS crew quests (see quests.js)    // things you asked the OSOS crew to fix: { id, x, z }
  };
  try {
    const data = JSON.parse(localStorage.getItem(SAVE_KEY));
    // Anything missing in an older save gets the fresh value.
    if (data) {
      const s = Object.assign(fresh, data, { xp: Object.assign(fresh.xp, data.xp) });
      while (s.inv.length < BACKPACK_SLOTS + BELT_SLOTS) s.inv.push(null);   // older saves get the belt slots too
      return s;
    }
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

export function freeSlots() { return save.inv.slice(0, BACKPACK_SLOTS).filter(function (s) { return s === null; }).length; }

// Is there an empty backpack slot? (The belt doesn't count: it only takes tools.)
export function backpackHasRoom() { return save.inv.slice(0, BACKPACK_SLOTS).includes(null); }

// When you get the belt, tools in your backpack move onto it.
export function fillBelt() {
  for (let i = 0; i < BACKPACK_SLOTS; i++) {
    if (!BELT_ITEMS.includes(save.inv[i])) continue;
    const slot = save.inv.indexOf(null, BACKPACK_SLOTS);
    if (slot < 0) break;
    save.inv[slot] = save.inv[i];
    save.inv[i] = null;
  }
  store();
}

// A new id for something you build.
export function newId(prefix) { return prefix + ":" + (save.nextId++); }

// Put something in the first empty slot. Returns false if the backpack is full.
export function give(thing) {
  if (save.hasBelt && BELT_ITEMS.includes(thing)) {   // tools go on the belt first
    const slot = save.inv.indexOf(null, BACKPACK_SLOTS);
    if (slot >= 0) { save.inv[slot] = thing; store(); return true; }
  }
  const free = save.inv.slice(0, BACKPACK_SLOTS).indexOf(null);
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
  mining: "Mining",
  fishing: "Fishing",
  firemaking: "Firemaking",
  flying: "Flying",
  animals: "Animals",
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
