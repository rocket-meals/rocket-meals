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
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.ttf': 'font/ttf', '.ico': 'image/x-icon', '.json': 'application/json', '.svg': 'image/svg+xml' };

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

/** Lake: scene renders, dragging steers, controls fade out and come back, settings and back button work. */
async function checkLake(browser, base, shots) {
	const LAKE_VIEWPORTS = [
		{ name: 'phone', width: 390, height: 844 },
		{ name: 'landscape', width: 844, height: 390 },
		{ name: 'tablet', width: 1024, height: 768 },
	];
	for (const viewport of LAKE_VIEWPORTS) {
		const context = await browser.newContext({ viewport, deviceScaleFactor: 2, locale: 'de-DE', colorScheme: 'dark' });
		const page = await context.newPage();
		const errors = [];
		page.on('pageerror', (error) => errors.push(error.message));
		page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
		const label = `lake-${viewport.name}`;

		await page.goto(base);
		await page.getByText(/^(Spielen|Play)$/).nth(1).click();
		await page.waitForSelector('[data-testid="lake-scene"]', { timeout: 15000 });
		check(new URL(page.url()).pathname === '/lake', `${label}: play button opens /lake (${page.url()})`);
		check((await visibleOpacity(page, '[data-testid="lake-back"]')) > 0.9, `${label}: controls visible at start`);
		await page.waitForTimeout(1200);
		shots.push(await screenshot(page, `${label}-1-controls`));

		const center = { x: viewport.width / 2, y: viewport.height / 2 };
		await page.mouse.move(center.x, center.y);
		await page.mouse.down();
		// Checked on touch down: the software WebGL of headless Chromium is so slow that the 3.5 s
		// fade can already run out during the drag itself.
		check((await visibleOpacity(page, '[data-testid="lake-back"]')) > 0.9, `${label}: controls visible when dragging starts`);
		await page.mouse.move(center.x - 160, center.y + 60, { steps: 12 });
		await page.mouse.up();
		await page.waitForTimeout(800);
		shots.push(await screenshot(page, `${label}-2-steered`));

		await page.waitForTimeout(4200);
		check((await visibleOpacity(page, '[data-testid="lake-back"]')) < 0.05, `${label}: controls fade out without touches`);
		shots.push(await screenshot(page, `${label}-3-hidden`));

		await page.mouse.click(center.x, center.y);
		await page.waitForTimeout(400);
		check((await visibleOpacity(page, '[data-testid="lake-back"]')) > 0.9, `${label}: a touch brings the controls back`);

		await page.locator('[data-testid="lake-settings"]').click();
		await page.getByText('Tageszeit').first().waitFor({ timeout: 5000 });
		check((await page.getByText('Fahrzeug').count()) > 0, `${label}: settings show time of day and vehicle`);
		await page.getByText('Nacht', { exact: true }).click();
		await page.getByText('Motorboot', { exact: true }).click();
		shots.push(await screenshot(page, `${label}-4-settings`));
		await page.locator('#modal-close-button').first().click();
		await page.waitForTimeout(1500);
		await page.mouse.click(center.x, center.y);
		await page.locator('[data-testid="lake-faster"]').click();
		await page.locator('[data-testid="lake-faster"]').click();
		await page.waitForTimeout(2500);
		shots.push(await screenshot(page, `${label}-5-night-motorboat`));

		await page.locator('[data-testid="lake-back"]').click();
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
	const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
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

				// Every clue (camera and witnesses) is listed right away, each with a picture
				check((await page.locator('[data-testid^="lineup-clue-"]').count()) === 7, `${label}: all seven clues visible`);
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
