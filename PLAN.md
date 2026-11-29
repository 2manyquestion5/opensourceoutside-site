# Open Source Outside: website plan

The decisions behind the website. Every new version should be checked
against this file, and this file updated when a decision changes.

## The belief

Places get better when people get involved. A neighbourhood is a shared
space, and the people in it should be able to shape it. The company works
*with* people, never above them: open tools, public events and shared
skills, so communities and councils can look after places together.

Maintenance is the guiding philosophy, but not only small fixes: if
something needs too much maintenance, it was badly designed, and a bigger
change can make the small problems go away.

## The sentence (always visible on the site)

> Places get better when people get involved. So everything here is open:
> the tools, the events and the skills to shape the spaces we share.

## Who visits, and where they go

| Visitor | Wants | Place on the map |
|---|---|---|
| Residents, contributors | Get involved, see what happens | The square (events), reports anywhere |
| Councils, companies | Work with us | The town hall |
| Developers, makers | Build with us | What's planned (roadmap plots, ideas) |

## How the site works

- **One endless city.** Drag forever; it wraps in every direction.
- **One loop road with five districts**, one per step and tool:
  Notice (reports), Share (ijs), Understand (Nature network, Routes),
  Plan (Maintenance planning), Fix (repairs, open street furniture).
- **Alive, never decorative.** The city runs by itself: reports appear,
  travel the loop and get fixed, things wear out. Every movement is the real
  process. Calm enough to leave on a screen. Reduced-motion settings are
  respected.
- **One thing in focus.** Click or zoom into a district: its card opens and
  the rest stays quiet.
- **First action:** "Follow a report" walks one report around the loop.
- **Visitors add reports** by clicking the map and watch them travel.
  In the prototype they stay in the visitor's browser.

### Added in version 2

- **Data first.** Every report is a record (what, where, and when it reached
  each step). The map, the districts and every chart are calculated from
  those records, so real data (from ijs or a council's open data) can
  replace the simulated records later without redrawing anything.
- **The map grows from what people record.** It starts as a small core and
  spreads outward as people notice things and explore. Unrecorded ground
  is shown as unmapped, not hidden. A visitor's city is remembered in their
  browser and keeps growing on every visit. "Start fresh" resets it.
- **People are the puzzle pieces.** Residents wander with no fixed start or
  end. One notices something, the report travels the loop, someone else
  plans it, a crew walks out to fix it. Explorers map new ground.
  All people and reports are clearly marked as examples.
- **The roadmap is part of the city.** Planned features are plots at the edge
  of the district they belong to (solid built, dashed being built, dotted
  planned). "What's planned" highlights them and lists them. There is no
  separate roadmap box.
- **Randomness in the content, never in the structure.** When, where and how
  fast things happen varies; the loop order, colours and places stay fixed.
- **Small live graphics everywhere, nothing overdone.** Each district's
  drawing is a live chart: Notice a sparkline, Share pulses, Understand an
  accessibility ring, Plan a queue that reorders, Fix a timeline of fixes.
  Cards add one moving chart where it helps.

## The look

- Purple Mist (the homestead's base16 scheme), dark and light.
- One round, half-dark half-light theme button, no text.
- Each tool has a colour: nature mint, routes butter, maintenance peach,
  ijs teal, furniture orchid, brand lavender, problems rose.
- **Line style is status, everywhere:** solid = works now,
  dashed = being built, dotted = planned.
- Archivo, wide for headings, normal for reading. No external requests.
- Professional first, play second. Plain, friendly words; no "we give".

## Version 1 (this build): a taste of everything

- The endless city, loop road, five districts, ambient reports.
- Sentence, "Follow a report", district cards.
- One full try-it: Understand (walking / wheelchair / skateboard), with a chart.
- One corner that keeps breaking and gets redesigned (the philosophy, shown).
- The square with one clearly marked example event (a learn-to-fix clean-up).
- The town hall: working with us, and the email address.
- The build: the roadmap as a construction site on the map, plus an ideas yard
  (replaced in version 2 by roadmap plots inside the districts).
- "Your impact": how many of your reports were added and fixed.

## Later rounds (grow, don't replace)

1. Try-its for the other four districts.
2. Real events and workshops (clean-ups, planning walks, learn to fix),
   run together with councils where public infrastructure is involved.
3. The redesign branch as a full part of the Plan tool.
4. The world as the outermost zoom level.
5. The game layer: verified contributions unlock cosmetic things
   (map themes, pin styles). Needs a backend (ijs / Forgejo).
6. A design system recording all of the above for every product.

## Honesty rules

- Example data is always labelled as example data.
- No invented clients, numbers, testimonials or dates.
- Status shown by line style must match reality.
