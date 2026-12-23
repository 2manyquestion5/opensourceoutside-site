/*
  actions.js: what happens when you use things.

  Two ways to use something:
    F        the nearest thing within reach: get on a bike, person or animal; pick up a board;
             hook on a wagon (while riding). F while riding gets off.
    click    you walk there, then interact() opens its dialog with buttons.

  Kinds of things (userData.thing.kind):
    item      a worn thing: fix it, put it on your map
    tree      cut it down (needs an axe), for a log
    npc       a shopkeeper (id = which shop)
    crew      one of our crew, for a chat
    creature  a person or animal: ride it
    bike      a bike lying around: ride it
    board     something lying around (a skateboard, a fishing pole): pick it up
    rock      mine it (needs a pickaxe), for stone or ore
    fire      one of your campfires: burn logs, cook fish
    wagon     one of your wagons: move logs in or out, hook it on
    built     something you built: pick it up

  Also here: chopping, mining and fishing (done over time in updateActions), planting, and
  using things in your backpack (eating, fitting board parts).
*/

import { TOWN, SQUARE_HALF, WATER_LEVEL, ROAD_HALF_WIDTH, roadQuery, heightAt, surfaceAt } from "./land.js";
import { items, trees, bikes, boards, wagons, built, rocks, fires, placeItem, placeTree, placeRock, addPlantedTree, removeBoard, blocked, showWagonLogs } from "./world.js";
import { ITEMS, TREE_KINDS, ROCK_KINDS, FISH, BURN_XP, BOARD_PARTS } from "./items.js";
import { creatures, MOUNTS } from "./creatures.js";
import { park } from "./city.js";
import { ITEM_INFO } from "./shapes.js";
import { TYPES } from "./obstacles.js";
import { save, store, give, take, has, count, gainXp, level, freeSlots, backpackHasRoom, fillBelt, WAGON_SLOTS } from "./state.js";
import { questBox, setStep, LOGS_WANTED } from "./quests.js";
import { logsAvailable, takeLogs, pickUpBuilt } from "./build.js";
import { you, setMode, mount, dismount, hookWagon, unhookWagon } from "./you.js";
import { flyers, canRide } from "./sky.js";
import { ui } from "./ui.js";
import { pickLitter } from "./props.js";
import { applyShirt } from "./osos.js";
import { LITTER_WANTED, STONES_WANTED } from "./quests.js";

const CREW_LINES = [
  "Fixing this one again. That's the job.",
  "Every round it gets a bit better.",
  "Found anything broken out there? Fix it and put it on your map.",
  "The baker's been asking around for help. Bakery's on the square.",
  "Got logs? Press C and build yourself a ramp.",
];

// The kinds of flyer, and what each is called in the ride dialog.
const FLYER_NAMES = { plane: "Little plane", balloon: "Hot air balloon", blimp: "Blimp", pigeon: "Pigeon" };
// What the F hint says next to each kind of flyer.
const FLYER_HINTS = { plane: "Get in the little plane", balloon: "Get in the hot air balloon", blimp: "Get in the blimp", pigeon: "Hop on the pigeon" };

const bye = { label: "Bye", run: function () { ui.hideDialog(); } };

export function interact(thing) {
  if (thing.kind === "item" && items.has(thing.id)) showItemDialog(items.get(thing.id));
  else if (thing.kind === "tree" && trees.has(thing.id)) treeDialog(trees.get(thing.id));
  else if (thing.kind === "npc") shopkeeper(thing.id);
  else if (thing.kind === "litter") {
    if (pickLitter(thing.id)) ui.toast("Litter picked up: " + save.litter.length + " / " + LITTER_WANTED);
  }
  else if (thing.kind === "crew") ui.showDialog("Crew", CREW_LINES[Math.floor(Math.random() * CREW_LINES.length)], [bye]);
  else if (thing.kind === "creature" && thing.creature) creatureDialog(thing.creature);
  else if (thing.kind === "bike" && bikes.has(thing.id)) rideDialog("Bike", "A bike, free to ride. F gets you on and off.", "bike", bikes.get(thing.id));
  else if (FLYER_NAMES[thing.kind] && flyers.has(thing.id) && canRide(flyers.get(thing.id))) {
    const f = flyers.get(thing.id);
    rideDialog(FLYER_NAMES[thing.kind], "Want a ride? Space climbs, Shift comes down, and F gets you off once you're back on the ground.", thing.kind, f);
  }
  else if (thing.kind === "board" && boards.has(thing.id)) pickUpBoard(boards.get(thing.id));
  else if (thing.kind === "wagon" && wagons.has(thing.id)) wagonDialog(wagons.get(thing.id));
  else if (thing.kind === "rock" && rocks.has(thing.id)) rockDialog(rocks.get(thing.id));
  else if (thing.kind === "fire" && fires.has(thing.id)) fireDialog(fires.get(thing.id));
  else if (thing.kind === "built" && built.has(thing.id)) {
    const o = built.get(thing.id);
    ui.showDialog(TYPES[o.type].name, "You built this. Pick it up to get the logs back.", [
      { label: "Pick it up", run: function () { pickUpBuilt(o); ui.hideDialog(); } }, bye,
    ]);
  }
}


