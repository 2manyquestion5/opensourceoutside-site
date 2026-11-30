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
    board     a skateboard lying around: pick it up
    wagon     one of your wagons: move logs in or out, hook it on
    built     something you built: pick it up

  Also here: chopping (a few swings, done over time in updateActions), planting, and using
  things in your backpack.
*/

import { TOWN, SQUARE_HALF, WATER_LEVEL, ROAD_HALF_WIDTH, roadQuery, heightAt } from "./land.js";
import { items, trees, bikes, boards, wagons, built, placeItem, placeTree, addPlantedTree, removeBoard, blocked, showWagonLogs } from "./world.js";
import { creatures, MOUNTS } from "./creatures.js";
import { park } from "./city.js";
import { ITEM_INFO } from "./shapes.js";
import { TYPES } from "./obstacles.js";
import { save, store, give, take, has, count, gainXp, level, freeSlots, WAGON_SLOTS } from "./state.js";
import { questBox, setStep, LOGS_WANTED } from "./quests.js";
import { logsAvailable, takeLogs, pickUpBuilt } from "./build.js";
import { you, setMode, mount, dismount, hookWagon, unhookWagon } from "./you.js";
import { ui } from "./ui.js";

const CREW_LINES = [
  "Fixing this one again. That's the job.",
  "Every round it gets a bit better.",
  "Found anything broken out there? Fix it and put it on your map.",
  "The baker's been asking around for help. Bakery's on the square.",
  "Got logs? Press C and build yourself a ramp.",
];

const bye = { label: "Bye", run: function () { ui.hideDialog(); } };

export function interact(thing) {
  if (thing.kind === "item" && items.has(thing.id)) showItemDialog(items.get(thing.id));
  else if (thing.kind === "tree" && trees.has(thing.id)) treeDialog(trees.get(thing.id));
  else if (thing.kind === "npc") shopkeeper(thing.id);
  else if (thing.kind === "crew") ui.showDialog("Crew", CREW_LINES[Math.floor(Math.random() * CREW_LINES.length)], [bye]);
  else if (thing.kind === "creature" && thing.creature) creatureDialog(thing.creature);
  else if (thing.kind === "bike" && bikes.has(thing.id)) rideDialog("Bike", "A bike, free to ride. F gets you on and off.", "bike", bikes.get(thing.id));
  else if (thing.kind === "board" && boards.has(thing.id)) pickUpBoard(boards.get(thing.id));
  else if (thing.kind === "wagon" && wagons.has(thing.id)) wagonDialog(wagons.get(thing.id));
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
  creatures.forEach(function (c) { if (!c.ridden) add("creature", c, c.x, c.z, c.kind === "person" ? "Piggyback ride" : "Ride the " + c.kind); });
  boards.forEach(function (b) { add("board", b, b.x, b.z, "Pick up the board"); });
  wagons.forEach(function (w) { if (you.wagon !== w) add("wagon", w, w.group.position.x, w.group.position.z, you.mount ? "Hook on the wagon" : "Wagon"); });
  // Riding and picking up come first; a wagon only when nothing else is close.
  const rank = { bike: 0, creature: 0, board: 0, wagon: 1 };
  return list.sort(function (a, b) { return rank[a.kind] - rank[b.kind] || a.d - b.d; });
}

// The hint at the bottom: what F would do right now.
export function fPrompt() {
  if (you.mount) {
    const w = nearby().find(function (n) { return n.kind === "wagon"; });
    if (w && !you.wagon) return "F: Hook on the wagon";
    return "F: Get off";
  }
  const n = nearby()[0];
  return n ? "F: " + n.label : null;
}

export function pressF() {
  if (you.busy) return;
  if (you.mount) {
    const w = nearby().find(function (n) { return n.kind === "wagon"; });
    if (w && !you.wagon) hookWagon(w.thing);
    else dismount();
    return;
  }
  const n = nearby()[0];
  if (!n) return;
  if (you.mode === "board") setMode("walk");
  if (n.kind === "bike") mount("bike", n.thing);
  else if (n.kind === "creature") mount(n.thing.kind, n.thing);
  else if (n.kind === "board") pickUpBoard(n.thing);
  else if (n.kind === "wagon") wagonDialog(n.thing);
}


/* ===== Riding, boards, wagons ===== */
function rideDialog(name, text, kind, thing) {
  ui.showDialog(name, text, [
    { label: "Ride", main: true, run: function () { ui.hideDialog(); if (you.mount) dismount(); mount(kind, thing); } },
    bye,
  ]);
}

