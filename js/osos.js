/*
  osos.js: the Open Source Outside work yard, and the crew that drives out from it.

    The yard      a fenced yard just north-east of the OSOS shop, open to the square: a barn full of
                  tools, two tractors, crates and barrels, and a foreman. Click things to talk
                  (what they say is in actions.js, under "oso-yard", "oso-tractor", "oso-yardtools").

    The crew      you put a worn thing on your map (Map it), open the map (M) and press "Send crew".
                  A tractor drives out of the yard to it, a worker gets out and fixes it, and the
                  tractor goes home. The requests are kept in save.requests, so a crew that was on
                  the way when you closed the game sets off again next time.

  YARD is also read by city.js and props.js, so no row houses get built on top of the yard.
*/

import * as THREE from "../vendor/three.module.js";
import { TOWN, WATER_LEVEL, heightAt, hash } from "./land.js";
import { part, BOX, buildPerson, buildTractor, swing, gableGeometry, ITEM_INFO } from "./shapes.js";
import { scene, clickables, addSolid, items, placeItem, trees, rocks, placeTree, placeRock, showWagonLogs } from "./world.js";
import { save, store, give, gainXp, WAGON_SLOTS } from "./state.js";
import { TREE_KINDS, ROCK_KINDS, ITEMS } from "./items.js";
import { spawnCreature } from "./creatures.js";
import { you } from "./you.js";
import { ui } from "./ui.js";

// The yard's footprint in the world: centre (x, z) and size (w across, d deep). It's 24 × 16, with
// its open side (the gate) on the south, towards the square.
export const YARD = { x: TOWN.x + 21, z: TOWN.z - 40, w: 24, d: 14 };

const yardPeople = [];   // people standing in the yard, who fidget a little (see updateOsos)
const trips = [];        // crews on the road: { req, tractor, worker, state, timer }

