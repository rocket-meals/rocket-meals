/**
 * check-endless-river.mjs – tests the endless river of the lake game in a real browser.
 *
 * Runs in CI (`.github/workflows/games-endless-river.yml`) and for agents after every change to the
 * endless engine (`sierra-addon/endless/`). It loads the built scene (`frontend/assets/sierra/sierra.html`)
 * and checks:
 * - the gliding camera builds the valley and the water around it,
 * - the kayak paddles on its own (no steering) for more than a kilometre, through chutes and over
 *   waterfalls, stepped by hand so the result does not depend on the speed of the machine:
 *   water lies under the kayak at every step, the river is deep enough, the kayak floats on the
 *   surface or falls freely over a waterfall, never sinks into the bed, keeps within the banks,
 *   keeps moving, and the chase camera stays above the water and glides without jolts,
 * - screenshots of a rapid and a waterfall, held still, for a look by a human.
 *
 *   node apps/games/scripts/build-sierra.mjs        (only after a change to the addon or Sierra)
 *   node apps/games/scripts/check-endless-river.mjs [--seed 3] [--metres 1300] [--out <dir>]
 *
 * Needs `playwright` from the root node_modules (run from the repo root). Exit code 1 on any failed
 * check or browser error. CHROMIUM_PATH: use a preinstalled browser.
 */
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCENE = resolve(HERE, '../frontend/assets/sierra/sierra.html');
const args = process.argv.slice(2);
const argValue = (name, fallback) => {
	const index = args.indexOf(name);
	return index >= 0 ? args[index + 1] : fallback;
};
const SEED = Number(argValue('--seed', '3'));
const METRES = Number(argValue('--metres', '1300'));
const OUT = resolve(argValue('--out', join(process.env.TMPDIR ?? '/tmp', 'games-endless-river')));

/** One step of the hand stepped run, in seconds, and the steps per call into the page. */
const STEP = 1 / 30;
const BATCH = 150;
/** At most this much simulated time: at the river's pace the run is far longer than needed. */
const MAX_SECONDS = 600;

/** Limits of the run, in metres. */
const LIMITS = {
	/** The water may be this shallow at the least: over the sill at the lip of a waterfall. */
	depth: 0.9,
	/** The kayak floats on the surface, its waves and the hull's heave included. */
	float: 0.6,
	/** The camera keeps at least this far above the water and the curtain of a waterfall. */
	clearance: 0.9,
	/** Largest change of the camera's vertical speed in one step (metres per step, per step). */
	jolt: 0.04,
	/** The kayak may reach this far over the edge of the water: its hull overlaps the bank a little. */
	bank: 0.6,
	/** Average speed over the run, in metres per second. */
	speed: 2.5,
};

const failures = [];
const check = (ok, message) => {
	console.log(`${ok ? 'OK  ' : 'FAIL'} ${message}`);
	if (!ok) failures.push(message);
};

const post = (page, message) => page.evaluate((data) => window.postMessage({ channel: 'games-host', type: 'endless', ...data }, '*'), message);

async function waitFor(page, test, seconds) {
	const until = Date.now() + seconds * 1000;
	while (Date.now() < until) {
		if (await page.evaluate(test)) return true;
		await page.waitForTimeout(500);
	}
	return false;
}

/** The gliding camera: valley and water are built around it. */
async function glide(page) {
	await post(page, { enabled: true, seed: SEED, distance: 60 });
	const built = await waitFor(page, () => window.gamesEndless?.active && window.gamesEndless.chunks >= 4 && window.gamesEndless.water >= 2, 60);
	const state = await page.evaluate(() => window.gamesEndless);
	check(built, `glide: valley and water are built (${state.chunks} ground pieces, ${state.water} water pieces)`);
}

