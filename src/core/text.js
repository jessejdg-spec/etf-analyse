/** Hoofdletters, geen accenten of leestekens, enkele spaties. */
export const normalize = (s) => String(s ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