// A sign on a small canvas, the same way the shop signs are made in city.js.
function signTexture(text, bg) {
  const c = document.createElement("canvas");
  c.width = 640;
  c.height = 64;
  const g = c.getContext("2d");
  g.fillStyle = bg;
  g.fillRect(0, 0, 640, 64);
  g.fillStyle = "#f8f0dc";
  g.font = "bold 30px Overpass, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, 320, 34);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Make a thing in the yard clickable: it opens the dialog for `id`.
function clickable(group, id) {
  group.traverse(function (m) { m.userData.thing = { kind: "npc", id: id }; });
  clickables.add(group);
}

// A length of fence between two points, with a post every 3 units and two rails. Solid too.
function fence(group, cx, cz, x1, z1, x2, z2) {
  const len = Math.hypot(x2 - x1, z2 - z1);
  const n = Math.max(1, Math.round(len / 3));
  const angle = Math.atan2(x2 - x1, z2 - z1);
  for (let i = 0; i <= n; i++) {
    group.add(part(BOX(0.2, 1.4, 0.2), "#6a4a32", x1 + (x2 - x1) * i / n, 0.7, z1 + (z2 - z1) * i / n));
  }
  [0.5, 1.1].forEach(function (y) {
    const rail = part(BOX(0.1, 0.12, len), "#8a6a4a", (x1 + x2) / 2, y, (z1 + z2) / 2);
    rail.rotation.y = angle;
    group.add(rail);
  });
  addSolid(cx + (x1 + x2) / 2, cz + (z1 + z2) / 2, Math.abs(x2 - x1) + 0.3, Math.abs(z2 - z1) + 0.3, 0);
}

export function buildYard() {
  const y = heightAt(YARD.x, YARD.z);
  const g = new THREE.Group();
  const hw = YARD.w / 2, hd = YARD.d / 2;
  const gate = -9;   // the gate is 3 wide, centred 9 to the west of the yard's middle (between the shops)

  g.add(part(BOX(YARD.w, 0.12, YARD.d), "#9a8a6a", 0, 0.06, 0));                  // trodden gravel

  // Fence all round, with the gate in the south side (towards the square).
  fence(g, YARD.x, YARD.z, -hw, -hd, hw, -hd);
  fence(g, YARD.x, YARD.z, -hw, -hd, -hw, hd);
  fence(g, YARD.x, YARD.z, hw, -hd, hw, hd);
  fence(g, YARD.x, YARD.z, -hw, hd, gate - 1.5, hd);
  fence(g, YARD.x, YARD.z, gate + 1.5, hd, hw, hd);
  // A stone path from the shop's back door to the gate, so the shop and the yard are one place.
  const path = part(BOX(10, 0.06, 1.8), "#cbbda2", gate - 4.5, 0.03, hd + 0.9);
  g.add(path);

  [gate - 1.5, gate + 1.5].forEach(function (x) { g.add(part(BOX(0.35, 4, 0.35), "#3a2f5a", x, 2, hd)); });
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(5, 0.6), new THREE.MeshBasicMaterial({ map: signTexture("OSOS WORK YARD", "#5a3fa0") }));
  sign.position.set(gate, 3.7, hd + 0.2);
  g.add(sign);
  g.add(part(BOX(5, 0.6, 0.15), "#3a2f5a", gate, 3.7, hd));

  // The tool barn along the north fence: three walls and a roof, open to the south.
  const bx = -5, bz = -hd + 3.2, bw = 11, bd = 5;
  const barn = new THREE.Group();
  barn.add(part(BOX(bw, 3.6, 0.3), "#8a4a3a", 0, 1.8, -bd / 2));
  barn.add(part(BOX(0.3, 3.6, bd), "#8a4a3a", -bw / 2, 1.8, 0));
  barn.add(part(BOX(0.3, 3.6, bd), "#8a4a3a", bw / 2, 1.8, 0));
  barn.add(part(gableGeometry(bw + 0.6, bd + 0.6, 2), "#3a3440", 0, 3.6, 0));
  [-4, -2.6, -1.2, 0.2, 1.6, 3].forEach(function (x, i) {
    barn.add(part(BOX(0.1, 1.4, 0.1), "#8a6a4a", x, 2.0, -bd / 2 + 0.25));
    barn.add(part(BOX(0.4, 0.2, 0.06), i % 2 ? "#b8bcc8" : "#c8503a", x, 2.7, -bd / 2 + 0.25));
  });
  barn.add(part(BOX(5, 0.9, 1), "#7a5634", -1, 0.45, -bd / 2 + 1.2));
  barn.add(part(BOX(5.1, 0.1, 1.1), "#a8743a", -1, 0.95, -bd / 2 + 1.2));
  barn.position.set(bx, 0, bz);
  clickable(barn, "oso-yardtools");
  g.add(barn);
  addSolid(YARD.x + bx, YARD.z + bz - bd / 2, bw, 0.4, 0);
  addSolid(YARD.x + bx - bw / 2, YARD.z + bz, 0.4, bd, 0);
  addSolid(YARD.x + bx + bw / 2, YARD.z + bz, 0.4, bd, 0);
  addSolid(YARD.x + bx - 1, YARD.z + bz - bd / 2 + 1.2, 5, 1, 0);

  // The makerspace / junkyard: a shipping container workshop, tyres, pallets, scrap, a welding bench.
  const box = new THREE.Group();
  box.add(part(BOX(6, 2.6, 2.4), "#c8503a", 0, 1.3, 0));
  box.add(part(BOX(6.1, 0.12, 2.5), "#8a3a2a", 0, 2.64, 0));
  box.add(part(BOX(1.6, 1.6, 0.06), "#cfe6f2", -1.5, 1.5, 1.23));                  // a window cut into it
  box.add(part(BOX(1, 2.0, 0.06), "#3a2f5a", 1.6, 1.0, 1.23));                     // and a door
  const label = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 0.45), new THREE.MeshBasicMaterial({ map: signTexture("MAKERSPACE", "#3f3a6a") }));
  label.position.set(0, 2.2, 1.26);
  box.add(label);
  box.position.set(6.2, 0, -hd + 1.8);
  clickable(box, "oso-makerspace");
  g.add(box);
  addSolid(YARD.x + 6.2, YARD.z - hd + 1.8, 6, 2.4, 0);
  for (let i = 0; i < 4; i++) g.add(part(new THREE.CylinderGeometry(0.55, 0.55, 0.32, 10), "#2a2340", 2.5, 0.28 + i * 0.32, 5.2));   // tyre stack
  addSolid(YARD.x + 2.5, YARD.z + 5.2, 1.2, 1.2, 0);
  for (let i = 0; i < 3; i++) g.add(part(BOX(1.6, 0.14, 1.2), "#b08a5a", 6, 0.14 + i * 0.16, 5.4));                             // pallets
  addSolid(YARD.x + 6, YARD.z + 5.4, 1.7, 1.3, 0);
  const rust = ["#8a4a3a", "#7a7080", "#9a6a3a", "#5a5068", "#a8743a"];
  for (let i = 0; i < 14; i++) {   // a pile of scrap in the corner
    const sx = -9.8 + hash(i, 3) * 3, sz = hd - 1.5 - hash(i, 7) * 2.2;
    const piece = part(BOX(0.4 + hash(i, 11) * 0.9, 0.3 + hash(i, 13) * 0.5, 0.4 + hash(i, 17) * 0.9), rust[i % rust.length], sx, 0.3 + hash(i, 19) * 0.7, sz);
    piece.rotation.y = hash(i, 23) * 3;
    g.add(piece);
  }
  addSolid(YARD.x - 8.3, YARD.z + hd - 2.4, 3.4, 2.6, 0);
  const weld = new THREE.Group();   // a welding bench with a bright spot
  weld.add(part(BOX(2.2, 0.9, 0.9), "#5a5068", 0, 0.45, 0));
  weld.add(part(BOX(0.2, 0.2, 0.2), "#fff2a8", 0.4, 1.0, 0));
  weld.position.set(hw - 1.2, 0, 1);
  g.add(weld);
  addSolid(YARD.x + hw - 1.2, YARD.z + 1, 2.2, 0.9, 0);
  for (let i = -5; i <= 5; i++) g.add(part(BOX(0.2, 0.2, 0.2), i % 2 ? "#f5dd86" : "#ffb86a", i * 2, 3.3, -0.5));   // string lights across the yard

  // The foreman, in front of the barn.
  const foreman = buildPerson({ body: "#f5dd86", legs: "#3f3a6a", cap: "#5a3fa0", skin: "#a8724c" });
  foreman.group.position.set(-2.5, 0.12, 1.5);
  foreman.group.rotation.y = 0.4;
  clickable(foreman.group, "oso-yard");
  g.add(foreman.group);
  yardPeople.push(foreman);

  g.position.set(YARD.x, y, YARD.z);
  scene.add(g);

  // Two tractors: real, rideable ones (see creatures.js). You get the key after the crew's jobs.
  spawnCreature("tractor", YARD.x + 3.5, YARD.z + 0.5, scene, null, "#f5dd86").heading = 0.5;
  spawnCreature("tractor", YARD.x + 7.5, YARD.z + 3, scene, null, "#b893f3").heading = -0.4;

  // A crew that was on its way when the game was closed sets off again.
  save.requests.forEach(startTrip);
}


