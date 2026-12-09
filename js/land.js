/*
  land.js: the shape of the world. Height of the ground, water, mountains, and the road network.

  Everything here is a pure calculation from (x, z) and the SEED: nothing is stored, so the
  same place always comes out the same. That's what makes an endless world possible.
  No three.js in this file: it's only numbers.
*/

/* ===== 1. LAND =====
   The height of the ground at any (x, z) comes from "noise": a formula that gives smooth,
   random-looking hills, but always the same hills for the same place. That's what makes an
   endless world possible: nothing is stored, every spot can be worked out when needed.

   SEED picks which world you get. Change it and the whole landscape changes. */
export const SEED = 2026;
export const WATER_LEVEL = 0;
export const ROAD_HALF_WIDTH = 2.2;
export const TOWN = { x: 0, z: -14, radius: 76, height: 1.2 };   // radius: how far the flat city ground goes
export const CITY_RADIUS = 92;      // houses are built up to this far from the town centre
export const SQUARE_HALF = 32;      // the paved market square around the centre is 64 × 64

// Is (x, z) in the city? Used for brick roads, denser streets, no wild trees.
export function inCity(x, z) { return Math.hypot(x - TOWN.x, z - TOWN.z) < CITY_RADIUS + 6; }

// A number between 0 and 1 for every whole-number grid point. Same input, same output, always.
export function hash(x, z) {
  let h = (x * 374761393 + z * 668265263 + SEED * 982451653) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

// Value noise: take the random numbers at the four grid points around (x, z) and blend
// between them smoothly. The result: gentle bumps about one grid square wide.
export function noise(x, z) {
  const xi = Math.floor(x);
  const zi = Math.floor(z);
  const u = smoothstep01(x - xi);
  const v = smoothstep01(z - zi);
  const a = hash(xi, zi);
  const b = hash(xi + 1, zi);
  const c = hash(xi, zi + 1);
  const d = hash(xi + 1, zi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

// Layer four sizes of bumps on top of each other (big hills, smaller ones, smaller still).
// Each layer is half as tall and twice as fine. This is what makes land look natural.
export function layeredNoise(x, z) {
  let total = 0;
  let size = 1;
  let weight = 1;
  let weights = 0;
  for (let i = 0; i < 4; i++) {
    total += noise(x * size, z * size) * weight;
    weights += weight;
    weight *= 0.5;
    size *= 2;
  }
  return total / weights;
}

export function smoothstep01(t) { return t * t * (3 - 2 * t); }
export function smoothstep(edge0, edge1, x) { return smoothstep01(Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)))); }
export function mix(a, b, t) { return a + (b - a) * t; }

// The land as nature made it: roughly from 10 below the water to 12 above.
export function naturalHeight(x, z) {
  return (layeredNoise(x * 0.018 + 100, z * 0.018 + 100) - 0.45) * 22;
}

// Mountains. A very slow noise decides WHERE mountain ranges are (the "mask", 0 = none, 1 = full
// mountains). A faster, rougher noise decides the peaks inside them. Outside the mask the land is
// exactly as before, so most of the world stays gentle.
export function mountainMask(x, z) {
  return smoothstep(0.55, 0.72, noise(x * 0.004 + 50, z * 0.004 + 50));
}

// The land as nature made it, mountains included. No roads, no town yet.
export function landHeight(x, z) {
  const m = mountainMask(x, z);
  const peaks = m > 0 ? layeredNoise(x * 0.035 + 20, z * 0.035 + 20) * 38 * m : 0;
  return naturalHeight(x, z) + peaks;
}

