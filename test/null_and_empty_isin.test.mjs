import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { performImport as performIbkrImport } from '../import_ibkr.js';
import { performImport as performMsImport } from '../import_morganStanleyAtWork.js';

const sampleCsv = fs.readFileSync(new URL('../tutorials/IBKR sample.csv', import.meta.url), 'utf8');

function setupDocument({ pathname, hash, isinInput, progressSpan }) {
	globalThis.document = {
		location: { pathname, hash, reload() {} },
		querySelector(selector) {
			if (selector === 'span#import-progress') {
				return progressSpan ?? null;
			}
			if (selector.includes('WAISINNumber')) {
				return isinInput ?? null;
			}
			return null;
		},
	};
}

test('IBKR performImport does not crash when ISIN input is empty on CSV with trailing blank line', () => {
	const progressSpan = { textContent: '' };
	let fetchCalled = false;
	globalThis.fetch = () => {
		fetchCalled = true;
		throw new Error('fetch should not be called');
	};
	setupDocument({
		pathname: '/app/ZHprivateTax2025/',
		hash: '#/demo/dialogs/securities/securities-detail',
		isinInput: { value: '   ' },
		progressSpan,
	});

	assert.doesNotThrow(() => performIbkrImport(sampleCsv, true));
	assert.equal(fetchCalled, false);
	assert.equal(progressSpan.textContent, 'Please enter an ISIN before importing.');
});

test('IBKR performImport does not crash when ISIN input element is missing', () => {
	const progressSpan = { textContent: '' };
	setupDocument({
		pathname: '/app/ZHprivateTax2025/',
		hash: '#/demo/dialogs/securities/securities-detail',
		isinInput: null,
		progressSpan,
	});

	assert.doesNotThrow(() => performIbkrImport(sampleCsv, true));
	assert.equal(progressSpan.textContent, 'Please enter an ISIN before importing.');
});

test('IBKR and Morgan Stanley performImport return safely when URL pathname lacks ZHprivateTax year', () => {
	setupDocument({
		pathname: '/app/unknown/',
		hash: '#/demo/dialogs/securities/securities-detail',
		isinInput: { value: 'US67066G1040' },
	});

	assert.doesNotThrow(() => performIbkrImport(sampleCsv, true));
	assert.doesNotThrow(() => performMsImport([], true));
});

test('IBKR and Morgan Stanley performImport return safely when taxId is missing', () => {
	setupDocument({
		pathname: '/app/ZHprivateTax2025/',
		hash: '',
		isinInput: { value: 'US67066G1040' },
	});

	assert.doesNotThrow(() => performIbkrImport(sampleCsv, true));
	assert.doesNotThrow(() => performMsImport([], true));
});
