/*
  sky.js: the fun bits in the sky and on the ground. Nothing is saved: the places come from the
  map (the same cells always have the same things), and what's flying is worked out from the clock.

    Airstrips      small airports (airportAt in land.js) on meadows and mountain tops: two parked
                   planes, a windsock, and a plane that a pilot flies round and lands there.
    Balloons       some cells get a hot air balloon. Most are flown by a pilot: they take off, circle,
                   and land near you. Once one is on the ground, anyone can get in.
    Rings          eight gold rings in the air round town. Fly through one to turn it green.
    Riders         people on bikes and skateboards going round the town square (scenery only).
    Birds          a little flock circling high over town (scenery only).
    Pigeons        big friendly pigeons, in flocks of two or three: on the town square and in lots of
                   cells. They're flyers too: get on, flap up with Space, glide down with Shift.
    Blimps         big slow airships, like balloons but they steer. Some are flown by a pilot.
    Pilots         planes, balloons and blimps that are flying have a person at the controls. They
                   take off, circle, land, and then climb out so anyone can get in.

  Flyers (balloons, planes, blimps and pigeons) are riding things: F or click to get in. Space climbs, Shift comes
  down, Z does a barrel roll in a plane, and F in the air bails you out under a parachute. The riding
  itself is in you.js, and the numbers are in creatures.js (MOUNTS).

  Build order: buildSky() once at the start (rings, riders, birds), and growSky(x, z) whenever you
  move to a new chunk, which fills in the airstrips and balloons for the cells around you.
*/

import * as THREE from "../vendor/three.module.js";
import { WATER_LEVEL, TOWN, CELL, OX, OZ, airportAt, flatAreaNear, inCity, mountainMask, hash, heightAt, roadQuery, railQuery } from "./land.js";
import { part, BOX, buildBike, buildBoard, buildPerson, swing } from "./shapes.js";
import { MOUNTS } from "./creatures.js";
import { scene, clickables, blocked } from "./world.js";
import { gainXp } from "./state.js";

export const flyers = new Map();   // id → { id, kind ("balloon", "plane", "blimp" or "pigeon"), x, z, heading, group, ridden, alt, ... }
const birds = [];                   // { group, left, right }
const spinners = [];                // functions that take the time and turn a propeller or windsock
const rings = [];                   // { mesh, x, y, z, passed }
const scenery = [];                 // functions (time) → void, for the riders on the square
const grown = new Set();            // the cells that have already had their airstrips and balloons added
const COLOURS = ["#e0503a", "#f5dd86", "#3f68b0", "#c8503a", "#8a6a8a", "#4a9a5a"];
let ringsPassed = 0;

// A balloon, with its origin on the ground. The basket's floor is at 0, so `seat` in creatures.js
// (0.9) puts the rider's feet on top of the basket.
function buildBalloon(colour) {
  const g = new THREE.Group();
  g.add(part(BOX(1.1, 0.8, 1.1), "#8a6a4a", 0, 0.5, 0));                                        // basket
  [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]].forEach(function (c) {
    g.add(part(BOX(0.05, 0.9, 0.05), "#3a2a20", c[0], 1.35, c[1]));                             // ropes
  });
  const bag = part(new THREE.SphereGeometry(2.2, 14, 10), colour, 0, 4.6, 0);                    // the envelope
  bag.scale.y = 1.3;   // a bit taller than it is wide
  g.add(bag);
  return g;
}

// A little plane with a googly face, a spinning propeller and two landing legs. Nose is +z.
// It's built at full size and then shrunk to about the size of a sheep.
function buildPlane(colour) {
  const g = new THREE.Group();
  g.add(part(BOX(1.2, 1.2, 4), colour, 0, 1.1, 0));                                            // fuselage
  g.add(part(BOX(5, 0.12, 1.1), "#f0ece4", 0, 1.2, 0.2));                                       // wings
  g.add(part(BOX(0.1, 1, 0.9), colour, 0, 1.9, -1.8));                                          // tail fin
  [-0.3, 0.3].forEach(function (x) {                                                            // googly eyes
    g.add(part(BOX(0.35, 0.35, 0.1), "#ffffff", x, 1.6, 2.02));
    g.add(part(BOX(0.15, 0.15, 0.1), "#1a1426", x, 1.6, 2.09));
  });
  [-0.5, 0.5].forEach(function (x) { g.add(part(BOX(0.12, 0.6, 0.12), "#3a3440", x, 0.3, 0.6)); });   // legs
  const prop = part(BOX(0.2, 1.8, 0.1), "#3a3440", 0, 1.1, 2.1);
  g.add(prop);
  spinners.push(function (t) { prop.rotation.z = t * 25; });
  g.scale.setScalar(0.45);
  return g;
}

