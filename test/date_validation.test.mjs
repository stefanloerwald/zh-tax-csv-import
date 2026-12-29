import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMorganStanleyDate, getVestingEvents, getSaleEvents } from '../import_morganStanleyAtWork.js';
import { parseIbkrDate, parseIbkrTransactions } from '../import_ibkr.js';

test('parseMorganStanleyDate validates DD-Mon-YYYY and zero-pads single-digit days', () => {
	assert.equal(parseMorganStanleyDate('25-Jan-2024'), '25.01.2024');
	assert.equal(parseMorganStanleyDate('5-Mar-2025'), '05.03.2025');
	assert.equal(parseMorganStanleyDate('self-directed-account'), null);
	assert.equal(parseMorganStanleyDate('01-15-2024'), null);
	assert.equal(parseMorganStanleyDate('32-Jan-2024'), null);
	assert.equal(parseMorganStanleyDate('00-Jan-2024'), null);
	assert.equal(parseMorganStanleyDate('25-Foo-2024'), null);
});

test('Morgan Stanley parsers skip non-date rows containing two hyphens and short disclaimer rows', async () => {
	const csv = [
		'Date,Order Number,Plan,Type,Order Status,Price,Quantity,Net Share Proceeds,Net Share Proceeds,Tax Payment Method',
		'5-Jan-2025,ORD-1,RSU,Release,Completed,$100.00,10,6,$600.00,Sell to Cover',
		'self-directed-account',
		'Account-ID-123,foo,RSU,bar,baz,10,999,0,0,N/A',
		'01-15-2025,ORD-2,RSU,Release,Completed,$100.00,20,12,$1200.00,Sell to Cover',
	].join('\n');

	const vestings = getVestingEvents(csv);
	assert.deepEqual(
		vestings.map((t) => ({ amount: t.amount, date: t.date })),
		[{ amount: 10, date: '05.01.2025' }]
	);

	const sales = await getSaleEvents(csv);
	assert.deepEqual(
		sales.map((t) => ({ amount: t.amount, date: t.date })),
		[{ amount: 10, date: '05.01.2025' }]
	);
});

test('parseIbkrDate validates YYYY-MM-DD and parseIbkrTransactions skips malformed date rows', () => {
	assert.equal(parseIbkrDate('2025-03-14;131433'), '14.03.2025');
	assert.equal(parseIbkrDate('2025-03-14'), '14.03.2025');
	assert.equal(parseIbkrDate('20250314;131433'), null);
	assert.equal(parseIbkrDate('2025-13-01;131433'), null);
	assert.equal(parseIbkrDate(''), null);

	const csv = [
		'"ISIN","DateTime","Quantity"',
		'"US67066G1040","2025-03-14;131433","100"',
		'"US67066G1040","20250708;094958","-80"',
	].join('\n');

	const origWarn = console.warn;
	console.warn = () => {};
	let tx;
	try {
		tx = parseIbkrTransactions(csv, 'US67066G1040');
	} finally {
		console.warn = origWarn;
	}
	assert.deepEqual(
		tx.map((t) => ({ amount: t.amount, date: t.date })),
		[{ amount: 100, date: '14.03.2025' }]
	);
});
