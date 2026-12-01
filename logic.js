/* ============================================================
   LOGICA PURA — Tenuta Spese
   Nessun accesso a DOM o localStorage: testabile con `node --test`
   (vedi tests/logic.test.js). Caricato da index.html prima dello
   script principale e precaricato dal service worker.
   ============================================================ */
const VOCI_NEEDS_DEFAULT = [
  { id:'alimentari',  nome:'Alimentari',                budget:258 },
  { id:'utenze',      nome:'Utenze (luce/gas/acqua)',   budget:139 },
  { id:'telefonia',   nome:'Telefonia + internet',      budget:37  },
  { id:'carburante',  nome:'Carburante motorino',       budget:30  },
  { id:'farmacia',    nome:'Farmacia ricorrente',       budget:5   },
  { id:'moto',        nome:'Moto: RCA + bollo + manut.',budget:35  },
  { id:'tari',        nome:'TARI',                      budget:7   },
  { id:'sanitarie',   nome:'Sanitarie irregolari',      budget:16  },
  { id:'buffer',      nome:'Buffer / imprevisti',       budget:22  }
];
const VOCI_WANTS_DEFAULT = [
  { id:'ristorazione',  nome:'Ristorazione e vita sociale', budget:200 },
  { id:'online',        nome:'Online (acquisti <100)',      budget:45  },
  { id:'contanti',      nome:'Contanti (barbiere + extra)', budget:35  },
  { id:'bar',           nome:'Bar e caffetterie',           budget:22  },
  { id:'sport',         nome:'Sport / hobby',               budget:14  },
  { id:'abbonamenti',   nome:'Abbonamenti digitali',        budget:12  },
  { id:'altro-wants',   nome:'Altro / imprevisti Wants',    budget:6   },
  { id:'viaggi',        nome:'Viaggi e weekend',            budget:94  },
  { id:'abbigliamento', nome:'Abbigliamento (stagionale)',  budget:65  }
];
const VOCI_SAVINGS_DEFAULT = [
  { id:'tr-fisso',  nome:'Versamento fisso (Trade Republic)', budget:150 }
];

const STATO_DEFAULT = {
  meseCorrente: 'Mag 2026',
  reddito: 1192,
  macros: {
    needs:   { id:'needs',   nome:'Needs',   budget:549, voci: JSON.parse(JSON.stringify(VOCI_NEEDS_DEFAULT))   },
    wants:   { id:'wants',   nome:'Wants',   budget:493, voci: JSON.parse(JSON.stringify(VOCI_WANTS_DEFAULT))   },
    savings: { id:'savings', nome:'Savings', budget:150, voci: JSON.parse(JSON.stringify(VOCI_SAVINGS_DEFAULT)) }
  },
  movimenti: [],
  scontrini: [],
  righeProdotto: [],
  storicoProdotti: {},
  archivioMesi: [],
  entrateExtra: [],
  regoleBanca: {},
  usoVoci: {},
  ricorrenti: [],
  saldoRiportato: { needs:0, wants:0, savings:0 }
};

const VECCHIO_TO_MACRO = {
  'needs-correnti':   'needs',
  'cuscinetto-needs': 'needs',
  'carta-wants':      'wants',
  'cuscinetto-wants': 'wants',
  'trade-republic':   'savings'
};

function rilevaVecchioSchema(obj) {
  return obj && obj.contenitori && obj.contenitori['needs-correnti'];
}

function migraDaVecchioSchema(vecchio) {
  const out = JSON.parse(JSON.stringify(STATO_DEFAULT));
  out.meseCorrente = vecchio.meseCorrente || out.meseCorrente;
  out.reddito = vecchio.reddito ?? out.reddito;

  const sommaBudget = { needs:0, wants:0, savings:0 };
  const vociPerMacro = { needs:[], wants:[], savings:[] };
  const seenIds = { needs:new Set(), wants:new Set(), savings:new Set() };

  Object.values(vecchio.contenitori || {}).forEach(c => {
    const macro = VECCHIO_TO_MACRO[c.id];
    if (!macro) return;
    sommaBudget[macro] += Number(c.budget) || 0;
    (c.voci || []).forEach(v => {
      if (!seenIds[macro].has(v.id)) {
        seenIds[macro].add(v.id);
        vociPerMacro[macro].push({ id:v.id, nome:v.nome, budget:Number(v.budget)||0 });
      }
    });
  });

  ['needs','wants','savings'].forEach(m => {
    out.macros[m].budget = sommaBudget[m] || out.macros[m].budget;
    if (vociPerMacro[m].length) out.macros[m].voci = vociPerMacro[m];
  });

  out.movimenti = (vecchio.movimenti || []).map(m => ({
    id: m.id,
    data: m.data,
    macro: VECCHIO_TO_MACRO[m.contenitore] || 'needs',
    voce: m.voce,
    importo: Number(m.importo) || 0,
    descrizione: m.descrizione || '',
    origine: m.origine || 'manuale'
  }));

  (vecchio.versamentiTR || []).forEach(v => {
    out.movimenti.push({
      id: v.id,
      data: v.data,
      macro: 'savings',
      voce: 'tr-fisso',
      importo: Number(v.importo) || 0,
      descrizione: v.tipo || 'Versamento Trade Republic',
      origine: 'manuale'
    });
  });

  out.scontrini = (vecchio.scontrini || []).map(s => ({ ...s, origine:'manuale' }));
  out.righeProdotto = vecchio.righeProdotto || [];
  out.storicoProdotti = vecchio.storicoProdotti || {};

  const sr = vecchio.saldoRiportato || {};
  out.saldoRiportato = {
    needs:   (Number(sr['needs-correnti'])||0) + (Number(sr['cuscinetto-needs'])||0),
    wants:   (Number(sr['cuscinetto-wants'])||0),
    savings: (Number(sr['trade-republic'])||0)
  };

  out.archivioMesi = (vecchio.archivioMesi || []).map(m => ({
    mese: m.mese,
    spesoNeeds:   (Number(m.spesoNeedsCorrenti)||0) + (Number(m.spesoCuscinettoNeeds)||0),
    spesoWants:   (Number(m.spesoCartaWants)||0)    + (Number(m.spesoCuscinettoWants)||0),
    versatoSavings: Number(m.versatoTR)||0,
    avanzoVerso: Number(m.avanzoWants)||0
  }));

  return out;
}

/* ============================================================
   UTILITY
   ============================================================ */
/** Data locale YYYY-MM-DD (NON UTC: dopo mezzanotte italiana toISOString darebbe il giorno prima). */
function oggi(d = new Date()) {
  const p = n => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}
