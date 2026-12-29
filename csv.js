/**
 * Parses RFC-4180 CSV text into an array of rows (arrays of field strings),
 * preserving commas inside quoted fields and unescaping doubled quotes ("").
 */
const parseCsv = (content) => {
    const text = content.startsWith('\uFEFF') ? content.slice(1) : content;
    const rows = [];
    let row = [];
    let field = '';
    let inQuotes = false;

    for (let i = 0; i < text.length; i++) {
        const ch = text[i];

        if (inQuotes) {
            if (ch === '"') {
                if (text[i + 1] === '"') {
                    field += '"';
                    i++;
                } else {
                    inQuotes = false;
                }
            } else {
                field += ch;
            }
        } else if (ch === '"') {
            inQuotes = true;
        } else if (ch === ',') {
            row.push(field);
            field = '';
        } else if (ch === '\r' || ch === '\n') {
            if (ch === '\r' && text[i + 1] === '\n') {
                i++;
            }
            row.push(field);
            field = '';
            if (row.length > 1 || row[0] !== '') {
                rows.push(row);
            }
            row = [];
        } else {
            field += ch;
        }
    }

    if (field !== '' || row.length > 0) {
        row.push(field);
        if (row.length > 1 || row[0] !== '') {
            rows.push(row);
        }
    }

    return rows;
};

/**
 * Normalizes numeric quantity strings that may include thousands separators
 * (e.g. "1,500" or "-1,250.5").
 */
const parseQuantity = (raw) => {
    if (typeof raw === 'number') {
        return raw;
    }
    if (typeof raw !== 'string') {
        return Number(raw);
    }
    return Number(raw.trim().replaceAll(',', ''));
};

export { parseCsv, parseQuantity };