/* ===== F: use the nearest thing ===== */

// Everything you could use with F, within reach, nearest first.
function nearby() {
  const list = [];
  function add(kind, thing, x, z, label) {
    const d = Math.hypot(x - you.x, z - you.z);
    if (d < 2.6) list.push({ kind: kind, thing: thing, d: d, label: label });
  }
  bikes.forEach(function (b) { if (!you.mount || you.mount.thing !== b) add("bike", b, b.x, b.z, "Ride the bike"); });
  flyers.forEach(function (f) {
    if (canRide(f)) add(f.kind, f, f.x, f.z, FLYER_HINTS[f.kind]);
  });
  creatures.forEach(function (c) {
    if (c.ridden || (c.kind === "tractor" && !save.tractorKey)) return;   // the tractors need the foreman's key
    add("creature", c, c.x, c.z, c.kind === "person" ? "Piggyback ride" : c.kind === "tractor" ? "Drive the tractor" : "Ride the " + c.kind);
  });
  boards.forEach(function (b) { add("board", b, b.x, b.z, "Pick up the " + ITEMS[b.item].name.toLowerCase()); });
  wagons.forEach(function (w) { if (you.wagon !== w) add("wagon", w, w.group.position.x, w.group.position.z, you.mount ? "Hook on the wagon" : "Wagon"); });
  // Riding and picking up come first; a wagon only when nothing else is close.
  const rank = { bike: 0, creature: 0, board: 0, balloon: 0, plane: 0, blimp: 0, pigeon: 0, wagon: 1 };
  return list.sort(function (a, b) { return rank[a.kind] - rank[b.kind] || a.d - b.d; });
}

// The hint at the bottom: what F would do right now.
export function fPrompt() {
  if (you.mount) {
    if (you.mount.stats.fly && you.air > 0.6) {
      return "Space: climb  ·  Shift: come down  ·  " + (you.mount.kind === "plane" ? "Z: barrel roll  ·  " : "") + "F: bail out";
    }
    const w = nearby().find(function (n) { return n.kind === "wagon"; });
    if (w && !you.wagon) return "F: Hook on the wagon";
    return "F: Get off";
  }
  const n = nearby()[0];
  if (n) return "F: " + n.label;
  return has("pole") && waterAhead() ? "F: Fish" : null;
}

// Is there water just in front of you (where a fishing line would land)?
function waterAhead() {
  for (const d of [1.5, 2.5, 3.5]) {
    if (surfaceAt(you.x + Math.sin(you.heading) * d, you.z + Math.cos(you.heading) * d) === "water") return true;
  }
  return false;
}

export function pressF() {
  if (you.busy) return;
  if (you.mount) {
    if (you.mount.stats.fly && you.air > 0.6) { dismount(true); return; }   // in the air: bail out under a parachute
    const w = nearby().find(function (n) { return n.kind === "wagon"; });
    if (w && !you.wagon) hookWagon(w.thing);
    else dismount();
    return;
  }
  const n = nearby()[0];
  if (!n) { if (has("pole") && waterAhead()) startFishing(); return; }
  if (you.mode === "board") setMode("walk");
  if (n.kind === "bike") mount("bike", n.thing);
  else if (FLYER_NAMES[n.kind]) mount(n.kind, n.thing);
  else if (n.kind === "creature") mount(n.thing.kind, n.thing);
  else if (n.kind === "board") pickUpBoard(n.thing);
  else if (n.kind === "wagon") wagonDialog(n.thing);
}