/** The kayak paddles down the river without steering, stepped by hand. */
async function paddle(page) {
	await post(page, { enabled: true, seed: SEED, distance: 8, play: true, manual: true });
	check(await waitFor(page, () => Boolean(window.gamesEndless?.active && window.gamesEndless.probe), 60), 'paddle: the kayak is on the endless river');
	const probes = [];
	while (probes.length * STEP < MAX_SECONDS && (probes.at(-1)?.travelled ?? 0) < METRES) {
		probes.push(...(await page.evaluate(([dt, count]) => window.gamesEndlessStep(dt, count), [STEP, BATCH])));
	}
	const first = probes[0];
	const last = probes.at(-1);
	const seconds = probes.length * STEP;
	const travelled = last.travelled - first.travelled;
	check(last.travelled >= METRES, `paddle: the kayak travels ${travelled.toFixed(0)} m in ${seconds.toFixed(0)} s without steering`);
	check(travelled / seconds >= LIMITS.speed, `paddle: average speed ${(travelled / seconds).toFixed(1)} m/s (at least ${LIMITS.speed})`);
	const kinds = new Set(probes.map((probe) => probe.kind));
	check(kinds.has('chute'), `paddle: the run goes through rapids (${[...kinds].join(', ')})`);
	check(
		probes.some((probe) => probe.falling),
		'paddle: the run goes over a waterfall',
	);
	check(
		probes.some((probe) => probe.falls > 0),
		"paddle: Sierra's falling jets stand at the waterfalls",
	);
	const mean = (list) => list.reduce((sum, value) => sum + value, 0) / Math.max(1, list.length);
	const steep = mean(probes.filter((probe) => probe.kind === 'chute' && !probe.falling).map((probe) => probe.speed));
	const calm = mean(probes.filter((probe) => probe.slope < 0.02 && !probe.falling).map((probe) => probe.speed));
	check(steep >= calm + 1, `paddle: the steeper the river, the faster the kayak (${steep.toFixed(1)} m/s in rapids, ${calm.toFixed(1)} m/s on the flat)`);
	const swung = Math.max(...probes.map((probe) => Math.abs(probe.flow)));
	const turned = Math.max(...probes.map((probe) => Math.abs(probe.twist)));
	check(swung >= 0.5 && turned >= 0.05, `paddle: the water pushes the kayak aside and turns it (up to ${swung.toFixed(2)} m/s across, ${((turned * 180) / Math.PI).toFixed(1)}° turned)`);
	const worst = (name, value) =>
		probes.reduce((most, probe, index) => {
			const current = value(probe, index);
			return current > most.value ? { value: current, at: probe.travelled } : most;
		}, { value: -Infinity, at: 0, name });
	const uncovered = probes.filter((probe) => !probe.covered);
	check(uncovered.length === 0, `paddle: water lies under the kayak at every step (${uncovered.length} steps without, first at ${uncovered[0]?.travelled.toFixed(0) ?? '-'} m)`);
	const shallow = worst('depth', (probe) => -(probe.level - probe.bed));
	check(-shallow.value >= LIMITS.depth, `paddle: the river is at least ${LIMITS.depth} m deep under the kayak (least ${(-shallow.value).toFixed(2)} m at ${shallow.at.toFixed(0)} m)`);
	const sunk = worst('bed', (probe) => probe.bed - probe.y);
	check(sunk.value < 0, `paddle: the kayak never sinks into the bed (closest ${(-sunk.value).toFixed(2)} m above it)`);
	const floating = worst('float', (probe) => (probe.falling ? 0 : Math.abs(probe.y - probe.level)));
	check(floating.value <= LIMITS.float, `paddle: the kayak floats on the surface unless it falls (most ${floating.value.toFixed(2)} m off at ${floating.at.toFixed(0)} m)`);
	const outside = worst('bank', (probe) => Math.abs(probe.lateral) - probe.half);
	check(outside.value <= LIMITS.bank, `paddle: the kayak keeps within the banks (at most ${outside.value.toFixed(2)} m over the edge at ${outside.at.toFixed(0)} m)`);
	const low = worst('camera', (probe) => probe.cameraTop + LIMITS.clearance - probe.camera);
	check(low.value <= 0, `paddle: the camera stays above the water and the waterfalls (closest ${(LIMITS.clearance - low.value).toFixed(2)} m at ${low.at.toFixed(0)} m)`);
	const jolt = worst('jolt', (probe, index) => (index < 2 ? 0 : Math.abs(probe.camera - 2 * probes[index - 1].camera + probes[index - 2].camera)));
	check(jolt.value <= LIMITS.jolt, `paddle: the camera glides without jolts over rapids and steps (largest ${jolt.value.toFixed(4)} m per step² at ${jolt.at.toFixed(0)} m, limit ${LIMITS.jolt})`);
	return probes;
}

