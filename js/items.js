/*
  items.js: the catalogue. Everything you can carry, and the tables for gathering:
  which trees, rocks and fish there are, what board parts do, and what each skill unlocks.

  Other files only look things up here. To add a new log, ore or fish: add a line here
  (and an item for what it gives), and the rest of the game picks it up.
*/

export const ITEMS = {
  board:       { name: "Skateboard",       icon: "🛹", about: "B to ride it. Fit board parts by clicking them." },
  axe:         { name: "Axe",              icon: "🪓", about: "Click a tree to cut it." },
  pickaxe:     { name: "Pickaxe",          icon: "⛏️", about: "Click a rock to mine it." },
  pole:        { name: "Fishing pole",     icon: "🎣", about: "Stand by water and press F (or click this) to fish." },
  log:         { name: "Log",              icon: "🪵", about: "Craft with it, burn it, or bring it to the baker." },
  oak_log:     { name: "Oak log",          icon: "🟫", about: "Strong wood. Makes an oak deck." },
  willow_log:  { name: "Willow log",       icon: "🟩", about: "Bendy wood. Used for soft wheels." },
  maple_log:   { name: "Maple log",        icon: "🟧", about: "Fine wood. Used for soft wheels." },
  yew_log:     { name: "Golden yew log",   icon: "🟨", about: "Very rare. Burns for a lot of XP." },
  stone:       { name: "Stone",            icon: "🪨", about: "Used for bearings." },
  copper:      { name: "Copper ore",       icon: "🟠", about: "Used for bearings." },
  iron:        { name: "Iron ore",         icon: "⚫", about: "Used for trucks." },
  fish:        { name: "Raw fish",         icon: "🐟", about: "Cook it on a campfire." },
  trout:       { name: "Raw trout",        icon: "🐠", about: "Cook it on a campfire." },
  pike:        { name: "Raw pike",         icon: "🦈", about: "Cook it on a campfire." },
  cooked:      { name: "Cooked fish",      icon: "🍣", about: "Click to eat: run energy full." },
  sapling:     { name: "Sapling",          icon: "🌱", about: "Click it to plant it on open grass." },
  bread:       { name: "Bread",            icon: "🍞", about: "Click to eat: run energy full." },
  oak_deck:    { name: "Oak deck",         icon: "🛠️", about: "Board part: jump higher. Click to fit it." },
  bearings:    { name: "Copper bearings",  icon: "⚙️", about: "Board part: more top speed. Click to fit it." },
  trucks:      { name: "Iron trucks",      icon: "🔩", about: "Board part: turn sharper, grind longer. Click to fit it." },
  soft_wheels: { name: "Big soft wheels",  icon: "🛞", about: "Board part: just for looks now, grass is no longer slow. Click to fit it." },
};

// Trees: what log they give, the Woodcutting level needed, swings, XP, and how they look.
export const TREE_KINDS = {
  normal: { log: "log",        level: 1,  swings: 4, xp: 25,  crown: null },
  oak:    { log: "oak_log",    level: 5,  swings: 6, xp: 45,  crown: "#4a7a32", size: 1.5 },
  willow: { log: "willow_log", level: 10, swings: 6, xp: 70,  crown: "#7aa84a", size: 1.4 },
  maple:  { log: "maple_log",  level: 20, swings: 8, xp: 110, crown: "#c8603a", size: 1.4 },
  yew:    { log: "yew_log",    level: 30, swings: 10, xp: 250, crown: "#e0c040", size: 1.7 },
};

// Rocks: what ore they give, the Mining level needed, swings and XP. Empty rocks refill after a minute.
export const ROCK_KINDS = {
  stone:  { ore: "stone",  level: 1,  swings: 3, xp: 15, colour: "#9a96a0", vein: null },
  copper: { ore: "copper", level: 5,  swings: 4, xp: 30, colour: "#8a8494", vein: "#d8803a" },
  iron:   { ore: "iron",   level: 15, swings: 5, xp: 55, colour: "#7a7484", vein: "#4a3a3a" },
};

// Fish: what you can catch at each Fishing level (the best one you're allowed is more likely).
export const FISH = [
  { item: "fish",  level: 1,  xp: 20 },
  { item: "trout", level: 10, xp: 45 },
  { item: "pike",  level: 20, xp: 80 },
];

// Burning logs on a campfire: Firemaking XP per log.
export const BURN_XP = { log: 20, oak_log: 40, willow_log: 60, maple_log: 90, yew_log: 200 };

// Board parts: fitted once, kept on your board (save.boardParts).
export const BOARD_PARTS = ["oak_deck", "bearings", "trucks", "soft_wheels"];

// What each skill unlocks at which level. Shown when you click a skill.
export const UNLOCKS = {
  skating:     [[1, "Kickflips, grinds, airs"], [5, "+1.25 top speed"], [10, "+2.5 top speed, higher ollies"], [20, "+5 top speed"]],
  biking:      [[1, "Bunny hops, tailwhips"], [5, "+1.5 top speed"], [10, "+3 top speed"], [20, "+6 top speed"]],
  running:     [[1, "Run with Shift"], [10, "Run twice as long"], [20, "Run three times as long"]],
  woodcutting: [[1, "Normal trees"], [3, "One swing fewer per tree"], [5, "Oak trees"], [10, "Willow trees (near water)"], [20, "Maple trees"], [30, "Golden yew trees (very rare)"]],
  planting:    [[1, "Plant saplings"], [5, "Saplings grow faster"], [10, "Saplings grow much faster"]],
  fixing:      [[1, "Fix potholes, benches, trail posts"]],
  mining:      [[1, "Stone"], [5, "Copper"], [15, "Iron"]],
  fishing:     [[1, "Small fish"], [10, "Trout"], [20, "Pike"]],
  firemaking:  [[1, "Campfires: burn logs, cook fish"], [5, "Rare logs burn for more XP (always)"], [10, "Fish cooks without burning"]],
  flying:      [[1, "Balloons, planes, blimps and pigeons"], [5, "Climb faster"], [10, "Fly faster"], [20, "Sink slower: glide further"]],
  animals:     [[1, "Ride horses, cows, sheep, dogs and people"], [5, "A bit faster on animals"], [10, "Animals jump higher"], [20, "Faster still"]],
};
