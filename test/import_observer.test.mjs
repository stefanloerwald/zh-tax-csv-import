import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const importJsSource = fs.readFileSync(new URL('../import.js', import.meta.url), 'utf8');

function createMockElement(tagName, { id = '', className = '' } = {}) {
	const el = {
		tagName: tagName.toUpperCase(),
		id,
		className,
		classList: {
			add(cls) {
				const parts = new Set(el.className.split(/\s+/).filter(Boolean));
				parts.add(cls);
				el.className = [...parts].join(' ');
			},
			remove(cls) {
				const parts = new Set(el.className.split(/\s+/).filter(Boolean));
				parts.delete(cls);
				el.className = [...parts].join(' ');
			},
			contains(cls) {
				return el.className.split(/\s+/).includes(cls);
			},
		},
		removeAttribute(name) {
			if (name === 'id') {
				el.id = '';
			}
		},
		textContent: '',
		children: [],
		parent: null,
		onclick: null,
		appendChild(child) {
			child.parent = this;
			this.children.push(child);
			notifyMutation();
			return child;
		},
		insertAdjacentElement(position, sibling) {
			assert.equal(position, 'afterend');
			sibling.parent = this.parent;
			const idx = this.parent.children.indexOf(this);
			this.parent.children.splice(idx + 1, 0, sibling);
			notifyMutation();
			return sibling;
		},
		cloneNode() {
			const copy = createMockElement(this.tagName, { id: this.id, className: this.className });
			for (const child of this.children) {
				const childCopy = child.cloneNode();
				childCopy.parent = copy;
				copy.children.push(childCopy);
			}
			return copy;
		},
		querySelector(selector) {
			return findFirst(this.children, selector);
		},
		querySelectorAll(selector) {
			const results = [];
			collectAll(this.children, selector, results);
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
		return el.tagName === 'BUTTON' && el.className.split(/\s+/).includes('add-new-row-button');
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

let activeObserverCallback = null;
let mutationCount = 0;

function notifyMutation() {
	if (!activeObserverCallback) {
		return;
	}
	mutationCount += 1;
	if (mutationCount > 50) {
		throw new Error('Infinite MutationObserver loop detected');
	}
	activeObserverCallback();
}

async function runImportScript({ buttonInsideTable }) {
	activeObserverCallback = null;
	mutationCount = 0;

	const body = createMockElement('body');
	const table = createMockElement('zhp-securities-detail-buy-sell-table');
	const addRowButton = createMockElement('button', { className: 'add-new-row-button' });
	const buttonLabel = createMockElement('span');
	buttonLabel.textContent = 'Add row';
	addRowButton.appendChild(buttonLabel);

	body.appendChild(table);
	if (buttonInsideTable) {
		table.appendChild(addRowButton);
	} else {
		body.appendChild(addRowButton);
	}

	const document = {
		body,
		createElement: (tag) => createMockElement(tag),
		querySelector: (sel) => body.querySelector(sel),
		querySelectorAll: (sel) => body.querySelectorAll(sel),
	};

	class MockMutationObserver {
		constructor(cb) {
			this.cb = cb;
		}
		observe() {
			activeObserverCallback = this.cb;
		}
	}

	const context = vm.createContext({
		document,
		MutationObserver: MockMutationObserver,
		chrome: {
			runtime: {
				getURL: (path) => path,
			},
			storage: {
				sync: {
					get(_defaults, cb) {
						cb({ ibkr: true, morganStanleyAtWork: true });
					},
				},
			},
		},
		console: { log() {} },
	});

	// Replace dynamic import() calls with stub modules for the vm test
	const testableSource = importJsSource
		.replace('await import(ibkr_src)', '{ startImport() {} }')
		.replace('await import(morganStanleyAtWork_src)', '{ startImport() {} }');

	vm.runInContext(testableSource, context);
	await new Promise((r) => setTimeout(r, 0));

	// Trigger initial DOM mutation as Angular renders
	notifyMutation();

	return { document, table, mutationCount };
}

test('does not enter an infinite MutationObserver loop when addRowButton is outside table', async () => {
	const { document } = await runImportScript({ buttonInsideTable: false });
	assert.equal(document.querySelectorAll('span#import-progress').length, 1);
	const buttons = document.querySelectorAll('button');
	// Original add-row button + IBKR + Morgan Stanley At Work
	assert.equal(buttons.length, 3);
	assert.equal(document.querySelectorAll('button.add-new-row-button').length, 1);
});

test('injects import controls once when addRowButton is inside table', async () => {
	const { document, table } = await runImportScript({ buttonInsideTable: true });
	assert.equal(document.querySelectorAll('span#import-progress').length, 1);
	assert.equal(table.querySelectorAll('button').length, 3);
	assert.equal(table.querySelectorAll('button.add-new-row-button').length, 1);
});
