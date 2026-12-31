#!/usr/bin/env node
/**
 * Publishes ./dist to the gh-pages branch.
 *
 * Why this exists instead of a plain `gh-pages -d dist` call:
 * the gh-pages CLI deletes everything below its target directory before it
 * copies the new build in (`--remove` defaults to `.`, which expands to every
 * file below the target). For the root deploy of master that also deleted the
 * `pr-<number>/` preview directories, so every master deploy took down the web
 * previews of all currently open pull requests.
 *
 * The root deploy therefore keeps the PR preview directories, while a preview
 * deploy (`--dest pr-<number>`) still fully replaces its own directory - it
 * only ever touches files below that directory.
 *
 * A preview deploy also keeps gh-pages small: at most MAX_PREVIEWS preview
 * directories stay. The current one is always kept, the others with the lowest
 * (oldest) PR numbers are deleted. Every preview is a full copy of the web app
 * (about 56 MB), and GitHub Pages refuses sites above 1 GB.
 *
 * Usage:
 *   node ./scripts/deploy-gh-pages.js                  # deploy the site to the branch root
 *   node ./scripts/deploy-gh-pages.js --dest pr-1234   # deploy a PR preview
 *   node ./scripts/deploy-gh-pages.js --dest bart-scan --dir <dist>   # deploy another small web app
 */
const fs = require('node:fs');
const path = require('node:path');
const ghpages = require('gh-pages');

// Matches the preview directories created by the "PR Expo Preview" workflow
// (pr-4386, pr-4390, ...) and nothing the exported web app itself creates.
const PREVIEW_DIR_GLOB = 'pr-+([0-9])';

// Nils, 19.12.2026: at most 3 PR previews, always delete the oldest one.
const MAX_PREVIEWS = 3;
const PREVIEW_DIR_REGEX = /^pr-(\d+)$/;

/**
 * The preview directories to delete so that at most MAX_PREVIEWS stay,
 * always keeping `currentDir` and otherwise the highest PR numbers.
 */
function getPreviewDirsToRemove(existingDirs, currentDir) {
  const others = existingDirs
    .filter((dir) => PREVIEW_DIR_REGEX.test(dir) && dir !== currentDir)
    .sort((a, b) => Number(b.slice(3)) - Number(a.slice(3)));
  return others.slice(MAX_PREVIEWS - 1);
}

function parseDest(argv) {
  const index = argv.indexOf('--dest');
  if (index === -1) {
    return '.';
  }
  const dest = argv[index + 1];
  if (!dest) {
    console.error('Missing value for --dest');
    process.exit(1);
  }
  return dest;
}

// Other small web apps of this repo that live in their own directory of the site
// (deployed with --dest <dir> --dir <their dist>). The root deploy keeps them.
const KEEP_DIRS = ['bart-scan'];

function parseDir(argv) {
  const index = argv.indexOf('--dir');
  return index === -1 || !argv[index + 1] ? path.resolve(__dirname, '..', 'dist') : path.resolve(argv[index + 1]);
}

const dest = parseDest(process.argv.slice(2));
const sourceDir = parseDir(process.argv.slice(2));
const isPreviewDeploy = PREVIEW_DIR_REGEX.test(dest);
const isRootDeploy = dest === '.';

const options = {
  dest,
  nojekyll: true,
  // Root deploy: replace the site, but leave the PR previews alone.
  // Preview deploy: the default, which is scoped to `dest` anyway.
  remove: isRootDeploy ? ['**/*', `!${PREVIEW_DIR_GLOB}/**`, ...KEEP_DIRS.map((dir) => `!${dir}/**`)] : '.',
  message: isRootDeploy ? 'Updates' : `Deploy web preview for ${dest}`,
  beforeAdd: !isPreviewDeploy
    ? undefined
    : async (git) => {
        const existingDirs = fs
          .readdirSync(git.cwd, { withFileTypes: true })
          .filter((entry) => entry.isDirectory())
          .map((entry) => entry.name);
        const toRemove = getPreviewDirsToRemove(existingDirs, dest);
        if (toRemove.length > 0) {
          console.log(`Removing old web previews (max ${MAX_PREVIEWS}): ${toRemove.join(', ')}`);
          await git.rm(toRemove);
        }
      },
};

ghpages.publish(sourceDir, options, (err) => {
  if (err) {
    console.error(err.message);
    process.exit(1);
  }
  console.log(`Published dist to gh-pages (${isRootDeploy ? 'site root' : dest}).`);
});
