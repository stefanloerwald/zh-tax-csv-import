import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = new URL('..', import.meta.url).pathname;
const manifest = JSON.parse(fs.readFileSync(path.join(rootDir, 'manifest.json'), 'utf8'));

test('manifest.json restricts content_scripts and web_accessible_resources to zhp.services.zh.ch', () => {
	assert.equal(manifest.manifest_version, 3);

	for (const cs of manifest.content_scripts) {
		assert.deepEqual(cs.matches, ['https://zhp.services.zh.ch/*']);
	}

	for (const war of manifest.web_accessible_resources) {
		assert.equal(war.matches.includes('<all_urls>'), false);
		assert.deepEqual(war.matches, ['https://zhp.services.zh.ch/*']);
	}
});

test('all files referenced by manifest.json exist on disk', () => {
	const referencedFiles = [
		...Object.values(manifest.icons ?? {}),
		manifest.action?.default_popup,
		...manifest.content_scripts.flatMap((cs) => cs.js ?? []),
		...manifest.web_accessible_resources.flatMap((war) => war.resources ?? []),
	].filter(Boolean);

	for (const relPath of referencedFiles) {
		assert.equal(
			fs.existsSync(path.join(rootDir, relPath)),
			true,
			`Expected manifest-referenced file to exist: ${relPath}`
		);
	}
});