// How high a road WANTS to be at (x, z): a calm version of the land. It only uses the slow
// noise (half as tall) and a gentle rise for the mountain mask, never the sharp peaks. So in
// the mountains a road sits in a cutting (a pass), and it never goes under water (a bridge).
export function roadLevel(x, z) {
  let h = naturalHeight(x, z) * 0.5 + 1 + mountainMask(x, z) * 9;
  h = Math.max(WATER_LEVEL + 0.9, h);
  const toTown = Math.hypot(x - TOWN.x, z - TOWN.z);
  return mix(TOWN.height, h, smoothstep(TOWN.radius, TOWN.radius + 20, toTown));   // flat in the city
}

/* --- The road network ---
   The world is split into road cells of CELL × CELL. Cell (0, 0) is centred on the town.
   Every cell has 4 edges, and each edge is SHARED with the neighbouring cell. Whether a road
   crosses an edge, where along the edge, and how high, is worked out from the edge's own
   position only. So both cells always get the same answer, whichever is built first: roads
   never stop at a border. Inside a cell, each road edge gets a curved piece to the cell's middle.

   Main roads: every MAIN_EVERY-th row and column of edges always has a road, so there is
   always a road that goes on forever. Other edges are a coin flip (side roads), and side roads
   are left out where they'd start in water or in the mountains. */
export const CELL = 32;
export const MAIN_EVERY = 4;
export const SIDE_CHANCE = 0.4;
export const OX = TOWN.x - CELL / 2;   // where cell (0, 0) starts, so its middle is the town
export const OZ = TOWN.z - CELL / 2;

export function mod(a, n) { return ((a % n) + n) % n; }   // % that stays positive for negative numbers

// The edge on the west side of cell (i, j), shared with cell (i - 1, j). Roads crossing it run east–west.
export function edgeWest(i, j) {
  const main = mod(j, MAIN_EVERY) === 0;
  const town = j === 0 && (i === 0 || i === 1);
  const t = town ? 0.5 : 0.3 + 0.4 * hash(i * 7 + 1, j * 13 + 5);   // where along the edge
  return makeEdge(OX + i * CELL, OZ + (j + t) * CELL, main, hash(i * 3 + 11, j * 5 + 17));
}

// The edge on the north side of cell (i, j), shared with cell (i, j - 1). Roads crossing it run north–south.
export function edgeNorth(i, j) {
  const main = mod(i, MAIN_EVERY) === 0;
  const town = i === 0 && (j === 0 || j === 1);
  const t = town ? 0.5 : 0.3 + 0.4 * hash(i * 11 + 3, j * 7 + 9);
  return makeEdge(OX + (i + t) * CELL, OZ + j * CELL, main, hash(i * 5 + 23, j * 3 + 29));
}

export function makeEdge(x, z, main, coin) {
  let on = main || coin < (inCity(x, z) ? 0.85 : SIDE_CHANCE);   // cities get more streets
  if (!main && (landHeight(x, z) < WATER_LEVEL + 0.3 || mountainMask(x, z) > 0.3)) on = false;
  return on ? { x: x, z: z, h: roadLevel(x, z), main: main } : null;
}

