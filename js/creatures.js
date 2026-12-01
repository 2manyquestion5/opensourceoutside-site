/*
  creatures.js: people and animals out and about. All of them can be ridden (F), like a bike.

  Each creature wanders: it picks a spot near its home, walks there, waits a bit, picks another.
  It never walks into walls or water. While you ride it, it stops wandering and goes where you go.

  People live in the city (made once at the start). Animals live in the fields and are made
  with the chunks, like trees, so they come and go as you travel.

  MOUNTS (below) also holds the numbers for riding each kind, used by you.js.
*/

import * as THREE from "../vendor/three.module.js";
import { WATER_LEVEL, heightAt, standHeight, hash } from "./land.js";
import { buildTractor, part, BOX, buildPerson, swing } from "./shapes.js";
import { blocked, scene } from "./world.js";

// How each kind rides: top speed on smooth ground / on grass, push, friction, how high you sit,
// jump power, and the trick a jump does.
export const MOUNTS = {
  bike:   { name: "bike",   top: 11, grass: 6.5, push: 9, friction: 1.1, seat: 0.38, jump: 6,   trick: "tailwhip" },
  horse:  { name: "horse",  top: 13, grass: 12,  push: 7, friction: 2.5, seat: 1.15, jump: 7,   trick: "horse jump" },
  cow:    { name: "cow",    top: 5,  grass: 5,   push: 4, friction: 3,   seat: 1.05, jump: 3.5, trick: "cow hop" },
  sheep:  { name: "sheep",  top: 4.5,grass: 4.5, push: 5, friction: 4,   seat: 0.75, jump: 4,   trick: "sheep hop" },
  dog:    { name: "dog",    top: 7,  grass: 7,   push: 8, friction: 4,   seat: 0.55, jump: 5,   trick: "dog leap" },
  person: { name: "person", top: 4.8,grass: 4.5, push: 6, friction: 6,   seat: 1.0,  jump: 3,   trick: "piggyback hop" },
  // Flying things: no gravity, Space climbs, Shift comes down, and with no key they sink at `sink`
  // (see you.js flyAircraft). They land by themselves when they reach the ground.
  balloon: { name: "hot air balloon", top: 7, grass: 7, push: 3, friction: 0.5, seat: 0.9, jump: 0, trick: null, fly: true, climb: 3.5, sink: 0.8 },
  plane:   { name: "little plane", top: 12, grass: 12, push: 5, friction: 0.4, seat: 0.45, jump: 0, trick: null, fly: true, climb: 5, sink: 2.5 },
  // A blimp is slow and gentle: it steers like the plane but climbs and sinks like the balloon.
  blimp:   { name: "blimp", top: 6, grass: 6, push: 2.5, friction: 0.6, seat: 0.9, jump: 0, trick: null, fly: true, climb: 2.2, sink: 0.5 },
  // A tractor: slow but strong. It harvests the trees and rocks you drive over (see osos.js).
  tractor: { name: "tractor", top: 6.5, grass: 6.5, push: 4, friction: 2, seat: 1.15, jump: 0, trick: null },
  // A pigeon is quick to turn and speed up, climbs well, but isn't as fast as the plane.
  pigeon:  { name: "pigeon", top: 9, grass: 9, push: 7, friction: 0.8, seat: 0.52, jump: 0, trick: null, fly: true, climb: 4, sink: 1.5 },
};

export const creatures = new Set();

const LOOKS = [
  { body: "#c8503a", legs: "#2b2440", cap: "#3a3440" }, { body: "#e0c070", legs: "#3f3a6a", cap: "#c8503a" },
  { body: "#4a9a5a", legs: "#2b2440", cap: "#f0ece4", skin: "#a8724c" }, { body: "#8a6a8a", legs: "#5a4a50", cap: "#4a4a5a", skin: "#6a4a32" },
  { body: "#3f68b0", legs: "#c8b890", cap: "#e0c070" }, { body: "#f0ece4", legs: "#3a3440", cap: "#8a4030", skin: "#c89a74" },
];