/* ===== Riding, boards, wagons ===== */
function rideDialog(name, text, kind, thing) {
  ui.showDialog(name, text, [
    { label: "Ride", main: true, run: function () { ui.hideDialog(); if (you.mount) dismount(you.mount.stats.fly); mount(kind, thing); } },
    bye,
  ]);
}

const CREATURE_LINES = {
  person: ["Morning! Lovely day for it.", "Need a lift? Hop on my back, I don't mind.", "Have you seen the skate park outside town?"],
  horse: ["The horse snorts and looks at you. It seems up for a ride."],
  cow: ["Moo. The cow chews slowly. It would carry you, slowly."],
  sheep: ["The sheep looks unsure. But it's soft."],
  dog: ["The dog wags its tail. Small, but keen."],
  tractor: ["Engine warm, keys in. Drive over trees and rocks and the tractor harvests them for you. Hook a wagon on behind for more room (F next to it)."],
};

function creatureDialog(c) {
  if (c.kind === "tractor" && !save.tractorKey) {
    ui.showDialog("Tractor", "Locked. The foreman has the keys, and gives them to people who have done a few jobs for the crew.", [bye]);
    return;
  }
  const lines = CREATURE_LINES[c.kind];
  rideDialog(c.kind === "person" ? "Someone" : c.kind.charAt(0).toUpperCase() + c.kind.slice(1),
    lines[Math.floor(Math.random() * lines.length)], c.kind, c);
}

function pickUpBoard(b) {
  if (!give(b.item)) { ui.toast("Your backpack is full."); return; }
  removeBoard(b);
  save.taken.push(b.id);
  store();
  ui.hideDialog();
  if (b.item === "pole") ui.toast("Got a fishing pole! Stand by water and press F.");
  else ui.toast(count("board") > 1 ? "Another board. Spares!" : "Got a board! Press B to ride it.");
}

function wagonDialog(w) {
  const actions = [];
  if (you.mount && you.wagon !== w) actions.push({ label: "Hook it on", main: true, run: function () { hookWagon(w); ui.hideDialog(); } });
  if (you.wagon === w) actions.push({ label: "Unhook it", run: function () { unhookWagon(); ui.hideDialog(); } });
  if (count("log") > 0 && w.data.logs < WAGON_SLOTS) actions.push({ label: "Put logs in", run: function () {
    const n = take("log", Math.min(count("log"), WAGON_SLOTS - w.data.logs));
    w.data.logs += n;
    showWagonLogs(w);
    store();
    wagonDialog(w);
  } });
  if (w.data.logs > 0 && freeSlots() > 0) actions.push({ label: "Take logs out", run: function () {
    let n = 0;
    while (w.data.logs > 0 && give("log")) { w.data.logs--; n++; }
    showWagonLogs(w);
    store();
    wagonDialog(w);
  } });
  actions.push(bye);
  ui.showDialog("Wagon", w.data.logs + " / " + WAGON_SLOTS + " logs." + (you.mount ? "" : " Ride up on a bike or an animal and press F to hook it on."), actions);
}


/* ===== Worn things: fix and map ===== */
function isMapped(id) { return save.mapped.some(function (m) { return m.id === id; }); }

function showItemDialog(item) {
  const info = ITEM_INFO[item.type];
  const worn = !save.fixed.includes(item.id);
  const actions = [];
  if (worn) actions.push({ label: "Fix it", main: true, run: function () {
    save.fixed.push(item.id);
    placeItem(item);
    gainXp("fixing", 20);
    ui.toast("Fixed!");
    showItemDialog(item);
  } });
  if (!isMapped(item.id)) actions.push({ label: "Map it", main: !worn, run: function () {
    save.mapped.push({ id: item.id, type: item.type, x: Math.round(item.x * 10) / 10, z: Math.round(item.z * 10) / 10 });
    store();
    ui.toast("On your map");
    showItemDialog(item);
  } });
  actions.push({ label: "Leave it", run: ui.hideDialog });
  ui.showDialog(info.name, worn ? info.worn : info.fixed, actions);
}


/* ===== Trees: chopping ===== */

// Where would a new log go? A wagon first (hooked on, or one of yours parked within 6 steps,
// if it has room), else the backpack. Returns the wagon, "backpack", or null (no room).
function roomForLog() {
  if (you.wagon && you.wagon.data.logs < WAGON_SLOTS) return you.wagon;
  let near = null;
  wagons.forEach(function (w) {
    const d = Math.hypot(w.group.position.x - you.x, w.group.position.z - you.z);
    if (!near && d < 6 && w.data.logs < WAGON_SLOTS) near = w;
  });
  if (near) return near;
  if (backpackHasRoom()) return "backpack";
  return null;
}

