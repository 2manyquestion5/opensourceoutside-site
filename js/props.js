/*
  props.js: the things that make the city feel lived in, and the city skate park.

    Street furniture   lamp posts, bins, planters and benches round the market square, and lamps and
                       bins along every street. The posts, bins and planters are ONE merged mesh. The
                       benches are real skate ledges, so you can grind them on a board or a bike.
    Litter             cans and paper on the square. Click a piece to pick it up: the first quest of
                       the Open Source Outside crew (quests.js counts them in save.litter).
    More people        extra walkers on the square and the streets.
    The skate park     a big concrete park east of the square: quarter pipes, fun boxes, rails, a
                       row of ledges, a fountain you can grind round, and benches. All of it is made
                       with the same obstacles as everything else (obstacles.js).

  Everything is placed from fixed numbers and `hash`, so the city looks the same every visit.
  SKATEPARK is also read by city.js, so no row houses get built on the park.
*/

import * as THREE from "../vendor/three.module.js";
import { TOWN, SQUARE_HALF, CITY_RADIUS, ROAD_HALF_WIDTH, hash, roadCell, onRoad, heightAt } from "./land.js";
import { part, BOX, Batch } from "./shapes.js";
import { scene, clickables, addSolid, blocked } from "./world.js";
import { makeObstacle, addObstacle, obstaclesNear } from "./obstacles.js";
import { spawnCreature } from "./creatures.js";
import { save, store } from "./state.js";
import { YARD } from "./osos.js";

const H = TOWN.height;

// The skate park's footprint: centre and size, read by city.js too.
export const SKATEPARK = { x: TOWN.x + 52, z: TOWN.z + 17, w: 28, d: 24 };

const litterById = new Map();   // id → group, for the pieces still lying around

// Is this a free spot for a prop? Not in a wall, on a road, by the fountain, the yard or the park.
function free(x, z, r) {
  if (blocked(x, z, r)) return false;
  if (onRoad(x, z)) return false;
  if (Math.hypot(x - (TOWN.x - 11), z - (TOWN.z - 11)) < 7) return false;                 // the fountain
  if (Math.abs(x - YARD.x) < YARD.w / 2 + 2 && Math.abs(z - YARD.z) < YARD.d / 2 + 2) return false;
  if (Math.abs(x - SKATEPARK.x) < SKATEPARK.w / 2 + 2 && Math.abs(z - SKATEPARK.z) < SKATEPARK.d / 2 + 2) return false;
  if (obstaclesNear(x, z).some(function (o) { return Math.hypot(o.x - x, o.z - z) < 4; })) return false;
  return true;
}