function round2(n) { return Math.round((Number(n) + Number.EPSILON) * 100) / 100; }
function uid() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
}
function escapeHtml(s) {
  if (s === null || s === undefined) return '';
  return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
/** Cella CSV: raddoppia le virgolette e neutralizza le "formule" (=, +, -, @) per Excel. */
function csvCell(v) {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}
function copiaProfonda(o) { return JSON.parse(JSON.stringify(o)); }

/* ============================================================
   VALIDAZIONE STATO (import / caricamento da localStorage)
   Restituisce una COPIA normalizzata oppure lancia Error.
   ============================================================ */
const SCHEMA_VERSION = 2;
const MACRO_IDS = ['needs', 'wants', 'savings'];

function _num(v, def = 0) { const n = Number(v); return Number.isFinite(n) ? n : def; }
function _str(v, def = '') { return (v === null || v === undefined) ? def : String(v); }
function _arrObj(a) { return Array.isArray(a) ? a.filter(x => x && typeof x === 'object' && !Array.isArray(x)) : []; }

function validaStato(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('il file non contiene un oggetto dati valido');
  }
  const d = copiaProfonda(input);
  const out = copiaProfonda(STATO_DEFAULT);

  out.meseCorrente = _str(d.meseCorrente).trim() || out.meseCorrente;
  const red = _num(d.reddito, NaN);
  out.reddito = (Number.isFinite(red) && red >= 0) ? red : out.reddito;

  if (!d.macros || typeof d.macros !== 'object') throw new Error('sezione "macros" mancante');
  MACRO_IDS.forEach(id => {
    const m = d.macros[id];
    if (!m || typeof m !== 'object' || !Array.isArray(m.voci)) {
      throw new Error('macro "' + id + '" mancante o senza voci');
    }
    const visti = new Set();
    const voci = [];
    _arrObj(m.voci).forEach(v => {
      const vid = _str(v.id);
      if (!vid || visti.has(vid)) return;
      visti.add(vid);
      const voce = { id: vid, nome: _str(v.nome, 'Voce'), budget: Math.max(0, _num(v.budget)) };
      if (Number.isFinite(Number(v.quotaPct)) && v.quotaPct !== null) voce.quotaPct = Number(v.quotaPct);
      if (v.bloccata === true) voce.bloccata = true;
      voci.push(voce);
    });
    const macro = { id, nome: _str(m.nome, out.macros[id].nome), budget: Math.max(0, _num(m.budget)), voci };
    if (Number.isFinite(Number(m.quotaPct)) && m.quotaPct !== null) macro.quotaPct = Number(m.quotaPct);
    out.macros[id] = macro;
  });

  out.movimenti = _arrObj(d.movimenti).map(m => ({
    id: _str(m.id) || uid(),
    data: _str(m.data),
    macro: _str(m.macro),
    voce: _str(m.voce),
    importo: round2(_num(m.importo)),
    descrizione: _str(m.descrizione),
    origine: (m.origine === 'ocr' || m.origine === 'banca') ? m.origine : 'manuale',
    ...(m.rif ? { rif: _str(m.rif).slice(0, 120) } : {})
  }));
  out.scontrini = _arrObj(d.scontrini).map(s => ({
    ...s,
    id: _str(s.id) || uid(),
    data: _str(s.data),
    negozio: _str(s.negozio),
    localita: _str(s.localita),
    totale: round2(_num(s.totale)),
    origine: s.origine === 'ocr' ? 'ocr' : 'manuale'
  }));
  out.righeProdotto = _arrObj(d.righeProdotto).map(r => ({
    ...r,
    id: _str(r.id) || uid(),
    scontrinoId: _str(r.scontrinoId),
    prodotto: _str(r.prodotto),
    categoria: _str(r.categoria, 'Altro'),
    prezzo: round2(_num(r.prezzo))
  }));

  out.storicoProdotti = {};
  if (d.storicoProdotti && typeof d.storicoProdotti === 'object' && !Array.isArray(d.storicoProdotti)) {
    Object.keys(d.storicoProdotti).forEach(k => {
      const s = d.storicoProdotti[k];
      if (!s || typeof s !== 'object') return;
      out.storicoProdotti[k] = {
        ...s,
        prodotto: _str(s.prodotto), categoria: _str(s.categoria, 'Altro'),
        volte: _num(s.volte), spesaTotale: round2(_num(s.spesaTotale)), ultimoPrezzo: round2(_num(s.ultimoPrezzo))
      };
    });
  }

  out.entrateExtra = _arrObj(d.entrateExtra).map(e => {
    const importo = Math.max(0, round2(_num(e.importo)));
    const alloc = { needs: 0, wants: 0, savings: 0 };
    MACRO_IDS.forEach(id => { alloc[id] = Math.max(0, round2(_num(e.alloc && e.alloc[id]))); });
    const somma = round2(alloc.needs + alloc.wants + alloc.savings);
    if (somma > importo) MACRO_IDS.forEach(id => { alloc[id] = 0; }); // incoerente: da riassegnare
    return { id: _str(e.id) || uid(), data: _str(e.data), descrizione: _str(e.descrizione), importo, alloc,
      ...(e.rif ? { rif: _str(e.rif).slice(0, 120) } : {}) };
  }).filter(e => e.importo > 0);

  out.usoVoci = {};
  if (d.usoVoci && typeof d.usoVoci === 'object' && !Array.isArray(d.usoVoci)) {
    Object.keys(d.usoVoci).slice(0, 500).forEach(k => {
      const n = Math.floor(_num(d.usoVoci[k], 0));
      if (!/^(needs|wants|savings)\/[^/]{1,80}$/.test(k) || k.includes('__proto__') || !(n > 0)) return;
      Object.defineProperty(out.usoVoci, k, { value: n, enumerable: true, writable: true, configurable: true });
    });
  }
  out.ricorrenti = _arrObj(d.ricorrenti).slice(0, 100).map(r => ({
    id: _str(r.id) || uid(), macro: _str(r.macro), voce: _str(r.voce).slice(0, 80),
    importo: round2(_num(r.importo)), descrizione: _str(r.descrizione).slice(0, 80),
    giorno: Math.min(31, Math.max(1, Math.floor(_num(r.giorno, 1))))
  })).filter(r => MACRO_IDS.includes(r.macro) && r.voce && r.importo > 0);

  out.regoleBanca = {};
  if (d.regoleBanca && typeof d.regoleBanca === 'object' && !Array.isArray(d.regoleBanca)) {
    Object.keys(d.regoleBanca).slice(0, 500).forEach(k => {
      const r = d.regoleBanca[k];
      if (!k || k.length > 40 || k === '__proto__' || k === 'constructor' || k === 'prototype') return;
      if (r && MACRO_IDS.includes(r.macro) && typeof r.voce === 'string' && r.voce) {
        Object.defineProperty(out.regoleBanca, k, { value: { macro: r.macro, voce: r.voce }, enumerable: true, writable: true, configurable: true });
      }
    });
  }

  const idVisti = new Set();
  out.archivioMesi = _arrObj(d.archivioMesi).map(a => {
    let id = _str(a.id) || uid();
    while (idVisti.has(id)) id = uid();
    idVisti.add(id);
    return { ...a, id };
  }).map(a => ({
    ...a,
    mese: _str(a.mese),
    reddito: _num(a.reddito), spesoNeeds: _num(a.spesoNeeds), spesoWants: _num(a.spesoWants),
    versatoSavings: _num(a.versatoSavings), avanzoTotale: _num(a.avanzoTotale),
    movimenti: _arrObj(a.movimenti), scontrini: _arrObj(a.scontrini), righeProdotto: _arrObj(a.righeProdotto)
  }));

  const sr = (d.saldoRiportato && typeof d.saldoRiportato === 'object') ? d.saldoRiportato : {};
  out.saldoRiportato = { needs: _num(sr.needs), wants: _num(sr.wants), savings: _num(sr.savings) };
  out.schemaVersion = SCHEMA_VERSION;
  return out;
}

/* ============================================================
   ARCHIVIO MESI: separazione stato leggero / dettaglio
   Il dettaglio (movimenti, scontrini) dei mesi chiusi vive in IndexedDB;
   in localStorage restano solo i totali.
   ============================================================ */
/** Copia leggera di un mese archiviato (senza movimenti/scontrini). */
function meseLeggero(a) {
  const { movimenti, scontrini, righeProdotto, compattato, ...resto } = a;
  return {
    ...resto,
    nRighe: (Array.isArray(righeProdotto) && righeProdotto.length) || a.nRighe || 0,
    nMovimenti: (Array.isArray(movimenti) && movimenti.length) || a.nMovimenti || 0,
    nScontrini: (Array.isArray(scontrini) && scontrini.length) || a.nScontrini || 0
  };
}
/** Separa lo stato in {leggero, dettagli}: dettagli = record completi da mettere in IndexedDB. */
function separaArchivio(st) {
  const dettagli = [];
  const leggero = { ...st, archivioMesi: st.archivioMesi.map(a => {
    const haDettaglio = (a.movimenti && a.movimenti.length) || (a.scontrini && a.scontrini.length) || (a.righeProdotto && a.righeProdotto.length);
    if (haDettaglio) dettagli.push({ ...a, movimenti: a.movimenti || [], scontrini: a.scontrini || [], righeProdotto: a.righeProdotto || [] });
    return meseLeggero(a);
  }) };
  return { leggero, dettagli };
}
/** Ricompone lo stato completo (per l'export) unendo i dettagli letti da IndexedDB. */
function ricomponiArchivio(stLeggero, dettagli) {
  const perId = new Map((dettagli || []).map(r => [r.id, r]));
  return { ...stLeggero, archivioMesi: stLeggero.archivioMesi.map(a => {
    const r = perId.get(a.id);
    const { nMovimenti, nScontrini, nRighe, ...base } = a;
    return { ...base, movimenti: r ? r.movimenti : (a.movimenti || []), scontrini: r ? r.scontrini : (a.scontrini || []),
      righeProdotto: r ? (r.righeProdotto || []) : (a.righeProdotto || []) };
  }) };
}
/** Reddito totale di un mese archiviato (base + entrate extra). */
function redditoMese(a) { return round2(_num(a.reddito) + _num(a.extraTot)); }
/** Differenze tra due mesi archiviati (b - a), per macro. */
function confrontaMesi(a, b) {
  const campi = [['Needs', 'spesoNeeds'], ['Wants', 'spesoWants'], ['Savings', 'versatoSavings'], ['Avanzo', 'avanzoTotale'], ['Reddito', null]];
  return campi.map(([nome, k]) => {
    const va = k ? round2(_num(a[k])) : redditoMese(a), vb = k ? round2(_num(b[k])) : redditoMese(b);
    const delta = round2(vb - va);
    return { nome, a: va, b: vb, delta, pct: va !== 0 ? Math.round(delta / va * 100) : null };
  });
}

