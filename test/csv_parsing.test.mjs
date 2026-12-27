import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseCsv, parseQuantity } from '../csv.js';
import { parseIbkrTransactions } from '../import_ibkr.js';
import { getVestingEvents, getSaleEvents } from '../import_morganStanleyAtWork.js';

test('parseCsv handles quoted commas, escaped quotes, CRLF, and UTF-8 BOM', () => {
	const csv = '\uFEFF"Col1","Col, 2","Col ""3"""\r\n"val1","1,234.56","hello, ""world"""\r\n';
	const rows = parseCsv(csv);
	assert.deepEqual(rows, [
		['Col1', 'Col, 2', 'Col "3"'],
		['val1', '1,234.56', 'hello, "world"'],
	]);
});

test('parseQuantity strips thousands separators', () => {
	assert.equal(parseQuantity('1,500'), 1500);
	assert.equal(parseQuantity('-1,250.5'), -1250.5);
	assert.equal(parseQuantity(' 42 '), 42);
});

test('parseIbkrTransactions parses sample CSV and quoted thousands quantities', () => {
	const sampleCsv = fs.readFileSync(new URL('../tutorials/IBKR sample.csv', import.meta.url), 'utf8');
	const sampleTx = parseIbkrTransactions(sampleCsv, 'US67066G1040');
	assert.deepEqual(
		sampleTx.map((t) => ({ amount: t.amount, date: t.date })),
		[
			{ amount: 100, date: '14.03.2025' },
			{ amount: -80, date: '08.07.2025' },
			{ amount: -20, date: '09.10.2025' },
		]
	);

	const quotedCsv = [
		'"ISIN","DateTime","Quantity"',
		'"US67066G1040","2025-03-14;131433","1,200"',
		'"US67066G1040","2025-07-08;094958","-1,050.5"',
	].join('\r\n');
	const quotedTx = parseIbkrTransactions(quotedCsv, 'US67066G1040');
	assert.deepEqual(
		quotedTx.map((t) => ({ amount: t.amount, date: t.date })),
		[
			{ amount: 1200, date: '14.03.2025' },
			{ amount: -1050.5, date: '08.07.2025' },
		]
	);
});

test('Morgan Stanley vesting and sale parsers handle commas in Price, Type, and Quantity', async () => {
	const vestingCsv = [
		'Date,Order Number,Plan,Type,Order Status,Price,Quantity,Net Share Proceeds,Net Share Proceeds,Tax Payment Method',
		'25-Jan-2025,ORD-1,"RSU, 2024",Release,Completed,"$1,234.56","1,500","1,000","$1,234,560.00",Sell to Cover',
	].join('\r\n');

	const vestings = getVestingEvents(vestingCsv);
	assert.deepEqual(
		vestings.map((t) => ({ amount: t.amount, date: t.date })),
		[{ amount: 1500, date: '25.01.2025' }]
	);

	const salesCsv = [
		'Execution Date,Order Number,Plan,Type,Order Status,Price,Quantity,Net Amount,Net Share Proceeds,Tax Payment Method',
		'14-Feb-2025,ORD-2,"RSU, 2024","Sale, Market",Completed,"$1,500.00","-1,250","$1,875,000.00","0",N/A',
		'15-Feb-2025,ORD-3,Cash,Wire,Completed,"$1.00","-500","$500.00","0",N/A',
	].join('\r\n');

	const sales = await getSaleEvents(salesCsv);
	assert.deepEqual(
		sales.map((t) => ({ amount: t.amount, date: t.date })),
		[{ amount: -1250, date: '14.02.2025' }]
	);
});
