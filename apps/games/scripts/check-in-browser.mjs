/**
 * check-in-browser.mjs – plays the games app in a real browser and takes screenshots.
 *
 * Meant for AI agents and humans after every change to a game: it proves the app still starts,
 * every route opens, the lineup game can be played to the end (lost and won), the lake game
 * steers, hides and shows its controls and changes its settings, and it stores
 * screenshots that must be looked at (see the checklist in apps/games/README.md).
 *
 *   yarn workspace games export:web
 *   node apps/games/scripts/check-in-browser.mjs [--cases 4] [--out <dir>] [--games lineup,lake]
 *
 * Needs `playwright` from the root node_modules (run from the repo root). Exit code 1 on any
 * failed check or browser error.
 */
import { createReadStream, existsSync, mkdirSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const HERE = dirname(fileURLToPath(import.meta.url));
const DIST = resolve(HERE, '../frontend/dist');
const STORAGE_KEY = 'kv:app_storage.db:games-lineup-current-case.json';
const args = process.argv.slice(2);
const argValue = (name, fallback) => {
	const index = args.indexOf(name);
	return index >= 0 ? args[index + 1] : fallback;
};
const CASES = Number(argValue('--cases', '3'));
const GAMES = argValue('--games', 'lineup,lake').split(',');
const OUT = resolve(argValue('--out', join(process.env.TMPDIR ?? '/tmp', 'games-browser-check')));

/** Tall viewports: element screenshots must not be covered by the sticky header. Only the width matters for the layout. */
const VIEWPORTS = [
	{ name: 'phone', width: 390, height: 2600 },
	{ name: 'small', width: 320, height: 2600 },
	{ name: 'tablet', width: 1024, height: 2600 },
];
const MIME = { '.html': 'text/html', '.webp': 'image/webp', '.mp3': 'audio/mpeg', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.ttf': 'font/ttf', '.ico': 'image/x-icon', '.json': 'application/json', '.svg': 'image/svg+xml' };

const failures = [];
const check = (ok, message) => {
	console.log(`${ok ? 'OK  ' : 'FAIL'} ${message}`);
	if (!ok) failures.push(message);
};

/** Serves the web export like a static host: `/lineup` → `lineup/index.html` or `lineup.html`. */
function serve() {
	const server = createServer((request, response) => {
		const path = decodeURIComponent(new URL(request.url, 'http://x').pathname);
		const candidates = [join(DIST, path), join(DIST, path, 'index.html'), join(DIST, `${path}.html`), join(DIST, 'index.html')];
		const file = candidates.find((candidate) => existsSync(candidate) && statSync(candidate).isFile());
		response.writeHead(200, { 'Content-Type': MIME[extname(file)] ?? 'application/octet-stream' });
		createReadStream(file).pipe(response);
	});
	return new Promise((done) => server.listen(0, () => done(server)));
}

async function screenshot(page, name, selector) {
	const path = join(OUT, `${name}.png`);
	if (selector) {
		await page.locator(selector).first().screenshot({ path });
	} else {
		await page.screenshot({ path, fullPage: true });
	}
	return path;
}

/** Multiplied opacity of an element and its ancestors, the lake fades its controls via a parent. */
async function visibleOpacity(page, selector) {
	return page.locator(selector).first().evaluate((element) => {
		const state = { opacity: 1, node: element };
		while (state.node) {
			state.opacity *= Number(getComputedStyle(state.node).opacity);
			state.node = state.node.parentElement;
		}
		return state.opacity;
	});
}

/** Lake: Sierra Water loads, controls fade out and come back with a touch, settings change the scene, shore ride and map, graphics reload, back returns. */
async function checkLake(browser, base, shots) {
	const LAKE_VIEWPORTS = [
		{ name: 'phone', width: 390, height: 844 },
		{ name: 'landscape', width: 844, height: 390 },
		{ name: 'tablet', width: 1024, height: 768 },
	];
	for (const viewport of LAKE_VIEWPORTS) {
		// Scale 1: the software WebGL of headless Chromium is slow, at scale 2 the 3.5 s fade can run out between two steps.
		const context = await browser.newContext({ viewport, deviceScaleFactor: 1, locale: 'de-DE', colorScheme: 'dark' });
		const page = await context.newPage();
		const errors = [];
		page.on('pageerror', (error) => errors.push(error.message));
		page.on('console', (message) => message.type() === 'error' && !message.text().includes('404') && errors.push(message.text()));
		const label = `lake-${viewport.name}`;

		await page.goto(base);
		await page.getByText(/^(Spielen|Play)$/).nth(1).click();
		await page.waitForSelector('[data-testid="lake-scene"]', { timeout: 15000 });
		check(new URL(page.url()).pathname === '/lake', `${label}: play button opens /lake (${page.url()})`);
		await page.waitForSelector('[data-testid="lake-loading"]', { state: 'detached', timeout: 90000 });
		check(true, `${label}: Sierra Water reports ready`);
		check((await visibleOpacity(page, '[data-testid="lake-back"]')) > 0.9, `${label}: controls visible at start`);
		await page.waitForTimeout(1500);
		shots.push(await screenshot(page, `${label}-1-start`));

		const scene = page.frameLocator('[data-testid="lake-scene"]');
		await page.waitForTimeout(4500);
		check((await visibleOpacity(page, '[data-testid="lake-back"]')) < 0.05, `${label}: buttons fade out without touches`);
		check(await scene.locator('html').evaluate((html) => html.classList.contains('games-ui-hidden')), `${label}: Sierra's controls fade out too`);
		shots.push(await screenshot(page, `${label}-2-hidden`));

		const center = { x: viewport.width / 2, y: viewport.height / 2 };
		await page.mouse.move(center.x, center.y);
		await page.mouse.down();
		await page.mouse.move(center.x - 120, center.y + 40, { steps: 8 });
		await page.mouse.up();
		await page.waitForTimeout(600);
		const opacityAfterDrag = await visibleOpacity(page, '[data-testid="lake-back"]');
		check(opacityAfterDrag > 0.9, `${label}: dragging brings the controls back (${opacityAfterDrag.toFixed(2)})`);
		// Sierra's controls follow the app's buttons. The message to the iframe waits for a frame of the
		// slow software WebGL and the fade may already run again, so poll until both agree.
		const follows = { value: false };
		for (const attempt of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) {
			const buttonsShown = (await visibleOpacity(page, '[data-testid="lake-back"]')) > 0.5;
			const sierraShown = !(await scene.locator('html').evaluate((html) => html.classList.contains('games-ui-hidden')));
			follows.value = buttonsShown === sierraShown;
			if (follows.value || attempt === 10) break;
			await page.waitForTimeout(300);
		}
		check(follows.value, `${label}: Sierra's controls follow the app's buttons`);

		await page.mouse.click(center.x, center.y);
		await page.locator('[data-testid="lake-settings"]').click({ timeout: 5000 });
		await page.getByText('Tageszeit').first().waitFor({ timeout: 5000 });
		check((await page.getByText('Aktivität', { exact: true }).count()) > 0, `${label}: settings show activity and time of day`);
		await page.getByText('Kajak paddeln', { exact: true }).click();
		await page.getByText('Mittag', { exact: true }).click();
		shots.push(await screenshot(page, `${label}-3-settings`));
		await page.locator('#modal-close-button').first().click();
		await page.waitForTimeout(6000);
		await page.mouse.click(center.x, center.y);
		await page.waitForTimeout(500);
		shots.push(await screenshot(page, `${label}-4-kayak-noon`));

		// Shore ride and map: the switch turns the autopilot on, the map opens in the scene and keeps the buttons.
		check((await scene.locator('html').evaluate(() => document.location.hash)) === '#quality=sharp', `${label}: scene loads with sharp graphics by default`);
		await page.mouse.click(center.x, center.y);
		await page.locator('[data-testid="lake-settings"]').click({ timeout: 5000 });
		await page.getByText('Am Ufer entlang fahren', { exact: true }).click();
		await page.getByText('Grafik', { exact: true }).first().waitFor({ timeout: 5000 });
		shots.push(await screenshot(page, `${label}-5-settings-ride`));
		await page.getByText('Karte anzeigen', { exact: true }).click();
		await scene.locator('#games-map.open').waitFor({ timeout: 10000 });
		await page.waitForTimeout(4500);
		check((await visibleOpacity(page, '[data-testid="lake-back"]')) > 0.9, `${label}: buttons stay while the map is open`);
		shots.push(await screenshot(page, `${label}-6-map`));
		await scene.locator('.games-map-close').click();
		await scene.locator('#games-map.open').waitFor({ state: 'detached', timeout: 5000 }).catch(() => undefined);
		check((await scene.locator('#games-map.open').count()) === 0, `${label}: the map closes`);

		if (viewport.name === 'phone') {
			// Endless river run: the endless engine with the kayak instead of the lake.
			await page.mouse.click(center.x, center.y);
			await page.locator('[data-testid="lake-settings"]').click({ timeout: 5000 });
			await page.getByText('Endlose Flussabfahrt', { exact: true }).click();
			await page.locator('#modal-close-button').first().click();
			const river = { on: false };
			for (const attempt of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) {
				river.on = await scene.locator('html').evaluate(() => Boolean(window.gamesEndless?.active && window.gamesEndless.play));
				if (river.on || attempt === 10) break;
				await page.waitForTimeout(500);
			}
			check(river.on, `${label}: the river run puts the kayak on the endless river`);
			const riverStart = await scene.locator('html').evaluate(() => window.gamesEndless.metres);
			await page.waitForTimeout(5000);
			const riverLater = await scene.locator('html').evaluate(() => window.gamesEndless);
			check(riverLater.metres > riverStart, `${label}: the kayak travels down the river (${riverStart.toFixed(0)} m to ${riverLater.metres.toFixed(0)} m)`);
			check(riverLater.chunks >= 4, `${label}: the valley is built around the kayak (${riverLater.chunks} pieces)`);
			await page.mouse.click(center.x, center.y);
			await page.waitForTimeout(500);
			shots.push(await screenshot(page, `${label}-7-river`));
			// The camera looks down the river and turns round only on the view button.
			await page.mouse.click(center.x, center.y);
			await page.locator('[data-testid="lake-river-view"]').click({ timeout: 5000 });
			await page.waitForTimeout(2500);
			check(await scene.locator('html').evaluate(() => window.gamesEndless.upstream === true), `${label}: the view button turns the camera up the river`);
			await page.mouse.click(center.x, center.y);
			await page.waitForTimeout(500);
			shots.push(await screenshot(page, `${label}-7b-river-upstream`));
			await page.mouse.click(center.x, center.y);
			await page.locator('[data-testid="lake-river-view"]').click({ timeout: 5000 });
			await page.waitForTimeout(2500);
			check(await scene.locator('html').evaluate(() => window.gamesEndless.upstream === false), `${label}: the view button turns the camera back down the river`);

			// River run with gates: Sierra's own kayak course from the top of the valley, next to the endless one.
			await page.mouse.click(center.x, center.y);
			await page.locator('[data-testid="lake-settings"]').click({ timeout: 5000 });
			await page.getByText('Flussabfahrt mit Toren', { exact: true }).click();
			await page.locator('#modal-close-button').first().click();
			const gates = { state: null };
			for (const attempt of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) {
				gates.state = await scene.locator('html').evaluate(() => {
					const game = window.sierra?.ctx?.game;
					return { endless: Boolean(window.gamesEndless?.active), racing: Boolean(game?.active && !game.lake), z: game?.boat?.position.z ?? 0 };
				});
				if ((gates.state.racing && !gates.state.endless) || attempt === 10) break;
				await page.waitForTimeout(500);
			}
			check(gates.state.racing && !gates.state.endless, `${label}: the run with gates puts the kayak on Sierra's own river (z ${gates.state.z.toFixed(0)})`);
			check(gates.state.z < -150, `${label}: the run with gates starts at the top of the valley (z ${gates.state.z.toFixed(0)})`);
			await page.mouse.click(center.x, center.y);
			await page.waitForTimeout(1500);
			shots.push(await screenshot(page, `${label}-8-gates`));

			// A new graphics quality loads the scene again with the quality in its url.
			await page.mouse.click(center.x, center.y);
			await page.locator('[data-testid="lake-settings"]').click({ timeout: 5000 });
			await page.getByText('Flüssig (wie bisher)', { exact: true }).click();
			await page.locator('#modal-close-button').first().click();
			await page.waitForSelector('[data-testid="lake-loading"]', { state: 'detached', timeout: 120000 });
			const hash = await page.frameLocator('[data-testid="lake-scene"]').locator('html').evaluate(() => document.location.hash);
			check(hash === '#quality=smooth', `${label}: new graphics quality reloads the scene (${hash})`);
		}

		await page.mouse.click(center.x, center.y);
		await page.locator('[data-testid="lake-back"]').click({ timeout: 5000 });
		await page.waitForTimeout(800);
		check(new URL(page.url()).pathname === '/', `${label}: back button returns to the collection`);
		check(errors.length === 0, `${label}: no browser errors${errors.length ? `: ${errors.slice(0, 3).join(' | ')}` : ''}`);
		await context.close();
	}
}

async function main() {
	if (!existsSync(join(DIST, 'index.html'))) {
		console.error('No web export found. Run: yarn workspace games export:web');
		process.exit(1);
	}
	mkdirSync(OUT, { recursive: true });
	const server = await serve();
	const base = `http://localhost:${server.address().port}`;
	// CHROMIUM_PATH: use a preinstalled browser when the Playwright download does not match.
	const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
	const shots = [];

	for (const viewport of GAMES.includes('lineup') ? VIEWPORTS : []) {
		const context = await browser.newContext({ viewport, deviceScaleFactor: 2, locale: 'de-DE', colorScheme: 'dark' });
		const page = await context.newPage();
		const errors = [];
		page.on('pageerror', (error) => errors.push(error.message));
		page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));

		// Collection and play button (native bug: relative route ended on "Unmatched Route")
		await page.goto(base);
		await page.getByText(/^(Spielen|Play)$/).first().click();
		await page.waitForSelector('[data-testid="lineup-scene"]', { timeout: 15000 });
		check(new URL(page.url()).pathname === '/lineup', `${viewport.name}: play button opens /lineup (${page.url()})`);
		check((await page.getByText('Unmatched Route').count()) === 0, `${viewport.name}: no unmatched route`);

		// Menu routes
		for (const route of ['/lineup/rules', '/lineup/stats', '/']) {
			await page.goto(base + route);
			await page.waitForTimeout(800);
			check((await page.getByText(/Unmatched Route|could not be found/).count()) === 0, `${viewport.name}: ${route} opens`);
		}

		for (const difficulty of ['Leicht', 'Mittel', 'Schwer']) {
			for (const index of Array.from({ length: viewport.name === 'phone' ? CASES : 1 }, (_, i) => i)) {
				await page.goto(`${base}/lineup`);
				await page.waitForSelector('[data-testid="lineup-scene"]');
				await page.getByRole('button', { name: difficulty, exact: true }).click();
				await page.getByText('Neuer Fall', { exact: true }).last().click();
				await page.waitForTimeout(600);
				const label = `${viewport.name}-${difficulty.toLowerCase()}-${index + 1}`;
				shots.push(await screenshot(page, `${label}-lineup`, '[data-testid="lineup-scene"]'));

				// Tap cycle: rule out, select, reset
				const first = page.locator('[data-testid="lineup-suspect-A"]');
				await first.click();
				check((await page.getByText(/Noch \d+ von \d+/).first().innerText()).startsWith('Noch ' + ((await page.locator('[data-testid^="lineup-suspect-"]').count()) - 1)), `${label}: first tap rules out`);
				if (index === 0) shots.push(await screenshot(page, `${label}-ruled-out`, '[data-testid="lineup-scene"]'));
				await first.click();
				check((await first.getAttribute('aria-selected')) === 'true' || (await page.getByText(/beschuldigen/i).count()) > 0, `${label}: second tap selects`);
				await first.click();

				// Only the needed clues (camera and witnesses) are listed right away, each with a picture
				const clueCount = await page.locator('[data-testid^="lineup-clue-"]').count();
				const [minClues, maxClues] = { Leicht: [3, 3], Mittel: [3, 4], Schwer: [4, 5] }[difficulty];
				check(clueCount >= minClues && clueCount <= maxClues, `${label}: ${minClues} to ${maxClues} clues listed (${clueCount})`);
				if (index === 0) {
					for (const clueIndex of [0, 1, 2]) shots.push(await screenshot(page, `${label}-clue-${clueIndex + 1}`, `[data-testid^="lineup-clue-"] >> nth=${clueIndex}`));
				}

				// Lose once with suspect A (unless A is the culprit), then replay the same case and win
				await first.click();
				await first.click();
				await page.getByText(/beschuldigen/i).first().click();
				await page.waitForSelector('[data-testid^="lineup-result-"]');
				const culprit = await page.locator('[data-testid^="lineup-culprit-"]').getAttribute('data-testid');
				const letter = culprit?.slice('lineup-culprit-'.length);
				check(Boolean(letter), `${label}: result names the culprit (${letter})`);
				if (index === 0) shots.push(await screenshot(page, `${label}-result`));

				await page.evaluate((key) => {
					const stored = JSON.parse(localStorage.getItem(key));
					localStorage.setItem(key, JSON.stringify({ ...stored, accusedId: null, selectedId: null, excludedIds: [] }));
				}, STORAGE_KEY);
				await page.reload();
				await page.waitForSelector('[data-testid="lineup-scene"]');
				await page.locator(`[data-testid="lineup-suspect-${letter}"]`).click();
				await page.locator(`[data-testid="lineup-suspect-${letter}"]`).click();
				await page.getByText(/beschuldigen/i).first().click();
				check((await page.locator('[data-testid="lineup-result-solved"]').count()) === 1, `${label}: accusing the culprit solves the case`);
			}
		}
		check(errors.length === 0, `${viewport.name}: no browser errors${errors.length ? `: ${errors.slice(0, 3).join(' | ')}` : ''}`);
		await context.close();
	}

	if (GAMES.includes('lake')) await checkLake(browser, base, shots);

	await browser.close();
	server.close();
	console.log(`\nScreenshots (${shots.length}) in ${OUT}`);
	console.log('Now LOOK at them, checklist in apps/games/README.md.');
	if (failures.length) {
		console.log(`\n${failures.length} check(s) failed`);
		process.exit(1);
	}
}

main().catch((error) => {
	console.error(error);
	process.exit(1);
});
