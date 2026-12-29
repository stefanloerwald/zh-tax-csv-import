import { enterTransactions, Transaction } from "./import_transaction.js";
import { parseCsv, parseQuantity } from "./csv.js";

const startImport = (is_wv) => {
    let input = document.createElement("input");
    input.type = "file";
    input.multiple = false;
    input.setAttribute("accept", ".csv");
    input.onchange = function () {
        const file = input.files[0];
        if (!file) {
            return;
        }
        var reader = new FileReader();
        reader.onload = (e) => {
            performImport(e.target.result, is_wv);
        };
        reader.readAsText(file, "UTF-8");
    };
    input.click();
};

const normalizeIsin = (value) => {
    if (typeof value !== 'string') {
        return '';
    }
    return value.replace(/^\uFEFF/, '').replace(/\s+/g, '').toUpperCase();
};

const parseIbkrDate = (rawDate) => {
    if (typeof rawDate !== 'string') {
        return null;
    }
    const datePart = rawDate.trim().split(';')[0];
    const match = datePart.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) {
        return null;
    }
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (month < 1 || month > 12 || day < 1 || day > 31) {
        return null;
    }
    return `${match[3]}.${match[2]}.${match[1]}`;
};

const parseIbkrTransactions = (inputFileContent, rawIsin) => {
    const isin = normalizeIsin(rawIsin);
    if (!isin) {
        return [];
    }
    const entries = parseCsv(inputFileContent);
    const matchingEntries = entries.filter(e => e.length >= 3 && normalizeIsin(e[0]) === isin);
    const transactions = [];
    for (const entry of matchingEntries) {
        const date = parseIbkrDate(entry[1]);
        if (!date) {
            console.warn(`Skipping IBKR entry with invalid date: ${entry[1]}`);
            continue;
        }
        const amount = parseQuantity(entry[2]);
        transactions.push(new Transaction(amount, date));
    }
    return transactions;
};

const performImport = (inputFileContent, is_wv) => {
    // get ID from current url.
    // Structure is https://zhp.services.zh.ch/app/ZHprivateTax2024/#/${TAXID}/dialogs/securities/securities-detail
    const taxId = document.location.hash.split('/')[1];
    const taxYearMatch = document.location.pathname.match(/ZHprivateTax(\d{4})/);
    if (!taxId || !taxYearMatch) {
        return;
    }
    const taxYear = taxYearMatch[1];
    const isinInput = document.querySelector(`input#${(is_wv ? 'securities' : 'da1')}WAISINNumber\\:Input`);
    const isin = normalizeIsin(isinInput ? isinInput.value : '');
    if (!isin) {
        const progressSpan = document.querySelector('span#import-progress');
        if (progressSpan) {
            progressSpan.textContent = 'Please enter an ISIN before importing.';
        }
        return;
    }
    const transactions = parseIbkrTransactions(inputFileContent, isin);
    enterTransactions(taxYear, taxId, transactions, is_wv);
}

export {startImport, performImport, normalizeIsin, parseIbkrDate, parseIbkrTransactions};