/* ============================================================
   ENTRATE EXTRA
   Un'entrata extra va nel totale del mese. L'utente decide poi come
   ripartirla tra Needs/Wants/Savings (`alloc`): la quota assegnata
   aumenta il budget della macro per il mese (via saldoRiportato, che
   la chiusura mese azzera: l'extra non si trascina).
   ============================================================ */
function totaleEntrateExtra(st) {
  return round2((st.entrateExtra || []).reduce((a, e) => a + Number(e.importo || 0), 0));
}
function redditoTotale(st) { return round2(Number(st.reddito || 0) + totaleEntrateExtra(st)); }
function extraAssegnata(e) {
  const a = e.alloc || {};
  return round2(MACRO_IDS.reduce((t, id) => t + Number(a[id] || 0), 0));
}
function extraDaAssegnare(st) {
  return round2((st.entrateExtra || []).reduce((a, e) => a + (Number(e.importo || 0) - extraAssegnata(e)), 0));
}
/**
 * Valida una nuova ripartizione per un'entrata. Restituisce {alloc, delta}:
 * `delta` = variazione da applicare al budget extra di ciascuna macro.
 * Lancia Error se negativa o se supera l'importo dell'entrata.
 */
function calcolaAllocazione(entrata, nuova) {
  const alloc = {}; const delta = {};
  MACRO_IDS.forEach(id => {
    const v = round2(_num(nuova && nuova[id]));
    if (v < 0) throw new Error('le quote non possono essere negative');
    alloc[id] = v;
    delta[id] = round2(v - Number((entrata.alloc || {})[id] || 0));
  });
  const tot = round2(alloc.needs + alloc.wants + alloc.savings);
  if (tot > round2(entrata.importo)) throw new Error('la somma (' + tot.toFixed(2) + ') supera l\'entrata (' + round2(entrata.importo).toFixed(2) + ')');
  return { alloc, delta };
}

/* ============================================================
   IMPORT ESTRATTI CONTO (CSV / XLSX)
   ============================================================ */
/** Parser CSV: delimitatore automatico (; , tab |), virgolette, BOM, righe vuote scartate. */
function parseCSV(testo) {
  let t = String(testo).replace(/^\uFEFF/, '');
  const campione = t.split(/\r?\n/).filter(r => r.trim()).slice(0, 8).join('\n').replace(/"[^"]*"/g, '');
  const delim = [';', '\t', '|', ','].map(d => [d, campione.split(d).length - 1]).sort((a, b) => b[1] - a[1])[0];
  const D = delim[1] > 0 ? delim[0] : ';';
  const righe = []; let riga = [], cella = '', inQ = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (inQ) {
      if (c === '"') { if (t[i + 1] === '"') { cella += '"'; i++; } else inQ = false; } else cella += c;
    } else if (c === '"') inQ = true;
    else if (c === D) { riga.push(cella); cella = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && t[i + 1] === '\n') i++;
      riga.push(cella); cella = '';
      if (riga.some(x => x.trim() !== '')) righe.push(riga.map(x => x.trim()));
      riga = [];
    } else cella += c;
  }
  riga.push(cella);
  if (riga.some(x => x.trim() !== '')) righe.push(riga.map(x => x.trim()));
  return righe;
}

/** Importo da stringa bancaria: "1.234,56", "-12,30", "(5,00)", "12,30-", "€ 7.5". NaN se non valido. */
function parseImportoBanca(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : NaN;
  let t = String(v ?? '').replace(/EUR|€|\s/gi, '');
  if (!t) return NaN;
  let neg = false;
  if (/^\(.*\)$/.test(t)) { neg = true; t = t.slice(1, -1); }
  if (t.endsWith('-')) { neg = true; t = t.slice(0, -1); }
  if (t.startsWith('-')) { neg = true; t = t.slice(1); } else if (t.startsWith('+')) t = t.slice(1);
  if (!/^[\d.,]+$/.test(t)) return NaN;
  const hp = t.includes('.'), hc = t.includes(',');
  if (hp && hc) {
    const dec = t.lastIndexOf(',') > t.lastIndexOf('.') ? ',' : '.';
    t = dec === ',' ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  } else if (hc) {
    t = t.replace(/,/g, '.');
    if ((t.match(/\./g) || []).length > 1) t = t.replace(/\./g, '');   // "1,234,567"
  } else if (hp && /^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
  const n = Number(t);
  return Number.isFinite(n) ? (neg ? -n : n) : NaN;
}

/** Data in YYYY-MM-DD da dd/mm/yyyy, dd-mm-yy, dd.mm.yyyy, ISO, numero seriale Excel. '' se non valida. */
function parseDataBanca(v) {
  const p = n => String(n).padStart(2, '0');
  const valida = (y, m, d) => {
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d ? y + '-' + p(m) + '-' + p(d) : '';
  };
  const t = String(v ?? '').trim();
  if (!t) return '';
  if (/^\d{5}(\.\d+)?$/.test(t) && Number(t) > 20000 && Number(t) < 80000) {
    const dt = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(t)) * 86400000);
    return dt.getUTCFullYear() + '-' + p(dt.getUTCMonth() + 1) + '-' + p(dt.getUTCDate());
  }
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return valida(+m[1], +m[2], +m[3]);
  m = t.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2}|\d{4})(?!\d)/);
  if (m) return valida(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[2], +m[1]);
  return '';
}