// A blimp: a long see-through-free envelope with tail fins, a gondola underneath and a propeller at
// the back. Nose is +z. Like the balloon, its origin is on the ground and the gondola floor is at 0,
// so `seat` in creatures.js (0.9) puts the rider's feet on top of the gondola.
function buildBlimp(colour) {
  const g = new THREE.Group();
  g.add(part(BOX(1.3, 0.8, 2.6), "#8a6a4a", 0, 0.5, 0));                                        // gondola
  g.add(part(BOX(1.0, 0.3, 0.1), "#cfe6f2", 0, 0.65, 1.31));                                    // its windscreen
  [[-0.5, 0.9], [0.5, 0.9], [-0.5, -0.9], [0.5, -0.9]].forEach(function (c) {
    g.add(part(BOX(0.05, 1.5, 0.05), "#3a2a20", c[0], 1.55, c[1]));                             // ropes up to the envelope
  });
  const bag = part(new THREE.SphereGeometry(1, 16, 10), colour, 0, 3.6, 0);                     // the envelope, stretched long
  bag.scale.set(1.9, 1.9, 5);
  g.add(bag);
  g.add(part(BOX(0.12, 2.6, 1.6), "#f0ece4", 0, 3.6, -4.2));                                    // tail fins: up, down, left, right
  g.add(part(BOX(2.6, 0.12, 1.6), "#f0ece4", 0, 3.6, -4.2));
  const prop = part(BOX(0.12, 1.2, 0.08), "#3a3440", 0, 0.5, -1.4);                             // propeller
  g.add(prop);
  spinners.push(function (t) { prop.rotation.z = t * 18; });
  return g;
}

function buildWindsock() {
  const g = new THREE.Group();
  g.add(part(BOX(0.15, 4, 0.15), "#8a8278", 0, 2, 0));                                          // pole
  g.add(part(new THREE.ConeGeometry(0.5, 2.2, 8).rotateZ(Math.PI / 2), "#e0503a", 1.1, 3.9, 0)); // sock
  g.scale.setScalar(0.6);
  spinners.push(function (t) { g.rotation.y = 0.8 + Math.sin(t * 0.7) * 0.8; });                  // swings with the wind
  return g;
}

// A pigeon, built big enough to ride (about the size of a pony). Nose is +z. The wings, head and
// beak are kept in userData so the flapping and pecking in addFlyer can move them.
function buildPigeon() {
  const g = new THREE.Group();
  g.add(part(BOX(0.5, 0.45, 0.85), "#8f97aa", 0, 0.62, 0));                                     // body
  g.add(part(BOX(0.42, 0.3, 0.3), "#4f9c8e", 0, 0.82, 0.42));                                   // shiny green-purple neck
  g.add(part(BOX(0.3, 0.14, 0.4), "#6a7288", 0, 0.82, -0.05));                                  // darker back band
  g.add(part(BOX(0.3, 0.06, 0.5), "#5a6070", 0, 0.66, -0.62));                                  // tail
  const head = new THREE.Group();                                                               // head + beak + eyes move together
  head.position.set(0, 1.0, 0.62);
  head.add(part(BOX(0.3, 0.3, 0.32), "#8f97aa", 0, 0, 0));
  head.add(part(BOX(0.1, 0.07, 0.2), "#e0903a", 0, -0.03, 0.24));                               // beak
  [-0.1, 0.1].forEach(function (x) {                                                            // googly eyes, like the plane
    head.add(part(BOX(0.11, 0.11, 0.04), "#ffffff", x, 0.06, 0.15));
    head.add(part(BOX(0.05, 0.05, 0.04), "#1a1426", x, 0.06, 0.17));
  });
  g.add(head);
  [-0.1, 0.1].forEach(function (x) {                                                            // red feet
    g.add(part(BOX(0.05, 0.3, 0.05), "#c8503a", x, 0.15, 0.05));
    g.add(part(BOX(0.12, 0.03, 0.18), "#c8503a", x, 0.015, 0.1));
  });
  // Wings swing from the shoulder, so the box is shifted sideways to put its inner edge at the pivot.
  function wing(side) {
    const w = part(BOX(0.75, 0.05, 0.55), "#7d869c", 0, 0, 0);
    w.geometry.translate(side * 0.375, 0, 0);
    w.position.set(side * 0.25, 0.8, -0.05);
    g.add(w);
    return w;
  }
  g.userData.parts = { left: wing(-1), right: wing(1), head: head };
  g.scale.setScalar(1.1);   // was 1.8: smaller, about the size of a big dog
  return g;
}

