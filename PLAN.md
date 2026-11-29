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

| Visitor | Wants | Where |
|---|---|---|
| Residents, contributors | Get involved | Squares (events), reports anywhere |
| Councils, companies | Work with us | "Work with us" |
| Developers, makers | Build with us | Designs, What's planned |

## How the site works (version 3: Neighbourhoods)

- **An endless world of neighbourhoods.** The world is a grid of cells, one
  neighbourhood per cell. Each is generated from its own seed: its kind
  (old centre, river quarter, garden suburb, park edge, workshop strip, new
  district), name, streets and things. Every one is different, and the same
  on every visit. Nothing repeats.
- **Places, the process and the products are separate.**
  - Places are the neighbourhoods.
  - The process is the loop (Notice, Share, Understand, Plan, Fix). It runs
    inside every neighbourhood. Each report carries a ring of five parts
    that fill in as it goes. "How it works" explains it once.
  - Products are things and layers in the world, not districts: reports
    are the pins, ijs is the hub in every neighbourhood, Routes colours the
    streets, the Nature network is the green corridors, open designs are
    the benches and redesigned crossings.
- **Connections between neighbourhoods** (roads, footpaths, green corridors)
  have a condition, like the neighbourhoods themselves. Reports about them
  get fixed and they visibly improve: thin and rose when weak, thick and
  solid when good. Wear slowly pulls everything down again.
- **Three zoom levels, one world.** Far: the masterplan (neighbourhoods
  coloured by condition, and the network between them). Middle: a
  neighbourhood with its streets, people and reports. Near: objects with
  labels, which open their design sheets.
- **Growth.** Five neighbourhoods are mapped at the start. Residents walk to
  neighbouring ones; walking into an unmapped one maps it. A visitor's area
  is remembered in their browser. "Start fresh" resets it.
- **Data first.** Every report is a record (what, where, when it reached each
  step). Every chart and condition is calculated from records, so real data
  can replace the examples later.
- **People are the puzzle pieces.** One notices, the hub shares and plans,
  a crew walks out from the hub and fixes. You never know where anyone
  will go next. All people and reports are labelled as examples.
- **The roadmap lives in the world.** "What's planned" lists each tool, says
  where it shows up in the world, and makes those places glow while open.
- **Randomness in the content, never in the structure.** Neighbourhoods and
  events vary; the loop, the colours and the status rules don't.
- **Small live graphics everywhere, nothing overdone.** Condition rings next
  to names, pulses at hubs, report rings, the stream chart and queue in
  "How it works", the Routes chart in each neighbourhood.

## Open designs

One format for every design, at every scale (city, street, object, person):
what it's for, a drawing, what you need, how to make it, how to change it,
who may use it (licence), and its status. Designs appear where they are
used in the world, and "Designs" lists them all.

Placeholders for now, labelled as examples:
- Street: the raised crossing (also what a busy crossing becomes after it
  breaks three times).
- Object: the bench.
- Person: patch a second-hand jacket, a workshop lesson on the squares.

## The look

- Purple Mist (the homestead's base16 scheme), dark and light.
- One round, half-dark half-light theme button, no text.
- Each tool has a colour: nature mint, routes butter, maintenance peach,
  ijs teal, furniture orchid, brand lavender, problems rose.
- **Line style is status in cards and the roadmap:** solid = works now,
  dashed = being built, dotted = planned.
- **Condition in the world:** rose and dotted = needs work, muted = fair,
  mint or the tool's colour and solid = good.
- Archivo, wide for headings, normal for reading. No external requests.
- Professional first, play second. Plain, friendly words; no "we give".

## History

- Version 1: one city, a loop road with five districts, one try-it, the
  square, the town hall, a construction-site roadmap.
- Version 2: the city grows and is remembered, people as puzzle pieces,
  roadmap plots inside districts, small live graphics.
- Version 3: the five districts and the repeated tile are gone. Generated
  neighbourhoods, connections that improve, three zoom levels, open designs.

## Later rounds (grow, don't replace)

1. Your own neighbourhood: claim an empty one at the edge, name it, and place
   designs from the library.
2. Real designs replacing the placeholders, and more of them.
3. Real events and workshops, run together with councils where public
   infrastructure is involved.
4. Real data in one neighbourhood (from ijs or a council's open data).
5. The game layer: verified contributions unlock cosmetic things. Needs a
   backend (ijs / Forgejo).
6. A design system recording all of the above for every product.

## Honesty rules

- Example data is always labelled as example data.
- No invented clients, numbers, testimonials or dates.
- Status shown by line style must match reality.
