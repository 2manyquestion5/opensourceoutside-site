/*
  actions.js: what happens when you use things.

  You click something; you.js walks you there; when you arrive, interact() gets the thing that
  was clicked, as { kind, id }. Each kind has its own dialog with buttons (actions):

    item   a worn thing out in the world: fix it, put it on your map
    tree   cut it down (needs an axe), for a log
    npc    a shopkeeper (id = which shop)
    rack   the bike rack: borrow or return a bike, hook on the wagon
    crew   one of our crew, for a chat

  Also here: chopping (takes a few swings, done over time in updateActions), planting, and
  using things in your backpack.
*/

import { TOWN, SQUARE_HALF, WATER_LEVEL, ROAD_HALF_WIDTH, roadQuery, heightAt } from "./land.js";
import { items, trees, placeItem, placeTree, addPlantedTree, blocked } from "./world.js";
import { park, setRackBikes } from "./city.js";
import { ITEM_INFO } from "./shapes.js";
import { save, store, give, take, has, count, gainXp, level, MAX_LOGS_CARRIED, WAGON_SLOTS } from "./state.js";
import { questBox, setStep, logsTotal, LOGS_WANTED } from "./quests.js";
import { you, setMode, setWagon } from "./you.js";
import { ui } from "./ui.js";

const CREW_LINES = [
  "Fixing this one again. That's the job.",
  "Every round it gets a bit better.",
  "Found anything broken out there? Fix it and put it on your map.",
  "The baker's been asking around for help. Bakery's on the square.",
];

export function interact(thing) {
  if (thing.kind === "item" && items.has(thing.id)) showItemDialog(items.get(thing.id));
  else if (thing.kind === "tree" && trees.has(thing.id)) treeDialog(trees.get(thing.id));
  else if (thing.kind === "npc") shopkeeper(thing.id);
  else if (thing.kind === "rack") rackDialog();
  else if (thing.kind === "crew") ui.showDialog("Crew", CREW_LINES[Math.floor(Math.random() * CREW_LINES.length)], [{ label: "Bye", run: ui.hideDialog }]);
}

const bye = { label: "Bye", run: function () { ui.hideDialog(); } };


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

// Where would a new log go? The wagon first (if it's hooked on and has room), else the backpack.
function roomForLog() {
  if (you.wagon && save.wagon < WAGON_SLOTS) return "wagon";
  if (count("log") < MAX_LOGS_CARRIED && save.inv.includes(null)) return "backpack";
  return null;
}

function treeDialog(tree) {
  if (!has("axe")) {
    ui.showDialog("Tree", "A good tree. You'd need an axe to cut it. The tool shop on the square has them.", [bye]);
    return;
  }
  if (!roomForLog()) {
    ui.showDialog("Tree", "No room for another log. You can carry " + MAX_LOGS_CARRIED + "; a bike wagon carries " + WAGON_SLOTS + ".", [bye]);
    return;
  }
  ui.showDialog("Tree", "Cut it down for a log? You can plant new ones with saplings.", [
    { label: "Chop", main: true, run: function () {
      ui.hideDialog();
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
  if (where === "wagon") save.wagon++;
  else if (where === "backpack") give("log");
  save.cut.push(b.tree.id);
  placeTree(b.tree);
  you.busy = null;
  arm.rotation.x = 0;
  gainXp("woodcutting", 25);
  ui.toast(where === "wagon" ? "A log, into the wagon." : "A log, into your backpack.");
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
  else if (thing === "log") ui.toast("A log. The baker wants these.");
}


/* ===== Shopkeepers ===== */
function shopkeeper(shop) {
  if (shop === "tools") {
    if (has("axe")) ui.showDialog("Tool shop", "Mind your fingers with that axe.", [bye]);
    else ui.showDialog("Tool shop", "Need an axe? Borrow this one. Bring it back when you're done, or don't. Tools are for using.", [
      { label: "Take the axe", main: true, run: function () {
        if (give("axe")) { ui.toast("Got an axe"); ui.hideDialog(); } else ui.toast("Your backpack is full.");
      } },
      bye,
    ]);
  } else if (shop === "bikes") {
    ui.showDialog("Bike shop", "Bikes are free to borrow at the rack outside. Hook on a wagon and it carries " + WAGON_SLOTS + " logs. Jump on a bike for a bunny hop; go fast for a tailwhip.", [bye]);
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
    ui.showDialog("Baker", "Is that wood? Lovely. " + logsTotal() + " logs!", [
      { label: "Hand them over", main: true, run: function () {
        // Take from the backpack first, then the wagon.
        let need = LOGS_WANTED - take("log", LOGS_WANTED);
        save.wagon -= need;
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


/* ===== The bike rack ===== */
function rackDialog() {
  if (you.mode === "bike") {
    const actions = [{ label: "Return the bike", run: function () { setMode("walk"); setRackBikes(3); ui.hideDialog(); } }];
    if (you.wagon) actions.unshift({ label: "Unhook the wagon", run: function () { setWagon(false); ui.hideDialog(); } });
    else actions.unshift({ label: "Hook on a wagon", main: true, run: function () { setWagon(true); ui.toast("Wagon on. Logs go in it first."); ui.hideDialog(); } });
    actions.push(bye);
    ui.showDialog("Bike rack", "Wagon: " + save.wagon + " / " + WAGON_SLOTS + " logs.", actions);
  } else {
    ui.showDialog("Bike rack", "Free bikes to borrow. Faster than the board on roads, and fine on grass.", [
      { label: "Borrow a bike", main: true, run: function () { setMode("bike"); setRackBikes(2); ui.hideDialog(); } },
      bye,
    ]);
  }
}
