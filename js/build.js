/*
  build.js: crafting with logs, Minecraft style. Shown in the Craft tab of the side panel (C).

  Two kinds of recipe:
    item     goes straight into your backpack (a skateboard)
    placed   you put it in the world (a wagon, ramps, rails)
  Pick a placed one: a see-through copy appears in front of you.
  R turns it, a click (or Enter) places it, Esc cancels. Placed things are saved, and skate
  things work straight away (they're obstacles, see obstacles.js). Click something you built
  to pick it up again and get the logs back.

  Logs can come from your backpack and from any of your wagons close by (or hooked on).
*/

import { WATER_LEVEL, standHeight, heightAt } from "./land.js";
import { scene, blocked, wagons, built, addWagon, addBuilt, showWagonLogs } from "./world.js";
import { TYPES, ghostMesh, removeObstacle } from "./obstacles.js";
import { buildWagon } from "./shapes.js";
import { save, store, count, take, give, newId, freeSlots } from "./state.js";
import { you } from "./you.js";
import { ui } from "./ui.js";

// What you can build, and what it costs. The skate things come from obstacles.js.
export const RECIPES = [
  { type: "board", name: "Skateboard", logs: 1, item: true },
  { type: "wagon", name: "Wagon (carries 20 logs)", logs: 6 },
].concat(
  Object.keys(TYPES).map(function (t) { return { type: t, name: TYPES[t].name, logs: TYPES[t].logs }; })
);

// Wagons whose logs you can use: the one hooked on, and any within 12 units.
function wagonsInReach() {
  const list = [];
  wagons.forEach(function (w) {
    const near = Math.hypot(w.group.position.x - you.x, w.group.position.z - you.z) < 12;
    if (w === you.wagon || near) list.push(w);
  });
  return list;
}

export function logsAvailable() {
  return count("log") + wagonsInReach().reduce(function (n, w) { return n + w.data.logs; }, 0);
}

// Take n logs: from the backpack first, then from wagons in reach.
export function takeLogs(n) {
  let need = n - take("log", n);
  wagonsInReach().forEach(function (w) {
    const t = Math.min(need, w.data.logs);
    w.data.logs -= t;
    need -= t;
    showWagonLogs(w);
  });
  store();
}


/* ===== The Craft tab: one button per recipe (ui.js calls this when the tab is shown) ===== */
export function drawCraft(list, note) {
  list.replaceChildren();
  const have = logsAvailable();
  note.textContent = "You have " + have + " logs to use (backpack and wagons nearby).";
  RECIPES.forEach(function (r) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "button build-item";
    b.textContent = r.name + " · " + r.logs + (r.logs === 1 ? " log" : " logs");
    b.disabled = have < r.logs;
    b.addEventListener("click", function () {
      if (r.item) {
        if (freeSlots() < 1) { ui.toast("Your backpack is full."); return; }
        takeLogs(r.logs);
        give(r.type);
        ui.toast("Crafted: " + r.name);
      } else {
        startPlacing(r);
      }
    });
    list.appendChild(b);
  });
}


/* ===== Placing ===== */
export const placing = { recipe: null, ghost: null, turn: 0 };

function startPlacing(recipe) {
  cancelPlacing();
  placing.recipe = recipe;
  placing.turn = 0;
  placing.ghost = recipe.type === "wagon" ? buildWagon() : ghostMesh(recipe.type);
  scene.add(placing.ghost);
  ui.toast("Click to place · R to turn · Esc to cancel");
}

export function cancelPlacing() {
  if (placing.ghost) scene.remove(placing.ghost);
  placing.recipe = null;
  placing.ghost = null;
}

export function turnPlacing() { placing.turn += Math.PI / 2; }

// Where the thing would go: 3.5 in front of you, turned with you (plus R turns).
function spot() {
  const x = you.x + Math.sin(you.heading) * 3.5;
  const z = you.z + Math.cos(you.heading) * 3.5;
  return { x: x, z: z, angle: you.heading + placing.turn };
}

// Every frame while placing: move the see-through copy along with you.
export function updatePlacing() {
  if (!placing.ghost) return;
  const s = spot();
  placing.ghost.position.set(s.x, standHeight(s.x, s.z), s.z);
  placing.ghost.rotation.y = s.angle;
}

export function place() {
  if (!placing.recipe) return false;
  const r = placing.recipe;
  const s = spot();
  if (blocked(s.x, s.z, 0.5) || heightAt(s.x, s.z) < WATER_LEVEL + 0.2) { ui.toast("Can't build there."); return true; }
  if (logsAvailable() < r.logs) { ui.toast("Not enough logs."); cancelPlacing(); return true; }
  takeLogs(r.logs);
  if (r.type === "wagon") {
    const data = { id: newId("wagon"), x: s.x, z: s.z, angle: s.angle, logs: 0 };
    save.wagons.push(data);
    addWagon(data);
    ui.toast("Wagon built! Ride a bike or animal up to it and press F to hook it on.");
  } else {
    const data = { id: newId("built"), type: r.type, x: s.x, z: s.z, angle: s.angle };
    save.built.push(data);
    addBuilt(data);
    ui.toast(TYPES[r.type].name + " built!");
  }
  store();
  cancelPlacing();
  return true;
}

// Picking up something you built (from its dialog), logs back into your backpack.
export function pickUpBuilt(o) {
  const logs = TYPES[o.type].logs;
  if (freeSlots() < logs) { ui.toast("Make room for " + logs + " logs first."); return; }
  removeObstacle(o);
  built.delete(o.id);
  save.built = save.built.filter(function (b) { return b.id !== o.id; });
  for (let i = 0; i < logs; i++) give("log");
  ui.toast("Picked up. " + logs + " logs back.");
}