function normTesto(s) {
  return String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Trova riga di intestazione e colonne (data, descrizione, importo | uscite+entrate). */
function rilevaColonne(righe) {
  const RE = {
    data: /^(data|date|data (operazione|contabile|valuta|movimento))/,
    descrizione: /(descrizione|causale|dettagli|operazione|description|movimento|beneficiario|note)/,
    importo: /^(importo|amount|valore|saldo movimento|importo in euro)/,
    uscite: /(uscite|dare|addebit|debit)/,
    entrate: /(entrate|avere|accredit|credit)/
  };
  let miglior = { punti: 0, idx: 0 };
  righe.slice(0, 30).forEach((r, idx) => {
    const celle = r.map(normTesto);
    let punti = 0;
    Object.values(RE).forEach(re => { if (celle.some(c => c && re.test(c))) punti++; });
    if (punti > miglior.punti) miglior = { punti, idx };
  });
  const intest = (righe[miglior.idx] || []).map(normTesto);
  const trova = re => intest.findIndex(c => c && re.test(c));
  const col = { data: trova(RE.data), descrizione: -1, importo: trova(RE.importo), uscite: trova(RE.uscite), entrate: trova(RE.entrate) };
  col.descrizione = intest.findIndex((c, i) => c && RE.descrizione.test(c) && i !== col.data);
  let header = miglior.punti > 0 ? miglior.idx : -1;
  if (col.importo >= 0 && (col.uscite === col.importo || col.entrate === col.importo)) col.importo = -1;
  // Senza intestazione riconosciuta: si deduce dal contenuto
  if (header === -1 || col.data < 0) {
    const campione = righe.slice(0, 40);
    const n = Math.max(0, ...campione.map(r => r.length));
    let migData = -1, migImp = -1, migTxt = -1, sd = 0, si = 0, st = 0;
    for (let c = 0; c < n; c++) {
      const vals = campione.map(r => r[c]).filter(x => x !== undefined && x !== '');
      const d = vals.filter(x => parseDataBanca(x)).length, i = vals.filter(x => !isNaN(parseImportoBanca(x)) && !parseDataBanca(x)).length;
      const tx = vals.reduce((a, x) => a + (isNaN(parseImportoBanca(x)) && !parseDataBanca(x) ? String(x).length : 0), 0);
      if (d > sd) { sd = d; migData = c; }
      if (i > si) { si = i; migImp = c; }
      if (tx > st) { st = tx; migTxt = c; }
    }
    if (col.data < 0) col.data = migData;
    if (col.importo < 0 && col.uscite < 0 && col.entrate < 0) col.importo = migImp;
    if (col.descrizione < 0) col.descrizione = migTxt;
    if (header === -1) header = -1; // nessuna intestazione: i dati partono dalla riga 0
  }
  return { header, colonne: col, nomi: (righe[Math.max(0, header)] || []) };
}

/** Righe grezze -> movimenti bancari {data, descrizione, importo (uscite negative), rif}. */
function estraiMovimentiBanca(righe, mapp, opzioni = {}) {
  const c = mapp.colonne, inizio = (mapp.header ?? -1) + 1, out = [];
  righe.slice(inizio).forEach(r => {
    const data = parseDataBanca(r[c.data]);
    if (!data) return;
    let importo = NaN;
    if (c.importo >= 0) importo = parseImportoBanca(r[c.importo]);
    else {
      const u = c.uscite >= 0 ? parseImportoBanca(r[c.uscite]) : NaN, e = c.entrate >= 0 ? parseImportoBanca(r[c.entrate]) : NaN;
      if (e > 0) importo = e; else if (Math.abs(u) > 0) importo = -Math.abs(u);
    }
    if (!Number.isFinite(importo) || importo === 0) return;
    if (opzioni.invertiSegno) importo = -importo;
    importo = round2(importo);
    const desc = (c.descrizione >= 0 ? String(r[c.descrizione] ?? '') : r.filter((x, i) => i !== c.data && i !== c.importo && isNaN(parseImportoBanca(x))).join(' ')).replace(/\s+/g, ' ').trim();
    out.push({ data, descrizione: desc, importo, rif: data + '|' + importo.toFixed(2) + '|' + normTesto(desc).slice(0, 40) });
  });
  return out;
}

/** 'esatto' (già importata), 'possibile' (stessa data e importo di una voce esistente) o null. */
function trovaDoppione(riga, st) {
  const abs = round2(Math.abs(riga.importo));
  const insieme = riga.importo < 0 ? st.movimenti : st.entrateExtra;
  if (insieme.some(x => x.rif && x.rif === riga.rif)) return 'esatto';
  if (insieme.some(x => x.data === riga.data && round2(Number(x.importo)) === abs)) return 'possibile';
  return null;
}

const PAROLE_VUOTE_BANCA = new Set(['pagamento', 'pagam', 'pos', 'carta', 'acquisto', 'addebito', 'bonifico', 'pagobancomat', 'visa', 'mastercard', 'debit', 'transazione', 'operazione', 'del', 'dei', 'della', 'per', 'con', 'presso', 'spa', 'srl', 'italia', 'italy', 'web', 'www', 'com', 'eur', 'altri', 'istantaneo', 'sepa', 'a favore', 'favore', 'disposizione', 'contactless', 'apple', 'google', 'pay']);
/** Parola-chiave con cui ricordare la categoria di un esercente (primo termine significativo). */
function chiaveRegola(desc) {
  const t = normTesto(desc).split(' ').filter(x => x.length >= 3 && !PAROLE_VUOTE_BANCA.has(x));
  return t[0] || '';
}
const REGOLE_BANCA_BASE = {
  alimentari: 'esselunga coop conad penny lidl carrefour eurospin pam despar aldi iper tigros simply supermercato',
  carburante: 'eni q8 tamoil esso shell carburante',
  telefonia: 'tim vodafone iliad fastweb wind',
  utenze: 'enel a2a hera acea edison sorgenia iren gas',
  abbonamenti: 'netflix spotify disney dazn youtube',
  online: 'amazon paypal zalando ebay',
  ristorazione: 'ristorante pizzeria trattoria osteria mcdonald burger sushi glovo deliveroo justeat',
  bar: 'bar caffe caffetteria pasticceria',
  farmacia: 'farmacia parafarmacia',
  viaggi: 'ryanair booking airbnb trenitalia italo easyjet',
  'tr-fisso': 'trade republic'
};
/** Suggerisce {macro, voce}: prima le regole imparate dall'utente, poi quelle di base (se la voce esiste). */
function indovinaVoce(desc, st) {
  const chiave = chiaveRegola(desc);
  if (!chiave) return null;
  const imp = st.regoleBanca && Object.prototype.hasOwnProperty.call(st.regoleBanca, chiave) ? st.regoleBanca[chiave] : null;
  if (imp && stIsVoceValida(st, imp.macro, imp.voce)) return { macro: imp.macro, voce: imp.voce };
  const tutto = normTesto(desc).split(' ');
  for (const [voce, parole] of Object.entries(REGOLE_BANCA_BASE)) {
    if (parole.split(' ').some(p => tutto.includes(p))) {
      const macro = MACRO_IDS.find(m => stIsVoceValida(st, m, voce));
      if (macro) return { macro, voce };
    }
  }
  return null;
}

/* ============================================================
   SCONTRINI: lettura con Groq, OCR locale, analisi prodotti
   ============================================================ */
const CATEGORIA_FALLBACK = 'Altro';
/** Un nome prodotto letto da Groq/OCR non supera queste parole (il testo scritto a mano non si tocca). */
const MAX_PAROLE_PRODOTTO = 4;
function accorciaNome(s) { return String(s ?? '').replace(/\s+/g, ' ').trim().split(' ').slice(0, MAX_PAROLE_PRODOTTO).join(' '); }
/** Descrizione di uno scontrino senza negozio: "Scontrino GG/MM" (data AAAA-MM-GG). */
function etichettaScontrino(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(_str(s && s.data));
  return m ? 'Scontrino ' + m[3] + '/' + m[2] : 'Scontrino';
}

/** Istruzioni per leggere uno scontrino. */
function promptScontrino() {
  return [
    'Sei un lettore esperto di scontrini fiscali italiani. Leggi l\'immagine (o le immagini: sono pagine dello STESSO scontrino) e restituisci SOLO JSON.',
    'Regole:',
    '- "totale" è il TOTALE COMPLESSIVO stampato sullo scontrino (importo pagato), non la somma delle righe.',
    '- Una riga per ogni prodotto acquistato. "prezzo" è l\'importo della riga PRIMA dello sconto (quantità incluse).',
    '- "sconto": importo POSITIVO dello sconto o riduzione stampato sotto quel prodotto (0 se assente). NON restituire righe con importo negativo o a zero.',
    '- "scontoComplessivo": somma di buoni, sconti fedeltà o riduzioni sull\'intero scontrino che non si riferiscono a un prodotto (0 se assenti).',
    '- Ignora intestazione, nome del negozio, P.IVA, IVA, resto, metodo di pagamento, punti fedeltà.',
    '- "prodotto": nome BREVE e leggibile in italiano, al massimo ' + MAX_PAROLE_PRODOTTO + ' parole (prodotto + marca o tipo essenziale, es. "Latte Parmalat Intero 1L"; espandi le abbreviazioni ovvie, niente codici).',
    '- "data" nel formato YYYY-MM-DD. Se un dato non è leggibile lascia stringa vuota o ometti il campo; non inventare.',
    '- Prezzi come numeri con il punto decimale.',
    'Forma della risposta: {"data": "", "totale": 0, "scontoComplessivo": 0, "righe": [{"prodotto": "", "prezzo": 0, "sconto": 0}]}'
  ].join('\n');
}

/**
 * Risposta di un servizio IA (oggetto o testo JSON, anche con ```fence``` o testo attorno) -> lettura
 * validata dello scontrino. `servizio` compare nei messaggi (es. "Groq").
 */
function normalizzaRispostaIA(raw, servizio) {
  const out = { data: '', righe: [], totale: 0, totaleRiportato: null, scontoComplessivo: 0, scontoRipartito: 0, avvisi: [], errori: [] };
  const nome = _str(servizio) || 'IA';
  let o = raw;
  if (typeof raw === 'string') {
    const t = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
    try { o = JSON.parse(t); } catch (_) {
      const i = t.indexOf('{'), j = t.lastIndexOf('}');
      try { o = i >= 0 && j > i ? JSON.parse(t.slice(i, j + 1)) : null; } catch (_) { o = null; }
      if (o === null) { out.errori.push('Risposta di ' + nome + ' non leggibile (JSON non valido).'); return out; }
    }
  }
  if (!o || typeof o !== 'object' || Array.isArray(o)) { out.errori.push('Risposta di ' + nome + ' non valida.'); return out; }
  out.data = parseDataBanca(o.data);
  let scartate = 0;
  const sc = parseImportoBanca(o.scontoComplessivo);
  out.scontoComplessivo = Number.isFinite(sc) && sc > 0 ? round2(sc) : 0;
  // Sconto di riga valido solo se positivo e minore del prezzo lordo; altrimenti ignorato con avviso.
  const applicaSconto = (riga, valore, etichetta) => {
    if (!Number.isFinite(valore) || valore <= 0 || valore >= riga.prezzoLordo) {
      out.avvisi.push('Sconto non valido ignorato (' + etichetta + ').');
      return;
    }
    riga.sconto = round2(riga.sconto + valore);
    riga.prezzo = round2(riga.prezzoLordo - riga.sconto);
  };
  (Array.isArray(o.righe) ? o.righe : []).forEach(r => {
    if (!r || typeof r !== 'object') { scartate++; return; }
    const prodotto = accorciaNome(r.prodotto).slice(0, 80);
    const prezzo = round2(parseImportoBanca(r.prezzo));
    if (Number.isFinite(prezzo) && prezzo < 0) {
      // Riga negativa: sconto del prodotto sopra, o sconto complessivo se non c'è.
      const prec = out.righe[out.righe.length - 1];
      if (prec) applicaSconto(prec, -prezzo, prec.prodotto);
      else out.scontoComplessivo = round2(out.scontoComplessivo - prezzo);
      return;
    }
    if (!prodotto || !Number.isFinite(prezzo) || prezzo <= 0) { scartate++; return; }
    const riga = { prodotto, prezzo, prezzoLordo: prezzo, sconto: 0 };
    out.righe.push(riga);
    const raw = r.sconto;
    if (raw !== undefined && raw !== null && _str(raw).trim() !== '' && parseImportoBanca(raw) !== 0) {
      applicaSconto(riga, parseImportoBanca(raw), prodotto);
    }
  });
  // Sconto complessivo (buoni, sconto fedeltà…): ripartito in proporzione sulle righe, così ogni
  // prezzo è già scontato e il totale è la sola somma dei prezzi. Se supera la somma resta a parte.
  const sommaNetti = round2(out.righe.reduce((a, r) => a + r.prezzo, 0));
  if (out.scontoComplessivo > 0 && out.scontoComplessivo < sommaNetti) {
    let resto = out.scontoComplessivo;
    out.righe.forEach((r, i) => {
      const quota = i === out.righe.length - 1 ? resto : round2(out.scontoComplessivo * r.prezzo / sommaNetti);
      const q = Math.max(0, Math.min(quota, round2(r.prezzo - 0.01)));
      r.sconto = round2(r.sconto + q);
      r.prezzo = round2(r.prezzo - q);
      resto = round2(resto - q);
    });
    out.scontoRipartito = out.scontoComplessivo;
    out.scontoComplessivo = round2(resto);
  }
  out.totale = round2(out.righe.reduce((a, r) => a + r.prezzo, 0));
  const tr = parseImportoBanca(o.totale);
  out.totaleRiportato = Number.isFinite(tr) && tr > 0 ? round2(tr) : null;
  if (!out.righe.length) out.errori.push(nome + ' non ha trovato prodotti nello scontrino.');
  if (scartate) out.avvisi.push(scartate + ' righe scartate (importo non valido o nome mancante).');
  const attesa = sommaAttesaLettura(out);
  if (out.totaleRiportato !== null && Math.abs(attesa - out.totaleRiportato) > 0.01) {
    out.avvisi.push('La somma delle righe (' + attesa.toFixed(2) + ' €) non coincide col totale letto (' + out.totaleRiportato.toFixed(2) + ' €).');
  }
  return out;
}

/** Quanto dovrebbe costare lo scontrino secondo le righe lette (somma prezzi − sconto complessivo, mai < 0). */
function sommaAttesaLettura(l) {
  const righe = l && Array.isArray(l.righe) ? l.righe : [];
  const somma = righe.reduce((a, r) => a + (Number(r && r.prezzo) || 0), 0);
  return round2(Math.max(0, somma - (Number(l && l.scontoComplessivo) || 0)));
}
/** Somma delle righe contro il totale stampato: 'ok', 'diverso' (con delta) o 'mancante' (totale non letto). */
function controlloTotale(somma, totaleRiportato) {
  const t = Number(totaleRiportato);
  if (totaleRiportato === null || totaleRiportato === undefined || !Number.isFinite(t) || t <= 0) return { stato: 'mancante', delta: null };
  const delta = round2(Number(somma) - t);
  return { stato: Math.abs(delta) > 0.01 ? 'diverso' : 'ok', delta: delta === 0 ? 0 : delta };
}

/* ---------- Groq (API compatibile OpenAI, piano gratuito) ---------- */

/** Corpo per POST /openai/v1/chat/completions: prompt + immagini come data URL, risposta JSON. */
function costruisciRichiestaGroq(immagini, modello) {
  return {
    model: _str(modello),
    temperature: 0,
    response_format: { type: 'json_object' },
    messages: [{ role: 'user', content: [
      { type: 'text', text: promptScontrino() },
      ...(immagini || []).map(i => ({ type: 'image_url', image_url: { url: 'data:' + i.mime + ';base64,' + i.base64 } }))
    ] }]
  };
}
/** Testo della risposta di chat/completions (stringa o array di parti). */
function testoRispostaGroq(j) {
  const c = j && j.choices && j.choices[0] && j.choices[0].message ? j.choices[0].message.content : '';
  if (typeof c === 'string') return c;
  return Array.isArray(c) ? c.map(p => (p && typeof p.text === 'string' ? p.text : '')).join('') : '';
}
/** Il modello dichiara di accettare immagini? (campo esplicito, se Groq lo fornisce) */
function _immaginiEsplicite(m) {
  const liste = [m.input_modalities, m.modalities, m.architecture && m.architecture.input_modalities];
  return liste.some(l => Array.isArray(l) && l.includes('image'));
}
const _RE_VISION_GROQ = /llama-4-scout|llama-4-maverick|vision|(^|[-/])vl([-/.]|$)|qwen.*vl/i;
const _PREFERENZE_GROQ = [/llama-4-scout/i, /llama-4-maverick/i];
/** Sceglie dall'elenco di GET /models un modello attivo che legge immagini; null se non ce n'è. */
function scegliModelloGroq(elenco, escludi = []) {
  if (!Array.isArray(elenco)) return null;
  const ok = elenco.filter(m => m && typeof m === 'object' && typeof m.id === 'string' && m.id
    && m.active !== false && !escludi.includes(m.id) && (_immaginiEsplicite(m) || _RE_VISION_GROQ.test(m.id)));
  // Prima chi dichiara le immagini, poi chi le legge "dal nome"; in ciascun gruppo valgono le preferenze.
  const pref = m => (i => i < 0 ? _PREFERENZE_GROQ.length : i)(_PREFERENZE_GROQ.findIndex(r => r.test(m.id)));
  const rango = m => (_immaginiEsplicite(m) ? 0 : _PREFERENZE_GROQ.length + 1) + pref(m);
  ok.sort((a, b) => rango(a) - rango(b) || a.id.localeCompare(b.id));
  return ok.length ? ok[0].id : null;
}
/** Durata nel formato degli header di Groq ("2m59.56s", "7.66s", "250ms", "1h2m3s"; numero puro = secondi) -> ms. */
function durataGroqMs(s) {
  const t = _str(s).trim();
  if (/^\d+(\.\d+)?$/.test(t)) return Math.round(parseFloat(t) * 1000);
  const m = t.match(/^(?:(\d+)h)?(?:(\d+)m(?!s))?(?:(\d+(?:\.\d+)?)s)?(?:(\d+(?:\.\d+)?)ms)?$/);
  if (!t || !m || !(m[1] || m[2] || m[3] || m[4])) return null;
  return Math.round((+m[1] || 0) * 3600000 + (+m[2] || 0) * 60000 + (+m[3] || 0) * 1000 + (+m[4] || 0));
}
const LINK_CHIAVI_GROQ = 'console.groq.com/keys';
/** Risposta HTTP non ok di Groq -> {tipo, pausaFino, messaggio}. `headers`: oggetto con chiavi minuscole. Mai la chiave nei messaggi. */
function classificaErroreGroq(status, corpo, headers, adessoMs) {
  const e = corpo && typeof corpo === 'object' && corpo.error && typeof corpo.error === 'object' ? corpo.error : {};
  const code = _str(e.code), det = _str(e.message).replace(/gsk_[A-Za-z0-9]+/g, '…').slice(0, 120);
  const h = headers || {};
  if (status === 401 || status === 403) return { tipo: 'chiave', pausaFino: null, messaggio: 'Chiave Groq non valida o revocata: creane una nuova su ' + LINK_CHIAVI_GROQ };
  if (status === 404 || code === 'model_not_found' || code === 'model_decommissioned') return { tipo: 'modello', pausaFino: null, messaggio: 'Modello Groq non più disponibile' };
  if (status === 429) {
    const ms = [h['retry-after'], h['x-ratelimit-reset-requests'], h['x-ratelimit-reset-tokens']].map(durataGroqMs).find(x => x !== null && x > 0);
    return { tipo: 'limite', pausaFino: adessoMs + (ms || 60000), messaggio: 'Limite gratuito di Groq raggiunto' + (det ? ' (' + det + ')' : '') };
  }
  if (status >= 500) return { tipo: 'temporaneo', pausaFino: null, messaggio: 'Groq ha un problema temporaneo (' + status + ')' };
  return { tipo: 'richiesta', pausaFino: null, messaggio: 'Groq ha rifiutato la richiesta (' + status + ')' + (det ? ': ' + det : '') };
}
function _oggettoJson(raw) {
  try { const o = JSON.parse(raw); return o && typeof o === 'object' && !Array.isArray(o) ? o : null; } catch (_) { return null; }
}
/** Configurazione Groq salvata (localStorage) -> sempre valida, mai eccezioni. */
function leggiConfigGroq(raw) {
  const o = (typeof raw === 'string' && _oggettoJson(raw)) || {};
  return { attivo: o.attivo === true, chiave: _str(o.chiave).replace(/\s+/g, ''), modello: _str(o.modello).trim(),
    chiaveNonValida: o.chiaveNonValida === true, salvaFoto: o.salvaFoto === true };
}
/** Nuova configurazione dai campi delle Impostazioni: chiave ripulita; chiave diversa -> modello e "non valida" azzerati. */
function aggiornaConfigGroq(prima, campi) {
  const p = leggiConfigGroq(JSON.stringify(prima || {}));
  const chiave = _str(campi && campi.chiave).replace(/\s+/g, '');
  const nuova = chiave !== p.chiave;
  return { attivo: !!(campi && campi.attivo), chiave, modello: nuova ? '' : p.modello, chiaveNonValida: nuova ? false : p.chiaveNonValida, salvaFoto: !!(campi && campi.salvaFoto) };
}
/** Pausa salvata {fino, motivo} ancora valida, altrimenti null. */
function leggiPausaGroq(raw, adessoMs) {
  const o = typeof raw === 'string' ? _oggettoJson(raw) : null;
  if (!o || !Number.isFinite(o.fino) || o.fino <= adessoMs) return null;
  return { fino: o.fino, motivo: _str(o.motivo) };
}
/** Dalla vecchia configurazione IA si porta solo `salvaFoto`; le chiavi dei vecchi servizi si buttano. */
function configDaVecchiaIA(rawVecchio) {
  const o = (typeof rawVecchio === 'string' && _oggettoJson(rawVecchio)) || {};
  return { ...leggiConfigGroq(null), salvaFoto: o.salvaFoto === true };
}

function _tokenNome(s) { return normTesto(s).split(' ').filter(Boolean); }
/**
 * Quanto la lettura `letta` coincide con il riferimento `rif` (entrambe: [{prodotto, prezzo}]).
 * Una riga coincide se il prezzo è uguale e i nomi hanno almeno una parola con le stesse prime 3 lettere.
 */
function confrontaLetture(letta, rif) {
  const usate = new Set(); let uguali = 0;
  rif.forEach(r => {
    const tr = _tokenNome(r.prodotto);
    for (let i = 0; i < letta.length; i++) {
      if (usate.has(i) || Math.abs(round2(letta[i].prezzo) - round2(r.prezzo)) > 0.005) continue;
      const tl = _tokenNome(letta[i].prodotto);
      const nomeOk = !tr.length || !tl.length || tr.some(a => tl.some(b => a.slice(0, 3) === b.slice(0, 3)));
      if (nomeOk) { usate.add(i); uguali++; break; }
    }
  });
  const tot = Math.max(letta.length, rif.length);
  return { righeRif: rif.length, righeLette: letta.length, righeUguali: uguali, accuratezza: tot ? uguali / tot : 1 };
}
/** Accuratezza media dell'OCR locale sugli ultimi `n` casi (con lettura OCR e riferimento finale). */
function statisticheOcr(casi, n = 20) {
  const validi = casi.filter(c => Array.isArray(c.ocrRighe) && Array.isArray(c.finaleRighe) && c.finaleRighe.length)
    .sort((a, b) => String(a.creato).localeCompare(String(b.creato))).slice(-n);
  if (!validi.length) return { n: 0, accuratezza: null, totaleOk: null };
  const acc = validi.map(c => confrontaLetture(c.ocrRighe, c.finaleRighe).accuratezza);
  const totOk = validi.filter(c => Number.isFinite(c.ocrTotale) && Math.abs(c.ocrTotale - c.totaleFinale) <= 0.01).length;
  return { n: validi.length, accuratezza: acc.reduce((a, b) => a + b, 0) / acc.length, totaleOk: totOk / validi.length };
}

/** Nome prodotto senza il suffisso "(lordo X − sconto Y)" che l'anteprima aggiunge. */
function nomeProdottoPulito(s) { return String(s ?? '').replace(/\s*\(lordo [^)]*\)\s*$/i, '').replace(/\s+/g, ' ').trim(); }

