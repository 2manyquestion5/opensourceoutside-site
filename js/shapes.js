/*
  shapes.js: every 3D thing, built from simple shapes (boxes, cylinders, cones).

  Flat colours and "flat shading" (each face one shade) give the low-poly look of old 3D games.
  Nothing here knows where things go in the world: these functions only build shapes, and the
  other files place them.

  THREE.something is the three.js library. Everything else is ours.
*/

import * as THREE from "../vendor/three.module.js";

// One material per colour, made the first time a colour is used, then shared.
const materials = new Map();
export function paint(colour) {
  if (!materials.has(colour)) {
    materials.set(colour, new THREE.MeshLambertMaterial({ color: colour, flatShading: true }));
  }
  return materials.get(colour);
}

// One mesh from a shape, a colour and a position. It casts and receives shadows.
export function part(geometry, colour, x, y, z) {
  const mesh = new THREE.Mesh(geometry, paint(colour));
  mesh.position.set(x || 0, y || 0, z || 0);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export const BOX = function (w, h, d) { return new THREE.BoxGeometry(w, h, d); };

// Windows glow at night. game.js turns this material's glow up and down with the time of day.
export const windowGlass = new THREE.MeshLambertMaterial({ color: "#2a2340", emissive: "#ffd27a", emissiveIntensity: 0 });


/* --- People --- Returns the group plus the parts that move, so walking can swing them. */
export function buildPerson(look) {
  const person = new THREE.Group();
  const legL = part(BOX(0.22, 0.7, 0.24), look.legs, -0.14, 0.35, 0);
  const legR = part(BOX(0.22, 0.7, 0.24), look.legs, 0.14, 0.35, 0);
  const body = part(BOX(0.62, 0.72, 0.36), look.body, 0, 1.06, 0);
  const armL = part(BOX(0.16, 0.62, 0.18), look.body, -0.41, 1.08, 0);
  const armR = part(BOX(0.16, 0.62, 0.18), look.body, 0.41, 1.08, 0);
  const head = part(BOX(0.42, 0.42, 0.42), look.skin || "#e0b48c", 0, 1.64, 0);
  const cap = part(BOX(0.46, 0.14, 0.46), look.cap, 0, 1.9, 0);
  const brim = part(BOX(0.46, 0.05, 0.22), look.cap, 0, 1.85, 0.3);
  // Arms and legs swing from the top, not their middle: move each one's pivot up.
  [legL, legR, armL, armR].forEach(function (limb) {
    limb.geometry.translate(0, -limb.geometry.parameters.height / 2, 0);
    limb.position.y += limb.geometry.parameters.height / 2;
  });
  person.add(legL, legR, body, armL, armR, head, cap, brim);
  return { group: person, legL: legL, legR: legR, armL: armL, armR: armR, body: body };
}

// A tractor, nose towards +z: a body, a glass cab with a roof, big back wheels, small front wheels
// and an exhaust. The origin is on the ground in the middle. (Used by the OSOS yard and creatures.)
export function buildTractor(colour) {
  const g = new THREE.Group();
  g.add(part(BOX(1.3, 0.9, 2.2), colour, 0, 1.0, 0.5));
  g.add(part(BOX(1.2, 0.7, 0.9), "#3a3440", 0, 1.1, 1.5));
  g.add(part(BOX(1.2, 1.3, 1.1), "#cfe6f2", 0, 2.0, -0.4));
  g.add(part(BOX(1.4, 0.12, 1.3), colour, 0, 2.7, -0.4));
  g.add(part(BOX(0.1, 0.9, 0.1), "#2a2340", 0.45, 3.2, 1.4));
  [-1, 1].forEach(function (s) {
    g.add(part(new THREE.CylinderGeometry(0.85, 0.85, 0.45, 12).rotateZ(Math.PI / 2), "#2a2340", s * 0.95, 0.85, -0.4));
    g.add(part(new THREE.CylinderGeometry(0.45, 0.45, 0.3, 10).rotateZ(Math.PI / 2), "#2a2340", s * 0.8, 0.45, 1.5));
  });
  return g;
}

// Swing legs and arms while walking. amount 0 = still, 1 = full stride. speed = steps per second-ish.
export function swing(p, time, amount, speed) {
  const s = Math.sin(time * (speed || 9)) * 0.6 * amount;
  p.legL.rotation.x = s;
  p.legR.rotation.x = -s;
  p.armL.rotation.x = -s * 0.8;
  p.armR.rotation.x = s * 0.8;
}


/* --- Things to ride --- */

// The skateboard: a deck and four wheels. Its long side runs along z (forward).
export function buildBoard() {
  const board = new THREE.Group();
  board.add(part(BOX(0.5, 0.06, 1.3), "#b893f3", 0, 0.14, 0));
  [[-0.18, 0.45], [0.18, 0.45], [-0.18, -0.45], [0.18, -0.45]].forEach(function (w) {
    board.add(part(new THREE.CylinderGeometry(0.07, 0.07, 0.08, 6), "#f5dd86", w[0], 0.07, w[1]).rotateZ(Math.PI / 2));
  });
  return board;
}

// The bike: two wheels, a frame, a seat and handlebars. Forward is +z.
// The frame part is its own group ("frame") so a tailwhip can spin it around the handlebars.
export function buildBike(colour) {
  const bike = new THREE.Group();
  const wheel = new THREE.TorusGeometry(0.42, 0.06, 5, 10).rotateY(Math.PI / 2);
  bike.add(part(wheel, "#2b2440", 0, 0.42, 0.62));         // front wheel
  const frame = new THREE.Group();
  frame.add(part(wheel, "#2b2440", 0, 0.42, -0.62));        // back wheel
  frame.add(part(BOX(0.08, 0.08, 1.1), colour, 0, 0.75, 0));        // top tube
  frame.add(part(BOX(0.08, 0.5, 0.08), colour, 0, 0.6, -0.25));     // seat tube
  frame.add(part(BOX(0.22, 0.06, 0.34), "#2b2440", 0, 0.88, -0.28)); // seat
  // The frame pivots around the handlebars (z = 0.55), so put its origin there.
  frame.children.forEach(function (c) { c.position.z -= 0.55; });
  frame.position.z = 0.55;
  bike.add(frame);
  bike.add(part(BOX(0.08, 0.5, 0.08), colour, 0, 0.75, 0.55));     // fork
  bike.add(part(BOX(0.6, 0.06, 0.06), "#2b2440", 0, 1.02, 0.5));   // handlebars
  bike.userData.frame = frame;
  return bike;
}

// The bike wagon: a small open box on two wheels with a handle that hooks onto the bike.
export function buildWagon() {
  const wagon = new THREE.Group();
  wagon.add(part(BOX(0.9, 0.08, 1.2), "#8a6a4a", 0, 0.45, 0));
  wagon.add(part(BOX(0.9, 0.35, 0.06), "#8a6a4a", 0, 0.65, 0.6));
  wagon.add(part(BOX(0.9, 0.35, 0.06), "#8a6a4a", 0, 0.65, -0.6));
  wagon.add(part(BOX(0.06, 0.35, 1.2), "#8a6a4a", 0.45, 0.65, 0));
  wagon.add(part(BOX(0.06, 0.35, 1.2), "#8a6a4a", -0.45, 0.65, 0));
  wagon.add(part(BOX(0.05, 0.05, 1.2), "#2b2440", 0, 0.5, 1.2));  // handle to the bike
  const wheel = new THREE.TorusGeometry(0.28, 0.05, 5, 8).rotateY(Math.PI / 2);
  wagon.add(part(wheel, "#2b2440", 0.52, 0.28, 0), part(wheel, "#2b2440", -0.52, 0.28, 0));
  // Logs inside: shown when there are logs in the wagon (up to 6 visible).
  const logs = new THREE.Group();
  for (let i = 0; i < 6; i++) {
    const log = part(new THREE.CylinderGeometry(0.12, 0.12, 0.8, 6).rotateZ(Math.PI / 2), "#7a5230",
      (i % 3 - 1) * 0.26, 0.62 + Math.floor(i / 3) * 0.22, 0);
    log.visible = false;
    logs.add(log);
  }
  wagon.add(logs);
  wagon.userData.logs = logs;
  return wagon;
}


/* --- Worn things you can fix. Each builder makes the worn version or the fixed version. --- */
export const ITEM_INFO = {
  pothole: { name: "Pothole", worn: "A pothole in the road. Bikes and boards hate these.", fixed: "Patched. Smooth again." },
  bench: { name: "Bench", worn: "A bench with a broken leg. Nobody's sat here in a while.", fixed: "Fixed. Somewhere to sit and look at the view." },
  post: { name: "Trail post", worn: "A trail post, leaning over. Hard to tell which way the path goes.", fixed: "Upright again. The path is easy to follow." },
};

export function buildItem(type, worn) {
  const g = new THREE.Group();
  if (type === "pothole") {
    if (worn) {
      g.add(part(new THREE.CylinderGeometry(0.9, 0.8, 0.06, 7), "#140f1e", 0, 0.03, 0));
      g.add(part(BOX(1.4, 0.03, 0.06), "#140f1e", 0.6, 0.02, 0.4).rotateY(0.6));
    } else {
      g.add(part(BOX(2.2, 0.04, 2.0), "#5a4f70", 0, 0.02, 0));
    }
  } else if (type === "bench") {
    const wood = worn ? "#7c6f66" : "#b07a4a";
    g.add(part(BOX(1.6, 0.12, 0.5), wood, 0, 0.48, 0));
    g.add(part(BOX(1.6, 0.42, 0.08), wood, 0, 0.78, -0.22));
    const legs = worn ? [[-0.68, 0.18], [0.68, 0.18], [0.68, -0.18]] : [[-0.68, 0.18], [0.68, 0.18], [0.68, -0.18], [-0.68, -0.18]];
    legs.forEach(function (l) { g.add(part(BOX(0.1, 0.46, 0.1), "#3a3448", l[0], 0.23, l[1])); });
    if (worn) g.rotation.z = 0.2;   // sagging over the missing leg
  } else if (type === "post") {
    const post = new THREE.Group();
    post.add(part(new THREE.CylinderGeometry(0.08, 0.1, 1.5, 6), "#8a6a4a", 0, 0.75, 0));
    post.add(part(BOX(0.7, 0.32, 0.06), worn ? "#8a8494" : "#b893f3", 0.22, 1.3, 0));
    if (worn) post.rotation.z = 0.75;
    g.add(post);
  }
  return g;
}


/* --- Trees --- A trunk and a crown. Pines are cones, leafy trees are lumpy balls. */
const TRUNK = new THREE.CylinderGeometry(0.15, 0.22, 1.4, 5);
const PINE = new THREE.ConeGeometry(1.1, 2.8, 6);
const LEAFY = new THREE.IcosahedronGeometry(1.3, 0);
export const ROCK = new THREE.DodecahedronGeometry(0.8, 0);

// crown: a colour for rare trees (oak, willow, maple, yew), which are always leafy.
export function buildTree(pine, size, crown) {
  const tree = new THREE.Group();
  tree.add(part(TRUNK, "#6a4a32", 0, 0.7, 0));
  if (crown) tree.add(part(LEAFY, crown, 0, 2.4, 0));
  else tree.add(pine ? part(PINE, "#3f6b3e", 0, 2.6, 0) : part(LEAFY, "#5a8a42", 0, 2.4, 0));
  tree.scale.set(size, size, size);
  return tree;
}

// What's left after cutting: a stump with a pale cut on top.
export function buildStump() {
  const g = new THREE.Group();
  g.add(part(new THREE.CylinderGeometry(0.24, 0.3, 0.4, 6), "#6a4a32", 0, 0.2, 0));
  g.add(part(new THREE.CylinderGeometry(0.24, 0.24, 0.02, 6), "#d8b88a", 0, 0.41, 0));
  return g;
}


/* --- Brick paving ---
   A texture drawn in code on a small canvas: rows of bricks, every other row shifted by half a
   brick, with a bit of colour variation. One copy of the canvas covers 2 × 2 world units; the
   road and the square repeat it. "Texture" = a picture wrapped onto a shape. */
export function brickTexture(base, mortar) {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const g = c.getContext("2d");
  g.fillStyle = mortar;
  g.fillRect(0, 0, 128, 128);
  const shades = base;
  for (let row = 0; row < 8; row++) {
    for (let col = -1; col < 5; col++) {
      const x = col * 32 + (row % 2 ? 16 : 0);
      g.fillStyle = shades[(row * 7 + col * 3 + 8) % shades.length];
      g.fillRect(x + 1, row * 16 + 1, 30, 14);
    }
  }
  const texture = new THREE.CanvasTexture(c);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.NearestFilter;   // crisp pixels, fits the low-poly look
  return texture;
}


/* --- Batch: many shapes as ONE mesh ---
   A city has hundreds of houses. Drawing each wall and window as its own mesh is slow (the
   graphics card gets one "draw call" per mesh). A Batch collects shapes with their colour and
   position, then glues them into one big shape with a colour per corner ("vertex colours").
   Hundreds of houses, one draw call. */
export class Batch {
  constructor() {
    this.positions = [];
    this.colours = [];
  }
  // Add a shape, already moved/turned into place by `matrix` (a THREE.Matrix4).
  add(geometry, colour, matrix) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    g.applyMatrix4(matrix);
    const c = new THREE.Color(colour);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      this.positions.push(pos.getX(i), pos.getY(i), pos.getZ(i));
      this.colours.push(c.r, c.g, c.b);
    }
    g.dispose();
  }
  // Make the one mesh. Pass a material to use instead of plain vertex colours (for the windows).
  mesh(material) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.positions, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.colours, 3));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, material || new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  }
}