// A cell's road pieces. Pure calculation, but kept in a Map because heightAt asks a lot.
export const cellCache = new Map();
export function roadCell(i, j) {
  const key = i + "," + j;
  if (cellCache.has(key)) return cellCache.get(key);
  if (cellCache.size > 3000) cellCache.clear();

  const town = i === 0 && j === 0;
  const cx = OX + (i + 0.5) * CELL + (town ? 0 : (hash(i * 17, j * 19) - 0.5) * 10);
  const cz = OZ + (j + 0.5) * CELL + (town ? 0 : (hash(i * 23, j * 29) - 0.5) * 10);
  const centre = { x: cx, z: cz, h: roadLevel(cx, cz) };

  // Each edge with the direction pointing INTO this cell, so the piece leaves the edge straight.
  const sides = [
    { edge: edgeWest(i, j), ix: 1, iz: 0 },
    { edge: edgeWest(i + 1, j), ix: -1, iz: 0 },
    { edge: edgeNorth(i, j), ix: 0, iz: 1 },
    { edge: edgeNorth(i, j + 1), ix: 0, iz: -1 },
  ];
  const pieces = [];
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  sides.forEach(function (s) {
    const e = s.edge;
    if (!e) return;
    // A curve from the edge to the middle (a quadratic Bézier: start, a pull point, end).
    // The pull point lies straight in from the edge, so the road crosses the border at a right
    // angle on both sides, and the two cells' pieces join without a kink.
    const px = e.x + s.ix * 10;
    const pz = e.z + s.iz * 10;
    const points = [];
    for (let k = 0; k <= 12; k++) {
      const t = k / 12;
      const a = (1 - t) * (1 - t), b = 2 * (1 - t) * t, c = t * t;
      const x = a * e.x + b * px + c * cx;
      const z = a * e.z + b * pz + c * cz;
      points.push({ x: x, z: z, h: mix(e.h, centre.h, smoothstep01(t)) });
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
    }
    pieces.push({ points: points, main: e.main });
  });
  const cell = { i: i, j: j, centre: centre, pieces: pieces, minX: minX, maxX: maxX, minZ: minZ, maxZ: maxZ };
  cellCache.set(key, cell);
  return cell;
}

// The nearest road to (x, z): how far away it is, and how high the road is there.
export function roadQuery(x, z) {
  const ci = Math.floor((x - OX) / CELL);
  const cj = Math.floor((z - OZ) / CELL);
  let best = { dist: Infinity, h: 0, main: false };
  for (let dj = -1; dj <= 1; dj++) {
    for (let di = -1; di <= 1; di++) {
      const cell = roadCell(ci + di, cj + dj);
      // Skip cells whose roads are nowhere near (checks a box around all their pieces).
      if (x < cell.minX - 9 || x > cell.maxX + 9 || z < cell.minZ - 9 || z > cell.maxZ + 9) continue;
      cell.pieces.forEach(function (piece) {
        const p = piece.points;
        for (let k = 0; k < p.length - 1; k++) {
          // Distance from the point to the segment p[k] → p[k+1].
          const sx = p[k + 1].x - p[k].x, sz = p[k + 1].z - p[k].z;
          const len2 = sx * sx + sz * sz || 1;
          const t = Math.min(1, Math.max(0, ((x - p[k].x) * sx + (z - p[k].z) * sz) / len2));
          const d = Math.hypot(x - (p[k].x + sx * t), z - (p[k].z + sz * t));
          if (d < best.dist) best = { dist: d, h: mix(p[k].h, p[k + 1].h, t), main: piece.main };
        }
      });
    }
  }
  return best;
}

/* --- Skate parks ---
   Some road cells get a skate park: a flat concrete plaza in one corner of the cell, away from
   the roads. Like everything here it's a pure calculation, so heightAt can flatten the land
   for it, and world.js knows where to build the ramps. */
const parkCache = new Map();
export function skatePark(i, j) {
  const key = i + "," + j;
  if (parkCache.has(key)) return parkCache.get(key);
  let park = null;
  const far = Math.abs(i) + Math.abs(j) > 3;   // not in the city centre
  if (far && hash(i * 41 + 7, j * 43 + 3) < 0.14) {
    // Try the four corners of the cell; take the first one well clear of roads, on dry, flat-ish land.
    const corners = [[1, 1], [-1, 1], [1, -1], [-1, -1]];
    for (const c of corners) {
      const x = OX + (i + 0.5) * CELL + c[0] * 8;
      const z = OZ + (j + 0.5) * CELL + c[1] * 8;
      const h = landHeight(x, z);
      if (roadQuery(x, z).dist > 10 && h > WATER_LEVEL + 0.6 && mountainMask(x, z) < 0.15) {
        park = { x: x, z: z, h: h, id: key };
        break;
      }
    }
  }
  parkCache.set(key, park);
  return park;
}

