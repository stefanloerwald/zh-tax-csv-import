import test from 'node:test';
import assert from 'node:assert/strict';
import { enterTransactions, isImportInProgress } from '../import_transaction.js';
import { normalizeIsin, parseIbkrTransactions } from '../import_ibkr.js';

test('enterTransactions reports zero matches, keeps lock released, and does not reload page on taxYear < 2025', async () => {
	const progressSpan = { textContent: 'Select file to import transactions.' };
	const buttons = [{ disabled: false }];
	let reloaded = false;
	globalThis.document = {
		querySelector(sel) {
			return sel === 'span#import-progress' ? progressSpan : null;
		},
		querySelectorAll() {
			return buttons;
		},
		location: {
			reload() {
				reloaded = true;
			},
		},
	};

	await enterTransactions('2024', 'demo', [], true);
	assert.equal(progressSpan.textContent, 'No matching transactions found.');
	assert.equal(reloaded, false);
	assert.equal(isImportInProgress(), false);
	assert.equal(buttons[0].disabled, false);
});

test('parseIbkrTransactions handles case-insensitive ISIN, whitespace, UTF-8 BOM, and CRLF', () => {
	assert.equal(normalizeIsin(' us 67066g1040\t'), 'US67066G1040');

	const csvWithoutHeader = '\uFEFF"US67066G1040","2025-03-14;131433","100"\r\n"us67066g1040","2025-07-08;094958","-80"\r\n';
	const tx = parseIbkrTransactions(csvWithoutHeader, ' us67066g 1040 ');

	assert.deepEqual(
		tx.map((t) => ({ amount: t.amount, date: t.date })),
		[
			{ amount: '100', date: '14.03.2025' },
			{ amount: '-80', date: '08.07.2025' },
		]
	);
});