/** Chiave di raggruppamento di un prodotto: nome pulito, senza maiuscole/accenti/spazi doppi. */
function chiaveProdotto(nome) { const n = nomeProdottoPulito(nome); return normTesto(n) || n.toLowerCase(); }

/** Aggrega righe prodotto [{prodotto, prezzo, data}] per prodotto. */
function aggregaProdotti(righe) {
  const prod = new Map();
  righe.forEach(r => {
    const prezzo = round2(_num(r.prezzo)); if (prezzo <= 0) return;
    const nome = nomeProdottoPulito(r.prodotto), chiave = chiaveProdotto(r.prodotto);
    const p = prod.get(chiave) || { chiave, prodotto: nome, n: 0, totale: 0, min: Infinity, max: 0, ultimo: 0, ultimaData: '' };
    p.n++; p.totale = round2(p.totale + prezzo); p.min = Math.min(p.min, prezzo); p.max = Math.max(p.max, prezzo);
    if (String(r.data) >= p.ultimaData) { p.ultimaData = String(r.data); p.ultimo = prezzo; }
    prod.set(chiave, p);
  });
  const perProdotto = [...prod.values()].sort((a, b) => b.totale - a.totale);
  return { perProdotto, totale: round2(perProdotto.reduce((a, p) => a + p.totale, 0)) };
}