/* ===== Your OSOS shirt =====
   After the stone quest. buildPerson makes the body and arms with colours shared with other things,
   so each part gets its own material before it's recoloured. */
export function applyShirt() {
  if (!save.shirt) return;
  [you.person.body, you.person.armL, you.person.armR].forEach(function (p) {
    p.material = p.material.clone();
    p.material.color.set("#5a3fa0");
  });
}


/* ===== The tractor harvests what it drives over =====
   While you drive a tractor, any tree or rock within 2.4 of it is cut or mined for you. Logs go in
   the wagon you've hooked on (the trailer!) if there's room, else your backpack. */
let harvestTimer = 0;
function stash(thing) {
  if (thing === "log" && you.wagon && you.wagon.data.logs < WAGON_SLOTS) { you.wagon.data.logs++; showWagonLogs(you.wagon); return true; }
  return give(thing);
}
export function updateTractor(dt) {
  if (!you.mount || you.mount.kind !== "tractor") return;
  harvestTimer -= dt;
  if (harvestTimer > 0) return;
  harvestTimer = 0.15;
  trees.forEach(function (t) {
    if (save.cut.includes(t.id) || Math.hypot(t.x - you.x, t.z - you.z) > 2.4) return;
    const kind = TREE_KINDS[t.kind];
    if (!stash(kind.log)) { ui.toast("No room for the " + ITEMS[kind.log].name.toLowerCase() + ". Hook on a wagon."); return; }
    save.cut.push(t.id);
    placeTree(t);
    gainXp("woodcutting", Math.round(kind.xp / 2));
    ui.toast("The tractor cut a " + ITEMS[kind.log].name.toLowerCase() + ".");
  });
  rocks.forEach(function (r) {
    if (Date.now() < r.emptyUntil || Math.hypot(r.x - you.x, r.z - you.z) > 2.4) return;
    const k = ROCK_KINDS[r.kind];
    if (!give(k.ore)) { ui.toast("Your backpack is full."); return; }
    r.emptyUntil = Date.now() + 60000;
    placeRock(r);
    gainXp("mining", Math.round(k.xp / 2));
    ui.toast("The tractor picked up " + ITEMS[k.ore].name.toLowerCase() + ".");
  });
}