function treeDialog(tree) {
  const kind = TREE_KINDS[tree.kind];
  const name = tree.kind === "normal" ? "Tree" : ITEMS[kind.log].name.replace(" log", " tree");
  if (!has("axe")) {
    ui.showDialog(name, "A good tree. You'd need an axe to cut it. The tool shop on the square has them.", [bye]);
    return;
  }
  if (level("woodcutting") < kind.level) {
    ui.showDialog(name, "You need Woodcutting level " + kind.level + " to cut this one.", [bye]);
    return;
  }
  const rare = kind.log !== "log";
  if (rare ? !backpackHasRoom() : !roomForLog()) {
    ui.showDialog("Tree", "Your backpack is full. Build a wagon (C) to carry " + WAGON_SLOTS + " more logs, or put some in one.", [bye]);
    return;
  }
  // No question to answer: you walked up to it, so you start cutting. Moving (keys, the stick) or
  // clicking somewhere else stops you (see updateYou in you.js and clickAt in game.js).
  ui.hideDialog();
  if (you.mode === "board") setMode("walk");   // riding is fine: chop from the saddle
  // Fewer swings at higher Woodcutting levels.
  you.busy = { kind: "chop", tree: tree, swings: Math.max(1, kind.swings - Math.floor(level("woodcutting") / 3)), timer: 0 };
  you.vx = 0;
  you.vz = 0;
  you.heading = Math.atan2(tree.x - you.x, tree.z - you.z);
}

// Every frame: carry on with whatever you're busy with: chopping, mining or fishing.
export function updateActions(dt, time) {
  const b = you.busy;
  if (!b) return;
  if (b.kind === "mine") return mining(b, dt, time);
  if (b.kind === "fish") return fishing(b, dt, time);
  const arm = you.person.armR;
  arm.rotation.x = -2 + Math.abs(Math.sin(time * 4)) * 1.6;   // the axe goes up and down
  b.timer += dt;
  if (b.timer < 0.8) return;
  b.timer = 0;
  b.swings--;
  b.tree.group.rotation.z = (b.swings % 2 ? 0.05 : -0.05);   // the tree shakes
  if (b.swings > 0) return;
  const kind = TREE_KINDS[b.tree.kind];
  save.cut.push(b.tree.id);
  placeTree(b.tree);
  you.busy = null;
  arm.rotation.x = 0;
  gainXp("woodcutting", kind.xp);
  if (kind.log !== "log") {
    give(kind.log);   // rare logs go in your backpack
    ui.toast("You got a " + ITEMS[kind.log].name.toLowerCase() + "!");
  } else {
    const where = roomForLog();
    if (where === "backpack") give("log");
    else if (where) { where.data.logs++; showWagonLogs(where); }
    ui.toast(where === "backpack" ? "A log, into your backpack." : where ? "A log, into the wagon." : "No room for the log.");
  }
  store();
}


/* ===== Mining ===== */
function rockDialog(rock) {
  const k = ROCK_KINDS[rock.kind];
  const name = rock.kind === "stone" ? "Rock" : ITEMS[k.ore].name.replace(" ore", "") + " rock";
  if (Date.now() < rock.emptyUntil) { ui.showDialog(name, "Mined out. It'll have more in a minute.", [bye]); return; }
  if (!has("pickaxe")) { ui.showDialog(name, "You'd need a pickaxe. The tool shop on the square has them.", [bye]); return; }
  if (level("mining") < k.level) { ui.showDialog(name, "You need Mining level " + k.level + " for this one.", [bye]); return; }
  if (!backpackHasRoom()) { ui.showDialog(name, "Your backpack is full.", [bye]); return; }
  // Same as trees: arriving at the rock starts the mining, no question.
  ui.hideDialog();
  if (you.mode === "board") setMode("walk");
  you.busy = { kind: "mine", rock: rock, swings: Math.max(1, k.swings - Math.floor(level("mining") / 5)), timer: 0 };
  you.vx = 0; you.vz = 0;
  you.heading = Math.atan2(rock.x - you.x, rock.z - you.z);
}

