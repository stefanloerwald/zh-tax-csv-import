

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
	const prefix = is_wv ? 'securities' : 'da1';
	const entityUrl = `https://zhp.services.zh.ch/api/ZHprivateTax${taxYear}/${taxId}/view/wizard.${prefix}/entity`;
	const fields = [
		{
			// Set KAUF/VERKAUF: purchases as positive values ("00" = KAUF), sales as negative values ("10" = VERKAUF).
			id: `${prefix}WAAdditionDivestitureDetailReason`,
			value: (numericAmount >= 0 ? "00" : "10"),
		},
		{
			// Set amount: reason already handles purchase vs sale, quantity is expected to be positive.
			id: `${prefix}WAAdditionDivestitureDetailFaceValueQuantity`,
			value: Math.abs(numericAmount),
		},
		{
			// Set date: assumed to be in format DD.MM.YYYY
			id: `${prefix}WAAdditionDivestitureDetailDate`,
			value: transaction.date,
		},
	];
	// Update fields sequentially to avoid concurrent server-side session/optimistic-lock HTTP 500 errors.
	for (const field of fields) {
		const res = await fetchWithRetry(entityUrl, {
			method: "post",
			body: JSON.stringify({
				context: rowContext,
				deleteImport: false,
				id: field.id,
				value: field.value,
			}),
			headers: headers,
		}, retryOptions);
		if (!res.ok) {
			let bodyPreview = '';
			try {
				bodyPreview = res.text ? (await res.text()).slice(0, 300) : '';
			} catch {
				// ignore body read errors
			}
			if (bodyPreview) {
				console.error(`Failed to update ${field.id} (HTTP ${res.status}):`, bodyPreview);
			}
			throw new Error(`Failed to update transaction field ${field.id} (HTTP ${res.status})`);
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

    if (transactions.length === 0) {
        updateProgress('No matching transactions found.');
        return Promise.resolve();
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
