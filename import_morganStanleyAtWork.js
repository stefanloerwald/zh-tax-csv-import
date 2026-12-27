import { Transaction, enterTransactions } from "./import_transaction.js";
import * as fflate from "./node_modules/fflate/esm/browser.js";
import { parseCsv, parseQuantity } from "./csv.js";

const startImport = (is_wv) => {
    let input = document.createElement("input");
    input.type = "file";
    input.multiple = false;
    input.setAttribute("accept", ".zip");
    input.onchange = async function () {
        const file = input.files[0];
        if (!file) {
            return;
        }

        const zipBuffer = new Uint8Array(await file.arrayBuffer());
        const unzipped = fflate.unzipSync(zipBuffer);
        const fileArray = Object.keys(unzipped)
            .filter(filename => unzipped[filename].length > 0)
            .map(filename => new File([unzipped[filename]], filename));
        performImport(fileArray, is_wv);
    };
    input.click();
}

const monthNameToMM = (v) => {
    switch (v) {
        case "Jan": return "01";
        case "Feb": return "02";
        case "Mar": return "03";
        case "Apr": return "04";
        case "May": return "05";
        case "Jun": return "06";
        case "Jul": return "07";
        case "Aug": return "08";
        case "Sep": return "09";
        case "Oct": return "10";
        case "Nov": return "11";
        case "Dec": return "12";
        default: return "";
    }
}

const parseMorganStanleyDate = (rawDate) => {
    if (typeof rawDate !== 'string') {
        return null;
    }
    const match = rawDate.trim().match(/^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/);
    if (!match) {
        return null;
    }
    const day = Number(match[1]);
    const monthKey = match[2][0].toUpperCase() + match[2].slice(1).toLowerCase();
    const month = monthNameToMM(monthKey);
    if (!month || day < 1 || day > 31) {
        return null;
    }
    return `${String(day).padStart(2, '0')}.${month}.${match[3]}`;
};

const getVestingEvents = (inputFileContent) => {
    // Expected CSV schema: "Date,Order Number,Plan,Type,Order Status,Price,Quantity,Net Share Proceeds,Net Share Proceeds,Tax Payment Method"
    // Relevant fields: 0: Date, 6: Quantity
    const dateColumn = 0;
    const quantityColumn = 6;
    const lines = parseCsv(inputFileContent);
    const transactions = [];
    for (const entry of lines) {
        if (entry.length <= quantityColumn) {
            continue;
        }
        const date = parseMorganStanleyDate(entry[dateColumn]);
        if (!date) {
            continue;
        }
        const amount = parseQuantity(entry[quantityColumn]);
        transactions.push(new Transaction(amount, date));
    }
    return transactions;
}

const getSaleEvents = (inputFileContent) => {
    // Expected CSV schema: "Execution Date,Order Number,Plan,Type,Order Status,Price,Quantity,Net Amount,Net Share Proceeds,Tax Payment Method"
    // Relevant fields: 0: Execution Date, 2: Plan, 6: Quantity
    const dateColumn = 0;
    const planColumn = 2;
    const quantityColumn = 6;
    const lines = parseCsv(inputFileContent);
    const transactions = [];
    for (const entry of lines) {
        if (entry.length <= quantityColumn || entry[planColumn] == 'Cash') {
            continue;
        }
        const date = parseMorganStanleyDate(entry[dateColumn]);
        if (!date) {
            continue;
        }
        const amount = parseQuantity(entry[quantityColumn]);
        transactions.push(new Transaction(amount, date));
    }
    return transactions;
}

const performImport = (files, is_wv) => {
    // get ID from current url.
    // Structure is https://zhp.services.zh.ch/app/ZHprivateTax2024/#/${TAXID}/dialogs/securities/securities-detail
    const taxId = document.location.hash.split('/')[1];
    const taxYearMatch = document.location.pathname.match(/ZHprivateTax(\d{4})/);
    if (!taxId || !taxYearMatch) {
        return;
    }
    const taxYear = taxYearMatch[1];
    let resolveVesting = undefined;
    const vestingPromise = new Promise(r => { resolveVesting = r });
    let resolveSales = undefined;
    let salesPromise = new Promise(r => { resolveSales = r });
    const releasesFile = files.find(f => f.name == "Releases Net Shares Report.csv")
    if (releasesFile) {
        // Extract vesting events from "Releases Net Shares Report.csv"
        const readerVesting = new FileReader();
        readerVesting.onload = (e) => {
            resolveVesting(getVestingEvents(e.target.result));
        };
        readerVesting.readAsText(releasesFile, "UTF-8");
    } else {
        resolveVesting([]);
    }
    // Extract sale events from "Withdrawals Report.csv"
    const withdrawalsFile = files.find(f => f.name == "Withdrawals Report.csv")
    if (withdrawalsFile) {
        const readerWithdrawals = new FileReader();
        readerWithdrawals.onload = (e) => {
            resolveSales(getSaleEvents(e.target.result));
        };
        readerWithdrawals.readAsText(withdrawalsFile, "UTF-8");
    } else {
        resolveSales([]);
    }
    Promise.all([vestingPromise, salesPromise]).then(([vestings, sales]) => {
        const transactions = [vestings, sales].flat();
        enterTransactions(taxYear, taxId, transactions, is_wv);
    })
}

export { startImport, performImport, parseMorganStanleyDate, getVestingEvents, getSaleEvents };