function mining(b, dt, time) {
  you.person.armR.rotation.x = -2 + Math.abs(Math.sin(time * 5)) * 1.8;   // the pickaxe swings
  b.timer += dt;
  if (b.timer < 0.8) return;
  b.timer = 0;
  if (--b.swings > 0) return;
  const k = ROCK_KINDS[b.rock.kind];
  give(k.ore);
  b.rock.emptyUntil = Date.now() + 60000;
  placeRock(b.rock);
  you.busy = null;
  you.person.armR.rotation.x = 0;
  gainXp("mining", k.xp);
  ui.toast("You got " + ITEMS[k.ore].name.toLowerCase() + ".");
}


/* ===== Fishing =====
   Stand by water with a pole, press F (or click the pole). You wait a few seconds; then you
   catch something from FISH that your level allows. Better fish are rarer. */
function startFishing() {
  if (!backpackHasRoom()) { ui.toast("Your backpack is full."); return; }
  if (you.mount) { ui.toast("Get off first (F)."); return; }
  if (you.mode === "board") setMode("walk");
  you.vx = 0; you.vz = 0;
  you.busy = { kind: "fish", timer: 0, wait: 3 + Math.random() * 4 };
  ui.toast("Casting... wait for a bite.");
}

function fishing(b, dt, time) {
  you.person.armR.rotation.x = -1.6 + Math.sin(time * 2) * 0.1;   // holding the pole out
  b.timer += dt;
  if (b.timer < b.wait) return;
  const allowed = FISH.filter(function (f) { return level("fishing") >= f.level; });
  let catchIt = allowed[0];
  allowed.forEach(function (f) { if (Math.random() < 0.35) catchIt = f; });   // each better fish: a 35% chance
  give(catchIt.item);
  gainXp("fishing", catchIt.xp);
  ui.toast("You caught a " + ITEMS[catchIt.item].name.replace("Raw ", "").toLowerCase() + "!");
  you.busy = null;
  you.person.armR.rotation.x = 0;
}


/* ===== Campfires: burn logs, cook fish ===== */
function fireDialog(f) {
  const logs = Object.keys(BURN_XP).filter(function (l) { return has(l); });
  const raw = ["fish", "trout", "pike"].filter(function (r) { return has(r); });
  const actions = [];
  if (logs.length) actions.push({ label: "Burn a " + ITEMS[logs[logs.length - 1]].name.toLowerCase(), main: true, run: function () {
    const log = logs[logs.length - 1];   // the best log you have
    take(log, 1);
    gainXp("firemaking", BURN_XP[log]);
    ui.toast("The fire roars.");
    fireDialog(f);
  } });
  if (raw.length) actions.push({ label: "Cook fish", main: !logs.length, run: function () {
    const fish = raw[0];
    take(fish, 1);
    // Below Firemaking 10, a fish sometimes burns.
    if (level("firemaking") < 10 && Math.random() < 0.3) ui.toast("Oops, burnt it.");
    else { give("cooked"); ui.toast("Cooked! Click it to eat."); }
    gainXp("firemaking", 15);
    fireDialog(f);
  } });
  actions.push(bye);
  ui.showDialog("Campfire", logs.length || raw.length ? "Warm. What will you put on it?" : "Warm. Bring logs to burn or fish to cook.", actions);
}


/* ===== Planting ===== */
export function plant() {
  const x = you.x + Math.sin(you.heading) * 1.2;
  const z = you.z + Math.cos(you.heading) * 1.2;
  const onSquare = Math.abs(x - TOWN.x) < SQUARE_HALF && Math.abs(z - TOWN.z) < SQUARE_HALF;
  if (onSquare || roadQuery(x, z).dist < ROAD_HALF_WIDTH + 1.5 || heightAt(x, z) < WATER_LEVEL + 0.3 || blocked(x, z, 0.5)) {
    ui.toast("Not here. Find some open grass.");
    return;
  }
  take("sapling", 1);
  const data = { x: x, z: z, at: Date.now() };
  save.planted.push(data);
  addPlantedTree(data);
  gainXp("planting", 30);
  ui.toast("Planted! It'll grow while you're away.");
  if (save.quest === 4 && Math.hypot(x - park.x, z - park.z) < park.r) setStep(5);
  store();
}