/** Steps the river by hand and gathers what the kayak did. */
async function ride(page, seconds) {
	const probes = [];
	while (probes.length * STEP < seconds) probes.push(...(await page.evaluate(([dt, count]) => window.gamesEndlessStep(dt, count), [STEP, Math.min(BATCH, Math.max(1, Math.round(seconds / STEP) - probes.length))])));
	return probes;
}

/** Puts the kayak at `distance` m and waits until the river stands. */
async function start(page, distance) {
	await post(page, { enabled: true, seed: SEED, distance, play: true, manual: true });
	await waitFor(page, () => Boolean(window.gamesEndless?.active && window.gamesEndless.probe), 60);
	await page.waitForTimeout(1500);
	await page.evaluate(() => window.gamesEndlessStep(1 / 30, 2));
}

const offCurrent = (probe) => Math.abs(Math.atan2(Math.sin(probe.yaw - probe.heading), Math.cos(probe.yaw - probe.heading)));

/**
 * Sierra's lake paddling on flowing water: a tap on Faster lets the kayak drift and the water turns
 * it, the kayak can turn right round and paddle slowly up the river, and brake back paddles until it
 * nearly stands.
 */
async function lakePaddling(page) {
	await start(page, 120);
	await page.keyboard.press('w');
	const drifting = await ride(page, 45);
	await page.keyboard.press('w');
	check(drifting.every((probe) => probe.drifting), `drift: a tap on Faster stops the paddling (${drifting.filter((probe) => probe.drifting).length} of ${drifting.length} steps drifting)`);
	const turned = Math.max(...drifting.map(offCurrent));
	check(turned >= 0.35, `drift: the river turns the drifting kayak on its own (up to ${((turned * 180) / Math.PI).toFixed(0)}° off the current)`);
	const carried = drifting.at(-1).travelled - drifting[0].travelled;
	check(carried > 45, `drift: the current carries the kayak on (${carried.toFixed(0)} m in 45 s)`);
	check(drifting.every((probe) => probe.covered && Math.abs(probe.lateral) - probe.half <= LIMITS.bank), 'drift: the drifting kayak stays on the water between the banks');
	// Steering while paddling: the stroke on the side of the turn takes longer (to go left the paddler
	// paddles more on the left), and the kayak turns that way.
	await start(page, 540);
	await page.keyboard.down('a');
	const sweeping = await ride(page, 4);
	await page.keyboard.up('a');
	const inside = sweeping.slice(30).filter((probe) => probe.blade === 1).length / Math.max(1, sweeping.length - 30);
	check(inside > 0.55, `sweep: steering left, the paddler strokes longer on the left (${(inside * 100).toFixed(0)}% of the time)`);
	// One second of steering, before the kayak has come right round.
	const swung = Math.atan2(Math.sin(sweeping[30].yaw - sweeping[0].yaw), Math.cos(sweeping[30].yaw - sweeping[0].yaw));
	check(swung > 0.2, `sweep: steering left turns the kayak to the left (${((swung * 180) / Math.PI).toFixed(0)}°)`);
	// A real kayak turns at most about 45 degrees a second, and needs a moment to get going.
	check(swung < 0.8, `sweep: the kayak turns like a real one, not on the spot (${((swung * 180) / Math.PI).toFixed(0)}° in the first second)`);
	// Calm water below the waterfall: turn round with the rudder, then paddle up the river.
	await start(page, 540);
	await page.keyboard.down('a');
	const turning = [];
	while (turning.length * STEP < 14 && !(turning.length && offCurrent(turning.at(-1)) > 2.95)) turning.push(...(await ride(page, 0.1)));
	await page.keyboard.up('a');
	const round = Math.max(...turning.map(offCurrent));
	check(round > 2.6, `upstream: the rudder turns the kayak right round (${((round * 180) / Math.PI).toFixed(0)}°)`);
	const seconds = turning.findIndex((probe) => offCurrent(probe) > Math.PI / 2) * STEP;
	check(seconds > 1.8, `upstream: turning takes time like a real kayak (${seconds.toFixed(1)} s to stand across the river)`);
	const up = await ride(page, 20);
	const facing = up.filter((probe) => offCurrent(probe) > 2.4).length / up.length;
	const gained = up[0].travelled - up.at(-1).travelled;
	check(facing > 0.6 && gained > 3, `upstream: paddling against the current the kayak gains slowly (${gained.toFixed(1)} m up the river in 20 s, ${(facing * 100).toFixed(0)}% facing upstream)`);
	// Brake: the paddler back paddles until the kayak nearly stands over the ground.
	await start(page, 540);
	await page.keyboard.down('s');
	const braking = await ride(page, 8);
	await page.keyboard.up('s');
	const still = braking.slice(-30).reduce((sum, probe) => sum + probe.speed, 0) / 30;
	check(still < 1.2, `brake: back paddling brings the kayak nearly to a stand in calm water (${still.toFixed(2)} m/s over the ground)`);
}

