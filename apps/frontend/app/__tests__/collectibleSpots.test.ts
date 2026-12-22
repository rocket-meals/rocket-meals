import fs from 'node:fs';
import path from 'node:path';
import { COLLECTABLE_AT_FIELDS } from 'repo-depkit-common';

const APP_ROOT = path.resolve(__dirname, '..');
const SOURCE_FOLDERS = ['app', 'components', 'hooks'];

const readSources = (folder: string): string[] =>
	fs.readdirSync(folder, { withFileTypes: true }).flatMap(entry => {
		const entryPath = path.join(folder, entry.name);
		if (entry.isDirectory()) {
			return readSources(entryPath);
		}
		return entry.name.endsWith('.tsx') ? [fs.readFileSync(entryPath, 'utf8')] : [];
	});

/**
 * Every place that can be switched on in the backend counts towards the total of the event. If the
 * app never renders the item there, nobody can complete the event.
 */
describe('collectible spots', () => {
	const sources = SOURCE_FOLDERS.flatMap(folder => readSources(path.join(APP_ROOT, folder))).join('\n');

	it.each([...COLLECTABLE_AT_FIELDS])('renders a collectible item for %s', field => {
		expect(sources).toContain(`<CollectibleSpot collectibleKey={CollectibleAt.${field}} />`);
	});
});
