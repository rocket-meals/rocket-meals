# What moves the water

One coordinate system links the terrain, current, floating objects and GPU water mesh. The valley is fictional. The parameters target gameplay and have no site calibration.

## Current and sediment

The centreline, half-width and reference elevation come from [world.js](src/world.js). The hydraulic grid has 44 cells across each of 460 one-metre reaches. Positive Z points downstream. The last reaches widen into the lake. Narrow cells beside a boulder can carry a fast jet even when the section average is slow.

[The solver](src/hydro.js) routes a prescribed discharge through each section, splits the flow by conveyance and smooths adjacent streamlines. The depth-averaged field advances at 8 Hz. Contact probes interpolate successive states between ticks to keep the blade and foam in phase. The render clock can run independently. The worker computes a forecast and the main thread can take a local step if that forecast is late.

Bed transport has its own clock. The default speed represents one model day per second of play. The three representative diameters are 0.041 mm for silt, 0.46 mm for sand and 15 mm for gravel. Transport and settling update each grain inventory. `sim.stats` and `sim.grains` expose the sediment accounting. Set `erosion: false` in the solver options passed to `update` to preserve the bed while waves continue.

The optional [bedload](src/bedload.js) branch moves sand and gravel along the bed using a surface-mixture closure based on Wilcock and Kenworthy (2002). Each substep is limited by available stock and downstream travel. Coarse transport, bank failure and layered strata are opt-in experiments. The block uses the ordinary bed solver.

## Lake, shoreline and boats

- [Water](src/water.js) combines the hydraulic displacement, local wave packets, wind-driven ripples, shoreline attenuation and contact waves. [Shoaling](src/shoal.js) and [lake swell](src/lake-swell.js) resolve more detail on the high tier.
- [Boat physics](src/kayak.js) samples near the bow, stern and sides as well as near the hull centre. Separated heights drive damped pitch, roll and vertical motion. The mooring fixes the horizontal position and heading while those responses continue.
- [The render passes](src/stage.js) draw terrain behind the water and a reflected view of the scene. The high tier isolates the moving boat for its own reflected pass. The shader combines the refracted bed with Fresnel reflection. [Optical coefficients](src/lake-optics.js) approximate spectral absorption with three bands. The angular split of scattered light is an estimate.
- [The audio field](src/audio.js) synthesizes stream, wind, hull, paddle and environmental sounds. It runs only after sound is enabled.

## Scope and approximations

The river follows a fixed planform with an evolving bed and a prescribed base water profile. Fast surface features and bubbles use local models. A whole-valley three-dimensional fluid solve would have a different cost and different error bounds.

Upstream modules are included so the valley and its flow can be reused together. The camera presets stay on the quiet river and lake. The block uses the sampled [Narrows response](src/narrows-response.js), derived from steady runs over the original bed at several flow rates. For the live local finite-volume tile, construct the solver with `narrows: true`. Extrapolation to different boulder layouts calls for a new bake.

The optional [plunge grid](src/plunge.js) models circulation near jet impacts with a small volume grid. Y velocity points upward. [Jet stress](src/jet-stress.js) uses an approximate developed planar jet width. The textured foam and spray represent appearance. They cannot measure local air volume fraction.

## Rebuild assets after changing the valley

The repository includes the baked files. The following tools are optional.

| Tool | Output and requirements |
| --- | --- |
| `node tools/rock-shade.mjs` | Rebuild the occlusion maps from the terrain and boulders with FFmpeg. |
| `node tools/forest-atlas.cjs` | Draw the foliage atlas with `@napi-rs/canvas@0.1.100`. |
| `python3 tools/foam_field.py` | Generate a seeded foam data texture with NumPy, SciPy and FFmpeg. |
| `node tools/narrows-start.mjs` | Compute the fine channel grid's initial state. |
| `node tools/narrows-response.mjs` | Rebuild the sampled response after preparing that initial state. |

Run `npm test` after a change. The suite exercises sediment budgets, shoreline clearance, wake geometry, optical terms and moored hull response. Review the affected cameras on the target device too.

## Drawdown and refill

[The reservoir](src/reservoir.js) integrates positive water depth over each triangular patch of the lakebed, including partially flooded triangles. A table of stored volume versus depth supports an outlet law of `Q = Cd A sqrt(2 g H)`. Draining the basin through the model outlet takes roughly 1.8 hours. The scene compresses that interval into 11 seconds. Refill uses an eased volume curve. This is a level-pool approximation with a tapered inlet and a separate remnant channel. The model does not solve a collapsing flow front or account for the volume of individual buildings.

### Whirlpool

The outlet sits in the drowned river channel, east of the village. [The flow model](src/vortex-flow.js) assigns the surface layer an inward speed `A r / (r² + b)` and a tangential speed `K r / (r² + b)` near the outlet. Here `A = 8.3 m²/s`, `K = 27.4 m²/s` and `b = 4.35 m²`. The finite core bounds both velocities. Integrating the opening of the gate gives a local clock. For a floating parcel, `r²/2 + b log(r)` decreases linearly on that clock and `theta + (K/A) log(r)` stays constant. This lets the red boat and branches retrace their paths when you move the slider backwards.

The [water shader](src/vortex-shader.js) depresses the surface by up to 10.4 metres, changes its normal and transports foam around the moving centre. [Extra triangles](src/vortex-mesh.js) resolve the steep walls near the eye, with a wider spacing on mobile. [The floating objects](src/vortex-drift.js) sample the same surface to pitch and roll with it. The lighter illustrated fallback projects the red boat along the same spiral in 2D.

The local funnel uses a pressure-inspired profile with travelling ripples and a finite central depression. The time lapse controls the mean water level separately. The volume readout comes from the level-pool calculation and excludes that local deformation. The sequence is a game approximation, with accelerated drainage, separately timed circulation and an authored refill. It does not simulate a three-dimensional drain pipe or predict a real dam release.

## Paper boat race

[The 60 Hz race solver](src/regatta-flow.js) samples the river velocity and local turning rate at each hull. Keel contacts, bank clearance, buoyancy, pressure and a player-controlled lateral impulse affect the red boat. A spatial hash limits contact checks to nearby hulls. Finishing order uses interpolated bow crossings, even if two boats cross between consecutive display frames. The initial seed and lane are reproducible. A different flow or a nudge can change the result. [Folded paper geometry](src/regatta-boats.js) is instanced across the fleet.

## Field sound

The kayak gates the catch and release on measured blade immersion, with separate thresholds to prevent chatter. A shuffled set of recordings gives each stroke a different texture. Hull speed, blade position and camera bearing affect the gain and stereo image. [Recording notes](WATER-AUDIO.md) describe the sources and extraction. The 2D fallback uses its illustrated paddle phase.

[The whirlpool sound](src/vortex-audio.js) follows the gate, the position of the eye and the camera. Pausing the story, muting the sound or leaving the activity fades the vortex out.