// The skate park near (x, z), if any (checks this cell and its neighbours).
export function parkNear(x, z) {
  const ci = Math.floor((x - OX) / CELL), cj = Math.floor((z - OZ) / CELL);
  for (let dj = -1; dj <= 1; dj++) {
    for (let di = -1; di <= 1; di++) {
      const p = skatePark(ci + di, cj + dj);
      if (p && Math.abs(x - p.x) < 14 && Math.abs(z - p.z) < 14) return p;
    }
  }
  return null;
}

/* --- Airstrips ---
   Some cells get a small, level airstrip on a meadow or a mountain top. Like the skate parks, it's decided per
   cell from the hash, so the same cells always have one, and heightAt flattens the ground for it. */
const AIRPORT_HALF = 8;   // the flat square is 16 × 16
const airportCache = new Map();
export function airportAt(i, j) {
  const key = i + "," + j;
  if (airportCache.has(key)) return airportCache.get(key);
  let site = null;
  if (hash(i * 53 + 9, j * 59 + 21) < 0.6) {
    // Try a few spots in the cell; take the first that's a fair, level mountain top.
    for (let k = 0; k < 4 && !site; k++) {
      const x = OX + (i + 0.5) * CELL + (hash(i * 3 + k, j * 5 + 1) - 0.5) * 16;
      const z = OZ + (j + 0.5) * CELL + (hash(i * 7 + 2, j * 3 + k) - 0.5) * 16;
      if (airportFits(x, z)) site = { x: x, z: z, h: landHeight(x, z), id: key };
    }
  }
  airportCache.set(key, site);
  return site;
}

// Is this a fairly level spot (a mountain top or a meadow), clear of the city, roads, railways and
// skate parks? Small airports used to be mountain tops only, which made them very rare.
function airportFits(x, z) {
  if (inCity(x, z)) return false;
  let lo = Infinity, hi = -Infinity;
  for (let i = -2; i <= 2; i++) {
    for (let j = -2; j <= 2; j++) {
      const px = x + i * AIRPORT_HALF / 2, pz = z + j * AIRPORT_HALF / 2;
      const h = landHeight(px, pz);
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
      if (roadQuery(px, pz).dist < 18 || railQuery(px, pz).dist < 18 || parkNear(px, pz)) return false;
    }
  }
  return lo > WATER_LEVEL + 2 && hi - lo < 5;   // dry, and not too bumpy to flatten
}

// The airstrip near (x, z), if any (checks this cell and its neighbours).
export function airportNear(x, z) {
  const ci = Math.floor((x - OX) / CELL), cj = Math.floor((z - OZ) / CELL);
  for (let dj = -1; dj <= 1; dj++) {
    for (let di = -1; di <= 1; di++) {
      const p = airportAt(ci + di, cj + dj);
      if (p && Math.abs(x - p.x) < 14 && Math.abs(z - p.z) < 14) return p;
    }
  }
  return null;
}

// Trees and rocks keep off the skate parks and the airstrips (their ground is flat, not wild).
export function flatAreaNear(x, z) {
  return !!parkNear(x, z) || !!airportNear(x, z);
}

/* --- Railways ---
   Long straight lines run east–west and north–south over the whole world, one every RAIL_EVERY
   road cells. They lie on cell borders, where roads cross them at right angles. A railway wants
   the same calm height as a road (roadLevel), so it makes cuttings through hills and bridges
   over water. Both directions use the same formula of (x, z), so where two lines cross they agree. */
export const RAIL_EVERY = 6;
export const RAIL_HALF_WIDTH = 1.2;
export function railLineZ(m) { return OZ + (3 + RAIL_EVERY * m) * CELL; }   // the z of east–west line number m
export function railLineX(n) { return OX + (3 + RAIL_EVERY * n) * CELL; }   // the x of north–south line number n
export function railLevel(x, z) { return roadLevel(x, z) + 0.15; }

