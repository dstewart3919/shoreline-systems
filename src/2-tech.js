'use strict';
// ───────────────────────── The techniques ─────────────────────────
// [id, name, description, camera, startsOff]. The id becomes T_id in the shaders (0 off .. 1 on).
// camera: [target x, target z, turn, tilt, distance]
const CAM = {
  wide: [2, -1.5, .62, .26, 15], along: [3, 0, 1.12, .2, 12], edge: [1.5, 1.3, .8, .34, 6], close: [1, 1.9, .5, .5, 3.6],
  low: [1, .7, .5, .14, 6.5], rocks: [-12.8, -2, 1.12, .2, 10.5], surf: [2, -8.5, 1.12, .13, 8.5], top: [1, -4, .35, .95, 24],
  shallow: [2, -1.8, .5, .62, 7], hit: [-11.6, -3.2, 1.2, .16, 7.2], steps: [0, 2.6, .55, .42, 5.2], sunward: [1, -3, -.62, .15, 11],
};
const METHODS = [
  ['swe', 'Shallow-water simulation', 'Every patch of water carries its depth and its speed. Waves slow, steepen, break into a bore, run up the sand and drain back on their own.', 'wide'],
  ['pipes', 'Virtual pipes', 'Water moves between cells through imaginary pipes. Cheap and very stable, but it carries little momentum, so the wash is softer and lazier.', 'wide'],
  ['wave', 'Wave equation', 'The classic ripple-tank height field. Waves travel and bounce, but the water never really flows, so it cannot rush up the beach.', 'wide'],
  ['lanes', 'Side-by-side slices', 'Solves the run-up in separate strips from sea to sand, with nothing passing between them. Much less work, slightly combed edges.', 'along'],
  ['flip', 'Particle slice', 'Thousands of FLIP particles solve one side view of the beach, where water is free to splash and overturn. That slice is then spread along the shore with a delay.', 'wide'],
  ['parts', 'Wave particles', 'Hundreds of moving bumps ride toward shore and add up to a wave. They bend toward the shallows and are easy to spawn from boats or splashes.', 'wide'],
  ['baked', 'Baked loop', 'Records the real simulation for a few seconds, then plays the frames forever. Nearly free to run, but it can never react to you.', 'wide'],
  ['curve', 'Swash curve', 'The water edge is thrown up the slope like a ball and falls back. One short formula gives a fast rush up and a slow drain.', 'along'],
  ['gerst', 'Shoaling waves', 'Summed waves that slow, bunch up and grow by depth. Good for the approach, but the edge only rises and falls.', 'wide'],
  ['bands', 'Distance-field bands', 'Each point knows how far it is from land, and foam bands march down that distance. They wrap neatly around coves and rocks.', 'top'],
  ['plane', 'Rising plane', 'A flat sheet of water moves up and down. Foam is drawn wherever the water is thin. This is the common mobile-game shoreline.', 'along'],
  ['strip', 'Sliding foam strip', 'The oldest trick: a foam texture slides up the sand and back again. No water moves at all.', 'along'],
];
const LAYERS = [
  ['How waves arrive', [
    ['sets', 'Wave sets', 'Two swells of nearly the same rhythm drift in and out of step, so big waves come in groups with lulls between.', 'wide'],
    ['cross', 'Crossing swell', 'Waves from two directions overlap. The wash arrives at an angle and leaves pointed, zigzag edges.', 'top'],
    ['surge', 'Slow surge', 'A long, low pulse under the waves lifts the whole waterline, so some washes reach far higher than others.', 'along'],
    ['bar', 'Sandbar', 'A ridge under the water trips waves offshore. They break there, re-form in the trough and break again on the beach.', 'surf'],
    ['rip', 'Rip channel', 'A gap in the sandbar. Water piled up by the waves escapes through it as a current running out to sea.', 'top'],
    ['cusps', 'Beach cusps', 'Evenly spaced horns and bays in the sand split each wash into curved tongues.', 'along'],
    ['curl', 'Curling lip', 'Points on a breaking crest are pushed forward past the face, so a plain height field can overhang.', 'surf'],
    ['roller', 'Tumbling roller', 'Rolls churning lumps along the broken wave front, so white water has bulk instead of being a flat stripe.', 'surf'],
  ]],
  ['Foam', [
    ['foam', 'Breaker foam', 'Foam is born where the wave front gets too steep, then thins out over several seconds.', 'wide'],
    ['adv', 'Foam carried by the flow', 'The foam pattern is dragged by the real water speed, then quietly refreshed before it smears.', 'shallow'],
    ['lace', 'Lace break-up', 'As foam ages it opens into holes and then threads, instead of just fading out.', 'shallow'],
    ['line', 'Foam edge line', 'A bright bead of foam pushed along by the very front of the wash.', 'edge'],
    ['streak', 'Backwash streaks', 'Draining water pulls foam into long lines pointing down the beach.', 'edge'],
    ['strand', 'Stranded foam', 'Foam left behind on the sand when the water drains, popping away over a few seconds.', 'edge'],
    ['thick', 'Foam thickness', 'Foam gets a lit side and a dark side, so it sits on top of the water like froth.', 'close'],
    ['fshad', 'Foam shadows', 'Floating foam blocks the sun and drops a moving shadow on the sand below.', 'shallow'],
    ['bubble', 'Milky bubbles', 'Air beaten into the water turns it pale turquoise behind each break, then rises and clears.', 'surf'],
    ['fleck', 'Loose foam flecks', 'Thousands of small clumps ride the flow as particles and collect where currents meet.', 'shallow'],
  ]],
  ['Wet sand', [
    ['wet', 'Wet sand memory', 'The beach remembers how high the water reached and dries out slowly from the top.', 'along'],
    ['dark', 'Soaked sand darkening', 'Water in the gaps between grains traps light, so wet sand turns darker and richer in color.', 'along'],
    ['film', 'Mirror film', 'For a second or two after the water leaves, a thin film makes the sand reflect the sky.', 'low'],
    ['soak', 'Patchy soak-in', 'The film sinks into the sand unevenly, breaking into shrinking patches.', 'low'],
    ['marks', 'Swash marks', 'Each wash drops a thin line of grit at its highest point. The next bigger wash wipes it.', 'edge'],
    ['rhomb', 'Backwash diamonds', 'Fast thin water draining down a slope cuts a criss-cross diamond pattern into the sand.', 'close'],
    ['ripple', 'Sand ripples', 'Small ridges on the seabed shaped by water rocking back and forth.', 'shallow'],
    ['holes', 'Air holes', 'Air trapped under the wash escapes through the wet sand as tiny popping bubbles.', 'close'],
    ['prints', 'Footprints that wash away', 'A trail is pressed into fine sand. Each wash softens it until nothing is left.', 'steps'],
    ['halo', 'Dry halo around steps', 'Pressing on wet sand opens up the grains and drains the surface, so it flashes pale around your foot.', 'steps'],
    ['silt', 'Stirred-up sand', 'Fast water lifts sand off the bottom, clouds the shallows brown and settles when it slows.', 'shallow'],
  ]],
  ['Light and water', [
    ['tint', 'Depth color', 'Red light is absorbed first, so shallows stay clear and sandy while deep water goes blue-green.', 'wide'],
    ['bend', 'Refraction', 'The seabed is looked up along a bent ray, so it wobbles as waves pass over.', 'shallow'],
    ['caus', 'Caustics', 'Moving nets of sunlight focused on the seabed by the ripples above.', 'shallow'],
    ['refl', 'Sky reflection', 'Water mirrors more sky the lower you look across it.', 'low'],
    ['rrefl', 'Rock reflections', 'A short ray march across the height map finds rocks mirrored in the water and wet sand.', 'rocks'],
    ['glit', 'Sun glitter', 'Sharp flashes where tiny ripple faces line up with the sun.', 'sunward'],
    ['glow', 'Wave glow', 'Low sunlight passes through the thin top of a wave and lights it up green.', 'sunward'],
    ['rim', 'Rounded water edge', 'Surface tension gives the wash a small rounded front that catches light and drops a dark line.', 'close'],
    ['chop', 'Fine ripples', 'Two layers of small ripples ride on top of the simulated waves and move with the flow.', 'shallow'],
    ['shade', 'Rock shadows', 'Shadows are traced across the height map toward the sun, with softer edges farther from the rock.', 'rocks'],
  ]],
  ['Spray and drift', [
    ['rocks', 'Rocks in the wash', 'Water piles up in front of rocks, splits around them and leaves a wake behind.', 'rocks'],
    ['spray', 'Breaking spray', 'Droplets thrown off steep fronts, launched at the speed of the water under them.', 'surf'],
    ['splash', 'Rock splash', 'Each hit is measured by how fast the water drives into the rock. Hard hits throw up torn sheets, drops and mist, then white water runs back down.', 'hit'],
    ['mist', 'Sea mist', 'Fine spray hangs over the break and drifts inland.', 'surf'],
    ['drift', 'Driftwood and shells', 'Loose pieces float when the water is deep enough, drag when it is thin and get left on the sand.', 'edge'],
  ]],
];
const TECH = [];
METHODS.forEach((m, i) => TECH.push({ id: m[0], name: m[1], desc: m[2], cam: CAM[m[3]], group: 'What moves the water', method: i }));
LAYERS.forEach(([g, list]) => list.forEach((m) => TECH.push({ id: m[0], name: m[1], desc: m[2], cam: CAM[m[3]], group: g, layer: 0, on: true })));
const LAYER = TECH.filter((t) => t.method === undefined);
LAYER.forEach((t, i) => { t.layer = i; });
const BYID = Object.fromEntries(TECH.map((t) => [t.id, t]));
const BEACH = {   // sand color, what the water absorbs per metre, what it scatters back
  gold:  { sand: [.60, .445, .275], abs: [.50, .11, .085], scat: [.030, .150, .165] },
  coral: { sand: [.84, .79, .69], abs: [.52, .075, .050], scat: [.025, .210, .230] },
  black: { sand: [.105, .10, .105], abs: [.55, .16, .11], scat: [.018, .090, .115] },
  grey:  { sand: [.46, .42, .36], abs: [.62, .24, .24], scat: [.050, .095, .095] },
};
// Rough work per frame, used only for the order until this device has been timed. Counted from texture reads, passes and particle work.
const EST = { plane: .10, bands: .13, strip: .14, baked: .18, gerst: .22, curve: .28, wave: .32, parts: .6, lanes: .7, pipes: .8, swe: 1.1, flip: 3,
  sets: 0, cross: 0, surge: 0, bar: 0, rip: 0, cusps: 0, curl: .12, roller: .09, foam: .025, adv: .2, lace: .012, line: .03, streak: .06, strand: .07, thick: .09, fshad: .1, bubble: .015, fleck: .3,
  wet: .01, dark: .006, film: .04, soak: .05, marks: .061, rhomb: .08, ripple: .035, holes: .041, prints: .35, halo: .02, silt: .011, tint: .005, bend: .091, caus: .11, refl: .021, rrefl: .45, glit: .081, glow: .031, rim: .016, chop: .15, shade: .051,
  rocks: .31, spray: .25, splash: .32, mist: .19, drift: .13 };
