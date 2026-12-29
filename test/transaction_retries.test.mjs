import test from 'node:test';
import assert from 'node:assert/strict';
import { enterTransaction, enterTransactions, fetchWithRetry, Transaction } from '../import_transaction.js';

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

test('fetchWithRetry retries transient network errors and 5xx responses with exponential backoff', async () => {
	const delays = [];
	let attempts = 0;
	globalThis.fetch = async () => {
		attempts++;
		if (attempts === 1) {
			throw new TypeError('Failed to fetch');
		}
		if (attempts === 2) {
			return { ok: false, status: 503 };
		}
		return { ok: true, status: 200 };
	};

	const res = await fetchWithRetry('https://example.test/api', {}, {
		maxRetries: 3,
		baseDelayMs: 100,
		sleep: async (ms) => delays.push(ms),
	});

	assert.equal(res.ok, true);
	assert.equal(attempts, 3);
	assert.deepEqual(delays, [100, 200]);
});

test('fetchWithRetry respects numeric Retry-After header (capped at 10s)', async () => {
	const delays = [];
	let attempts = 0;
	globalThis.fetch = async () => {
		attempts++;
		if (attempts === 1) {
			return {
				ok: false,
				status: 429,
				headers: new Headers({ 'Retry-After': '2' }),
			};
		}
		if (attempts === 2) {
			return {
				ok: false,
				status: 429,
				headers: new Headers({ 'Retry-After': '60' }),
			};
		}
		return { ok: true, status: 200 };
	};

	const res = await fetchWithRetry('https://example.test/api', {}, {
		maxRetries: 3,
		baseDelayMs: 100,
		sleep: async (ms) => delays.push(ms),
	});

	assert.equal(res.ok, true);
	assert.deepEqual(delays, [2000, 10000]);
});

test('fetchWithRetry does not retry non-retryable 4xx client errors', async () => {
	for (const status of [400, 401, 403, 404, 422]) {
		let attempts = 0;
		globalThis.fetch = async () => {
			attempts++;
			return { ok: false, status };
		};

		const res = await fetchWithRetry('https://example.test/api', {}, {
			maxRetries: 3,
			baseDelayMs: 0,
		});

		assert.equal(res.status, status);
		assert.equal(attempts, 1);
	}
});

test('enterTransaction retries failed /entity update without duplicating ADD_ROW', async () => {
	let addRowCalls = 0;
	let amountCalls = 0;
	globalThis.fetch = async (url, opts) => {
		if (url.endsWith('/table')) {
			addRowCalls++;
			return makeAddRowResponse('ctx-1');
		}
		const body = JSON.parse(opts.body);
		if (body.id.includes('FaceValueQuantity')) {
			amountCalls++;
			if (amountCalls <= 2) {
				return { ok: false, status: 500 };
			}
		}
		return { ok: true, status: 200 };
	};

	await enterTransaction('2025', 'demo', new Transaction(42, '01.03.2025'), true, {
		maxRetries: 3,
		baseDelayMs: 0,
	});

	assert.equal(addRowCalls, 1);
	assert.equal(amountCalls, 3);
});

test('enterTransactions reports retry progress and succeeds once transient ADD_ROW failure recovers', async () => {
	const progressHistory = [];
	const progressSpan = {
		_text: '',
		get textContent() {
			return this._text;
		},
		set textContent(val) {
			this._text = val;
			progressHistory.push(val);
		},
	};
	globalThis.document = {
		querySelector(sel) {
			return sel === 'span#import-progress' ? progressSpan : null;
		},
		querySelectorAll() {
			return [];
		},
		location: { reload() {} },
	};

	let tableAttempts = 0;
	globalThis.fetch = async (url) => {
		if (url.endsWith('/table')) {
			tableAttempts++;
			if (tableAttempts === 1) {
				return { ok: false, status: 502 };
			}
			return makeAddRowResponse('ctx-1');
		}
		return { ok: true, status: 200 };
	};

	const origWarn = console.warn;
	console.warn = () => {};
	try {
		await enterTransactions(
			'2025',
			'demo',
			[new Transaction(10, '01.03.2025')],
			true,
			{ maxRetries: 2, baseDelayMs: 0 }
		);
	} finally {
		console.warn = origWarn;
	}

	assert.equal(tableAttempts, 2);
	assert.deepEqual(progressHistory, [
		'Retrying transaction 1 of 1 (attempt 1/2)...',
		'Imported 1 of 1 transactions.',
	]);
});

test('enterTransactions fails after exhausting retries on persistent network error', async () => {
	const progressSpan = { textContent: '' };
	globalThis.document = {
		querySelector(sel) {
			return sel === 'span#import-progress' ? progressSpan : null;
		},
		querySelectorAll() {
			return [];
		},
		location: { reload() {} },
	};

	let attempts = 0;
	globalThis.fetch = async () => {
		attempts++;
		throw new Error('connection reset');
	};

	const origError = console.error;
	const origWarn = console.warn;
	console.error = () => {};
	console.warn = () => {};
	try {
		await enterTransactions(
			'2025',
			'demo',
			[new Transaction(10, '01.03.2025')],
			true,
			{ maxRetries: 2, baseDelayMs: 0 }
		);
	} finally {
		console.error = origError;
		console.warn = origWarn;
	}

	assert.equal(attempts, 3);
	assert.match(progressSpan.textContent, /Import failed after 0 of 1 transactions:.*connection reset/);
});

test('enterTransaction sends /entity updates sequentially without overlapping requests', async () => {
	let inFlight = 0;
	let maxInFlight = 0;
	const order = [];
	globalThis.fetch = async (url, opts) => {
		inFlight++;
		maxInFlight = Math.max(maxInFlight, inFlight);
		await new Promise((r) => setTimeout(r, 5));
		inFlight--;
		if (url.endsWith('/table')) {
			order.push('ADD_ROW');
			return makeAddRowResponse('ctx-1');
		}
		order.push(JSON.parse(opts.body).id);
		return { ok: true, status: 200 };
	};

	await enterTransaction('2025', 'demo', new Transaction(11.432, '25.07.2025'), true, {
		baseDelayMs: 0,
	});

	assert.equal(maxInFlight, 1);
	assert.deepEqual(order, [
		'ADD_ROW',
		'securitiesWAAdditionDivestitureDetailReason',
		'securitiesWAAdditionDivestitureDetailFaceValueQuantity',
		'securitiesWAAdditionDivestitureDetailDate',
	]);
});
