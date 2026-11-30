/*
  items.js: every kind of thing that fits in your backpack, in one list.

  Each item has a name, an icon (an emoji, for now) and a short line about it.
  What clicking it does lives in actions.js (useItem); this file is only the catalogue.
  To add an item: add a line here, then give it a use in actions.js if it needs one.
*/

export const ITEMS = {
  board:   { name: "Skateboard", icon: "🛹", about: "B to ride it." },
  axe:     { name: "Axe",        icon: "🪓", about: "Click a tree to cut it." },
  log:     { name: "Log",        icon: "🪵", about: "Craft with it, or bring it to the baker." },
  sapling: { name: "Sapling",    icon: "🌱", about: "Click it to plant it on open grass." },
  bread:   { name: "Bread",      icon: "🍞", about: "Click it to eat: run energy full." },
};