/**
 * Sezione "prodotti" del backup (derivata, mai importata). `st` è lo stato completo (mesi chiusi con dettaglio).
 *  riepilogo: per prodotto volte/spesa dal conteggio cumulativo (include i mesi senza righe);
 *  elenco: tutte le righe disponibili per data; perMese: spesa e prodotti per mese, dal più recente.
 */
function sezioneProdotti(st) {
  const riepMap = new Map();
  Object.values(st.storicoProdotti || {}).forEach(v => {
    const k = chiaveProdotto(v.prodotto);
    const r = riepMap.get(k) || { prodotto: nomeProdottoPulito(v.prodotto), volte: 0, spesaTotale: 0 };
    r.volte += _num(v.volte); r.spesaTotale = round2(r.spesaTotale + _num(v.spesaTotale));
    riepMap.set(k, r);
  });
  const tot = round2([...riepMap.values()].reduce((a, r) => a + r.spesaTotale, 0));
  const riepilogo = [...riepMap.values()].filter(r => r.volte > 0).sort((a, b) => b.spesaTotale - a.spesaTotale)
    .map(r => ({ ...r, prezzoMedio: round2(r.spesaTotale / r.volte), quota: tot > 0 ? round2(r.spesaTotale / tot * 100) : 0 }));

  const mesi = [{ mese: _str(st.meseCorrente), righe: st.righeProdotto || [], scontrini: st.scontrini || [] }]
    .concat((st.archivioMesi || []).slice().reverse().map(a => ({ mese: _str(a.mese), righe: a.righeProdotto || [], scontrini: a.scontrini || [] })));
  const elenco = [];
  const perMese = mesi.map(m => {
    const g = new Map();
    m.righe.forEach(r => {
      const prezzo = round2(_num(r.prezzo)); if (prezzo <= 0) return;
      const nome = nomeProdottoPulito(r.prodotto);
      elenco.push({ data: _str(r.data), prodotto: nome, prezzo });
      const k = chiaveProdotto(r.prodotto), x = g.get(k) || { prodotto: nome, volte: 0, spesa: 0 };
      x.volte++; x.spesa = round2(x.spesa + prezzo); g.set(k, x);
    });
    const prodotti = [...g.values()].sort((a, b) => b.spesa - a.spesa);
    const dettaglio = prodotti.length > 0;
    const spesaTotale = dettaglio ? round2(prodotti.reduce((a, x) => a + x.spesa, 0)) : round2(m.scontrini.reduce((a, s) => a + _num(s.totale), 0));
    return { mese: m.mese, spesaTotale, nProdotti: prodotti.reduce((a, x) => a + x.volte, 0), dettaglio, prodotti };
  });
  elenco.sort((a, b) => a.data.localeCompare(b.data));
  return { riepilogo, elenco, perMese };
}

