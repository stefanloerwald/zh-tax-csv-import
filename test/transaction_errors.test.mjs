import test from 'node:test';
import assert from 'node:assert/strict';
import { enterTransaction, enterTransactions, Transaction } from '../import_transaction.js';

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

test('enterTransaction rejects invalid, empty, or NaN amounts before calling fetch', async () => {
	let called = false;
	globalThis.fetch = async () => {
		called = true;
		return makeAddRowResponse();
	};

	for (const badAmount of [undefined, null, '', '   ', 'NaN', 'abc', Infinity]) {
		await assert.rejects(
			() => enterTransaction('2025', 'demo', new Transaction(badAmount, '01.03.2025'), true),
			/Invalid transaction amount/
		);
	}
	assert.equal(called, false);
});

test('enterTransaction throws when ADD_ROW returns non-OK HTTP status', async () => {
	globalThis.fetch = async () => ({ ok: false, status: 401 });

	await assert.rejects(
		() => enterTransaction('2025', 'demo', new Transaction(10, '01.03.2025'), true),
		/HTTP 401/
	);
});

test('enterTransaction throws when any /entity update returns non-OK HTTP status', async () => {
	globalThis.fetch = async (url, opts) => {
		if (url.endsWith('/table')) {
			return makeAddRowResponse('ctx-1');
		}
		const body = JSON.parse(opts.body);
		const isAmountField = body.id.includes('FaceValueQuantity');
		return { ok: !isAmountField, status: isAmountField ? 500 : 200 };
	};

	await assert.rejects(
		() => enterTransaction('2025', 'demo', new Transaction(-5, '01.03.2025'), true, { baseDelayMs: 0 }),
		/HTTP 500/
	);
});

test('enterTransactions reports error in progressSpan and does not reload on failure', async () => {
	const progressSpan = { textContent: '' };
	let reloaded = false;
	globalThis.document = {
		querySelector(sel) {
			return sel === 'span#import-progress' ? progressSpan : null;
		},
		location: {
			reload() {
				reloaded = true;
			},
		},
	};

	let rowCount = 0;
	globalThis.fetch = async (url) => {
		if (url.endsWith('/table')) {
			rowCount++;
			if (rowCount >= 2) {
				return { ok: false, status: 503 };
			}
			return makeAddRowResponse(`ctx-${rowCount}`);
		}
		return { ok: true, status: 200 };
	};

	const origError = console.error;
	const origWarn = console.warn;
	console.error = () => {};
	console.warn = () => {};
	try {
		await enterTransactions(
			'2024',
			'demo',
			[new Transaction(10, '01.03.2024'), new Transaction(-5, '02.03.2024')],
			true,
			{ baseDelayMs: 0 }
		);
	} finally {
		console.error = origError;
		console.warn = origWarn;
	}

	assert.equal(reloaded, false);
	assert.match(progressSpan.textContent, /Import failed after 1 of 2 transactions:.*HTTP 503/);
});

test('enterTransaction sends KAUF ("00") for positive and VERKAUF ("10") with positive magnitude for negative', async () => {
	const sentBodies = [];
	globalThis.fetch = async (url, opts) => {
		sentBodies.push({ url, body: JSON.parse(opts.body) });
		if (url.endsWith('/table')) {
			return makeAddRowResponse('ctx-42');
		}
		return { ok: true, status: 200 };
	};

	await enterTransaction('2025', 'demo', new Transaction('-25', '15.05.2025'), false);

	const entityBodies = sentBodies.filter((r) => r.url.endsWith('/entity')).map((r) => r.body);
	assert.deepEqual(
		entityBodies.map((b) => [b.id, b.value]),
		[
			['da1WAAdditionDivestitureDetailReason', '10'],
			['da1WAAdditionDivestitureDetailFaceValueQuantity', 25],
			['da1WAAdditionDivestitureDetailDate', '15.05.2025'],
		]
	);
});