function buildBird() {
  const g = new THREE.Group();
  g.add(part(BOX(0.25, 0.15, 0.6), "#3a3440", 0, 0, 0));                                        // body
  const left = part(BOX(0.9, 0.04, 0.25), "#5a4a50", -0.5, 0, 0);
  const right = part(BOX(0.9, 0.04, 0.25), "#5a4a50", 0.5, 0, 0);
  g.add(left, right);
  return { group: g, left: left, right: right };
}

// A bike or skateboard with a person on it, for the square. Origin on the ground.
function buildRider(kind) {
  const g = new THREE.Group();
  const bike = kind === "bike";
  g.add(bike ? buildBike("#3f68b0") : buildBoard());
  const person = buildPerson({ body: bike ? "#c8503a" : "#4a9a5a", legs: "#2b2440", cap: "#3a3440" });
  person.group.position.y = bike ? 0.4 : 0.2;
  g.add(person.group);
  return { group: g, person: person };
}

// Put a flyer in the world. It's in the scene (not a chunk), so it stays put once made.
// `extra` adds the pilot details for flying NPCs (see updatePilot).
function addFlyer(kind, id, x, z, colour, extra) {
  const group = kind === "plane" ? buildPlane(colour) : kind === "pigeon" ? buildPigeon() :
    kind === "blimp" ? buildBlimp(colour) : buildBalloon(colour);
  group.position.set(x, heightAt(x, z), z);
  group.traverse(function (o) { o.userData.thing = { kind: kind, id: id }; });
  scene.add(group);
  clickables.add(group);
  const f = Object.assign({ id: id, kind: kind, x: x, z: z, heading: 0, group: group, ridden: false,
    alt: 0, npc: false, landed: true }, extra || {});
  flyers.set(id, f);
  if (kind === "pigeon") animatePigeon(f);
  if (f.npc) addPilot(f);
  return f;
}

// A person at the controls of a flyer that's flown by a pilot. The flyer's group is shrunk for
// planes (see buildPlane), so the pilot is scaled back up by the same amount. The pilot is shown
// while the flyer is being flown and hops out (is hidden) once someone else takes it over.
const PILOT_LOOKS = [
  { body: "#c8503a", legs: "#2b2440", cap: "#3a3440" }, { body: "#3f68b0", legs: "#c8b890", cap: "#e0c070" },
  { body: "#4a9a5a", legs: "#2b2440", cap: "#f0ece4", skin: "#a8724c" }, { body: "#8a6a8a", legs: "#5a4a50", cap: "#4a4a5a", skin: "#6a4a32" },
];
function addPilot(f) {
  const look = PILOT_LOOKS[Math.floor(hash(Math.floor(f.x), Math.floor(f.z)) * PILOT_LOOKS.length)];
  const pilot = buildPerson(look);
  const k = 1 / f.group.scale.x;                     // 1 normally, bigger for the shrunk plane
  pilot.group.scale.setScalar(k);
  pilot.group.position.y = MOUNTS[f.kind].seat * k;  // feet at the same height the player's would be
  pilot.armL.rotation.x = -0.9;
  pilot.armR.rotation.x = -0.9;
  f.group.add(pilot.group);
  f.pilot = pilot.group;
}

// A pigeon flaps while someone's riding it (or it's falling after a bail-out), and the rest of the
// time folds its wings and pecks at the ground now and then.
function animatePigeon(f) {
  const p = f.group.userData.parts;
  const phase = f.x * 0.37 + f.z * 0.11;   // so the pigeons in a flock don't all peck together
  spinners.push(function (t) {
    if (f.ridden || (f.alt || 0) > 0.6) {
      const flap = Math.sin(t * 14 + phase) * 0.8;
      p.left.rotation.z = flap;
      p.right.rotation.z = -flap;
      p.head.position.y = 1.0;
    } else {
      p.left.rotation.z = 1.2;      // wings folded down the sides
      p.right.rotation.z = -1.2;
      const peck = Math.max(0, Math.sin(t * 2.5 + phase));
      p.head.position.y = 1.0 - peck * 0.25;
    }
  });
}

