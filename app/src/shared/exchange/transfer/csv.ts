// The CSV of a Dredda transfer (dreda-transfer v1): UTF-8 with a byte
// order mark, CRLF line ends, every cell quoted and its quotes doubled.
//
// Pure.

export const TRANSFER_COLUMNS = ['Path', 'ID', 'Parent ID', 'Ref', 'Name', 'Date', 'Amount', 'Wallet', 'Record'] as const;

export const csvCell = (value: string | number) => `"${String(value).replace(/"/g, '""')}"`;

/** The header and rows as one CSV text, byte order mark first, every line ended by CRLF. */
export function toTransferCsv(rows: (string | number)[][], headers: readonly string[] = TRANSFER_COLUMNS): string {
  return '\ufeff' + [headers, ...rows].map((r) => r.map(csvCell).join(',') + '\r\n').join('');
}

/** Reads such a CSV back into rows (the header first). For the tests and for Dredda's checks. */
export function parseTransferCsv(text: string): string[][] {
  const src = text.startsWith('\ufeff') ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let i = 0;
  while (i < src.length) {
    if (src[i] !== '"') throw new Error(`Every cell is quoted; found ${JSON.stringify(src[i])} at ${i}`);
    let cell = '';
    i++;
    for (;;) {
      if (i >= src.length) throw new Error('A quoted cell is not closed');
      if (src[i] === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i += 2;
          continue;
        }
        i++;
        break;
      }
      cell += src[i++];
    }
    row.push(cell);
    if (src[i] === ',') i++;
    else if (src[i] === '\r' && src[i + 1] === '\n') {
      rows.push(row);
      row = [];
      i += 2;
    } else throw new Error(`Expected a comma or CRLF at ${i}`);
  }
  if (row.length) throw new Error('The last line has no CRLF');
  return rows;
}
