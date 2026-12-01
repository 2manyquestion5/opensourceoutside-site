/*
  osos.js: the Open Source Outside work yard, and the crew that drives out from it.

    The yard      a fenced yard just north-east of the OSOS shop, open to the square: a barn full of
                  tools, two tractors, crates and barrels, and a foreman. Click things to talk
                  (what they say is in actions.js, under "oso-yard", "oso-tractor", "oso-yardtools").

    The crew      you put a worn thing on your map (Map it), open the map (M) and press "Send crew".
                  A tractor drives out of the yard to it, a worker gets out and fixes it, and the
                  tractor goes home. The requests are kept in save.requests, so a crew that was on
                  the way when you closed the game sets off again next time.

  YARD is also read by city.js, so no row houses get built on top of the yard.
*/

import * as THREE from "../vendor/three.module.js";
import { TOWN, WATER_LEVEL, heightAt } from "./land.js";
import { part, BOX, buildPerson, swing, gableGeometry, ITEM_INFO } from "./shapes.js";
import { scene, clickables, addSolid, items, placeItem } from "./world.js";
import { save, store } from "./state.js";

// The yard's footprint in the world: centre (x, z) and size (w across, d deep). It's 24 × 16, with
// its open side (the gate) on the south, towards the square.
export const YARD = { x: TOWN.x + 22, z: TOWN.z - 44, w: 24, d: 16 };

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

// A tractor, nose towards +z: a body, a cab with a roof, a big back wheel on each side, small front
// wheels and an exhaust pipe. The origin is on the ground in the middle.
function buildTractor(colour) {
  const g = new THREE.Group();
  g.add(part(BOX(1.3, 0.9, 2.2), colour, 0, 1.0, 0.5));                         // body and engine
  g.add(part(BOX(1.2, 0.7, 0.9), "#3a3440", 0, 1.1, 1.5));                       // grille
  g.add(part(BOX(1.2, 1.3, 1.1), "#cfe6f2", 0, 2.0, -0.4));                      // glass cab
  g.add(part(BOX(1.4, 0.12, 1.3), colour, 0, 2.7, -0.4));                        // cab roof
  g.add(part(BOX(0.1, 0.9, 0.1), "#2a2340", 0.45, 3.2, 1.4));                    // exhaust
  [-1, 1].forEach(function (s) {
    const back = part(new THREE.CylinderGeometry(0.85, 0.85, 0.45, 12).rotateZ(Math.PI / 2), "#2a2340", s * 0.95, 0.85, -0.4);
    const front = part(new THREE.CylinderGeometry(0.45, 0.45, 0.3, 10).rotateZ(Math.PI / 2), "#2a2340", s * 0.8, 0.45, 1.5);
    g.add(back, front);
  });
  return g;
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

  g.add(part(BOX(YARD.w, 0.12, YARD.d), "#9a8a6a", 0, 0.06, 0));                  // trodden gravel

  // Fence all round, with a 4-wide gate gap in the middle of the south side.
  fence(g, YARD.x, YARD.z, -hw, -hd, hw, -hd);
  fence(g, YARD.x, YARD.z, -hw, -hd, -hw, hd);
  fence(g, YARD.x, YARD.z, hw, -hd, hw, hd);
  fence(g, YARD.x, YARD.z, -hw, hd, -2, hd);
  fence(g, YARD.x, YARD.z, 2, hd, hw, hd);

  // The gate: two tall posts and a sign across the top.
  [-2.2, 2.2].forEach(function (x) { g.add(part(BOX(0.35, 4, 0.35), "#3a2f5a", x, 2, hd)); });
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(5, 0.6), new THREE.MeshBasicMaterial({ map: signTexture("OSOS WORK YARD", "#5a3fa0") }));
  sign.position.set(0, 3.7, hd + 0.2);
  g.add(sign);
  g.add(part(BOX(5, 0.6, 0.15), "#3a2f5a", 0, 3.7, hd));

  // The barn along the north fence: three walls and a roof, open to the south so you see the tools.
  const bx = -5, bz = -hd + 3.2, bw = 11, bd = 5;
  const barn = new THREE.Group();
  barn.add(part(BOX(bw, 3.6, 0.3), "#8a4a3a", 0, 1.8, -bd / 2));
  barn.add(part(BOX(0.3, 3.6, bd), "#8a4a3a", -bw / 2, 1.8, 0));
  barn.add(part(BOX(0.3, 3.6, bd), "#8a4a3a", bw / 2, 1.8, 0));
  barn.add(part(gableGeometry(bw + 0.6, bd + 0.6, 2), "#3a3440", 0, 3.6, 0));
  // Tools on the back wall and a bench in front of them.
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
  addSolid(YARD.x + bx - 1, YARD.z + bz - bd / 2 + 1.2, 5, 1, 0);   // the bench inside

  // Two tractors parked at an angle, yellow and purple like the rest of Open Source Outside.
  [[4.5, 0.5, 0.5, "#f5dd86"], [8.5, 3.5, -0.4, "#b893f3"]].forEach(function (t) {
    const tractor = buildTractor(t[3]);
    tractor.position.set(t[0], 0.12, t[1]);
    tractor.rotation.y = t[2];
    clickable(tractor, "oso-tractor");
    g.add(tractor);
    addSolid(YARD.x + t[0], YARD.z + t[1], 2.6, 3.2, t[2]);
  });

  // Crates, barrels and a stack of fence posts, for a working feel.
  [[-10, 3, "#a8743a"], [-9.2, 3.1, "#8a6a4a"], [-10, 4.3, "#8a6a4a"], [10.5, -4, "#a8743a"], [10.5, -2.8, "#a8743a"]].forEach(function (c) {
    g.add(part(BOX(1, 0.9, 1), c[2], c[0], 0.57, c[1]));
    addSolid(YARD.x + c[0], YARD.z + c[1], 1, 1, 0);
  });
  [[-7, 5.5], [-6, 5.8]].forEach(function (b) {
    g.add(part(new THREE.CylinderGeometry(0.45, 0.45, 1, 10), "#3f68b0", b[0], 0.62, b[1]));
    addSolid(YARD.x + b[0], YARD.z + b[1], 0.9, 0.9, 0);
  });

  // The foreman, between the barn and the tractors.
  const foreman = buildPerson({ body: "#f5dd86", legs: "#3f3a6a", cap: "#5a3fa0", skin: "#a8724c" });
  foreman.group.position.set(0.5, 0.12, 1.5);
  foreman.group.rotation.y = 0.4;
  clickable(foreman.group, "oso-yard");
  g.add(foreman.group);
  yardPeople.push(foreman);

  g.position.set(YARD.x, y, YARD.z);
  scene.add(g);

  // A crew that was on its way when the game was closed sets off again.
  save.requests.forEach(startTrip);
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
