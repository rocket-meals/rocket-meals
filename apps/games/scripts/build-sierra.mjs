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
 * The source in `apps/games/sierra-water` stays unchanged, a few checked edits are applied while bundling
 * (see EDITS) and the app's addon `sierra-addon/lake-addon.js` (shore ride, map) is bundled with it.
 * A small bridge script is added on top:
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

const ADDON = resolve(HERE, 'sierra-addon/lake-addon.js');

/**
 * Edits of Sierra's code, applied while bundling (the source stays unchanged):
 * - the bed worker becomes an inline worker, a separate worker file would not load from file://
 * - `kayak.js` exports the drivable area of the lake for the shore ride and the map
 * - `stage.js` lets the sun's shadow box and the mirror follow the endless river (sierra-addon/endless)
 * - `demo.js` loads the app's addon (`sierra-addon/lake-addon.js`) and hands it the stage
 * - `stage.js` reads the graphics quality the app picked (`#quality=` in the url, see the head script)
 */
const EDITS = {
	'/src/sierra.js': [["'./bed.worker.js?worker'", "'./bed.worker.js?worker&inline'"]],
	'/src/kayak.js': [
		['const lakeStart=166, lakeEnd=246;', 'export const lakeStart=166, lakeEnd=246;'],
		['function lakeBounds(z,launch=false) {', 'export function lakeBounds(z,launch=false) {'],
		// The river run with gates starts at the top of the valley (head script, gamesRiverStart), rocks there count too.
		['const obstacles=rocks.filter(r=>r.z>-10 &&', 'const obstacles=rocks.filter(r=>r.z>(globalThis.gamesRiverStart??-6)-4 &&'],
		['const start=-6;', 'const start=globalThis.gamesRiverStart??-6;'],
	],
	'/demo.js': [
		['if(import.meta.env.DEV)window.sierra=stage;', "window.sierra=stage;window.dispatchEvent(new Event('games-sierra-ready'));"],
		['if(import.meta.env.DEV)delete window.sierra;', 'delete window.sierra;'],
	],
	'/src/stage.js': [
		// Maximal: the full renderer also on phones and tablets, which Sierra otherwise treats as constrained.
		['const low=conserve || (window.patch', "const low=globalThis.gamesQuality==='max'?conserve:conserve || (window.patch"],
		// Sharp: the light renderer, but with twice the pixels (Sierra's own limit is 680000).
		['software?195000:low?680000:full;', "software?195000:low?(globalThis.gamesQuality==='sharp'?1500000:680000):full;"],
		// Sharp and maximal: the adaptive resolution may only drop a little instead of down to 58 %.
		['scale=Math.max(.58,scale-.105)', "scale=Math.max(globalThis.gamesQuality==='max'?1:globalThis.gamesQuality==='sharp'?.8:.58,scale-.105)"],
		// Endless river (sierra-addon/endless): the sun's shadow box and the mirror follow the camera through
		// the endless valley, which lies far outside Sierra's own one.
		[
			'if(Math.abs(camera.position.z-shadowZ)>40) {',
			'if(Math.abs(camera.position.z-shadowZ)>40||(globalThis.gamesShadowAt&&Math.abs(camera.position.x-(globalThis.gamesShadowX??0))>40)) {',
		],
		[
			'shadowZ=clamp(Math.round(camera.position.z/45)*45-10,-160,265);',
			'shadowZ=globalThis.gamesShadowAt?Math.round(camera.position.z/45)*45+20:clamp(Math.round(camera.position.z/45)*45-10,-160,265);globalThis.gamesShadowX=globalThis.gamesShadowAt?Math.round(camera.position.x/45)*45:0;',
		],
		['sun.target.position.set(0,2,shadowZ);', 'sun.target.position.set(globalThis.gamesShadowX??0,globalThis.gamesShadowAt?globalThis.gamesMirrorLevel(camera.position)+2:2,shadowZ);'],
		[
			'surfaceLevel(ctx.sim,camera.position.z),ctx.waterline)',
			'(globalThis.gamesMirrorLevel?globalThis.gamesMirrorLevel(camera.position):surfaceLevel(ctx.sim,camera.position.z)),ctx.waterline)',
		],
	],
};

function applyEdits(code, file, edits) {
	const edited = edits.reduce((current, [find, replace]) => {
		const parts = current.split(find);
		if (parts.length !== 2) throw new Error(`build-sierra: expected "${find}" once in ${file}, found it ${parts.length - 1} times`);
		return parts.join(replace);
	}, code);
	return file.endsWith('/demo.js') ? `import ${JSON.stringify(ADDON)};\n${edited}` : edited;
}

/**
 * Runs before Sierra: the graphics quality comes from the url, e.g. `sierra.html#quality=sharp`. The
 * river run with gates starts at the top of the valley instead of below the falls (Sierra's -6).
 */
const HEAD_SCRIPT = `<script>(function(){const match=/quality=(smooth|sharp|max)/.exec(location.hash);globalThis.gamesQuality=match?match[1]:'smooth';globalThis.gamesRiverStart=-195;})();</script>`;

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
		// The addon lives outside Sierra's folder and uses Sierra's own copy of three.
		resolve: { alias: [{ find: /^three$/, replacement: resolve(SIERRA, 'node_modules/three/build/three.module.js') }] },
		plugins: [
			{
				// Small, checked edits at build time. Each one fails the build if Sierra's code changed under it.
				name: 'games-sierra-edits',
				enforce: 'pre',
				transform(code, id) {
					const file = id.split('?')[0];
					const edits = Object.entries(EDITS).find(([suffix]) => file.endsWith(suffix))?.[1];
					return edits ? applyEdits(code, file, edits) : null;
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
		.replace('<head>', () => `<head>\n<!--\nSierra Water, built for the Games app by apps/games/scripts/build-sierra.mjs\n\n${credits}\n-->\n<script>globalThis.sierraMaps=${JSON.stringify(terrain)};</script>\n${HEAD_SCRIPT}`)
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