/* ===== Street furniture ===== */
function buildFurniture() {
  const batch = new Batch();
  const m = new THREE.Matrix4();
  function put(geometry, colour, x, y, z) { batch.add(geometry, colour, m.makeTranslation(x, y, z)); }

  function lamp(x, z) {
    const y = onSquare(x, z) ? H + 0.05 : heightAt(x, z);
    put(BOX(0.16, 4.2, 0.16), "#3a3440", x, y + 2.1, z);
    put(BOX(0.6, 0.2, 0.6), "#3a3440", x, y + 4.3, z);
    put(BOX(0.46, 0.3, 0.46), "#f5dd86", x, y + 4.1, z);
    addSolid(x, z, 0.5, 0.5, 0);
  }
  function bin(x, z) {
    const y = onSquare(x, z) ? H + 0.05 : heightAt(x, z);
    put(new THREE.CylinderGeometry(0.34, 0.28, 0.9, 8), "#4a6a5a", x, y + 0.45, z);
    put(new THREE.CylinderGeometry(0.38, 0.38, 0.1, 8), "#2a2a3a", x, y + 0.95, z);
    addSolid(x, z, 0.8, 0.8, 0);
  }
  function planter(x, z) {
    const y = onSquare(x, z) ? H + 0.05 : heightAt(x, z);
    put(BOX(1.4, 0.55, 1.4), "#8a6a4a", x, y + 0.27, z);
    put(BOX(1.15, 0.4, 1.15), "#4a9a5a", x, y + 0.7, z);
    put(BOX(0.4, 0.35, 0.4), "#e0503a", x + 0.2, y + 1.0, z - 0.1);
    addSolid(x, z, 1.5, 1.5, 0);
  }
  function bench(x, z, angle) {
    const y = onSquare(x, z) ? H + 0.05 : heightAt(x, z);
    addObstacle(makeObstacle("ledge", x, z, angle, y, { l: 2.4, owner: "city", built: true }), scene);   // a wooden ledge you can grind
  }
  function onSquare(x, z) { return Math.abs(x - TOWN.x) < SQUARE_HALF && Math.abs(z - TOWN.z) < SQUARE_HALF; }

  // On the square: a loose grid of spots, about a third of them used.
  for (let gx = -30; gx <= 30; gx += 5.5) {
    for (let gz = -30; gz <= 30; gz += 5.5) {
      const h = hash(Math.round(gx * 3) + 7, Math.round(gz * 3) + 11);
      if (h > 0.36) continue;
      const x = TOWN.x + gx + (hash(Math.round(gx), Math.round(gz)) - 0.5) * 2;
      const z = TOWN.z + gz + (hash(Math.round(gz), Math.round(gx) + 5) - 0.5) * 2;
      if (!free(x, z, 1.2)) continue;
      const t = h / 0.36;
      if (t < 0.4) lamp(x, z);
      else if (t < 0.65) bin(x, z);
      else if (t < 0.82) planter(x, z);
      else bench(x, z, Math.floor(hash(Math.round(x), Math.round(z)) * 4) * Math.PI / 2);
    }
  }

  // Along the streets: a lamp every ~16 units on alternating sides, and a bin by every other one.
  for (let j = -3; j <= 3; j++) {
    for (let i = -3; i <= 3; i++) {
      roadCell(i, j).pieces.forEach(function (piece, pi) {
        const p = piece.points;
        let along = 0, next = 6, n = 0;
        for (let k = 1; k < p.length; k++) {
          along += Math.hypot(p[k].x - p[k - 1].x, p[k].z - p[k - 1].z);
          if (along < next) continue;
          next = along + 16;
          const a = p[k - 1], b = p[k];
          const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
          const side = n++ % 2 ? 1 : -1;
          const off = ROAD_HALF_WIDTH + 1.0;
          const x = b.x - (b.z - a.z) / len * side * off, z = b.z + (b.x - a.x) / len * side * off;
          if (Math.hypot(x - TOWN.x, z - TOWN.z) > CITY_RADIUS) continue;
          if (Math.abs(x - TOWN.x) < SQUARE_HALF + 1 && Math.abs(z - TOWN.z) < SQUARE_HALF + 1) continue;   // the square has its own
          if (!free(x, z, 0.7)) continue;
          lamp(x, z);
          if (n % 2 === 0 && free(x + (b.x - a.x) / len * 1.8, z + (b.z - a.z) / len * 1.8, 0.7)) bin(x + (b.x - a.x) / len * 1.8, z + (b.z - a.z) / len * 1.8);
        }
      });
    }
  }
  scene.add(batch.mesh());
}