// Clicking something in your backpack.
export function useItem(thing) {
  if (thing === "sapling") plant();
  else if (thing === "bread" || thing === "cooked") { take(thing, 1); you.energy = 100; ui.toast("Tasty. Run energy full."); }
  else if (BOARD_PARTS.includes(thing)) fitPart(thing);
  else if (thing === "pole") { if (waterAhead()) startFishing(); else ui.toast("Face the water to fish."); }
  else if (thing === "pickaxe") ui.toast("Click a rock to mine it.");
  else if (ITEMS[thing]) ui.toast(ITEMS[thing].name + ": " + ITEMS[thing].about);
  else if (thing === "axe") ui.toast("Click a tree to cut it.");
  else if (thing === "log") ui.toast("A log. Build with it (C), or bring it to the baker.");
  else if (thing === "board") { if (you.mount) ui.toast("Get off first (F)."); else setMode(you.mode === "board" ? "walk" : "board"); }
}


// Fit a board part: it goes from your backpack onto your board, for good.
function fitPart(thing) {
  if (!has("board")) { ui.toast("You need a board to fit it to."); return; }
  if (save.boardParts.includes(thing)) { ui.toast("Your board already has one."); return; }
  take(thing, 1);
  save.boardParts.push(thing);
  store();
  ui.toast(ITEMS[thing].name + " fitted! " + ITEMS[thing].about.replace("Board part: ", "").replace(" Click to fit it.", ""));
}


/* ===== Shopkeepers ===== */
/* ===== The market square: what the shops and stalls say =====
   id → [name over the dialog, what they say]. The ids are the `kind` of each shop in city.js and
   "stall:..." for the market stalls. The tool shop, bike shop and bakery have their own code below. */
const SHOP_TALK = {
  cafe:    ["Cafe", "Coffee's on. Take a seat by the fountain. The crew's been fixing that bench for as long as I've been open."],
  flowers: ["Florist", "Fresh this morning. The park could always do with more green: plant a tree and I'll bring some bulbs."],
  books:   ["Bookshop", "Field guides, maps, manuals. Mostly manuals. The best ones you can read for free if you know where to look."],
  cheese:  ["Cheese shop", "Young cheese, old cheese. Try the one that smells worst: that's the good one."],
  grocer:  ["Grocer", "Apples, onions, whatever the farms sent. Fish is on the market, east side of the square."],
  "stall:honey":  ["Honey stall", "Honey from hives out by the meadows. The bees fixed more than the crew did this year."],
  "stall:fish":   ["Fish stall", "Caught this morning. If you've got a pole, the good spots are along the shore outside town."],
  "stall:apples": ["Apple stall", "Crisp ones and soft ones. Don't squeeze them, just ask."],
  "stall:crafts": ["Crafts", "Everything here was made by hand, from things somebody else was about to throw away."],
  "stall:eggs":   ["Egg stall", "Free range, as far as the hens are concerned. They go where they like."],
  "stall:spices": ["Spice stall", "Smell that? That's four countries in one jar."],
  "stall:tea":    ["Tea stall", "Green, black, and one I won't name. Take your time."],
  "stall:second": ["Second-hand stall", "Boards, bikes parts, boots. Nothing here is broken, only between owners."],
};

/* ===== Naturebase =====
   The address of the naturebase site. The map table and the counter in the Open Source Outside
   shop get an "Open naturebase" button that opens it. Empty it ("") and the game shows no button. */
const NATUREBASE_URL = "https://naturebase.opensourceoutside.org";

// The "Open naturebase" button, as a list so it can be empty. It opens a new tab: the game stays open.
function naturebaseActions() {
  if (!NATUREBASE_URL) return [];
  return [{ label: "Open naturebase", run: function () { window.open(NATUREBASE_URL, "_blank", "noopener"); } }];
}

/* ===== Skatemap =====
   The address of the skatemap site: the "Open skatemap" button sits next to "Open naturebase",
   at the counter and at the map table. Empty it ("") and the game shows no button. */
const SKATEMAP_URL = "https://map.opensourceoutside.org";

function skatemapActions() {
  if (!SKATEMAP_URL) return [];
  return [{ label: "Open skatemap", run: function () { window.open(SKATEMAP_URL, "_blank", "noopener"); } }];
}

/* ===== Open Source Outside: the shop and workshop (city.js builds it) =====
   Edit the words here. Each entry is [title, text]. The person at the counter has a menu; the
   bench, the map table and the server rack each have their own page. */
