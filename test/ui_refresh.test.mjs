import test from 'node:test';
import assert from 'node:assert/strict';
import { enterTransactions, triggerUiRefresh, Transaction } from '../import_transaction.js';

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

test('enterTransactions clicks the Zu- oder Abgänge slider on taxYear >= 2025 to refresh table UI', async () => {
	const progressSpan = { textContent: '' };
	let clicked = false;
	let queriedSelector = null;
	const slider = {
		disabled: false,
		click() {
			clicked = true;
		},
	};
	globalThis.document = {
		querySelector(sel) {
			if (sel === 'span#import-progress') {
				return progressSpan;
			}
			if (sel.includes('WAHasAdditionDivestitureDetail')) {
				queriedSelector = sel;
				return slider;
			}
			return null;
		},
		querySelectorAll() {
			return [];
		},
		location: { reload() {} },
	};

	globalThis.fetch = async (url) => {
		if (url.endsWith('/table')) {
			return makeAddRowResponse('ctx-1');
		}
		return { ok: true, status: 200 };
	};

	await enterTransactions('2025', 'demo', [new Transaction(10, '01.03.2025')], true);

	assert.equal(queriedSelector, 'input[type="checkbox"][id^="slider_securitiesWAHasAdditionDivestitureDetail"]');
	assert.equal(clicked, true);
});

test('triggerUiRefresh uses da1 selector for DA-1 and dispatches change when slider is disabled', () => {
	let dispatchedEvent = null;
	let clicked = false;
	let queriedSelector = null;
	const slider = {
		disabled: true,
		click() {
			clicked = true;
		},
		dispatchEvent(evt) {
			dispatchedEvent = evt;
		},
	};
	globalThis.document = {
		querySelector(sel) {
			queriedSelector = sel;
			return slider;
		},
	};

	const refreshed = triggerUiRefresh(false);
	assert.equal(refreshed, true);
	assert.equal(queriedSelector, 'input[type="checkbox"][id^="slider_da1WAHasAdditionDivestitureDetail"]');
	assert.equal(clicked, false);
	assert.equal(dispatchedEvent?.type, 'change');
	assert.equal(dispatchedEvent?.bubbles, true);
});

test('enterTransactions does not trigger slider refresh when zero transactions are imported', async () => {
	let clicked = false;
	const slider = {
		disabled: false,
		click() {
			clicked = true;
		},
	};
	globalThis.document = {
		querySelector(sel) {
			if (sel.includes('WAHasAdditionDivestitureDetail')) {
				return slider;
			}
			return { textContent: '' };
		},
		querySelectorAll() {
			return [];
		},
		location: { reload() {} },
	};

	await enterTransactions('2025', 'demo', [], true);
	assert.equal(clicked, false);
});

test('enterTransactions reloads page instead of clicking slider on taxYear < 2025', async () => {
	let reloaded = false;
	let clicked = false;
	const slider = {
		disabled: false,
		click() {
			clicked = true;
		},
	};
	globalThis.document = {
		querySelector(sel) {
			if (sel.includes('WAHasAdditionDivestitureDetail')) {
				return slider;
			}
			return { textContent: '' };
		},
		querySelectorAll() {
			return [];
		},
		location: {
			reload() {
				reloaded = true;
			},
		},
	};

	globalThis.fetch = async (url) => {
		if (url.endsWith('/table')) {
			return makeAddRowResponse('ctx-1');
		}
		return { ok: true, status: 200 };
	};

	await enterTransactions('2024', 'demo', [new Transaction(10, '01.03.2024')], true);
	assert.equal(reloaded, true);
	assert.equal(clicked, false);
});