/* ===== Sending the crew ===== */

export function isRequested(id) { return save.requests.some(function (r) { return r.id === id; }); }

// A line for each worn thing you've put on your map: [{ id, name, requested }].
export function wornOnMap() {
  return save.mapped.filter(function (m) { return !save.fixed.includes(m.id); }).map(function (m) {
    return { id: m.id, name: ITEM_INFO[m.type] ? ITEM_INFO[m.type].name : m.type, requested: isRequested(m.id) };
  });
}

// Ask the crew to fix something on your map. A tractor sets off from the gate of the yard.
export function sendCrew(id) {
  const m = save.mapped.find(function (e) { return e.id === id; });
  if (!m || isRequested(id) || save.fixed.includes(id)) return false;
  const req = { id: id, x: m.x, z: m.z };
  save.requests.push(req);
  store();
  startTrip(req);
  return true;
}

function startTrip(req) {
  const tractor = buildTractor("#f5dd86");
  tractor.position.set(YARD.x, heightAt(YARD.x, YARD.z + YARD.d / 2) , YARD.z + YARD.d / 2 + 1.5);
  scene.add(tractor);
  const worker = buildPerson({ body: "#b893f3", legs: "#2b2440", cap: "#f5dd86" });
  worker.group.visible = false;
  scene.add(worker.group);
  trips.push({ req: req, tractor: tractor, worker: worker, state: "drive", timer: 0 });
}

// Every frame: the foreman fidgets, tractors drive, workers hammer. Returns a message when
// something gets fixed, else null.
export function updateOsos(dt, time) {
  yardPeople.forEach(function (p) { swing(p, time, 0); p.armR.rotation.x = Math.sin(time * 1.3) * 0.2; });
  let news = null;
  for (let i = trips.length - 1; i >= 0; i--) {
    const t = trips[i];
    const pos = t.tractor.position;
    if (t.state === "drive") {
      const dx = t.req.x - pos.x, dz = t.req.z - pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 3) {
        t.state = "work";
        t.timer = 4;
        t.worker.group.visible = true;
        t.worker.group.position.set(t.req.x - 1.2, Math.max(heightAt(t.req.x, t.req.z), WATER_LEVEL), t.req.z);
      } else {
        const speed = Math.max(8, dist / 20);   // far-off jobs get a quicker tractor, ~20 s at most
        const step = Math.min(dist, speed * dt);
        pos.x += dx / dist * step;
        pos.z += dz / dist * step;
        pos.y = Math.max(heightAt(pos.x, pos.z), WATER_LEVEL);
        t.tractor.rotation.y = Math.atan2(dx, dz);
      }
    } else {
      t.timer -= dt;
      swing(t.worker, time, 0.4, 8);
      t.worker.armR.rotation.x = -1 + Math.sin(time * 14) * 0.7;   // hammering
      if (t.timer <= 0) {
        if (!save.fixed.includes(t.req.id)) save.fixed.push(t.req.id);
        save.requests = save.requests.filter(function (r) { return r.id !== t.req.id; });
        store();
        const item = items.get(t.req.id);
        if (item) placeItem(item);   // if it's near enough to be on screen, show it fixed
        const m = save.mapped.find(function (e) { return e.id === t.req.id; });
        news = "Open Source Outside fixed the " + (m && ITEM_INFO[m.type] ? ITEM_INFO[m.type].name.toLowerCase() : "thing") + "!";
        scene.remove(t.tractor);
        scene.remove(t.worker.group);
        trips.splice(i, 1);
      }
    }
  }
  return news;
}
