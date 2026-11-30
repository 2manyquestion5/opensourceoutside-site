/*
  sky.js: the fun bits in the sky and on the ground. Nothing is saved: the places come from the
  map (the same cells always have the same things), and what's flying is worked out from the clock.

    Airstrips      some mountain cells (airportAt in land.js) get a small airstrip with two parked
                   planes, a windsock, and a plane that flies round and lands there.
    Balloons       some cells get a hot air balloon. Most are flown by a pilot: they take off, circle,
                   and land near you. Once one is on the ground, anyone can get in.
    Rings          eight gold rings in the air round town. Fly through one to turn it green.
    Riders         people on bikes and skateboards going round the town square (scenery only).
    Birds          a little flock circling high over town (scenery only).

  Flyers (balloons and planes) are riding things: F or click to get in. Space climbs, Shift comes
  down, Z does a barrel roll in a plane, and F in the air bails you out under a parachute. The riding
  itself is in you.js, and the numbers are in creatures.js (MOUNTS).

  Build order: buildSky() once at the start (rings, riders, birds), and growSky(x, z) whenever you
  move to a new chunk, which fills in the airstrips and balloons for the cells around you.
*/

import * as THREE from "../vendor/three.module.js";
import { WATER_LEVEL, TOWN, CELL, OX, OZ, airportAt, flatAreaNear, inCity, mountainMask, hash, heightAt, roadQuery, railQuery } from "./land.js";
import { part, BOX, buildBike, buildBoard, buildPerson, swing } from "./shapes.js";
import { scene, clickables } from "./world.js";

export const flyers = new Map();   // id → { id, kind ("balloon" or "plane"), x, z, heading, group, ridden, alt, ... }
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

function buildWindsock() {
  const g = new THREE.Group();
  g.add(part(BOX(0.15, 4, 0.15), "#8a8278", 0, 2, 0));                                          // pole
  g.add(part(new THREE.ConeGeometry(0.5, 2.2, 8).rotateZ(Math.PI / 2), "#e0503a", 1.1, 3.9, 0)); // sock
  g.scale.setScalar(0.6);
  spinners.push(function (t) { g.rotation.y = 0.8 + Math.sin(t * 0.7) * 0.8; });                  // swings with the wind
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
  const group = kind === "plane" ? buildPlane(colour) : buildBalloon(colour);
  group.position.set(x, heightAt(x, z), z);
  group.traverse(function (o) { o.userData.thing = { kind: kind, id: id }; });
  scene.add(group);
  clickables.add(group);
  const f = Object.assign({ id: id, kind: kind, x: x, z: z, heading: 0, group: group, ridden: false,
    alt: 0, npc: false, landed: true }, extra || {});
  flyers.set(id, f);
  return f;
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
  if (hash(i * 37 + 5, j * 41 + 13) > 0.22) return null;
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

// Fill in the airstrips and balloons for the cells around you (about 3 cells each way). Cells are
// only ever filled in once.
export function growSky(px, pz) {
  const ci = Math.floor((px - OX) / CELL), cj = Math.floor((pz - OZ) / CELL);
  for (let dj = -3; dj <= 3; dj++) {
    for (let di = -3; di <= 3; di++) {
      const i = ci + di, j = cj + dj, key = i + "," + j;
      if (grown.has(key)) continue;
      grown.add(key);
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
    }
  }
}

// Eight rings in a circle round town, in the air. Each one stands across the path of the circle.
function buildRings() {
  const n = 8, y = TOWN.height + 16;
  for (let k = 0; k < n; k++) {
    const a = k / n * Math.PI * 2;
    const x = TOWN.x + Math.cos(a) * 40, z = TOWN.z + Math.sin(a) * 40;
    const mesh = part(new THREE.TorusGeometry(3, 0.25, 8, 20), "#f5dd86", x, y, z);
    mesh.rotation.y = -a;
    scene.add(mesh);
    rings.push({ mesh: mesh, x: x, y: y, z: z, passed: false });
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
  if (f.kind === "plane") f.group.rotation.y = -a;   // nose along the circle
}

// Every frame. Returns a short message when something happens (a ring flown through), else null.
export function updateSky(time, dt, rider) {
  let news = null;
  spinners.forEach(function (fn) { fn(time); });
  scenery.forEach(function (fn) { fn(time); });

  const px = rider.person.group.position.x, pz = rider.person.group.position.z;
  flyers.forEach(function (f) {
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
