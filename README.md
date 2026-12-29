# Shoreline Systems

A real-time 3D beach for trying 56 shoreline water wash techniques, one at a time. It runs in the browser on WebGL2, from a single file with no libraries.

Play it: https://dstewart3919.github.io/shoreline-systems/

## What's in it

- **What moves the water (12):** shallow-water simulation, virtual pipes, wave equation, side-by-side slices, FLIP particle slice, wave particles, baked loop, swash curve, shoaling waves, distance-field bands, rising plane, sliding foam strip
- **How waves arrive (8):** wave sets, crossing swell, slow surge, sandbar, rip channel, beach cusps, curling lip, tumbling roller
- **Foam (10):** breaker foam, foam carried by the flow, lace break-up, edge line, backwash streaks, stranded foam, thickness, shadows, milky bubbles, loose flecks
- **Wet sand (11):** wetness memory, darkening, mirror film, patchy soak-in, swash marks, backwash diamonds, ripples, air holes, footprints, dry halo, stirred-up sand
- **Light and water (10):** depth color, refraction, caustics, sky and rock reflections, sun glitter, wave glow, rounded edge, fine ripples, rock shadows
- **Spray and drift (5):** rocks in the wash, breaking spray, rock splash, sea mist, driftwood and shells

## Speed test and compare

- **Test speed** (under See all) times the techniques on your device and sorts the list fastest to slowest. Until you run it, the order is an estimate.
- **Test quality levels** times Low to Ultra.
- **Compare** runs two beaches side by side, or under a sliding divider, and times both.

## Controls

| Action | Touch | Mouse and keyboard |
| --- | --- | --- |
| Look | Drag, pinch to zoom, two fingers to move | Drag, wheel, right-drag to move |
| Change technique | Arrows, or See all | Left and right arrow keys |
| Turn it on or off | The switch on the card | Space |
| Change the beach | Splash, Walk, Dig, Pile, Drop | The same |

If it runs slowly, choose Low under Settings, Quality.

## Files

`index.html` is the whole app. It is built from `src/` with `python3 build.py`.

| File | What it holds |
| --- | --- |
| `src/1-ui.html` | Page, styles and controls |
| `src/2-tech.js` | Every technique: name, text, view and estimated cost |
| `src/3-shaders.js` | Water methods, foam, sand, particles and drawing shaders |
| `src/4-engine.js` | WebGL setup, beach shape, simulation steps, camera, drawing, compare worlds |
| `src/5-app.js` | Sound, interface, speed test, compare view, main loop |