// A triangular prism, used for gable roofs: the triangle faces front and back (±z), point up.
// width = across the front, depth = front to back, height = from the base to the ridge.
export function gableGeometry(width, depth, height) {
  const shape = new THREE.Shape();
  shape.moveTo(-width / 2, 0);
  shape.lineTo(width / 2, 0);
  shape.lineTo(0, height);
  shape.lineTo(-width / 2, 0);
  // "Extrude" pushes the flat triangle out into 3D, depth units deep, then centre it.
  return new THREE.ExtrudeGeometry(shape, { depth: depth, bevelEnabled: false }).translate(0, 0, -depth / 2);
}


/* --- A rock you can mine: a lumpy stone with coloured veins of ore (none for plain stone). --- */
export function buildRock(colour, vein) {
  const g = new THREE.Group();
  g.add(part(new THREE.DodecahedronGeometry(0.9, 0), colour, 0, 0.5, 0));
  if (vein) {
    g.add(part(BOX(0.3, 0.2, 0.1), vein, 0.3, 0.8, 0.7));
    g.add(part(BOX(0.2, 0.3, 0.1), vein, -0.4, 0.5, 0.75));
    g.add(part(BOX(0.1, 0.2, 0.3), vein, 0.8, 0.5, 0));
  }
  return g;
}