// Can you get in this flyer right now? Not if someone's in it, if a pilot is still flying it,
// or if it's still falling after someone bailed out.
export function canRide(f) {
  return !f.ridden && f.landed !== false && (f.alt || 0) < 0.6;
}

// A spot is OK for a balloon: dry, a fair height, off roads, railways, airstrips and parks.
function okSpot(x, z) {
  return !inCity(x, z) && mountainMask(x, z) < 0.2 && heightAt(x, z) > WATER_LEVEL + 1.5 &&
    roadQuery(x, z).dist > 8 && railQuery(x, z).dist > 10 && !flatAreaNear(x, z);
}

// A balloon spot in a cell, or null. Only some cells get one (like the skate parks).
function balloonSpot(i, j) {
  if (hash(i * 37 + 5, j * 41 + 13) > 0.4) return null;   // 4 cells in 10 (was about 2 in 10)
  const x = OX + (i + 0.5) * CELL + (hash(i * 17 + 3, j * 19) - 0.5) * 20;
  const z = OZ + (j + 0.5) * CELL + (hash(i * 23, j * 29 + 1) - 0.5) * 20;
  return okSpot(x, z) ? { x: x, z: z } : null;
}

// The airstrip in a cell: two parked planes, a windsock, and a pilot plane that flies round it.
function buildAirport(site, key) {
  const y = site.h;
  scene.add(part(BOX(16, 0.1, 16), "#6a6a70", site.x, y + 0.05, site.z));                       // apron
  scene.add(part(BOX(2, 0.12, 14), "#34343c", site.x, y + 0.11, site.z));                       // runway
  [-5, 0, 5].forEach(function (k) {
    scene.add(part(BOX(0.2, 0.14, 1.2), "#f5f0e0", site.x, y + 0.13, site.z + k));              // dashes
  });
  [[-3, -3, "#e0503a", 0.3], [3, 3, "#3f68b0", -0.6]].forEach(function (p, n) {
    const f = addFlyer("plane", "p:" + key + ":" + n, site.x + p[0], site.z + p[1], p[2]);
    f.group.rotation.y = p[3];
    f.heading = p[3];
  });
  const sock = buildWindsock();
  sock.position.set(site.x + 6, y, site.z + 6);
  scene.add(sock);
  addFlyer("plane", "n:" + key, site.x, site.z, "#f5dd86", {
    npc: true, landed: false, hx: site.x, hz: site.z, cruise: 30, orbit: 40,
    period: 150, speed: 0.12, offset: hash(key.length * 11, 7) * 100,
  });
}

// A flock of two or three pigeons round a point. Skips spots in the water or inside solid things.
function addFlock(key, cx, cz, n) {
  for (let k = 0; k < n; k++) {
    const x = cx + (hash(k * 7 + 1, Math.floor(cx)) - 0.5) * 5;
    const z = cz + (hash(k * 11 + 2, Math.floor(cz)) - 0.5) * 5;
    if (heightAt(x, z) < WATER_LEVEL + 0.5 || blocked(x, z, 0.8)) continue;
    const f = addFlyer("pigeon", "g:" + key + ":" + k, x, z, "#8f97aa");
    f.heading = hash(k * 13, Math.floor(x)) * Math.PI * 2;
    f.group.rotation.y = f.heading;
  }
}

// A blimp spot in a cell, or null. Rarer than balloons (about one cell in eight), and needs room.
function blimpSpot(i, j) {
  if (hash(i * 61 + 2, j * 67 + 5) > 0.12) return null;
  const x = OX + (i + 0.5) * CELL + (hash(i * 71 + 1, j * 73) - 0.5) * 16;
  const z = OZ + (j + 0.5) * CELL + (hash(i * 79, j * 83 + 2) - 0.5) * 16;
  return okSpot(x, z) ? { x: x, z: z } : null;
}

// A flock's spot in a cell, or null. Roughly one cell in three has one.
function flockSpot(i, j) {
  if (hash(i * 53 + 7, j * 59 + 11) > 0.33) return null;
  const x = OX + (i + 0.5) * CELL + (hash(i * 31 + 9, j * 37) - 0.5) * 18;
  const z = OZ + (j + 0.5) * CELL + (hash(i * 41, j * 43 + 5) - 0.5) * 18;
  return okSpot(x, z) ? { x: x, z: z } : null;
}

