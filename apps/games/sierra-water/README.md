---
kind: effect
engine: three.js
---

# Sierra Water

A real-time river and lake for Three.js games. Follow a clear mountain stream into a pine-lined cove, paddle across a submerged gravel bar or watch a boat wake catch the evening sun. The same water field drives the moving bed, hull motion and surface shading.

![A wooden runabout crossing Mirror Lake at sunset](shots/evening.jpg)

[Try the interactive block on Patch](https://patch.gg/rehan/sierra-water) · [How the model works](MODEL.md) · [Credits](CREDITS.md)

## Follow the red boat

Choose **Drain the lake** or press **6**. A whirlpool forms in the old river channel and takes the red paper boat under. As the level drops, roofs, a bell tower and the old road emerge. The 23-second sequence includes the refill. Turn on **Sound** to hear the current build and recede.

Moving the lake slider pauses the sequence. In 3D, use **Follow** to return from the overhead view to the close-up. Press **Play** to continue. To try a different route with the red boat, choose **Race 1,000 boats** or press **7**.

## Play locally

Use Node 22.12 or newer and npm. The 3D view uses WebGL 2 and benefits from hardware acceleration. The example uses Three.js r180 and Vite. Everything needed at runtime ships with the build.

```sh
npm ci
npm run dev
```

Open the local address Vite prints. Use Node 24 or newer for `npm test` so the half-float tests can use `Float16Array`. Run `npm run build` then `npm run preview` to try the production build.

**Cast off** or press **W** to leave the mooring. The runabout cruises on its own once released. On Patch, use **Activity** below the water to change scenes. Tap **Sound** for stereo lake and kayak audio.

| Input | What happens |
| --- | --- |
| W / S or ↑ / ↓ | Speed up or brake. You can also hold Faster, Paddle or Brake |
| A / D or ← / → | Steer the runabout or kayak. Touch arrows work too |
| Drag, pinch or Shift + scroll | Look around and zoom the 3D camera. Scroll normally or swipe up over the water to reach the Patch activities |
| Tap the water | Make a ripple |
| 1–5 | Willow Cove, river mouth, open lake, kayak or runabout |
| 6 | Drain the lake. Follow the red boat into the whirlpool or drag toward Low or Full to set the water level |
| 7 | Race 1,000 paper boats. Use the arrows beside **Nudge red boat**, tap either side of the water or press ← / → |
| Space / V | Pause or play a time lapse or race. V switches between tracking and overhead cameras in 3D |
| WASD / Q and E | In the free views, move the camera and adjust height |
| T / R / M / H | Change light, restart the current activity, toggle sound or show the current hint |

The demo starts in 3D. On browsers with parallel shader compilation, the river starts with lighter shading and gains full detail as the GPU finishes. The water, boat and camera keep moving through the change. If a driver rejects the extra detail, you can keep playing in 3D.

If loading takes a while, choose **Keep waiting** or **Try lighter 3D**. Sierra automatically retries a failed WebGL startup or shader link once with smaller render targets. After that, check that your browser supports WebGL 2 and graphics acceleration is enabled, then use **Retry 3D**. During slow play, **Use lighter 3D** reduces resolution without restarting your activity. Only an explicit `?lite` link opens the [illustrated 2D version](src/lite.js).

For a release check, run `npm run build` and `pch check --seconds 45`. Inspect the last screenshot for live water and the boat controls. The opening lake image can appear before WebGL is ready. In `pch dev`, try casting off, moving the lake slider and steering the red boat. Audio is opt-in.

## Use the complete scene

Start with `src/`, `public/terrain/` and the notices in `LICENSE`, `CREDITS.md` and `licenses/`. Keep one copy of `three@0.180.0`. Keep the Vite worker import and serve the terrain folder beside your HTML entry point. The scene owns one full-window canvas, its camera, browser input and render passes. Create it once per page. Your game controls the animation clock.

```js
import {createSierra} from './src/sierra.js';

async function start() {
  const water = await createSierra(document.querySelector('canvas'));
  water.set({scene: 'cruise', light: 'dusk', wind: 85, flow: 60, clarity: 100});
  let previous;
  function draw(now) {
    const dt = previous === undefined ? 0 : (now - previous) / 1000;
    previous = now;
    water.frame(dt);
    requestAnimationFrame(draw);
  }
  requestAnimationFrame(draw);
}
start();
```

Size the canvas with CSS and set `touch-action: none` for touch gestures. See [demo.js](demo.js) for pointer input, camera presets, visibility and context recovery. The Patch integration lives in that entry point and [patch.json](patch.json). For a standalone integration, call the scene API directly.

| API | Meaning |
| --- | --- |
| `createSierra(canvas, {progress, worker, canDraw, signal, progressive, conserve})` | Returns a promise. Optional hooks report loading progress and gate warm-up draws. An abort signal can cancel startup. Pass `worker: false` to step all physics on the main thread. The demo uses `progressive: true` to start playing while the full shader compiles. Use `conserve: true` to stay in lighter 3D. |
| `set({scene, light, wind, flow, clarity, polar})` | Partial update. View options are `cove`, `inlet`, `lake`, `kayak`, `cruise`, `drain`, `race`. Choose `flow: 30` for the featured race. Light options are `morning`, `noon`, `dusk`. Wind is 0–150%, flow is 24–120 m³/s, clarity is 40–160%. |
| `frame(dt)` | Advance and draw once. Seconds are capped at 0.08 to bound recovery after a pause. |
| `ripple(u, v)` | Cast a ray through normalized canvas coordinates, measured from the top left. Returns whether it touched visible water. |
| `cast()` | Release the moored runabout in place, preserving the current camera. |
| `story` | Current activity or null. Use `story.pause(true)`, `story.reset()`, `story.setLevel(0.5)` in the lake or `story.nudge(-1)` during the race. |
| `recenter()` | Restore the current camera and boat to their starting pose. |
| `ctx` | Three.js scene, renderer, camera, solver and water passes for deeper integration. |

## Use just the current and bed

Copy the JavaScript modules under `src/` and import [hydro.js](src/hydro.js) directly. The solver runs without a canvas. Positive Z runs downstream. Distances are metres. The flow multiplier below is relative to 60 m³/s. A speed of one advances the bed by one model day per real second.

```js
import {createHydro} from './src/hydro.js';
import {center} from './src/world.js';

const river = createHydro({narrows: 'table'});
const sample = {};
river.update(1 / 8, {flow: 0.75, speed: 1, sediment: 1, erosion: true});
river.sample(center(143), 143, sample);
console.log(sample.vx, sample.vz, sample.depth, sample.gravel);
```

For a custom hull, look at the surface probes in [kayak.js](src/kayak.js). A probe combines the local stage, the hydraulic wave and `ctx.water.surfaceAt` for the wind and crest displacement. Reuse the same sample object across ticks.

![Quiet water entering the lake between granite and pines](shots/inlet.jpg)

## Tune the cost

The scene switches detail at launch based on screen size, browser capabilities and Patch quality. It follows device pixel ratio and reduces render resolution under sustained frame pressure. Try `?low` for the economy tier or `?high` for the full lake spectrum and hull reflections. Measure frame time on your target hardware before setting a quality budget.

## Licensing

Original source is under [MIT](LICENSE). Original art and captures are [CC BY 4.0](licenses/cc-by-4.0.txt). Poly Haven maps are CC0. Retain the [third-party notices and attribution](CREDITS.md). The official Patch messaging helper is for the demo page.
