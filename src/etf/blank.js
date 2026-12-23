import { uid } from '../core/model.js';
export const blankFund = () => ({ id: uid(), isin: '', name: '', symbol: '', symbolCurrency: '', index: '', replication: null, distribution: null, ter: null, size: null, td: null, spread: null, top10: null, geo: null, sector: null, prices: null, holdings: null });
