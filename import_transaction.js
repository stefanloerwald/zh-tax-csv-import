

class Transaction {
    constructor(amount, date) {
        this.amount = amount;
        this.date = date;
    }
}

const parseNumericAmount = (amount) => {
	if (amount === null || amount === undefined) {
		throw new Error(`Invalid transaction amount: ${amount}`);
	}
	if (typeof amount === 'string' && amount.trim() === '') {
		throw new Error('Invalid transaction amount: empty string');
	}
	const numericAmount = Number(amount);
	if (!Number.isFinite(numericAmount)) {
		throw new Error(`Invalid transaction amount: ${amount}`);
	}
	return numericAmount;
};

const enterTransaction = async (taxYear, taxId, transaction, is_wv) => {
	const numericAmount = parseNumericAmount(transaction.amount);
	const headers = new Headers();
	headers.append("Content-Type", "application/json");

	// 1. add a row (returns row index context)
	const response = await fetch(`https://zhp.services.zh.ch/api/ZHprivateTax${taxYear}/${taxId}/view/wizard.${(is_wv ? 'securities' : 'da1')}/table`, {
		method: "post",
		body: JSON.stringify({
			action: "ADD_ROW",
			rowIndex: -1,
			tableContext: null,
			tableId: `${(is_wv ? 'securities' : 'da1')}WAAdditionDivestitureDetail`
		}),
		headers: headers
	});
	if (!response.ok) {
		throw new Error(`Failed to add row (HTTP ${response.status})`);
	}
	const jsonResponse = await response.json();
	const rows = jsonResponse?.view?.[1]?.dialog?.tables?.[1]?.rows;
	const addedRow = Array.isArray(rows) ? rows[rows.length - 1] : undefined;
	const rowContext = addedRow?.[0]?.context;
	if (!rowContext) {
		throw new Error('Unexpected API response: missing row context');
	}
	// Set KAUF/VERKAUF
	const typePromise = fetch(`https://zhp.services.zh.ch/api/ZHprivateTax${taxYear}/${taxId}/view/wizard.${(is_wv ? 'securities' : 'da1')}/entity`, {
		method: "post",
		body: JSON.stringify({
			context: rowContext,
			deleteImport: false,
			id: `${(is_wv ? 'securities' : 'da1')}WAAdditionDivestitureDetailReason`,
			value: (numericAmount >= 0 ? "00" : "10") // transaction table contains purchases as positive values, and sales as negative values. Reason "00" is KAUF, "10" is VERKAUF.
		}),
		headers: headers
	});
	// Set amount
	const amountPromise = fetch(`https://zhp.services.zh.ch/api/ZHprivateTax${taxYear}/${taxId}/view/wizard.${(is_wv ? 'securities' : 'da1')}/entity`, {
		method: "post",
		body: JSON.stringify({
			context: rowContext,
			deleteImport: false,
			id: `${(is_wv ? 'securities' : 'da1')}WAAdditionDivestitureDetailFaceValueQuantity`,
			value: Math.abs(numericAmount) // reason already handles whether it's a sale or purchase, quantity is expected to be positive.
		}),
		headers: headers
	});
	// Set date
	const datePromise = fetch(`https://zhp.services.zh.ch/api/ZHprivateTax${taxYear}/${taxId}/view/wizard.${(is_wv ? 'securities' : 'da1')}/entity`, {
		method: "post",
		body: JSON.stringify({
			context: rowContext,
			deleteImport: false,
			id: `${(is_wv ? 'securities' : 'da1')}WAAdditionDivestitureDetailDate`,
			value: transaction.date // assumed to be in format DD.MM.YYYY
		}),
		headers: headers
	});
	const responses = await Promise.all([typePromise, amountPromise, datePromise]);
	for (const res of responses) {
		if (!res.ok) {
			throw new Error(`Failed to update transaction field (HTTP ${res.status})`);
		}
	}
}

let importInProgress = false;

const isImportInProgress = () => importInProgress;

const setImportButtonsDisabled = (disabled) => {
	const buttons = document.querySelectorAll ? document.querySelectorAll('button.zh-tax-csv-import-button') : [];
	for (const button of buttons) {
		button.disabled = disabled;
	}
};

const triggerUiRefresh = (is_wv) => {
	const prefix = is_wv ? 'securities' : 'da1';
	const slider = document.querySelector(`input[type="checkbox"][id^="slider_${prefix}WAHasAdditionDivestitureDetail"]`);
	if (!slider) {
		return false;
	}
	if (!slider.disabled) {
		slider.click();
		return true;
	}
	if (typeof Event === 'function' && typeof slider.dispatchEvent === 'function') {
		slider.dispatchEvent(new Event('change', { bubbles: true }));
		return true;
	}
	return false;
};

const enterTransactions = (taxYear, taxId, transactions, is_wv) => {
    if (importInProgress) {
        console.warn('An import is already in progress; ignoring concurrent import request.');
        return Promise.resolve(false);
    }
    importInProgress = true;
    setImportButtonsDisabled(true);

    const progressSpan = document.querySelector('span#import-progress');

    let chain = Promise.resolve();
    let count = 0;
    for (let transaction of transactions) {
        chain = chain
            .then(() => {
                return enterTransaction(taxYear, taxId, transaction, is_wv);
            })
            .then(() => {
                ++count;
                if (progressSpan) {
                    progressSpan.textContent = `Imported ${count} of ${transactions.length} transactions.`;
                }
            });
    }
	chain = chain.then(() => {
		if (count === 0) {
			return;
		}
		if (Number(taxYear) < 2025) {
			document.location.reload();
		} else {
			triggerUiRefresh(is_wv);
		}
	});
	return chain.catch((err) => {
		console.error('Transaction import failed:', err);
		if (progressSpan) {
			progressSpan.textContent = `Import failed after ${count} of ${transactions.length} transactions: ${err.message}`;
		}
	}).finally(() => {
		importInProgress = false;
		setImportButtonsDisabled(false);
	});
}

export {enterTransactions, enterTransaction, triggerUiRefresh, isImportInProgress, Transaction};
