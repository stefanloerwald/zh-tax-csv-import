import test from 'node:test';
import assert from 'node:assert/strict';
import * as fflate from '../node_modules/fflate/esm/browser.js';
import {
	startImport,
	findReportFile,
	extractZipFiles,
	performImport,
} from '../import_morganStanleyAtWork.js';

test('findReportFile matches nested paths and ignores __MACOSX metadata entries', () => {
	const encoder = new TextEncoder();
	const zipBytes = fflate.zipSync({
		'__MACOSX/ActivityReport/._Releases Net Shares Report.csv': encoder.encode('garbage'),
		'ActivityReport/Releases Net Shares Report.csv': encoder.encode('Date,Order Number,Plan,Type,Order Status,Price,Quantity\n25-Jan-2025,1,RSU,Release,Completed,100,10'),
		'ActivityReport/Withdrawals Report.csv': encoder.encode('Execution Date,Order Number,Plan,Type,Order Status,Price,Quantity\n26-Jan-2025,2,RSU,Sale,Completed,100,-5'),
	});

	const files = extractZipFiles(zipBytes);
	const releases = findReportFile(files, 'Releases Net Shares Report.csv');
	const withdrawals = findReportFile(files, 'Withdrawals Report.csv');

	assert.ok(releases);
	assert.equal(releases.name, 'ActivityReport/Releases Net Shares Report.csv');
	assert.ok(withdrawals);
	assert.equal(withdrawals.name, 'ActivityReport/Withdrawals Report.csv');
});

test('startImport handles corrupted or non-ZIP files gracefully and updates progressSpan', async () => {
	const progressSpan = { textContent: '' };
	let createdInput;
	globalThis.document = {
		createElement() {
			createdInput = {
				type: '',
				files: [new File(['not a valid zip'], 'bad.zip')],
				setAttribute() {},
				click() {},
				onchange: null,
			};
			return createdInput;
		},
		querySelector(sel) {
			return sel === 'span#import-progress' ? progressSpan : null;
		},
	};

	startImport(true);
	const origError = console.error;
	console.error = () => {};
	try {
		await createdInput.onchange();
	} finally {
		console.error = origError;
	}

	assert.match(progressSpan.textContent, /^Failed to read ZIP file:/);
});

test('performImport settles and reports error when FileReader fails instead of hanging', async () => {
	const progressSpan = { textContent: '' };
	globalThis.document = {
		location: {
			pathname: '/app/ZHprivateTax2025/',
			hash: '#/demo/dialogs/securities/securities-detail',
		},
		querySelector(sel) {
			return sel === 'span#import-progress' ? progressSpan : null;
		},
	};

	const OriginalFileReader = globalThis.FileReader;
	globalThis.FileReader = class FailingFileReader {
		readAsText() {
			this.error = new Error('disk read failure');
			setTimeout(() => this.onerror(), 0);
		}
	};

	const origError = console.error;
	console.error = () => {};
	try {
		const files = [new File(['data'], 'Releases Net Shares Report.csv')];
		await performImport(files, true);
	} finally {
		console.error = origError;
		globalThis.FileReader = OriginalFileReader;
	}

	assert.match(progressSpan.textContent, /Failed to read report files:.*disk read failure/);
});
