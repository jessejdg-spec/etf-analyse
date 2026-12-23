// Tolerante, begrensde CSV-lezer. Voert niets uit; levert uitsluitend tekst.
export const CSV_LIMITS = { bytes: 10 * 1024 * 1024, rows: 50000, cols: 60, cell: 5000 };
export class ImportError extends Error {}

export function decodeText(buf) {
  const b = new Uint8Array(buf);
  if (b.length === 0) throw new ImportError('Het bestand is leeg.');
  if (b.length > CSV_LIMITS.bytes) throw new ImportError('Het bestand is groter dan 10 MB. Gebruik een kleiner bestand.');
  if (b[0] === 0x50 && b[1] === 0x4b) throw new ImportError('Dit is een Excel- of zipbestand, geen CSV. Sla het eerst op als CSV.');
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(b); }
  catch { text = new TextDecoder('windows-1252').decode(b); }
  if (text.includes('\0')) throw new ImportError('Dit lijkt geen tekstbestand (binaire inhoud gevonden).');
  text = text.replace(/^\uFEFF/, '');
  if (!text.trim()) throw new ImportError('Het bestand is leeg.');
  return text;
}
export function detectDelimiter(text) {
  const line = text.split(/\r?\n/).find((l) => l.trim() && !l.startsWith('#')) ?? '';
  const counts = ['\t', ';', ','].map((d) => {
    let n = 0, q = false;
    for (const ch of line) { if (ch === '"') q = !q; else if (ch === d && !q) n++; }
    return [d, n];
  });
  counts.sort((a, b) => b[1] - a[1]);
  return counts[0][1] ? counts[0][0] : null;
}
/** RFC 4180 met tolerantie voor losse aanhalingstekens. Geeft [{line, cells}] */
export function parseCSV(text, delim, quotes = delim !== '\t') {
  const rows = []; let cells = [], cell = '', inQ = false, line = 1, start = 1;
  const endCell = () => { if (cell.length > CSV_LIMITS.cell) throw new ImportError(`Regel ${line}: veld is langer dan ${CSV_LIMITS.cell} tekens.`); cells.push(cell); cell = ''; if (cells.length > CSV_LIMITS.cols) throw new ImportError(`Regel ${line}: te veel kolommen.`); };
  const endRow = () => { endCell(); if (cells.some((c) => c.trim())) rows.push({ line: start, cells }); cells = []; start = line + 1; if (rows.length > CSV_LIMITS.rows) throw new ImportError(`Meer dan ${CSV_LIMITS.rows} regels. Gebruik een kleiner bestand.`); };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQ) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else inQ = false; }
      else { if (ch === '\n') line++; cell += ch; if (cell.length > CSV_LIMITS.cell) throw new ImportError(`Vanaf regel ${start}: aanhalingsteken niet gesloten of veld te lang. Het bestand lijkt beschadigd.`); }
    } else if (ch === '"' && quotes && cell === '') inQ = true;
    else if (ch === delim) endCell();
    else if (ch === '\n') { endRow(); line++; }
    else if (ch === '\r') { if (text[i + 1] !== '\n') { endRow(); line++; } }
    else cell += ch;
  }
  if (inQ) throw new ImportError(`Vanaf regel ${start}: aanhalingsteken niet gesloten. Het bestand lijkt afgebroken.`);
  if (cell || cells.length) endRow();
  return rows;
}