const OSO_TEXT = {
  oso: ["Open Source Outside", "Welcome in. Open tools, open data and your own servers, for public space and the people who use it. Have a look round the workshop: the bench, the map table and the server rack each have a story."],
  about: ["About us", "We work with maps, public space and the open-source tools around them. It's early days, so this shop is part workshop, part notice board. Everything in here is open: look, borrow, copy, make it better."],
  "oso-tools": ["The workbench: open tools", "Open tools are tools you're allowed to look inside, change and share. Maps, data and software are made with them, and you don't need anyone's permission to use them or to fix them."],
  "oso-data": ["The map table: open data", "Spatial data in open formats, like GeoJSON, that tools such as QGIS can read. The map in this game saves that way too: press M, then Save my map. It's your data, and you can take it with you."],
  "oso-servers": ["The server rack: your own servers", "Running your tools on machines you control, instead of renting a corner of someone else's. What you build then stays yours. This whole game is just plain files, with no account and no tracking: your progress lives in your own browser."],
  help: ["Fixing things", "Things wear out all over the map: benches, potholes, trail posts. Fix what you can yourself. For the rest, press Map it on the thing, then open your map (M) and press Send crew. We drive a tractor out from the work yard and fix it for you."],
  yard: ["Foreman", "Welcome to the work yard. Everything here is borrowed out: tools in the barn, tractors by the gate. When you send us a request from your map, one of the crew takes a tractor and goes. Same people, same tools, as long as the benches keep breaking."],
  "oso-tractor": ["Tractor", "An old tractor, kept running by the crew. It has been rebuilt so often that nobody is sure which parts are original. It goes out every time somebody sends a request from their map."],
  "oso-yardtools": ["The tool barn", "Spades, hammers, saws, spare bench legs and cans of paint. All of it open to borrow: tools are for using."],
  "oso-makerspace": ["The makerspace", "A shipping container with a bench, a welder and a lot of half-finished things. Everything made here is made from what was thrown away, and made to be repaired. Bring a broken thing and borrow a tool."],
  find: ["Find us", "The website is opensourceoutside.org. Come back any time: the workshop door is always open."],
};

// The reward buttons at the OSOS counter, when a crew quest is ready.
function ossQuestActions() {
  const list = [];
  if (save.q2 === 0) list.push({ label: "Pick up the litter (" + save.litter.length + " / " + LITTER_WANTED + ")", main: true, run: ui.hideDialog });
  if (save.q2 === 1) list.push({ label: "Litter's gone: get your reward", main: true, run: function () {
    save.hasBelt = true;
    save.q2 = 2;
    fillBelt();
    store();
    ui.toast("A work belt! Tools, board and fishing pole now live on it.");
    ui.showDialog("Open Source Outside", "The square looks better already. Here, a work belt. Your tools, your skateboard and your fishing poles go on it, so they don't take space in your backpack. Next job: bring me 5 stones. The tool shop lends pickaxes.", [{ label: "Thanks", main: true, run: ui.hideDialog }]);
  } });
  if (save.q2 === 2) list.push({ label: "Stones (" + count("stone") + " / " + STONES_WANTED + ")", main: true, run: ui.hideDialog });
  if (save.q2 === 3) list.push({ label: "Hand over 5 stones", main: true, run: function () {
    take("stone", STONES_WANTED);
    save.shirt = true;
    save.q2 = 4;
    store();
    applyShirt();
    ui.toast("You got an Open Source Outside shirt!");
    ui.showDialog("Open Source Outside", "Perfect stones. Wear this: now everyone knows you're one of ours. One more thing: fix two worn things out there, yourself or with the crew from your map. Then see the foreman.", [{ label: "Thanks", main: true, run: ui.hideDialog }]);
  } });
  return list;
}

function ossDialog(id) {
  const t = OSO_TEXT[id];
  if (id === "oso" && !save.hasMap) {
    // The first visit: Open Source Outside gives you the navigation map, and asks for help.
    ui.showDialog("Open Source Outside", "Hello, new face! Here, take this navigation map. It fills in as you explore, and you can put things on it. And a favour: things break out there, benches, potholes, trail posts. Fix what you can, and when you can't, put it on your map and send us. Our crew will come.", [
      { label: "Take the map", main: true, run: function () {
        save.hasMap = true;
        store();
        ui.toast("You got the map! Press M, or click the minimap.");
        ossDialog("oso");
      } },
    ]);
  } else if (id === "oso") {
    ui.showDialog(t[0], t[1], [
      ...ossQuestActions(),
      { label: "Fixing things", main: !ossQuestActions().length, run: function () { ossDialog("help"); } },
      ...naturebaseActions(),
      ...skatemapActions(),
      { label: "About us", run: function () { ossDialog("about"); } },
      { label: "Open tools", run: function () { ossDialog("oso-tools"); } },
      { label: "Open data", run: function () { ossDialog("oso-data"); } },
      { label: "Your own servers", run: function () { ossDialog("oso-servers"); } },
      { label: "Find us", run: function () { ossDialog("find"); } },
      bye,
    ]);
  } else {
    // The map table is about open data, so naturebase and skatemap can be opened from there too.
    const extra = id === "oso-data" ? [...naturebaseActions(), ...skatemapActions()] : [];
    ui.showDialog(t[0], t[1], [...extra, { label: "Back", main: true, run: function () { ossDialog("oso"); } }, bye]);
  }
}

