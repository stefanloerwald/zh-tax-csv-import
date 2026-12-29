import test from 'node:test';
import assert from 'node:assert/strict';
import { enterTransactions, isImportInProgress, Transaction } from '../import_transaction.js';

function makeAddRowResponse(context = 'row-0') {
	return {
		ok: true,
		status: 200,
		async json() {
			return {
				view: [null, { dialog: { tables: [null, { rows: [[{ context }]] }] } }],
			};
		},
	};
}

test('enterTransactions ignores overlapping calls, disables buttons while active, and unlocks afterwards', async () => {
	const progressSpan = { textContent: '' };
	const buttons = [{ disabled: false }, { disabled: false }];
	globalThis.document = {
		querySelector(sel) {
			return sel === 'span#import-progress' ? progressSpan : null;
		},
		querySelectorAll(sel) {
			return sel === 'button.zh-tax-csv-import-button' ? buttons : [];
		},
		location: { reload() {} },
	};

	let releaseFirstFetch;
	let addRowCalls = 0;
	globalThis.fetch = (url) => {
		if (url.endsWith('/table')) {
			addRowCalls++;
			if (addRowCalls === 1) {
				return new Promise((resolve) => {
					releaseFirstFetch = () => resolve(makeAddRowResponse('ctx-1'));
				});
			}
			return Promise.resolve(makeAddRowResponse(`ctx-${addRowCalls}`));
		}
		return Promise.resolve({ ok: true, status: 200 });
	};

	const origWarn = console.warn;
	console.warn = () => {};
	try {
		const firstRun = enterTransactions('2025', 'demo', [new Transaction(10, '01.03.2025')], true);
		assert.equal(isImportInProgress(), true);
		assert.deepEqual(buttons.map((b) => b.disabled), [true, true]);

		// Concurrent second call must be ignored without issuing ADD_ROW
		const secondResult = await enterTransactions('2025', 'demo', [new Transaction(20, '02.03.2025')], true);
		assert.equal(secondResult, false);
		assert.equal(addRowCalls, 1);

		releaseFirstFetch();
		await firstRun;

		assert.equal(isImportInProgress(), false);
		assert.deepEqual(buttons.map((b) => b.disabled), [false, false]);
		assert.equal(progressSpan.textContent, 'Imported 1 of 1 transactions.');

		// Subsequent call after completion should run normally
		await enterTransactions('2025', 'demo', [new Transaction(30, '03.03.2025')], true);
		assert.equal(addRowCalls, 2);
	} finally {
		console.warn = origWarn;
	}
});

test('enterTransactions releases lock and re-enables buttons even if an import fails', async () => {
	const progressSpan = { textContent: '' };
	const buttons = [{ disabled: false }];
	globalThis.document = {
		querySelector(sel) {
			return sel === 'span#import-progress' ? progressSpan : null;
		},
		querySelectorAll() {
			return buttons;
		},
		location: { reload() {} },
	};

	globalThis.fetch = async () => {
		throw new Error('network error');
	};

	const origError = console.error;
	const origWarn = console.warn;
	console.error = () => {};
	console.warn = () => {};
	try {
		await enterTransactions('2025', 'demo', [new Transaction(10, '01.03.2025')], true, { baseDelayMs: 0 });
	} finally {
		console.error = origError;
		console.warn = origWarn;
	}
	assert.match(progressSpan.textContent, /network error/);
	assert.equal(isImportInProgress(), false);
	assert.equal(buttons[0].disabled, false);
});