/* ===== Litter ===== */
function buildLitter() {
  let made = 0;
  for (let k = 0; k < 40 && made < 14; k++) {
    const x = TOWN.x + (hash(k * 7 + 1, 91) - 0.5) * 58;
    const z = TOWN.z + (hash(k * 11 + 3, 57) - 0.5) * 58;
    if (!free(x, z, 0.6)) continue;
    const id = "litter:" + made++;
    if (save.litter.includes(id)) continue;   // you picked this one up already
    const g = new THREE.Group();
    const can = hash(k, 5) < 0.5;
    if (can) g.add(part(new THREE.CylinderGeometry(0.1, 0.1, 0.26, 8).rotateZ(Math.PI / 2), hash(k, 9) < 0.5 ? "#c8503a" : "#3f68b0", 0, 0.1, 0));
    else g.add(part(BOX(0.34, 0.03, 0.26), "#f0ece4", 0, 0.04, 0));
    g.add(part(BOX(0.12, 0.03, 0.12), "#e0903a", 0.25, 0.03, 0.1));
    // A big invisible box, so the little thing is easy to click.
    const hit = new THREE.Mesh(BOX(1.3, 1, 1.3), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
    hit.position.y = 0.4;
    g.add(hit);
    g.rotation.y = hash(k, 13) * 6.28;
    g.position.set(x, H + 0.06, z);
    g.traverse(function (o) { o.userData.thing = { kind: "litter", id: id }; });
    scene.add(g);
    clickables.add(g);
    litterById.set(id, g);
  }
}

// Pick a piece up. Returns false if it's already gone.
export function pickLitter(id) {
  const g = litterById.get(id);
  if (!g) return false;
  scene.remove(g);
  clickables.delete(g);
  litterById.delete(id);
  save.litter.push(id);
  store();
  return true;
}


/* ===== The city skate park ===== */
function buildSkatepark() {
  const c = SKATEPARK;
  const y = H + 0.05;
  const slab = part(BOX(c.w, 0.06, c.d), "#b9b5c4", c.x, H + 0.02, c.z);   // the concrete, level with the square's paving
  slab.receiveShadow = true;
  scene.add(slab);

  function ob(type, lx, lz, angle, opts) {
    addObstacle(makeObstacle(type, c.x + lx, c.z + lz, angle, y, Object.assign({ owner: "city" }, opts || {})), scene);
  }
  const E = Math.PI / 2;   // a ramp that rises towards +x (east)

  // North edge: three quarter pipes rising towards the north (angle π).
  [-9, 0, 9].forEach(function (x) { ob("quarter", x, -10.6, Math.PI, { w: 6 }); });
  // East edge: two more, rising east.
  [-4, 4].forEach(function (z) { ob("quarter", 12.6, z, E, { w: 5 }); });
  // Two fun boxes with a long rail between them.
  ob("funbox", -8, -4.5, E, { l: 7 });
  ob("funbox", 8, -4.5, -E, { l: 7 });
  ob("rail", 0, -4.5, E, { l: 8 });
  // A row of ledges.
  [-10, -5, 0, 5, 10].forEach(function (x, i) { ob("ledge", x, 1, E, { l: 3.5 + (i % 2) }); });
  // Two kicker-and-rail lines.
  ob("kicker", -11.5, 5.5, E);
  ob("rail", -5.5, 5.5, E, { l: 7 });
  ob("kicker", 11.5, 5.5, -E);
  ob("rail", 5.5, 5.5, -E, { l: 7 });
  // The fountain you can grind round: eight ledges in a ring, with water in the middle.
  const fx = c.x, fz = c.z + 6.5;
  for (let k = 0; k < 8; k++) {
    const a = k * Math.PI / 4;
    addObstacle(makeObstacle("ledge", fx + Math.cos(a) * 2.8, fz + Math.sin(a) * 2.8, -a, y, { l: 2.4, owner: "city" }), scene);
  }
  scene.add(part(new THREE.CylinderGeometry(2.3, 2.3, 0.3, 14), "#5a9ac8", fx, y + 0.18, fz));
  scene.add(part(new THREE.CylinderGeometry(0.25, 0.35, 1.6, 8), "#a89c86", fx, y + 0.9, fz));
  // Wooden benches along the south edge, and a long fun box to manual along.
  [-9, -3, 3, 9].forEach(function (x) { ob("ledge", x, 10.4, E, { l: 2.6, built: true }); });
  ob("funbox", 0, 8.8, E, { l: 9, w: 1.6 });

  // A sign and lamps at the corners.
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(6, 0.7), new THREE.MeshBasicMaterial({ map: signTexture("CITY SKATEPARK") }));
  sign.position.set(c.x, 3.2, c.z - c.d / 2 - 0.2);
  scene.add(sign);
  [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (s) {
    const x = c.x + s[0] * (c.w / 2 + 0.6), z = c.z + s[1] * (c.d / 2 + 0.6);
    scene.add(part(BOX(0.16, 4.2, 0.16), "#3a3440", x, y + 2.1, z));
    scene.add(part(BOX(0.46, 0.3, 0.46), "#f5dd86", x, y + 4.1, z));
  });
  [-1, 1].forEach(function (s) { scene.add(part(BOX(0.3, 3.5, 0.3), "#3a3440", c.x + s * 3, 1.75 + H, c.z - c.d / 2 - 0.2)); });   // the sign's posts
}

function signTexture(text) {
  const cv = document.createElement("canvas");
  cv.width = 640;
  cv.height = 80;
  const g = cv.getContext("2d");
  g.fillStyle = "#3f68b0";
  g.fillRect(0, 0, 640, 80);
  g.fillStyle = "#f8f0dc";
  g.font = "bold 40px Overpass, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, 320, 42);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}


/* ===== Build it all ===== */
export function buildProps() {
  buildFurniture();
  buildLitter();
  buildSkatepark();
  // More people, so the square isn't empty: a ring of walkers and some out on the streets.
  for (let k = 0; k < 16; k++) {
    const a = k / 16 * Math.PI * 2 + 0.3, r = 12 + hash(k, 3) * 40;
    const x = TOWN.x + Math.cos(a) * r, z = TOWN.z + Math.sin(a) * r;
    if (free(x, z, 0.8)) spawnCreature("person", x, z, scene);
  }
}
