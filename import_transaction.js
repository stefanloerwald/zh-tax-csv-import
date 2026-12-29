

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

const DEFAULT_MAX_RETRIES = 3;
const DEFAULT_BASE_DELAY_MS = 200;
const MAX_RETRY_AFTER_MS = 10000;
const RETRYABLE_STATUS_CODES = new Set([408, 409, 429]);

const isRetryableStatus = (status) => RETRYABLE_STATUS_CODES.has(status) || (status >= 500 && status <= 599);

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const getRetryDelayMs = (response, attempt, baseDelayMs) => {
	const retryAfter = response?.headers?.get?.('Retry-After');
	if (retryAfter) {
		const seconds = Number(retryAfter);
		if (Number.isFinite(seconds) && seconds >= 0) {
			return Math.min(seconds * 1000, MAX_RETRY_AFTER_MS);
		}
	}
	return baseDelayMs * (2 ** attempt);
};

const fetchWithRetry = async (url, init, {
	maxRetries = DEFAULT_MAX_RETRIES,
	baseDelayMs = DEFAULT_BASE_DELAY_MS,
	sleep = defaultSleep,
	onRetry = null,
} = {}) => {
	for (let attempt = 0; attempt <= maxRetries; attempt++) {
		try {
			const response = await fetch(url, init);
			if (response.ok || !isRetryableStatus(response.status) || attempt === maxRetries) {
				return response;
			}
			const delayMs = getRetryDelayMs(response, attempt, baseDelayMs);
			if (onRetry) {
				onRetry({ attempt: attempt + 1, maxRetries, status: response.status, delayMs });
			}
			await sleep(delayMs);
		} catch (err) {
			if (attempt === maxRetries) {
				throw err;
			}
			const delayMs = baseDelayMs * (2 ** attempt);
			if (onRetry) {
				onRetry({ attempt: attempt + 1, maxRetries, error: err, delayMs });
			}
			await sleep(delayMs);
		}
	}
};

const enterTransaction = async (taxYear, taxId, transaction, is_wv, retryOptions = {}) => {
	const numericAmount = parseNumericAmount(transaction.amount);
	const headers = new Headers();
	headers.append("Content-Type", "application/json");

	// 1. add a row (returns row index context)
	const response = await fetchWithRetry(`https://zhp.services.zh.ch/api/ZHprivateTax${taxYear}/${taxId}/view/wizard.${(is_wv ? 'securities' : 'da1')}/table`, {
		method: "post",
		body: JSON.stringify({
			action: "ADD_ROW",
			rowIndex: -1,
			tableContext: null,
			tableId: `${(is_wv ? 'securities' : 'da1')}WAAdditionDivestitureDetail`
		}),
		headers: headers
	}, retryOptions);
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
	const typePromise = fetchWithRetry(`https://zhp.services.zh.ch/api/ZHprivateTax${taxYear}/${taxId}/view/wizard.${(is_wv ? 'securities' : 'da1')}/entity`, {
		method: "post",
		body: JSON.stringify({
			context: rowContext,
			deleteImport: false,
			id: `${(is_wv ? 'securities' : 'da1')}WAAdditionDivestitureDetailReason`,
			value: (numericAmount >= 0 ? "00" : "10") // transaction table contains purchases as positive values, and sales as negative values. Reason "00" is KAUF, "10" is VERKAUF.
		}),
		headers: headers
	}, retryOptions);
	// Set amount
	const amountPromise = fetchWithRetry(`https://zhp.services.zh.ch/api/ZHprivateTax${taxYear}/${taxId}/view/wizard.${(is_wv ? 'securities' : 'da1')}/entity`, {
		method: "post",
		body: JSON.stringify({
			context: rowContext,
			deleteImport: false,
			id: `${(is_wv ? 'securities' : 'da1')}WAAdditionDivestitureDetailFaceValueQuantity`,
			value: Math.abs(numericAmount) // reason already handles whether it's a sale or purchase, quantity is expected to be positive.
		}),
		headers: headers
	}, retryOptions);
	// Set date
	const datePromise = fetchWithRetry(`https://zhp.services.zh.ch/api/ZHprivateTax${taxYear}/${taxId}/view/wizard.${(is_wv ? 'securities' : 'da1')}/entity`, {
		method: "post",
		body: JSON.stringify({
			context: rowContext,
			deleteImport: false,
			id: `${(is_wv ? 'securities' : 'da1')}WAAdditionDivestitureDetailDate`,
			value: transaction.date // assumed to be in format DD.MM.YYYY
		}),
		headers: headers
	}, retryOptions);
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

const updateProgress = (text) => {
	const progressSpan = document.querySelector('span#import-progress');
	if (progressSpan) {
		progressSpan.textContent = text;
	}
};

const enterTransactions = (taxYear, taxId, transactions, is_wv, retryOptions = {}) => {
    if (importInProgress) {
        console.warn('An import is already in progress; ignoring concurrent import request.');
        return Promise.resolve(false);
    }
    importInProgress = true;
    setImportButtonsDisabled(true);

    let chain = Promise.resolve();
    let count = 0;
    for (let transaction of transactions) {
        chain = chain
            .then(() => {
                const txRetryOptions = {
                    ...retryOptions,
                    onRetry: (info) => {
                        const reason = info.status ? `HTTP ${info.status}` : (info.error?.message || 'network error');
                        console.warn(`Retrying transaction ${count + 1} of ${transactions.length} (attempt ${info.attempt}/${info.maxRetries}) after ${reason}`);
                        updateProgress(`Retrying transaction ${count + 1} of ${transactions.length} (attempt ${info.attempt}/${info.maxRetries})...`);
                        if (retryOptions.onRetry) {
                            retryOptions.onRetry(info);
                        }
                    },
                };
                return enterTransaction(taxYear, taxId, transaction, is_wv, txRetryOptions);
            })
            .then(() => {
                ++count;
                updateProgress(`Imported ${count} of ${transactions.length} transactions.`);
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
		updateProgress(`Import failed after ${count} of ${transactions.length} transactions: ${err.message}`);
	}).finally(() => {
		importInProgress = false;
		setImportButtonsDisabled(false);
	});
}

export {enterTransactions, enterTransaction, fetchWithRetry, triggerUiRefresh, isImportInProgress, Transaction};