/** Importa un oggetto qualunque (nuovo o vecchio schema) e restituisce uno stato valido. */
function importaStato(dati) {
  return validaStato(rilevaVecchioSchema(dati) ? migraDaVecchioSchema(dati) : dati);
}

/* ============================================================
   CALCOLI (importi arrotondati al centesimo: niente deriva float)
   ============================================================ */
function stIsVoceValida(st, macroId, voceId) {
  const m = st.macros[macroId];
  return !!m && m.voci.some(v => v.id === voceId);
}
function stIsOrfano(st, mov) {
  return !mov.macro || !st.macros[mov.macro] || !stIsVoceValida(st, mov.macro, mov.voce);
}
function totaleScontrini(st) {
  return round2(st.scontrini.reduce((a, s) => a + Number(s.totale || 0), 0));
}
function stSpesoMacro(st, macroId) {
  let s = st.movimenti
    .filter(m => m.macro === macroId && !stIsOrfano(st, m))
    .reduce((a, m) => a + Number(m.importo), 0);
  if (macroId === 'needs') s += totaleScontrini(st);
  return round2(s);
}
function stSpesoVoce(st, macroId, voceId) {
  let s = st.movimenti
    .filter(m => m.macro === macroId && m.voce === voceId)
    .reduce((a, m) => a + Number(m.importo), 0);
  if (macroId === 'needs' && voceId === VOCE_SCONTRINI) s += totaleScontrini(st);
  return round2(s);
}

/* ============================================================
   BUDGET A PERCENTUALI: riequilibrio, ripartizione, suggerimento dallo storico
   ============================================================ */
/** Distribuisce `totale` (intero >= 0) sulle chiavi in proporzione ai `pesi`: resti al più grande resto (parità: peso maggiore). */
function _distribuisciIntero(totale, pesi) {
  const ids = Object.keys(pesi);
  const somma = ids.reduce((a, k) => a + pesi[k], 0);
  const out = {};
  if (!ids.length) return out;
  if (somma <= 0) { ids.forEach((k, i) => { out[k] = Math.floor(totale / ids.length) + (i < totale % ids.length ? 1 : 0); }); return out; }
  let dato = 0; const resti = [];
  ids.forEach(k => { const q = totale * pesi[k] / somma; out[k] = Math.floor(q + 1e-9); dato += out[k]; resti.push([k, q - out[k], pesi[k]]); });
  resti.sort((a, b) => b[1] - a[1] || b[2] - a[2]);
  for (let i = 0; dato < totale; i++, dato++) out[resti[i % resti.length][0]]++;
  return out;
}
/**
 * Cambia `quote[id]` a `nuovo` mantenendo invariata la somma: la differenza si prende (o si restituisce)
 * alle chiavi in `daRidurre`, in proporzione ai loro valori. `scala` = passi per unità (10 = risoluzione 0,1; 1 = interi).
 * Lancia Error se il valore non è ammesso o se le chiavi scelte non bastano.
 */
function riequilibraQuote(quote, id, nuovo, daRidurre, scala = 10) {
  if (!Object.prototype.hasOwnProperty.call(quote, id)) throw new Error('voce sconosciuta');
  const scelte = (daRidurre || []).filter(k => k !== id && Object.prototype.hasOwnProperty.call(quote, k));
  if (!scelte.length) throw new Error('scegli almeno una voce da cui prelevare');
  const T = {}; Object.keys(quote).forEach(k => { T[k] = Math.round(_num(quote[k]) * scala); });
  const totale = Object.values(T).reduce((a, v) => a + v, 0);
  const nuovoT = Math.round(_num(nuovo) * scala);
  if (nuovoT < 0 || nuovoT > totale) throw new Error('il valore deve essere tra 0 e ' + totale / scala);
  const d = nuovoT - T[id];
  const pesi = {}; scelte.forEach(k => { pesi[k] = T[k]; });
  if (d > 0) {
    const capienza = scelte.reduce((a, k) => a + T[k], 0);
    if (capienza < d) throw new Error('le voci scelte non bastano per coprire la differenza');
    const q = _distribuisciIntero(d, pesi); scelte.forEach(k => { T[k] -= q[k]; });
  } else if (d < 0) {
    const q = _distribuisciIntero(-d, pesi); scelte.forEach(k => { T[k] += q[k]; });
  }
  T[id] = nuovoT;
  const out = {}; Object.keys(T).forEach(k => { out[k] = T[k] / scala; });
  return out;
}
/** Budget interi (euro) dalle quote: la somma è esattamente `totale`. */
function budgetDaQuote(totale, quote) {
  const pesi = {}; Object.keys(quote).forEach(k => { pesi[k] = Math.max(0, _num(quote[k])); });
  const somma = Object.values(pesi).reduce((a, v) => a + v, 0);
  if (somma <= 0) { const o = {}; Object.keys(quote).forEach(k => { o[k] = 0; }); return o; }
  return _distribuisciIntero(Math.max(0, Math.round(_num(totale))), pesi);
}
/** Alza/abbassa una voce lasciando invariato il totale della macro: le altre non bloccate si riproporzionano. */
function riequilibraVoci(voci, id, nuovoBudget) {
  const q = {}; voci.forEach(v => { q[v.id] = _num(v.budget); });
  const altre = voci.filter(v => v.id !== id && !v.bloccata).map(v => v.id);
  return riequilibraQuote(q, id, nuovoBudget, altre, 1);
}
/** Entrata extra ripartita per percentuali (somma <= 100): importi in euro al centesimo. */
function allocDaPercentuali(importo, pct) {
  const tot = MACRO_IDS.reduce((a, id) => a + Math.max(0, _num(pct && pct[id])), 0);
  if (tot > 100 + 1e-9) throw new Error('le percentuali superano il 100%');
  const cent = Math.round(_num(importo) * 100);
  const attesi = Math.round(cent * tot / 100);
  const pesi = {}; MACRO_IDS.forEach(id => { pesi[id] = Math.max(0, _num(pct && pct[id])); });
  const q = tot > 0 ? _distribuisciIntero(attesi, pesi) : {};
  const out = {}; MACRO_IDS.forEach(id => { out[id] = (q[id] || 0) / 100; });
  return out;
}
/**
 * Costo medio mensile per voce ("macro/voce"), dai mesi chiusi con dettaglio (finestra senza tetto, cresce col tempo).
 * Il mese corrente entra, per quella voce, solo se la spesa finora supera la media. Spesa 0 = nessuno storico.
 * `st` = stato completo (archivioMesi con movimenti/scontrini). Ritorna { medie, mesi }.
 */
