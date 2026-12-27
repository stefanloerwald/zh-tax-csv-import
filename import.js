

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
	if (document.querySelector('span#import-progress')) {
		console.log('Import button already added.');
		return;
	}

	const addRowButton = table.querySelector('button.add-new-row-button') || document.querySelector('button.add-new-row-button');
	if (!addRowButton) {
		console.log('Add row button not found, cannot add import button.');
		return;
	}
	// add a span to indicate progress
	const progressSpan = document.createElement('span');
	progressSpan.id = 'import-progress';
	progressSpan.textContent = 'Select file to import transactions.';
	addRowButton.insertAdjacentElement('afterend', progressSpan);
	chrome.storage.sync.get({
		ibkr: true,
		morganStanleyAtWork: true,
	}, function (items) {
		// add a button next to this addRowButton for importing CSV
		if (items.ibkr) {
			const importButton = addRowButton.cloneNode(true);
			importButton.classList.add('zh-tax-csv-import-button');
			importButton.querySelector('span').textContent = 'IBKR import';
			importButton.onclick = () => ibkr.startImport(is_wv);
			addRowButton.insertAdjacentElement('afterend', importButton);
		}
		if (items.morganStanleyAtWork) {
			const importButton = addRowButton.cloneNode(true);
			importButton.classList.add('zh-tax-csv-import-button');
			importButton.querySelector('span').textContent = 'Morgan Stanley At Work import';
			importButton.onclick = () => morganStanleyAtWork.startImport(is_wv);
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
}

importAndStart();