/* --- A campfire: a ring of stones, crossed logs, and flames (game.js makes them flicker). --- */
export function buildFire() {
  const g = new THREE.Group();
  for (let i = 0; i < 7; i++) {
    const a = i / 7 * Math.PI * 2;
    g.add(part(BOX(0.25, 0.2, 0.25), "#8a8494", Math.cos(a) * 0.6, 0.1, Math.sin(a) * 0.6));
  }
  g.add(part(BOX(0.9, 0.12, 0.15), "#6a4a32", 0, 0.12, 0).rotateY(0.6));
  g.add(part(BOX(0.9, 0.12, 0.15), "#6a4a32", 0, 0.12, 0).rotateY(-0.6));
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.9, 5), new THREE.MeshBasicMaterial({ color: "#ff9a3a" }));
  flame.position.y = 0.55;
  const core = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.5, 5), new THREE.MeshBasicMaterial({ color: "#ffe07a" }));
  core.position.y = 0.4;
  g.add(flame, core);
  g.userData.flames = [flame, core];
  return g;
}

/* --- A fishing pole lying on the ground. --- */
export function buildPole() {
  const g = new THREE.Group();
  g.add(part(new THREE.CylinderGeometry(0.03, 0.05, 2.2, 5).rotateZ(Math.PI / 2), "#8a6a4a", 0, 0.06, 0));
  g.add(part(new THREE.CylinderGeometry(0.08, 0.08, 0.1, 8).rotateX(Math.PI / 2), "#3a3440", -0.6, 0.08, 0.08));
  return g;
}