const CREATURE_LINES = {
  person: ["Morning! Lovely day for it.", "Need a lift? Hop on my back, I don't mind.", "Have you seen the skate park outside town?"],
  horse: ["The horse snorts and looks at you. It seems up for a ride."],
  cow: ["Moo. The cow chews slowly. It would carry you, slowly."],
  sheep: ["The sheep looks unsure. But it's soft."],
  dog: ["The dog wags its tail. Small, but keen."],
};

function creatureDialog(c) {
  const lines = CREATURE_LINES[c.kind];
  rideDialog(c.kind === "person" ? "Someone" : c.kind.charAt(0).toUpperCase() + c.kind.slice(1),
    lines[Math.floor(Math.random() * lines.length)], c.kind, c);
}

function pickUpBoard(b) {
  if (!give("board")) { ui.toast("Your backpack is full."); return; }
  removeBoard(b);
  save.taken.push(b.id);
  store();
  ui.hideDialog();
  ui.toast(count("board") > 1 ? "Another board. Spares!" : "Got a board! Press B to ride it.");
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
  if (save.inv.includes(null)) return "backpack";
  return null;
}

function treeDialog(tree) {
  if (!has("axe")) {
    ui.showDialog("Tree", "A good tree. You'd need an axe to cut it. The tool shop on the square has them.", [bye]);
    return;
  }
  if (!roomForLog()) {
    ui.showDialog("Tree", "Your backpack is full. Build a wagon (C) to carry " + WAGON_SLOTS + " more logs, or put some in one.", [bye]);
    return;
  }
  ui.showDialog("Tree", "Cut it down for a log?", [
    { label: "Chop", main: true, run: function () {
      ui.hideDialog();
      if (you.mode === "board") setMode("walk");   // riding is fine: chop from the saddle
      // Fewer swings at higher Woodcutting levels.
      you.busy = { kind: "chop", tree: tree, swings: Math.max(1, 5 - Math.floor(level("woodcutting") / 3)), timer: 0 };
      you.vx = 0;
      you.vz = 0;
      you.heading = Math.atan2(tree.x - you.x, tree.z - you.z);
    } },
    bye,
  ]);
}

// Every frame: carry on with whatever you're busy with (only chopping, for now).
export function updateActions(dt, time) {
  const b = you.busy;
  if (!b || b.kind !== "chop") return;
  const arm = you.person.armR;
  arm.rotation.x = -2 + Math.abs(Math.sin(time * 4)) * 1.6;   // the axe goes up and down
  b.timer += dt;
  if (b.timer < 0.8) return;
  b.timer = 0;
  b.swings--;
  b.tree.group.rotation.z = (b.swings % 2 ? 0.05 : -0.05);   // the tree shakes
  if (b.swings > 0) return;
  const where = roomForLog();
  if (where === "backpack") give("log");
  else if (where) { where.data.logs++; showWagonLogs(where); }
  save.cut.push(b.tree.id);
  placeTree(b.tree);
  you.busy = null;
  arm.rotation.x = 0;
  gainXp("woodcutting", 25);
  ui.toast(where === "backpack" ? "A log, into your backpack." : where ? "A log, into the wagon." : "No room for the log.");
  store();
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
  else if (thing === "bread") { take("bread", 1); you.energy = 100; ui.toast("Fresh bread. Run energy full."); }
  else if (thing === "axe") ui.toast("Click a tree to cut it.");
  else if (thing === "log") ui.toast("A log. Build with it (C), or bring it to the baker.");
  else if (thing === "board") { if (you.mount) ui.toast("Get off first (F)."); else setMode(you.mode === "board" ? "walk" : "board"); }
}


/* ===== Shopkeepers ===== */
function shopkeeper(shop) {
  if (shop === "tools") {
    if (has("axe")) ui.showDialog("Tool shop", "Mind your fingers with that axe. Got logs? Press C to build: ramps, rails, a wagon.", [bye]);
    else ui.showDialog("Tool shop", "Need an axe? Borrow this one. Tools are for using.", [
      { label: "Take the axe", main: true, run: function () {
        if (give("axe")) { ui.toast("Got an axe"); ui.hideDialog(); } else ui.toast("Your backpack is full.");
      } },
      bye,
    ]);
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