// The foreman in the work yard: gives you the tractor key once the crew's jobs are done.
function foreman() {
  if (save.tractorKey) {
    ui.showDialog("Foreman", "Keys are yours. Drive a tractor over trees and rocks and it harvests them. Hook a wagon on for more room.", [bye]);
  } else if (save.q2 === 5) {
    ui.showDialog("Foreman", "Two things fixed? Then you're one of the crew. Here are the keys to the tractors. They cut trees and pick up stones as you drive over them.", [
      { label: "Take the key", main: true, run: function () {
        save.tractorKey = true;
        save.q2 = 6;
        store();
        ui.toast("Tractor key! F near a tractor to drive.");
        ui.hideDialog();
      } },
    ]);
  } else if (!save.hasMap) {
    ui.showDialog("Foreman", "Welcome to the yard. Go through the shop and say hello to the counter first.", [bye]);
  } else {
    ui.showDialog("Foreman", "Tractors are for the crew. Do the jobs at the counter first: litter, stones, and a couple of fixes. Then you get the keys.", [bye]);
  }
}

function shopkeeper(shop) {
  if (shop === "oso-yard") { foreman(); return; }
  if (OSO_TEXT[shop]) { ossDialog(shop); return; }
  if (SHOP_TALK[shop]) { ui.showDialog(SHOP_TALK[shop][0], SHOP_TALK[shop][1], [bye]); return; }
  if (shop === "tools") {
    const actions = [];
    if (!has("axe")) actions.push({ label: "Take an axe", main: true, run: function () { if (give("axe")) ui.toast("Got an axe"); shopkeeper("tools"); } });
    if (!has("pickaxe")) actions.push({ label: "Take a pickaxe", run: function () { if (give("pickaxe")) ui.toast("Got a pickaxe"); shopkeeper("tools"); } });
    actions.push(bye);
    ui.showDialog("Tool shop", actions.length > 1 ? "Need tools? Borrow them. Tools are for using. Rocks are in the hills outside town." :
      "Mind your fingers. Got materials? The Craft tab (C) makes board parts that make your board fast anywhere.", actions);
  } else if (shop === "bikes") {
    ui.showDialog("Bike shop", "Bikes lie all over town, free for anyone. Walk up, press F, ride. Leave it wherever you like: someone else will ride it next.", [bye]);
  } else if (shop === "bakery") {
    bakery();
  }
}

function bakery() {
  const step = save.quest;
  if (step === 0) {
    ui.showDialog("Baker", "Morning! My oven's gone cold and I'm out of wood. Could you bring me " + LOGS_WANTED + " logs?", [
      { label: "I'll do it", main: true, run: function () { setStep(1); ui.hideDialog(); } },
      { label: "Not now", run: ui.hideDialog },
    ]);
  } else if (step === 1 || step === 2) {
    ui.showDialog("Baker", questBox().text, [bye]);
  } else if (step === 3) {
    ui.showDialog("Baker", "Is that wood? Lovely. " + logsAvailable() + " logs!", [
      { label: "Hand them over", main: true, run: function () {
        if (logsAvailable() < LOGS_WANTED) { ui.toast("Bring the logs here (a wagon outside counts)."); return; }
        takeLogs(LOGS_WANTED);
        give("sapling");
        give("bread");
        setStep(4);
        ui.showDialog("Baker", "Thank you! Here's some bread, and a sapling. A tree for a tree: plant it in the park.", [bye]);
      } },
    ]);
  } else {
    ui.showDialog("Baker", "The oven's going again. Have some bread, it's on the house.", [
      { label: "Take bread", main: true, run: function () { if (give("bread")) ui.toast("Got bread"); ui.hideDialog(); } },
      bye,
    ]);
  }
}