// An animal: a box body, four legs that swing, a neck and head, a tail. Forward is +z.
function buildAnimal(kind) {
  const look = {
    horse: { body: "#8a5a3a", legs: "#5a3a2a", len: 1.6, wid: 0.6, high: 1.0, legH: 0.9, head: "#7a4a2a" },
    cow:   { body: "#f0ece4", legs: "#f0ece4", len: 1.6, wid: 0.8, high: 0.9, legH: 0.6, head: "#3a3440", spots: "#3a3440" },
    sheep: { body: "#f4f0e8", legs: "#3a3440", len: 1.0, wid: 0.7, high: 0.7, legH: 0.4, head: "#3a3440" },
    dog:   { body: "#c8904a", legs: "#a8743a", len: 0.8, wid: 0.35, high: 0.4, legH: 0.35, head: "#a8743a" },
  }[kind];
  const g = new THREE.Group();
  const bodyY = look.legH + look.high / 2;
  g.add(part(BOX(look.wid, look.high, look.len), look.body, 0, bodyY, 0));
  if (look.spots) {
    g.add(part(BOX(look.wid + 0.02, 0.4, 0.5), look.spots, 0, bodyY + 0.1, 0.2));
    g.add(part(BOX(look.wid + 0.02, 0.3, 0.3), look.spots, 0, bodyY, -0.5));
  }
  const legs = [];
  [[-1, 1], [1, 1], [-1, -1], [1, -1]].forEach(function (c) {
    const leg = part(BOX(0.16, look.legH, 0.16), look.legs, 0, 0, 0);
    leg.geometry = leg.geometry.clone().translate(0, -look.legH / 2, 0);   // swing from the hip
    leg.position.set(c[0] * (look.wid / 2 - 0.1), look.legH, c[1] * (look.len / 2 - 0.15));
    g.add(leg);
    legs.push(leg);
  });
  const headSize = kind === "dog" ? 0.3 : 0.4;
  const neckUp = kind === "horse" ? 0.6 : 0.2;
  g.add(part(BOX(headSize, headSize, headSize * 1.4), look.head, 0, bodyY + neckUp, look.len / 2 + headSize * 0.4));
  if (kind === "horse") g.add(part(BOX(0.25, 0.7, 0.3), look.body, 0, bodyY + 0.35, look.len / 2 - 0.05).rotateX(0.5));
  g.add(part(BOX(0.08, 0.08, 0.5), look.legs, 0, bodyY + 0.2, -look.len / 2 - 0.2).rotateX(-0.6));   // tail
  return { group: g, legs: legs };
}

// Make one creature and put it in the world. `parent` is the chunk's group for animals.
export function spawnCreature(kind, x, z, parent, chunkKey, colour) {
  const c = { kind: kind, x: x, z: z, home: { x: x, z: z }, heading: hash(Math.floor(x), Math.floor(z)) * 6.28,
    target: null, wait: hash(Math.floor(z), Math.floor(x)) * 4, ridden: false, chunkKey: chunkKey || null };
  if (kind === "tractor") {
    c.body = { group: buildTractor(colour || "#f5dd86"), legs: [] };
    c.group = c.body.group;
    c.still = true;   // tractors stay where you leave them
  } else if (kind === "person") {
    c.body = buildPerson(LOOKS[Math.floor(hash(Math.floor(x * 3), Math.floor(z * 3)) * LOOKS.length)]);
    c.group = c.body.group;
  } else {
    c.body = buildAnimal(kind);
    c.group = c.body.group;
  }
  c.group.traverse(function (m) { m.userData.thing = { kind: "creature" }; m.userData.creature = c; });
  c.parent = parent || scene;
  c.parent.add(c.group);
  creatures.add(c);
  return c;
}

export function removeChunkCreatures(key) {
  creatures.forEach(function (c) {
    if (c.chunkKey === key && !c.ridden) { c.parent.remove(c.group); creatures.delete(c); }
  });
}

// Move legs (animals) or legs and arms (people). amount 0 = standing, 1 = full stride.
export function animateCreature(c, time, amount, pace) {
  if (c.kind === "person") swing(c.body, time, amount, pace);
  else c.body.legs.forEach(function (leg, i) { leg.rotation.x = Math.sin(time * (pace || 8) + (i % 3 ? Math.PI : 0)) * 0.6 * amount; });
}

// Every frame: everyone not being ridden wanders around their home.
export function updateCreatures(dt, time) {
  creatures.forEach(function (c) {
    if (c.ridden) return;
    if (c.still) {
      c.group.position.set(c.x, standHeight(c.x, c.z), c.z);
      c.group.rotation.y = c.heading;
      return;
    }
    if (c.wait > 0) {
      c.wait -= dt;
      animateCreature(c, time, 0);
      if (c.wait <= 0) {
        // Pick a new spot within 8 of home.
        const a = Math.random() * 6.28, r = 2 + Math.random() * 6;
        c.target = { x: c.home.x + Math.cos(a) * r, z: c.home.z + Math.sin(a) * r };
      }
    } else if (c.target) {
      const dx = c.target.x - c.x, dz = c.target.z - c.z;
      const d = Math.hypot(dx, dz);
      const speed = c.kind === "person" ? 1.6 : c.kind === "dog" ? 2.5 : 1.2;
      const nx = c.x + dx / d * speed * dt, nz = c.z + dz / d * speed * dt;
      if (d < 0.3 || blocked(nx, nz, 0.4) || heightAt(nx, nz) < WATER_LEVEL + 0.2) {
        c.target = null;
        c.wait = 1 + Math.random() * 4;
      } else {
        c.x = nx;
        c.z = nz;
        c.heading = Math.atan2(dx, dz);
        animateCreature(c, time, 1, c.kind === "person" ? 8 : 6);
      }
    } else {
      c.wait = 1;
    }
    c.group.position.set(c.x, standHeight(c.x, c.z), c.z);
    c.group.rotation.y = c.heading;
  });
}
