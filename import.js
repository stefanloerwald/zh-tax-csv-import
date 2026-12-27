

const createImportButton = (addRowButton, label, onClick) => {
	const importButton = addRowButton.cloneNode(true);
	importButton.removeAttribute('id');
	importButton.classList.remove('add-new-row-button');
	importButton.classList.add('zh-tax-csv-import-button');
	const labelSpan = importButton.querySelector('span');
	if (labelSpan) {
		labelSpan.textContent = label;
	} else {
		importButton.textContent = label;
	}
	importButton.onclick = onClick;
	return importButton;
};

let storageRequestInFlight = false;

const start = (ibkr, morganStanleyAtWork) => {
	// find the buy/sell table
	const wv_table = document.querySelector('zhp-securities-detail-buy-sell-table');
	const da1_table = document.querySelector('zhp-da1-detail-buy-sell-table');
	if (!wv_table && !da1_table) {
		console.log('not on the right page, it seems: table missing. Import only works in the Wertschriftenverzeichnis or DA-1.');
		return;
	}
	const is_wv = !!wv_table;
	const table = is_wv ? wv_table : da1_table;
	// if an import-progress span is already present, then the stuff was already added
	if (document.querySelector('span#import-progress') || storageRequestInFlight) {
		console.log('Import button already added.');
		return;
	}

	const addRowButton = table.querySelector('button.add-new-row-button') || document.querySelector('button.add-new-row-button');
	if (!addRowButton) {
		console.log('Add row button not found, cannot add import button.');
		return;
	}
	storageRequestInFlight = true;
	chrome.storage.sync.get({
		ibkr: true,
		morganStanleyAtWork: true,
	}, function (items) {
		storageRequestInFlight = false;
		if (!items.ibkr && !items.morganStanleyAtWork) {
			return;
		}
		if (document.querySelector('span#import-progress')) {
			return;
		}
		// add a span to indicate progress
		const progressSpan = document.createElement('span');
		progressSpan.id = 'import-progress';
		progressSpan.textContent = 'Select file to import transactions.';
		addRowButton.insertAdjacentElement('afterend', progressSpan);
		// add a button next to this addRowButton for importing CSV
		if (items.ibkr) {
			const importButton = createImportButton(addRowButton, 'IBKR import', () => ibkr.startImport(is_wv));
			addRowButton.insertAdjacentElement('afterend', importButton);
		}
		if (items.morganStanleyAtWork) {
			const importButton = createImportButton(addRowButton, 'Morgan Stanley At Work import', () => morganStanleyAtWork.startImport(is_wv));
			addRowButton.insertAdjacentElement('afterend', importButton);
		}
	});

}

const importAndStart = async () => {
	const ibkr_src = chrome.runtime.getURL("import_ibkr.js");
	const ibkr = await import(ibkr_src);
	const morganStanleyAtWork_src = chrome.runtime.getURL("import_morganStanleyAtWork.js");
	const morganStanleyAtWork = await import(morganStanleyAtWork_src);
	// Create an observer instance linked to the callback function
	const observer = new MutationObserver(() => start(ibkr, morganStanleyAtWork));
	
	// Start observing the target node for configured mutations
	observer.observe(document.body, { childList: true, subtree: true });
	start(ibkr, morganStanleyAtWork);
}

importAndStart();