// Fill in the airstrips, balloons and pigeons for the cells around you (about 3 cells each way). Cells are
// only ever filled in once.
export function growSky(px, pz) {
  const ci = Math.floor((px - OX) / CELL), cj = Math.floor((pz - OZ) / CELL);
  for (let dj = -3; dj <= 3; dj++) {
    for (let di = -3; di <= 3; di++) {
      const i = ci + di, j = cj + dj, key = i + "," + j;
      if (grown.has(key)) continue;
      grown.add(key);
      growRings(i, j);
      const site = airportAt(i, j);
      if (site) buildAirport(site, key);
      const spot = balloonSpot(i, j);
      if (spot) {
        const colour = COLOURS[Math.floor(hash(i * 5 + 1, j * 7 + 3) * COLOURS.length)];
        if (hash(i * 29 + 3, j * 31 + 7) < 0.7) {
          // Most balloons are flown by a pilot, who lands it near you once it's down.
          addFlyer("balloon", "b:" + key, spot.x, spot.z, colour, {
            npc: true, landed: false, hx: spot.x, hz: spot.z, cruise: 26, orbit: 22,
            period: 110, speed: 0.06, offset: hash(i * 11, j * 13) * 110,
          });
        } else {
          addFlyer("balloon", "b:" + key, spot.x, spot.z, colour);   // tied down, anyone can get in
        }
      }
      const blimp = blimpSpot(i, j);
      if (blimp) {
        const colour = COLOURS[Math.floor(hash(i * 9 + 4, j * 3 + 8) * COLOURS.length)];
        if (hash(i * 13 + 7, j * 17 + 3) < 0.8) {
          // Most blimps have a pilot: big slow circles, then down to the ground for a while.
          addFlyer("blimp", "m:" + key, blimp.x, blimp.z, colour, {
            npc: true, landed: false, hx: blimp.x, hz: blimp.z, cruise: 34, orbit: 45,
            period: 170, speed: 0.04, offset: hash(i * 19, j * 23) * 170,
          });
        } else {
          addFlyer("blimp", "m:" + key, blimp.x, blimp.z, colour);   // moored: anyone can get in
        }
      }
      const flock = flockSpot(i, j);
      if (flock) addFlock(key, flock.x, flock.z, 2 + Math.floor(hash(i * 3 + 1, j * 5 + 2) * 2));
    }
  }
}

// One gold ring in the air, standing across the direction `a`.
function addRing(x, y, z, a) {
  const mesh = part(new THREE.TorusGeometry(3, 0.25, 8, 20), "#f5dd86", x, y, z);
  mesh.rotation.y = -a;
  scene.add(mesh);
  rings.push({ mesh: mesh, x: x, y: y, z: z, passed: false });
}

// Eight rings in a circle round town, in the air. Each one stands across the path of the circle.
function buildRings() {
  const n = 8, y = TOWN.height + 16;
  for (let k = 0; k < n; k++) {
    const a = k / n * Math.PI * 2;
    addRing(TOWN.x + Math.cos(a) * 40, y, TOWN.z + Math.sin(a) * 40, a);
  }
}

// Rings scattered over the map: about half the cells get one or two, at a random spot, height and
// turn (the same every time, because it all comes from hash). Never over the town (it has its own).
function growRings(i, j) {
  const count = hash(i * 97 + 3, j * 89 + 5) < 0.5 ? 0 : (hash(i * 83 + 1, j * 79 + 9) < 0.5 ? 1 : 2);
  for (let k = 0; k < count; k++) {
    const x = OX + (i + hash(i * 101 + k, j * 103 + 7)) * CELL;
    const z = OZ + (j + hash(i * 107 + 5, j * 109 + k)) * CELL;
    if (Math.hypot(x - TOWN.x, z - TOWN.z) < 60) continue;
    const y = Math.max(heightAt(x, z), WATER_LEVEL) + 8 + hash(i * 113 + k, j * 127 + 1) * 14;
    addRing(x, y, z, hash(i * 131 + k, j * 137 + 3) * Math.PI * 2);
  }
}

// People riding bikes and skateboards round the square.
function buildScenicRiders() {
  [["bike", 9], ["bike", 13], ["board", 6], ["board", 11]].forEach(function (r, k) {
    const rider = buildRider(r[0]);
    scene.add(rider.group);
    scenery.push(function (time) {
      const a = time * (r[0] === "bike" ? 0.35 : 0.5) + k * 1.6;
      rider.group.position.set(TOWN.x + Math.cos(a) * r[1], TOWN.height, TOWN.z + Math.sin(a) * r[1]);
      rider.group.rotation.y = -a;
      swing(rider.person, time, r[0] === "bike" ? 0.7 : 0.6, r[0] === "bike" ? 8 : 6);
    });
  });
}

