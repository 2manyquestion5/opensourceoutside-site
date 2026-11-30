/*
  sky.js: the fun bits in the sky and on the airstrip. Quick and simple, and nothing is saved:
  everything is either in a fixed place (found the same way every time) or worked out from the clock.

    Airstrip     a small, level patch on a mountain (airportSite in land.js): a short runway, two
                 tiny planes, and a windsock that turns with the wind.
    Balloons     six hot air balloons tied down in fields you can ride.
    Planes       the two little planes at the airstrip, which you can fly.
    Rings        eight gold rings in the air round town. Fly through one to turn it green.
    Scenery      people flying balloons and planes, and riding bikes and skateboards round the square.
                 They're just for looking at: you can't ride them.
    Birds        a little flock circling high over town.

  Balloons and planes are "flyers": F (or click one) to get in. Space climbs, Shift comes down,
  Z does a barrel roll in a plane, and F in the air bails you out under a parachute. Flyers you
  bail out of come down by themselves. The riding itself is in you.js and the numbers are in
  creatures.js (MOUNTS).
*/

import * as THREE from "../vendor/three.module.js";
import { WATER_LEVEL, TOWN, airportSite, flatAreaNear, inCity, mountainMask, heightAt, roadQuery, railQuery } from "./land.js";
import { part, BOX, buildBike, buildBoard, buildPerson, swing } from "./shapes.js";
import { scene, clickables } from "./world.js";

export const flyers = new Map();   // id → { id, kind ("balloon" or "plane"), x, z, heading, group, ridden, alt }
const birds = [];                   // { group, left, right }
const spinners = [];                // functions that take the time and turn a propeller or windsock
const rings = [];                   // { mesh, x, y, z, passed }
const scenery = [];                 // functions (time) → void, for the people flying and riding
let port = null;                    // the airstrip, if one was found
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

// The airstrip on its mountain: a small apron, a short runway, and two little planes.
function buildAirport(site) {
  const y = site.h;
  scene.add(part(BOX(16, 0.1, 16), "#6a6a70", site.x, y + 0.05, site.z));                       // apron
  scene.add(part(BOX(2, 0.12, 14), "#34343c", site.x, y + 0.11, site.z));                       // runway
  [-5, 0, 5].forEach(function (k) {
    scene.add(part(BOX(0.2, 0.14, 1.2), "#f5f0e0", site.x, y + 0.13, site.z + k));              // dashes
  });
  [[-3, -3, "#e0503a"], [3, 3, "#3f68b0"]].forEach(function (p, n) {
    const plane = buildPlane(p[2]);
    plane.position.set(site.x + p[0], y, site.z + p[1]);
    plane.rotation.y = n === 0 ? 0.3 : -0.6;
    plane.traverse(function (o) { o.userData.thing = { kind: "plane", id: "plane:" + n }; });
    scene.add(plane);
    clickables.add(plane);
    flyers.set("plane:" + n, { id: "plane:" + n, kind: "plane", x: site.x + p[0], z: site.z + p[1], heading: plane.rotation.y, group: plane, ridden: false, alt: 0 });
  });
  const sock = buildWindsock();
  sock.position.set(site.x + 6, y, site.z + 6);
  scene.add(sock);
}

// A spot is OK for a balloon: dry, a fair height, off roads, railways, the airstrip and parks.
function okSpot(x, z) {
  return !inCity(x, z) && mountainMask(x, z) < 0.2 && heightAt(x, z) > WATER_LEVEL + 1.5 &&
    roadQuery(x, z).dist > 8 && railQuery(x, z).dist > 10 && !flatAreaNear(x, z);
}

// Up to `count` OK spots, walking outwards from town, each at least 30 from the others.
function pickSpots(count, from, to) {
  const picked = [];
  for (let r = from; r <= to && picked.length < count; r += 7) {
    for (let a = 0; a < 6.28 && picked.length < count; a += 0.6) {
      const x = TOWN.x + Math.cos(a) * r, z = TOWN.z + Math.sin(a) * r;
      const clear = picked.every(function (p) { return Math.hypot(p.x - x, p.z - z) >= 30; });
      if (clear && okSpot(x, z)) picked.push({ x: x, z: z });
    }
  }
  return picked;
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

// People flying balloons and planes for scenery.
function buildScenicFlyers() {
  const colours = ["#c8503a", "#8a6a8a"];
  colours.forEach(function (colour, k) {
    const group = buildBalloon(colour);
    scene.add(group);
    scenery.push(function (time) {
      // Each balloon circles round town, rising to fly, then coming down to land, over and over.
      const a = time * 0.05 + k * 2.5, r = 60 + k * 18;
      const x = TOWN.x + Math.cos(a) * r, z = TOWN.z + Math.sin(a) * r;
      const cycle = (time / 60 + k * 0.5) % 1;
      const lift = Math.max(0, Math.sin(cycle * Math.PI * 2)) * 25;
      group.position.set(x, heightAt(x, z) + lift, z);
    });
  });
  if (port) {
    ["#3f68b0", "#f5dd86"].forEach(function (colour, k) {
      const plane = buildPlane(colour);
      scene.add(plane);
      scenery.push(function (time) {
        // Each plane circles above the airstrip, high up.
        const a = time * 0.25 + k * Math.PI, r = 45;
        plane.position.set(port.x + Math.cos(a) * r, port.h + 30 + Math.sin(time + k) * 2, port.z + Math.sin(a) * r);
        plane.rotation.y = -a;
      });
    });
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

// Build everything. Called once from game.js, after the world is set up.
export function buildSky() {
  port = airportSite();
  if (port) buildAirport(port);

  const colours = ["#e0503a", "#f5dd86", "#3f68b0", "#c8503a", "#8a6a8a", "#4a9a5a"];
  pickSpots(colours.length, 50, 140).forEach(function (s, n) {
    const id = "balloon:" + n;
    const group = buildBalloon(colours[n]);
    group.position.set(s.x, heightAt(s.x, s.z), s.z);
    group.traverse(function (o) { o.userData.thing = { kind: "balloon", id: id }; });
    scene.add(group);
    clickables.add(group);
    flyers.set(id, { id: id, kind: "balloon", x: s.x, z: s.z, heading: 0, group: group, ridden: false, alt: 0 });
  });

  buildRings();
  buildScenicFlyers();
  buildScenicRiders();

  for (let k = 0; k < 6; k++) {
    const bird = buildBird();
    scene.add(bird.group);
    birds.push(bird);
  }
}

// Every frame. Returns a short message when something happens (a ring flown through), else null.
export function updateSky(time, dt, rider) {
  let news = null;
  spinners.forEach(function (fn) { fn(time); });
  scenery.forEach(function (fn) { fn(time); });

  // Flyers nobody is in: a flyer someone bailed out of comes down, the rest sit where they are.
  flyers.forEach(function (f) {
    if (f.ridden) return;
    f.alt = Math.max(0, (f.alt || 0) - 3 * dt);
    f.group.position.set(f.x, heightAt(f.x, f.z) + f.alt, f.z);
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