function costoMedioVoci(st) {
  const usabili = (st.archivioMesi || []).filter(a => (a.movimenti && a.movimenti.length) || (a.scontrini && a.scontrini.length));
  const medie = {};
  Object.keys(st.macros || {}).forEach(mid => {
    ((st.macros[mid] || {}).voci || []).forEach(v => {
      const chiusi = round2(usabili.reduce((a, m) => a + stSpesoVoce(m, mid, v.id), 0));
      const corrente = stSpesoVoce(st, mid, v.id);
      const n = usabili.length;
      const mediaChiusi = n > 0 ? chiusi / n : 0;
      let somma = chiusi, mesi = n;
      if (corrente > mediaChiusi) { somma += corrente; mesi += 1; }
      const media = mesi > 0 ? round2(somma / mesi) : 0;
      if (media > 0) medie[mid + '/' + v.id] = media;
    });
  });
  // Spese di voci che non esistono più: non entrano in nessuna media, ma si mostrano a parte (media mensile per macro).
  const eliminate = {};
  Object.keys(st.macros || {}).forEach(mid => {
    const ids = new Set(((st.macros[mid] || {}).voci || []).map(v => v.id));
    const somma = usabili.reduce((a, m) => a + (m.movimenti || []).filter(x => x.macro === mid && !ids.has(x.voce)).reduce((t, x) => t + _num(x.importo), 0), 0);
    const media = usabili.length ? round2(somma / usabili.length) : 0;
    if (media > 0) eliminate[mid] = media;
  });
  return { medie, mesi: usabili.length, eliminate };
}
/** Budget proposti per le voci di una macro. `medie` = { voceId: costoMedio }. Le bloccate e le voci senza storico restano. */
function suggerisciVoci(macro, medie) {
  const out = {}; const liberi = {};
  let fissi = 0;
  macro.voci.forEach(v => {
    const m = _num(medie && medie[v.id]);
    if (v.bloccata || !(m > 0)) { out[v.id] = _num(v.budget); fissi += out[v.id]; } else liberi[v.id] = m;
  });
  const resto = Math.round(_num(macro.budget)) - fissi;
  if (!Object.keys(liberi).length || resto < 0) { macro.voci.forEach(v => { out[v.id] = _num(v.budget); }); return out; }
  return { ...out, ..._distribuisciIntero(resto, liberi) };
}


/* ============================================================
   REGISTRAZIONE RAPIDA E RICORRENTI
   ============================================================ */
/** Le voci più usate (max n), solo tra quelle esistenti; se mancano si riempie con le prime di Needs e Wants. */
function vociFrequenti(st, n = 6) {
  let uso = st.usoVoci && Object.keys(st.usoVoci).length ? st.usoVoci : null;
  if (!uso) { uso = {}; (st.movimenti || []).forEach(m => { const k = m.macro + '/' + m.voce; uso[k] = (uso[k] || 0) + 1; }); }
  const esiste = (macro, voce) => !!(st.macros[macro] && st.macros[macro].voci.some(v => v.id === voce));
  const out = [], visti = new Set();
  Object.keys(uso).map(k => [k, _num(uso[k])]).sort((a, b) => b[1] - a[1]).forEach(([k]) => {
    const i = k.indexOf('/'), macro = k.slice(0, i), voce = k.slice(i + 1);
    if (out.length < n && esiste(macro, voce) && !visti.has(k)) { visti.add(k); out.push({ macro, voce }); }
  });
  ['needs', 'wants'].forEach(macro => ((st.macros[macro] || {}).voci || []).forEach(v => {
    const k = macro + '/' + v.id;
    if (out.length < n && !visti.has(k)) { visti.add(k); out.push({ macro, voce: v.id }); }
  }));
  return out;
}
/** Ricorrenti non ancora registrate questo mese, con la data (giorno limitato alla lunghezza del mese di `oggiISO`). */
function ricorrentiDaAggiungere(st, oggiISO) {
  const m = /^(\d{4})-(\d{2})-\d{2}/.exec(_str(oggiISO));
  if (!m) return [];
  const anno = Number(m[1]), mese = Number(m[2]);
  const giorni = new Date(anno, mese, 0).getDate();
  const fatte = new Set((st.movimenti || []).map(x => x.rif).filter(Boolean));
  return (st.ricorrenti || []).filter(r => !fatte.has('ric:' + r.id)).map(r => ({
    ricorrente: r, data: m[1] + '-' + m[2] + '-' + String(Math.min(r.giorno, giorni)).padStart(2, '0')
  }));
}
function movimentoDaRicorrente(r, data) {
  return { id: uid(), data, macro: r.macro, voce: r.voce, importo: round2(r.importo), descrizione: r.descrizione || '', origine: 'manuale', rif: 'ric:' + r.id };
}

/** Voce che riceve gli scontrini OCR: non eliminabile. */
const VOCE_SCONTRINI = 'alimentari';

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    STATO_DEFAULT, SCHEMA_VERSION, VOCE_SCONTRINI, oggi, round2, uid, escapeHtml, csvCell, copiaProfonda,
    validaStato, importaStato, rilevaVecchioSchema, migraDaVecchioSchema,
    meseLeggero, separaArchivio, ricomponiArchivio, confrontaMesi,
    parseCSV, parseImportoBanca, parseDataBanca, normTesto, rilevaColonne, estraiMovimentiBanca, trovaDoppione, chiaveRegola, indovinaVoce,
    costruisciRichiestaGroq, testoRispostaGroq, scegliModelloGroq, durataGroqMs, classificaErroreGroq, leggiConfigGroq, aggiornaConfigGroq, leggiPausaGroq, configDaVecchiaIA,
    MAX_PAROLE_PRODOTTO, accorciaNome, etichettaScontrino, chiaveProdotto, sezioneProdotti, promptScontrino, normalizzaRispostaIA, controlloTotale, sommaAttesaLettura, confrontaLetture, statisticheOcr, nomeProdottoPulito, aggregaProdotti,
    totaleEntrateExtra, redditoTotale, redditoMese, extraAssegnata, extraDaAssegnare, calcolaAllocazione,
    stIsVoceValida, stIsOrfano, stSpesoMacro, stSpesoVoce, totaleScontrini,
    vociFrequenti, ricorrentiDaAggiungere, movimentoDaRicorrente, riequilibraQuote, budgetDaQuote, riequilibraVoci, allocDaPercentuali, costoMedioVoci, suggerisciVoci
  };
}
