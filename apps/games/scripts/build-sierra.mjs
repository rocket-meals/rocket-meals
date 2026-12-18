/**
 * build-sierra.mjs – builds "Sierra Water" (MIT / CC BY 4.0, @rehan, https://patch.gg/rehan/sierra-water)
 * from `apps/games/sierra-water` into ONE self contained HTML file for the lake game:
 *
 *   apps/games/frontend/assets/sierra/sierra.html
 *
 * One file, because the native app loads it from a file:// URI in a WebView, where module scripts,
 * workers and textures from sibling files are not reliably allowed. Everything is inlined: the
 * JavaScript (as one module), the bed worker (as an inline worker), the CSS, the textures of
 * `public/terrain` (through the `globalThis.sierraMaps` hook Sierra already offers) and the sounds.
 *
 * The source in `apps/games/sierra-water` stays unchanged. A small bridge script is added on top:
 * it reports touches to the app (so the app can show its controls) and fades Sierra's own controls
 * when the app hides its controls. The app talks to Sierra through Sierra's own embedding protocol
 * (`patch-block.js`: hello, set, trigger).
 *
 *   cd apps/games/sierra-water && npm ci
 *   node apps/games/scripts/build-sierra.mjs
 */
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const SIERRA = resolve(HERE, '../sierra-water');
const OUT_DIR = resolve(HERE, '../frontend/assets/sierra');
const OUT_FILE = join(OUT_DIR, 'sierra.html');
const TMP = resolve(SIERRA, 'node_modules/.games-build');
const MIME = { '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.mp3': 'audio/mpeg' };

const dataUrl = (path) => `data:${MIME[extname(path)] ?? 'application/octet-stream'};base64,${readFileSync(path).toString('base64')}`;

/**
 * Talks to the app: touches show the app's controls, `ui` messages fade Sierra's own controls with
 * them, `layout` moves Sierra's sound button below the app's buttons in the top corners.
 */
const BRIDGE = `
<style>
#gameplay,#simple,#restore{transition:opacity .35s ease}
html.games-ui-hidden :is(#gameplay,#simple,#restore){opacity:0;pointer-events:none}
html.games-ui-hidden #gameplay *{pointer-events:none!important}
body.framed canvas{touch-action:none!important}
html{--games-top:0px}
#listen{top:calc(var(--games-top) + 66px)!important;left:12px!important;right:auto!important}
body[data-ready]:not([data-story]) #simple{top:calc(var(--games-top) + 118px)!important;left:12px!important;right:auto!important;bottom:auto!important}
</style>
<script>
(function () {
	const host = window.parent !== window ? window.parent : null;
	const tell = function (type) { if (host) host.postMessage({ channel: 'games-host', type: type }, '*'); };
	// Every touch counts, also a long drag: moves are reported at most every 400 ms.
	const lastMove = { time: 0 };
	['pointerdown', 'pointerup', 'keydown', 'wheel'].forEach(function (name) {
		window.addEventListener(name, function () { tell('interaction'); }, { capture: true, passive: true });
	});
	window.addEventListener('pointermove', function (event) {
		if (!event.buttons && event.pointerType === 'mouse') return;
		const now = Date.now();
		if (now - lastMove.time < 400) return;
		lastMove.time = now;
		tell('interaction');
	}, { capture: true, passive: true });
	// Sierra's hints point to Patch's activity picker below the frame, in the app the settings button replaces it.
	const fixHint = function () {
		const hint = document.getElementById('hint');
		if (!hint) return;
		const text = hint.textContent || '';
		const fixed = text === 'Swipe up for activities' ? 'Drag to look · Tap for ripples' : text.split(' · Scroll down for activities').join('');
		if (fixed !== text) hint.textContent = fixed;
	};
	document.addEventListener('DOMContentLoaded', function () {
		const hint = document.getElementById('hint');
		if (hint) new MutationObserver(fixHint).observe(hint, { childList: true, characterData: true, subtree: true });
	});
	window.addEventListener('message', function (event) {
		const message = event.data;
		if (!message || message.channel !== 'games-host') return;
		if (message.type === 'ui') document.documentElement.classList.toggle('games-ui-hidden', !message.visible);
		// The app's own buttons sit in the top corners, Sierra's sound button goes below them.
		if (message.type === 'layout' && typeof message.top === 'number') document.documentElement.style.setProperty('--games-top', message.top + 'px');
	});
})();
</script>
`;

