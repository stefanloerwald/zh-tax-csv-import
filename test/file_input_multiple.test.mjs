import test from 'node:test';
import assert from 'node:assert/strict';
import { startImport as startIbkrImport } from '../import_ibkr.js';
import { startImport as startMsImport } from '../import_morganStanleyAtWork.js';

function createFakeFileInput() {
	const attrs = new Map();
	return {
		type: '',
		clicked: false,
		attrs,
		setAttribute(name, value) {
			attrs.set(name, String(value));
		},
		get multiple() {
			// Per HTML spec, any presence of the boolean `multiple` attribute means true
			return attrs.has('multiple');
		},
		set multiple(val) {
			if (val) {
				attrs.set('multiple', '');
			} else {
				attrs.delete('multiple');
			}
		},
		click() {
			this.clicked = true;
		},
	};
}

test('IBKR startImport creates a single-file input without setting the boolean multiple attribute', () => {
	const created = [];
	globalThis.document = {
		createElement() {
			const input = createFakeFileInput();
			created.push(input);
			return input;
		},
	};

	startIbkrImport(true);
	assert.equal(created.length, 1);
	assert.equal(created[0].clicked, true);
	assert.equal(created[0].attrs.has('multiple'), false);
	assert.equal(created[0].multiple, false);
	assert.equal(created[0].attrs.get('accept'), '.csv');
});

test('Morgan Stanley startImport creates a single-file input without setting the boolean multiple attribute', () => {
	const created = [];
	globalThis.document = {
		createElement() {
			const input = createFakeFileInput();
			created.push(input);
			return input;
		},
	};

	startMsImport(true);
	assert.equal(created.length, 1);
	assert.equal(created[0].clicked, true);
	assert.equal(created[0].attrs.has('multiple'), false);
	assert.equal(created[0].multiple, false);
	assert.equal(created[0].attrs.get('accept'), '.zip');
});