/** Screenshots of a rapid and a waterfall, the kayak held still on them. */
async function pictures(page, probes) {
	const find = (test) => probes.find(test)?.travelled;
	const places = [
		['rapid', (find((probe) => probe.kind === 'chute') ?? 0) + 15],
		['waterfall', (find((probe) => probe.kind === 'fall') ?? 0) - 2],
	].filter(([, distance]) => Number.isFinite(distance) && distance > 0);
	for (const [name, distance] of places) {
		await post(page, { enabled: true, seed: SEED, distance, play: true, hold: true });
		await page.waitForTimeout(5000);
		const path = join(OUT, `endless-${name}.png`);
		// SwiftShader on a CI runner can take long for one frame of the full scene: a missing picture is only a note, not a failed check.
		const taken = await page.screenshot({ path, timeout: 120000 }).then(() => true, (error) => {
			console.log(`NOTE screenshot ${name} skipped: ${error.message.split('\n')[0]}`);
			return false;
		});
		if (taken) console.log(`     screenshot ${path} (${distance.toFixed(0)} m)`);
	}
}

async function main() {
	if (!existsSync(SCENE)) throw new Error(`Missing ${SCENE}, run build-sierra.mjs first`);
	mkdirSync(OUT, { recursive: true });
	const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
	const page = await browser.newPage({ viewport: { width: 390, height: 760 } });
	const errors = [];
	page.on('pageerror', (error) => errors.push(error.message));
	page.on('console', (message) => {
		if (message.type() === 'error') errors.push(message.text());
	});
	await page.goto(`${pathToFileURL(SCENE).href}#quality=sharp`);
	await page.waitForFunction(() => Boolean(window.sierra), null, { timeout: 300000 });
	await page.evaluate(() => window.sierra.set({ scene: 'kayak' }));
	await page.waitForTimeout(2000);
	await glide(page);
	const probes = await paddle(page);
	await lakePaddling(page);
	await pictures(page, probes);
	await post(page, { enabled: false });
	await page.waitForTimeout(500);
	check(errors.length === 0, `no errors in the scene${errors.length ? `: ${errors.slice(0, 3).join(' | ')}` : ''}`);
	await browser.close();
	console.log(failures.length ? `\n${failures.length} check(s) failed` : '\nAll checks passed');
	process.exit(failures.length ? 1 : 0);
}

main().catch((error) => {
	console.error(error);
	process.exit(1);
});