// Build the things that are always in the same place round town. Called once from game.js.
export function buildSky() {
  buildRings();
  buildScenicRiders();
  // Two pairs of pigeons on the square (opposite corners), so there's always one to try near the start.
  [[22, 21], [23.5, 20], [-22, -21], [-21, -22.5]].forEach(function (p, n) {
    const x = TOWN.x + p[0], z = TOWN.z + p[1];
    if (blocked(x, z, 0.8)) return;
    const f = addFlyer("pigeon", "t:" + n, x, z, "#8f97aa");
    f.heading = n * 1.9;
    f.group.rotation.y = f.heading;
  });
  for (let k = 0; k < 6; k++) {
    const bird = buildBird();
    scene.add(bird.group);
    birds.push(bird);
  }
}

// A pilot's flight. Its cycle (`period` seconds) is: take off and circle (the circle grows and it
// climbs), fly round, come in to land (the circle shrinks as it comes down), then sit on the
// ground. `s` is how far out it is: 0 on the ground, 1 flying round.
function updatePilot(f, time) {
  const phase = ((time + f.offset) / f.period) % 1;
  let s;
  if (phase < 0.1) s = phase / 0.1;
  else if (phase < 0.6) s = 1;
  else if (phase < 0.75) s = 1 - (phase - 0.6) / 0.15;
  else s = 0;
  const alt = f.cruise * s;
  const a = time * f.speed + f.offset;
  f.x = f.hx + Math.cos(a) * f.orbit * s;
  f.z = f.hz + Math.sin(a) * f.orbit * s;
  f.alt = alt;
  f.landed = alt < 0.6;
  f.group.position.set(f.x, heightAt(f.x, f.z) + alt, f.z);
  if (f.kind === "plane") {
    // Nose along the circle when it's out flying, but lined up with the runway (north–south, so
    // yaw 0) near the ground: `turn` goes from 0 (runway) to 1 (circle) as it climbs away.
    const turn = Math.min(1, Math.max(0, (s - 0.1) / 0.4));
    let d = -a - 0;                                   // how far the circle's heading is from the runway's
    d = Math.atan2(Math.sin(d), Math.cos(d));         // the short way round
    f.group.rotation.y = d * turn;
    f.heading = f.group.rotation.y;
  } else if (f.kind === "blimp") {
    f.group.rotation.y = -a;                          // nose along the circle
    f.heading = -a;
  }
}

// Every frame. Returns a short message when something happens (a ring flown through), else null.
export function updateSky(time, dt, rider) {
  let news = null;
  spinners.forEach(function (fn) { fn(time); });
  scenery.forEach(function (fn) { fn(time); });

  const px = rider.person.group.position.x, pz = rider.person.group.position.z;
  flyers.forEach(function (f) {
    if (f.pilot) f.pilot.visible = f.npc && !f.ridden;   // the pilot climbs out when you take over
    if (f.ridden) return;
    if (f.npc) {
      // Pilots are only worked out when they're near enough to see.
      if (Math.hypot(f.hx - px, f.hz - pz) < 220) updatePilot(f, time);
      return;
    }
    if (f.alt > 0) {
      // A flyer someone bailed out of comes down by itself.
      f.alt = Math.max(0, f.alt - 3 * dt);
      f.group.position.set(f.x, heightAt(f.x, f.z) + f.alt, f.z);
    }
  });

  // Flying through a ring: close enough to the middle, and at about the right height.
  if (rider.mount && rider.mount.stats.fly) {
    const p = rider.person.group.position;
    rings.forEach(function (r) {
      if (!r.passed && Math.hypot(p.x - r.x, p.z - r.z) < 3 && Math.abs(p.y - r.y) < 3.2) {
        r.passed = true;
        r.mesh.material.color.set("#58d68d");
        ringsPassed++;
        news = "Through the ring! " + ringsPassed + " of " + rings.length;
        gainXp("flying", 25);
      }
    });
  }

  birds.forEach(function (b, k) {
    const a = time * 0.2 + k * 1.05;   // where it is round the circle
    const r = 60 + k * 3;
    b.group.position.set(TOWN.x + Math.cos(a) * r, 30 + Math.sin(time + k) * 1.5, TOWN.z + Math.sin(a) * r);
    b.group.rotation.y = -a;           // facing the way it's going round the circle
    const flap = Math.sin(time * 12 + k) * 0.6;
    b.left.rotation.z = flap;
    b.right.rotation.z = -flap;
  });

  return news;
}
