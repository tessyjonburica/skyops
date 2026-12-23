# SkyOps brand and interface guide

Values live in `packages/ui/src/tokens.css` (mirrored in `tokens.ts` for the map and QR codes). Use the
classes below, never raw hex.

## The idea

Adire is the indigo resist-dyed cloth of south-west Nigeria. One of its oldest shapes, concentric rings,
is also what a radar screen draws around an airport. SkyOps uses that one shape everywhere: the mark,
the network on the landing page (`NetworkRings`, with every city at its true bearing from Lagos), and
the quiet crop in page headers (`RingPattern`).

## Mark

`components/brand/mark.tsx`. Two rings and a tail fin. The rings take the text colour; the fin is always
sunrise. Use `<Lockup />` in headers, with `area` for a staff tool: SkyOps Control, SkyOps Crew. The
airline that passengers fly is "SkyOps Air"; the product is "SkyOps".

## Colour

| Token              | Use                                                                       |
| ------------------ | ------------------------------------------------------------------------- |
| `brand-navy`       | Ink: text on light                                                        |
| `brand-indigo`     | Whole areas: headers, the landing hero                                    |
| `brand-dye`        | The ring pattern on indigo                                                |
| `brand-sky`        | Things you press on, and selected things                                  |
| `brand-sunrise`    | The fin, SkyOps's own aircraft, the "now" line, one main button on a page |
| `light-*`, `ops-*` | Grounds, text and lines of the passenger and staff sides                  |
| `ops-accent`       | Links and selection on dark                                               |
| `status-*`         | Flight, booking, plan and legality status only                            |

- Sunrise is never a status, and a status colour is never decoration. "Direct" and "Exit row" are facts,
  so they stay in ink.
- Every dark area carries `on-dark`. It swaps the status colours for a bright set; the default set is
  dark enough to read as text on white.
- Each role has a colour: passenger violet, ops teal, crew magenta, agent marigold, admin slate. Set
  `data-tone="ops"` on an element and use `bg-role` with `text-role-ink` inside it. A role colour says
  whose desk this is (landing cards, role menu, the stripe on a staff header, `PageGuide`), never a
  status.
- Status is always icon plus word. In long tables only the exceptions get a filled pill (`plain` on
  `StatusBadge` and `LegalityBadge`), so a cancelled flight is the first thing you see.

## Type

- **Archivo** for everything. `display` sets it at full width for page titles and airport codes; `figure`
  is for large times, fares and key figures.
- **Spline Sans Mono** through `tabular`, for flight numbers, tails, booking references and ops times.
- Sentence case. No tracked capitals.

## Parts

- `btn` with `btn-primary`, `btn-quiet` (outline) or `btn-accent` (at most one on a page).
- `panel`: a white sheet on the passenger side.
- `PassengerShell` and `StaffHeader` are the only page headers. Pass `step` to the shell in the booking flow.

- `PageGuide`: what a page is for, in plain words, with its airline terms. Every staff page starts with
  one; the text is in `lib/guides.ts`.
- `Sheet`: details of a selected thing. Beside the list on a wide screen, over it on a smaller one.

## Small screens

Every page must work at 375 px without scrolling sideways. Wide tables become lists (`FlightBoard`,
`RosterGridView`); timelines scroll inside their own box and open at the current hour. A main button
that would sit far from what it acts on goes in a bar at the bottom (`data-bottom-bar`).

## Words

Say what happens, in plain sentences: "Hold seat for 10 minutes", not "Proceed". Name the person's next
step in errors. Passengers see local time; staff see local and UTC.

Write for someone who has never worked at an airline. Prefer "Planned" to "STD" and "Seats filled" to
"Load factor". Where the airline term matters, explain it in that page's guide.