async function main() {
	const vite = await import(pathToFileURL(join(SIERRA, 'node_modules/vite/dist/node/index.js')).href);
	rmSync(TMP, { recursive: true, force: true });
	await vite.build({
		root: SIERRA,
		configFile: false,
		base: './',
		logLevel: 'warn',
		// public/ is inlined below through globalThis.sierraMaps, it must not be copied.
		publicDir: false,
		plugins: [
			{
				// The bed worker becomes an inline worker, a separate worker file would not load from file://.
				name: 'games-inline-worker',
				enforce: 'pre',
				transform(code, id) {
					if (!id.endsWith('/src/sierra.js')) return null;
					return code.split("'./bed.worker.js?worker'").join("'./bed.worker.js?worker&inline'");
				},
			},
		],
		build: {
			outDir: TMP,
			emptyOutDir: true,
			target: 'es2022',
			assetsInlineLimit: Number.MAX_SAFE_INTEGER,
			cssCodeSplit: false,
			modulePreload: false,
			chunkSizeWarningLimit: 100000,
			rollupOptions: { output: { inlineDynamicImports: true } },
		},
	});

	const html = readFileSync(join(TMP, 'index.html'), 'utf8');
	const files = readdirSync(join(TMP, 'assets'));
	const js = files.filter((file) => file.endsWith('.js'));
	const css = files.filter((file) => file.endsWith('.css'));
	const leftovers = files.filter((file) => !file.endsWith('.js') && !file.endsWith('.css'));
	if (js.length !== 1 || leftovers.length > 0) {
		throw new Error(`Expected one script and no other files, got ${files.join(', ')}`);
	}

	const willow = dataUrl(join(SIERRA, 'public/willow.webp'));
	const styles = css
		.map((file) => readFileSync(join(TMP, 'assets', file), 'utf8'))
		.join('\n')
		.split("url('/willow.webp')")
		.join(`url('${willow}')`)
		.split('url(/willow.webp)')
		.join(`url('${willow}')`);
	const terrain = Object.fromEntries(
		readdirSync(join(SIERRA, 'public/terrain'))
			.filter((file) => extname(file) in MIME)
			.map((file) => [file, dataUrl(join(SIERRA, 'public/terrain', file))]),
	);
	// A "</script" inside the inlined code would end the script tag early.
	const script = readFileSync(join(TMP, 'assets', js[0]), 'utf8').split('</script').join('<\\/script');

	const credits = [readFileSync(join(SIERRA, 'LICENSE'), 'utf8'), readFileSync(join(SIERRA, 'CREDITS.md'), 'utf8')]
		.join('\n\n')
		.split('--')
		.join('- -');
	const page = html
		.replace(/<link rel="stylesheet"[^>]*>/g, () => `<style>${styles}</style>`)
		.replace(/<script type="module"[^>]*src="[^"]*"[^>]*><\/script>/, () => `<script type="module">${script}</script>`)
		.replace('<head>', () => `<head>\n<!--\nSierra Water, built for the Games app by apps/games/scripts/build-sierra.mjs\n\n${credits}\n-->\n<script>globalThis.sierraMaps=${JSON.stringify(terrain)};</script>`)
		.replace('</body>', () => `${BRIDGE}</body>`);
	if (/src="\.\/assets|href="\.\/assets/.test(page)) throw new Error('A reference to a separate asset is left in the page');

	mkdirSync(OUT_DIR, { recursive: true });
	writeFileSync(OUT_FILE, page);
	rmSync(TMP, { recursive: true, force: true });
	console.log(`Wrote ${OUT_FILE} (${(page.length / 1024 / 1024).toFixed(1)} MB)`);
}

main().catch((error) => {
	console.error(error);
	process.exit(1);
});