// The nearest railway to (x, z): how far away, and how high the rails are there.
export function railQuery(x, z) {
  const dz = Math.abs(z - railLineZ(Math.round(((z - OZ) / CELL - 3) / RAIL_EVERY)));
  const dx = Math.abs(x - railLineX(Math.round(((x - OX) / CELL - 3) / RAIL_EVERY)));
  return { dist: Math.min(dx, dz), h: railLevel(x, z) };
}

// The real ground height: the land, flattened where the town is, and pulled to the road next to
// roads (cuttings through hills, embankments in dips). Over water the land is left alone, and
// the road stays up on its own: a bridge.
export function heightAt(x, z) {
  let h = landHeight(x, z);
  const toTown = Math.hypot(x - TOWN.x, z - TOWN.z);
  h = mix(TOWN.height, h, smoothstep(TOWN.radius, TOWN.radius + 14, toTown));
  const park = parkNear(x, z);
  if (park) {
    // Flat inside an 18 × 18 square, blending back to the land over a few units.
    const d = Math.max(Math.abs(x - park.x), Math.abs(z - park.z));
    h = mix(park.h, h, smoothstep(9, 13, d));
  }
  const port = airportNear(x, z);
  if (port) {
    // The airstrip: flat inside its square, blending back to the land at the edge.
    const d = Math.max(Math.abs(x - port.x), Math.abs(z - port.z));
    h = mix(port.h, h, smoothstep(AIRPORT_HALF, AIRPORT_HALF + 4, d));
  }
  const road = roadQuery(x, z);
  if (road.dist < ROAD_HALF_WIDTH + 6 && h > WATER_LEVEL - 0.5) {
    h = mix(road.h, h, smoothstep(ROAD_HALF_WIDTH, ROAD_HALF_WIDTH + 6, road.dist));
  }
  // Railways do the same: the ground is levelled to the track (over water the track stays up: a bridge).
  const rail = railQuery(x, z);
  if (rail.dist < RAIL_HALF_WIDTH + 6 && h > WATER_LEVEL - 0.5) {
    h = mix(rail.h - 0.15, h, smoothstep(RAIL_HALF_WIDTH + 0.5, RAIL_HALF_WIDTH + 6, rail.dist));
  }
  return h;
}

export function onRoad(x, z) { return roadQuery(x, z).dist < ROAD_HALF_WIDTH; }

// On a railway: the track is solid, so you can walk, skate and ride along it and across its bridges.
export function onRail(x, z) { return railQuery(x, z).dist < RAIL_HALF_WIDTH; }

// Where your feet go: on the road surface if you're on a road (also on bridges), on the track if
// you're on a railway (also on its bridges), else the ground. Where a road and a railway cross, the higher one.
export function standHeight(x, z) {
  const road = roadQuery(x, z);
  const rail = railQuery(x, z);
  const onR = road.dist < ROAD_HALF_WIDTH, onT = rail.dist < RAIL_HALF_WIDTH;
  if (onR && onT) return Math.max(road.h + 0.08, rail.h + 0.05);
  if (onR) return road.h + 0.08;
  if (onT) return rail.h + 0.05;
  return heightAt(x, z);
}



// What you're standing on: "water", "road" (roads and railway tracks), "paving" (the square, skate parks) or "grass".
// One place for this question, so speed, building and the minimap all agree.
export function surfaceAt(x, z) {
  if (roadQuery(x, z).dist < ROAD_HALF_WIDTH || railQuery(x, z).dist < RAIL_HALF_WIDTH) return "road";
  if (Math.abs(x - TOWN.x) < SQUARE_HALF && Math.abs(z - TOWN.z) < SQUARE_HALF) return "paving";
  const park = parkNear(x, z);
  if (park && Math.abs(x - park.x) < 9 && Math.abs(z - park.z) < 9) return "paving";
  if (heightAt(x, z) < WATER_LEVEL) return "water";
  return "grass";
}
