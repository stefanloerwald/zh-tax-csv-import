import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { getSaleEvents } from '../import_morganStanleyAtWork.js';

const importJsSource = fs.readFileSync(new URL('../import.js', import.meta.url), 'utf8');

function createMockElement(tagName, { id = '', classes = [] } = {}) {
	const classSet = new Set(classes);
	const el = {
		tagName: tagName.toUpperCase(),
		id,
		textContent: '',
		children: [],
		parent: null,
		onclick: null,
		classList: {
			add(c) {
				classSet.add(c);
			},
			remove(c) {
				classSet.delete(c);
			},
			contains(c) {
				return classSet.has(c);
			},
		},
		removeAttribute(name) {
			if (name === 'id') {
				el.id = '';
			}
		},
		appendChild(child) {
			child.parent = el;
			el.children.push(child);
			return child;
		},
		insertAdjacentElement(_pos, sibling) {
			sibling.parent = el.parent;
			const idx = el.parent.children.indexOf(el);
			el.parent.children.splice(idx + 1, 0, sibling);
			return sibling;
		},
		cloneNode() {
			const copy = createMockElement(el.tagName, { id: el.id, classes: [...classSet] });
			copy.textContent = el.textContent;
			for (const child of el.children) {
				const childCopy = child.cloneNode();
				childCopy.parent = copy;
				copy.children.push(childCopy);
			}
			return copy;
		},
		querySelector(selector) {
			return findFirst(el.children, selector);
		},
		querySelectorAll(selector) {
			const results = [];
			collectAll(el.children, selector, results);
			return results;
		},
	};
	return el;
}

function matchesSelector(el, selector) {
	if (selector === 'span#import-progress') {
		return el.tagName === 'SPAN' && el.id === 'import-progress';
	}
	if (selector === 'button.add-new-row-button') {
		return el.tagName === 'BUTTON' && el.classList.contains('add-new-row-button');
	}
	if (selector === 'button') {
		return el.tagName === 'BUTTON';
	}
	if (selector === 'span') {
		return el.tagName === 'SPAN';
	}
	return el.tagName === selector.toUpperCase();
}

function findFirst(nodes, selector) {
	for (const node of nodes) {
		if (matchesSelector(node, selector)) {
			return node;
		}
		const nested = findFirst(node.children, selector);
		if (nested) {
			return nested;
		}
	}
	return null;
}

function collectAll(nodes, selector, out) {
	for (const node of nodes) {
		if (matchesSelector(node, selector)) {
			out.push(node);
		}
		collectAll(node.children, selector, out);
	}
}

async function runImportScript({ storageItems, hasInnerSpan = true }) {
	const body = createMockElement('body');
	const table = createMockElement('zhp-securities-detail-buy-sell-table');
	const addRowButton = createMockElement('button', {
		id: 'add-row-btn',
		classes: ['add-new-row-button', 'primary'],
	});
	if (hasInnerSpan) {
		const span = createMockElement('span');
		span.textContent = 'Add row';
		addRowButton.appendChild(span);
	} else {
		addRowButton.textContent = 'Add row';
	}
	table.appendChild(addRowButton);
	body.appendChild(table);

	const document = {
		body,
		createElement: (tag) => createMockElement(tag),
		querySelector: (sel) => body.querySelector(sel),
		querySelectorAll: (sel) => body.querySelectorAll(sel),
	};

	class MockMutationObserver {
		observe() {}
	}

	const context = vm.createContext({
		document,
		MutationObserver: MockMutationObserver,
		chrome: {
			runtime: { getURL: (p) => p },
			storage: {
				sync: {
					get(_defaults, cb) {
						cb(storageItems);
					},
				},
			},
		},
		console: { log() {} },
	});

	const testableSource = importJsSource
		.replace('await import(ibkr_src)', '{ startImport() {} }')
		.replace('await import(morganStanleyAtWork_src)', '{ startImport() {} }');

	vm.runInContext(testableSource, context);
	await new Promise((r) => setTimeout(r, 0));

	return { document, table };
}

test('injects controls immediately on already-rendered table and cleans cloned button id/class', async () => {
	const { document } = await runImportScript({
		storageItems: { ibkr: true, morganStanleyAtWork: true },
		hasInnerSpan: true,
	});

	assert.equal(document.querySelectorAll('span#import-progress').length, 1);
	const allButtons = document.querySelectorAll('button');
	assert.equal(allButtons.length, 3);
	// Only the original button keeps id and add-new-row-button class
	assert.equal(document.querySelectorAll('button.add-new-row-button').length, 1);
	assert.equal(allButtons.filter((b) => b.id === 'add-row-btn').length, 1);
});

test('handles addRowButton without an inner span element', async () => {
	const { document } = await runImportScript({
		storageItems: { ibkr: true, morganStanleyAtWork: false },
		hasInnerSpan: false,
	});

	const buttons = document.querySelectorAll('button');
	assert.equal(buttons.length, 2);
	assert.equal(buttons[1].textContent, 'IBKR import');
});

test('does not inject progress span when all brokers are disabled in settings', async () => {
	const { document } = await runImportScript({
		storageItems: { ibkr: false, morganStanleyAtWork: false },
	});

	assert.equal(document.querySelectorAll('span#import-progress').length, 0);
	assert.equal(document.querySelectorAll('button').length, 1);
});

test('getSaleEvents returns transactions synchronously rather than a Promise', () => {
	const result = getSaleEvents(
		'Execution Date,Order Number,Plan,Type,Order Status,Price,Quantity\n25-Jan-2025,1,RSU,Sale,Completed,100,-10'
	);
	assert.equal(Array.isArray(result), true);
	assert.equal(result.length, 1);
});
