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
| Councils, companies | Work with us | The town hall, "Work with us" |
| Supporters | Help keep it open | The café, "Support us" |
| Developers, makers | Build with us | Designs, What's planned |

## How the site works (version 4: the city and its region)

- **One main city, the biggest and richest place.** It's made of quarters
  that touch (old centre, river quarter, garden suburb, park edge, workshop
  strip, new district), with a river, a ring road and roads out. Everything
  you need is in it: the town hall (work with us), the main square (events),
  the café (support us), a hub in every quarter, and the open designs.
- **The region around it.** A few towns and villages at uneven distances,
  connected by roads, footpaths and green corridors. Then countryside that
  fades into fog. Everything comes from one fixed seed, so it's the same on
  every visit. No grid.
- **Soft edges.** Nothing stops you, but past what's mapped the fog thickens,
  and if you leave the map out there, it drifts gently back to the city.
- **Slow, earned growth.** At the start the city and the nearest town are
  mapped. One more place clears on each return visit. You can also send
  someone to explore from a place's card; you watch them walk the
  connection into the fog, and the place is mapped when they arrive.
  Within a visit, only conditions and connections change.
- **Places, the process and the products are separate.**
  - Places are the city's quarters, the towns and the villages.
  - The process is the loop (Notice, Share, Understand, Plan, Fix). It runs
    in every area. Each report carries a ring of five parts that fill in.
  - Products are things in the world: reports are the pins, ijs is the hub
    in every area, Routes colours the streets, the Nature network is the
    green corridors, open designs are the benches and raised crossings.
- **Cause and effect is visible.** When someone notices something, a line
  and their name connect them to the pin for a moment. A crew's way from
  the hub is drawn while it walks. A fix glows briefly.
- **A map key** (bottom right) that changes with the zoom level, so it only
  explains what you can see. "How it works" explains how to read the map.
- **Three zoom levels, one world.** Far: the masterplan (quarters and places
  coloured by condition, and the network). Middle: streets, people and
  reports. Near: objects with labels, which open their design sheets.
- **Data first.** Every report is a record; every chart and condition is
  calculated from records, so real data can replace the examples later.
- **Calm.** Fewer people, uneven but slow reports. Something to leave on a
  screen, not something that runs away from you.

## Money

Open source, and people should want to send money. Four ways, all in
"Support us" (also the café on the main square and the coffee button in
the intro):
- Buy us a coffee (one-off) and support monthly: a donation page
  (Ko-fi, Liberapay or Open Collective; set `DONATE` in script.js). Until
  that exists, the buttons send an email.
- Sponsor something specific: an event, a design, a feature.
- Hire us: "Work with us" lists what we do for councils and companies.
One gentle nudge per visit, after a visitor's own report is fixed. Never a
pop-up, never blocking anything.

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
- Version 4: one main city with quarters, a region fading into fog, slow
  growth, a map key, visible cause and effect, support and the café.

## Later rounds (grow, don't replace)

1. Your own neighbourhood: claim a village in the region, name it, and place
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
