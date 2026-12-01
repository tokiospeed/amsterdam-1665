# Amsterdam · 1665 — The Dutch Golden Age

An interactive, illustrated reconstruction of Amsterdam and the Dutch
landscape in the year 1665, drawn entirely in the browser on a single
Canvas 2D surface.

The city is a three-quarter isometric architectural miniature: the
concentric canal ring, the medieval core around the Dam, the IJ
waterfront, the VOC quarter, the Jordaan, the churches, the windmill
strip of the Zaan, the reclaimed polders, and Haarlem out in the fields.
Everything is generated from code — no images, no models, no external
assets.

## Running it

```sh
npm install
npm run dev      # http://localhost:5173
npm run build    # a static bundle in dist/
npm run preview
```

## What is in it

**The place** — ten districts, laid out on one coherent world grid:
Dam Square and Jacob van Campen's City Hall (finished in 1665, before
the later royal alterations), the canal ring (Singel, Brouwersgracht,
Herengracht, Keizersgracht, Prinsengracht), the IJ harbour, the VOC
quarter and the Oost-Indisch Huis, the old medieval city with the Oude
Kerk, the Jordaan, the three great churches, the Zaan mills, the
polders, and Haarlem with its Grote Kerk.

**The buildings** — every house is built from parameters rather than
being a coloured box: stepped, neck and bell gables, roof pitches and
overhangs, chimneys, cornices, stone lintels, hoisting beams, facade
inscriptions, loading doors, courtyards and gardens. Walls carry
individual brick courses and mortar; roofs carry tile courses; windows
are recessed frames with glass, muntins and shutters.

**The living city** — figures in period dress walk the streets, carts
and handcarts move along them, boats follow the canals, ships roll at
anchor with rigged and bellied sails, cranes turn, windmill sails turn,
water ripples, smoke rises and flags stir.

**The weather and the light** — morning, afternoon and golden hour;
clear, overcast, rain and fog, each with its own grade, haze, bloom and
water tint.

**The camera** — pointer-centred zoom, drag to pan, double-click to
move, four levels of detail, and a full set of district and world
views. The picture is rendered as an architectural model on a table,
with the sun in the right quarter of the sky.

**The landmarks** — twelve places can be clicked for a short account of
themselves: what they were, where they stood and how they were built.

**The sound** — an optional soundscape, synthesised from nothing but
Web Audio: the hum of a city, water at a quay, gulls, a harbour, the
turning of mill sails. It is silent until it is asked for.

## The opening

Eight chapters, each a camera move and a city that builds itself:
Land → Old City → Waterways → Canal Houses → Harbour → Industrial →
Countryside → Living World. It can be skipped, and it is skipped
entirely for anyone who has asked their system for less motion.

## Links carry the whole state

```
?intro=0                       start at once
?view=zaan                     a district
?at=10,452,4.6                 a camera
?lm=polders                    a landmark
?light=golden&weather=rain     the light and the sky
```

## How it is drawn

The world is generated once into plain data. Every piece of geometry is
baked into projected-local coordinates, so a frame is a transform and a
path, never a matrix per object. The heavy layers — ground, streets,
shadows and four thousand buildings — are drawn into two offscreen
surfaces and blitted back; only the water and the living props are
redrawn each frame. The cache is anchored to the world rather than to
the screen, so panning costs nothing; while the camera moves the city
is laid down at half resolution and drawn sharply again once it settles.

Drawing runs at one `requestAnimationFrame` loop with no React
re-renders per frame; the interface reads an immutable snapshot through
`useSyncExternalStore`.

## Tools

`tools/` holds the harnesses used to test the thing against a real
browser:

```sh
node tools/qa.mjs --w 1400 --h 900    # 38 acceptance checks
node tools/qa.mjs --w 390 --h 844     # the same, on a phone
node tools/shoot-set.mjs              # sixteen screenshots of the world
node tools/shoot.mjs name "?at=..."   # one screenshot
```

They drive a headless Chromium over the DevTools protocol; no browser
tooling is assumed.
