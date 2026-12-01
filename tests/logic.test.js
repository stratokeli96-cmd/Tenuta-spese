'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const L = require('../logic.js');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const stato = (extra = {}) => ({ ...L.copiaProfonda(L.STATO_DEFAULT), ...extra });

test('oggi() usa la data locale, non UTC', () => {
  // 00:30 locale del 5 gennaio: toISOString() in Italia darebbe il 4.
  assert.equal(L.oggi(new Date(2026, 0, 5, 0, 30)), '2026-01-05');
  assert.equal(L.oggi(new Date(2026, 11, 31, 23, 59)), '2026-12-31');
});

test('round2 elimina la deriva dei float', () => {
  assert.equal(L.round2(0.1 + 0.2), 0.3);
  assert.equal(L.round2(1.005), 1.01);
});

test('spesoMacro somma al centesimo, include scontrini solo in needs, esclude gli orfani', () => {
  const st = stato({
    movimenti: [
      { id: 'a', macro: 'needs', voce: 'utenze', importo: 0.1 },
      { id: 'b', macro: 'needs', voce: 'utenze', importo: 0.2 },
      { id: 'c', macro: 'needs', voce: 'non-esiste', importo: 99 },
      { id: 'd', macro: 'wants', voce: 'bar', importo: 5 }
    ],
    scontrini: [{ id: 's', totale: 10.05 }]
  });
  assert.equal(L.stSpesoMacro(st, 'needs'), 10.35);
  assert.equal(L.stSpesoMacro(st, 'wants'), 5);
  assert.equal(L.stSpesoVoce(st, 'needs', 'alimentari'), 10.05);
});

test('validaStato: rifiuta input non validi', () => {
  assert.throws(() => L.validaStato(null));
  assert.throws(() => L.validaStato([]));
  assert.throws(() => L.validaStato({}), /macros/);
  assert.throws(() => L.validaStato({ macros: { needs: { voci: [] } } }), /wants/);
});

test('validaStato: normalizza tipi, scarta voci duplicate e movimenti non-oggetto', () => {
  const grezzo = L.copiaProfonda(L.STATO_DEFAULT);
  grezzo.macros.needs.voci.push({ id: 'alimentari', nome: 'Doppione', budget: 1 });
  grezzo.macros.needs.nome = '<img src=x onerror=alert(1)>';
  grezzo.movimenti = [{ id: 1, macro: 'needs', voce: 'utenze', importo: '12,5x' }, 'spazzatura', null, { importo: '7.256' }];
  const ok = L.validaStato(grezzo);
  assert.equal(ok.macros.needs.voci.filter(v => v.id === 'alimentari').length, 1);
  assert.equal(ok.movimenti.length, 2);
  assert.equal(ok.movimenti[0].importo, 0);          // NaN -> 0, mai stringa
  assert.equal(ok.movimenti[1].importo, 7.26);
  assert.equal(typeof ok.movimenti[0].id, 'string');
  assert.equal(ok.schemaVersion, L.SCHEMA_VERSION);
  // il nome ostile resta testo: sarà escapato al render
  assert.equal(ok.macros.needs.nome, '<img src=x onerror=alert(1)>');
});

test('validaStato non muta l\'input', () => {
  const grezzo = L.copiaProfonda(L.STATO_DEFAULT);
  grezzo.movimenti = [{ id: 'x', macro: 'needs', voce: 'utenze', importo: '3' }];
  const prima = JSON.stringify(grezzo);
  L.validaStato(grezzo);
  assert.equal(JSON.stringify(grezzo), prima);
});

test('importaStato migra il vecchio schema a 5 contenitori', () => {
  const vecchio = {
    meseCorrente: 'Apr 2026', reddito: 1000,
    contenitori: {
      'needs-correnti': { id: 'needs-correnti', budget: 500, voci: [{ id: 'alimentari', nome: 'Alimentari', budget: 500 }] },
      'carta-wants': { id: 'carta-wants', budget: 300, voci: [{ id: 'bar', nome: 'Bar', budget: 300 }] },
      'trade-republic': { id: 'trade-republic', budget: 200, voci: [] }
    },
    movimenti: [{ id: 'm1', data: '2026-04-02', contenitore: 'carta-wants', voce: 'bar', importo: 3.5 }]
  };
  const n = L.importaStato(vecchio);
  assert.equal(n.meseCorrente, 'Apr 2026');
  assert.equal(n.movimenti[0].macro, 'wants');
  assert.equal(L.stSpesoMacro(n, 'wants'), 3.5);
});

test('csvCell neutralizza le formule e raddoppia le virgolette', () => {
  assert.equal(L.csvCell('=SOMMA(A1)'), '"\'=SOMMA(A1)"');
  assert.equal(L.csvCell('+39 333'), '"\'+39 333"');
  assert.equal(L.csvCell('di "marca"'), '"di ""marca"""');
  assert.equal(L.csvCell(null), '""');
});

test('escapeHtml', () => {
  assert.equal(L.escapeHtml('<a href="x">\'&'), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;');
});

test('sw.js CACHE_VERSION coincide con APP_VERSION', () => {
  const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  const a = html.match(/const APP_VERSION = '([^']+)'/)[1];
  const c = sw.match(/const CACHE_VERSION = '([^']+)'/)[1];
  assert.equal(c, a);
});

test('sw.js: le richieste a Groq non passano mai dalla cache del service worker', () => {
  const handlers = {};
  const self = { addEventListener: (t, f) => { handlers[t] = f; }, location: { origin: 'https://app.example' }, skipWaiting() {}, clients: { claim() {} } };
  const caches = { match: () => Promise.resolve(undefined), open: () => Promise.resolve({ put: () => Promise.resolve(), keys: () => Promise.resolve([]) }) };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'sw.js'), 'utf8'), { self, caches, fetch: () => Promise.resolve({ ok: false }), URL, Promise, console });
  const servitaDalSw = url => { let usata = false; handlers.fetch({ request: { method: 'GET', url }, respondWith() { usata = true; } }); return usata; };
  assert.equal(servitaDalSw('https://api.groq.com/openai/v1/models'), false);   // elenco modelli: sempre fresco
  assert.equal(servitaDalSw('https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.js'), true);          // i CDN restano in cache
});

test('gli script inline di index.html sono sintatticamente validi', () => {
  const blocchi = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  assert.ok(blocchi.length >= 2);
  blocchi.forEach((b, i) => assert.doesNotThrow(() => new vm.Script(b), 'script inline #' + i));
});

test('nessun nome/id utente interpolato in HTML senza escapeHtml', () => {
  // ${x.nome}, ${x.id}, ${x.tipo} nudi dentro template HTML = potenziale XSS da JSON importato.
  const peggio = [...html.matchAll(/\$\{\s*[A-Za-z_.]*\.(nome|id|tipo|descrizione|negozio|mese)\s*\}/g)].map(m => m[0]);
  assert.deepEqual(peggio, []);
});

test('le librerie CDN hanno SRI', () => {
  const tag = [...html.matchAll(/<script src="https:\/\/cdn\.jsdelivr\.net[^>]*>/g)].map(m => m[0]);
  assert.equal(tag.length, 4);
  tag.forEach(t => assert.match(t, /integrity="sha384-/));
});

test('separaArchivio / ricomponiArchivio: roundtrip senza perdite', () => {
  const st = stato({ archivioMesi: [
    { id: 'm1', mese: 'Gen 2026', reddito: 1000, spesoNeeds: 500, spesoWants: 200, versatoSavings: 100, avanzoTotale: 50,
      movimenti: [{ id: 'a', importo: 5 }], scontrini: [{ id: 's', totale: 7 }] },
    { id: 'm2', mese: 'Feb 2026', movimenti: [], scontrini: [] }
  ] });
  const { leggero, dettagli } = L.separaArchivio(st);
  assert.equal(dettagli.length, 1);                       // solo il mese con dettaglio
  assert.equal(leggero.archivioMesi[0].movimenti, undefined);
  assert.equal(leggero.archivioMesi[0].nMovimenti, 1);
  assert.equal(leggero.archivioMesi[0].nScontrini, 1);
  assert.equal(JSON.stringify(leggero).includes('"importo":5'), false);
  const completo = L.ricomponiArchivio(leggero, dettagli);
  assert.deepEqual(completo.archivioMesi[0].movimenti, [{ id: 'a', importo: 5 }]);
  assert.deepEqual(completo.archivioMesi[0].scontrini, [{ id: 's', totale: 7 }]);
  assert.equal(completo.archivioMesi[0].nMovimenti, undefined);
});

test('separaArchivio è idempotente e non perde i conteggi su stato già leggero', () => {
  const st = stato({ archivioMesi: [{ id: 'm1', mese: 'Gen', movimenti: [{ id: 'a', importo: 1 }], scontrini: [] }] });
  const una = L.separaArchivio(st).leggero;
  const due = L.separaArchivio(L.validaStato(una)).leggero;  // validaStato rimette array vuoti
  assert.equal(due.archivioMesi[0].nMovimenti, 1);
  assert.equal(L.separaArchivio(L.validaStato(una)).dettagli.length, 0); // nulla da riscrivere
});

test('validaStato assegna id univoci ai mesi archiviati e li conserva', () => {
  const g = L.copiaProfonda(L.STATO_DEFAULT);
  g.archivioMesi = [{ mese: 'A' }, { id: 'x', mese: 'B' }, { id: 'x', mese: 'C' }];
  const ok = L.validaStato(g);
  const ids = ok.archivioMesi.map(a => a.id);
  assert.equal(new Set(ids).size, 3);
  assert.equal(ids[1], 'x');
  assert.equal(L.validaStato(ok).archivioMesi[1].id, 'x');
});

test('confrontaMesi', () => {
  const r = L.confrontaMesi({ spesoNeeds: 100, reddito: 1000 }, { spesoNeeds: 125.5, reddito: 1000 });
  const needs = r.find(x => x.nome === 'Needs');
  assert.equal(needs.delta, 25.5);
  assert.equal(needs.pct, 26);
  assert.equal(r.find(x => x.nome === 'Wants').pct, null); // divisione per zero evitata
});

test('archivio.js è precaricato dal service worker e copiato nel deploy', () => {
  const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  const wf = fs.readFileSync(path.join(root, '.github/workflows/deploy-pages.yml'), 'utf8');
  assert.match(sw, /'\.\/archivio\.js'/);
  assert.match(sw, /'\.\/logic\.js'/);
  assert.match(wf, /archivio\.js/);
});

test('entrate extra: totali, reddito totale, da assegnare', () => {
  const st = stato({ reddito: 1000, entrateExtra: [
    { id: 'e1', importo: 100.10, alloc: { needs: 50, wants: 30.05, savings: 0 } },
    { id: 'e2', importo: 50, alloc: { needs: 0, wants: 0, savings: 0 } }
  ] });
  assert.equal(L.totaleEntrateExtra(st), 150.1);
  assert.equal(L.redditoTotale(st), 1150.1);
  assert.equal(L.extraAssegnata(st.entrateExtra[0]), 80.05);
  assert.equal(L.extraDaAssegnare(st), 70.05);
});

test('calcolaAllocazione: delta rispetto alla ripartizione precedente e validazioni', () => {
  const e = { importo: 100, alloc: { needs: 20, wants: 0, savings: 0 } };
  const r = L.calcolaAllocazione(e, { needs: 50, wants: 30, savings: 20 });
  assert.deepEqual(r.delta, { needs: 30, wants: 30, savings: 20 });
  assert.deepEqual(r.alloc, { needs: 50, wants: 30, savings: 20 });
  assert.throws(() => L.calcolaAllocazione(e, { needs: 60, wants: 50, savings: 0 }), /supera/);
  assert.throws(() => L.calcolaAllocazione(e, { needs: -1, wants: 0, savings: 0 }), /negative/);
  // quote parziali ammesse (il resto resta da assegnare); testo non numerico = 0
  assert.deepEqual(L.calcolaAllocazione(e, { needs: '10', wants: 'x' }).alloc, { needs: 10, wants: 0, savings: 0 });
});

test('validaStato normalizza le entrate extra', () => {
  const g = L.copiaProfonda(L.STATO_DEFAULT);
  g.entrateExtra = [
    { id: 'a', importo: '25,5', alloc: { needs: 10 } },        // importo non numerico valido -> 0 -> scartata
    { id: 'b', importo: 40, alloc: { needs: 30, wants: 30 } }, // alloc > importo -> azzerata
    { importo: 10.005, descrizione: 'Regalo', alloc: { savings: 10 } },
    'spazzatura'
  ];
  const ok = L.validaStato(g);
  assert.equal(ok.entrateExtra.length, 2);
  assert.deepEqual(ok.entrateExtra[0].alloc, { needs: 0, wants: 0, savings: 0 });
  assert.equal(ok.entrateExtra[1].importo, 10.01);
  assert.equal(typeof ok.entrateExtra[1].id, 'string');
  assert.equal(L.validaStato({ ...L.copiaProfonda(L.STATO_DEFAULT) }).entrateExtra.length, 0); // backup vecchio: campo assente
});

test('redditoMese e confrontaMesi includono le entrate extra', () => {
  assert.equal(L.redditoMese({ reddito: 1000, extraTot: 50.5 }), 1050.5);
  assert.equal(L.redditoMese({ reddito: 1000 }), 1000);   // mesi archiviati prima della funzione
  const r = L.confrontaMesi({ reddito: 1000 }, { reddito: 1000, extraTot: 100 }).find(x => x.nome === 'Reddito');
  assert.equal(r.delta, 100);
});

/* ---------------- Import estratti conto ---------------- */
const X = require('../xlsx.js');

test('parseImportoBanca: formati italiani e segni', () => {
  const p = L.parseImportoBanca;
  assert.equal(p('1.234,56'), 1234.56);
  assert.equal(p('-12,30'), -12.3);
  assert.equal(p('(5,00)'), -5);
  assert.equal(p('12,30-'), -12.3);
  assert.equal(p('€ 7.5'), 7.5);
  assert.equal(p('1.234'), 1234);        // punto come separatore migliaia
  assert.equal(p('1,234.56'), 1234.56);  // formato inglese
  assert.ok(Number.isNaN(p('abc')));
  assert.ok(Number.isNaN(p('')));
});

test('parseDataBanca: formati e date impossibili', () => {
  const d = L.parseDataBanca;
  assert.equal(d('03/11/2026'), '2026-11-03');
  assert.equal(d('3-11-26'), '2026-11-03');
  assert.equal(d('03.11.2026'), '2026-11-03');
  assert.equal(d('2026-11-03T10:00:00'), '2026-11-03');
  assert.equal(d('46000'), '2025-12-09');   // seriale Excel
  assert.equal(d('31/02/2026'), '');
  assert.equal(d('abc'), '');
});

test('parseCSV: delimitatore automatico, virgolette, BOM', () => {
  const r = L.parseCSV('﻿a;b;c\n"x;y";"he said ""hi""";3\n\n');
  assert.deepEqual(r, [['a', 'b', 'c'], ['x;y', 'he said "hi"', '3']]);
  assert.deepEqual(L.parseCSV('a,b\n1,2'), [['a', 'b'], ['1', '2']]);
});

test('CSV bancario con preambolo: colonne e movimenti', () => {
  const testo = new TextDecoder('windows-1252').decode(fs.readFileSync(path.join(root, 'tests/fixtures/banca.csv')));
  const righe = L.parseCSV(testo);
  const m = L.rilevaColonne(righe);
  assert.equal(m.header, 1);
  assert.deepEqual([m.colonne.data, m.colonne.descrizione, m.colonne.importo], [0, 1, 2]);
  const mov = L.estraiMovimentiBanca(righe, m);
  assert.equal(mov.length, 3);
  assert.deepEqual(mov.map(x => x.importo), [-27.4, 1250, -1.3]);
  assert.equal(mov[0].data, '2026-11-03');
  assert.equal(mov[2].descrizione, 'Caffè Roma');
  assert.equal(L.estraiMovimentiBanca(righe, m, { invertiSegno: true })[0].importo, 27.4);
});

test('XLSX: lettura senza librerie, colonne Dare/Avere, entità XML', async () => {
  const buf = fs.readFileSync(path.join(root, 'tests/fixtures/banca.xlsx'));
  const righe = await X.leggi(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  assert.equal(righe[0][0], 'Estratto conto - Conto Esempio');
  const m = L.rilevaColonne(righe);
  assert.equal(m.header, 1);
  assert.ok(m.colonne.uscite >= 0 && m.colonne.entrate >= 0 && m.colonne.importo === -1);
  const mov = L.estraiMovimentiBanca(righe, m);
  assert.equal(mov.length, 3);
  assert.deepEqual(mov.map(x => x.importo), [-35.2, 100, -12.99]);
  assert.equal(mov[0].data, '2025-12-09');
  assert.equal(mov[1].descrizione, 'Bonifico da MARIO ROSSI Rimborso <spese> & co');
  await assert.rejects(() => X.leggi(new TextEncoder().encode('non sono uno zip, ma abbastanza lungo per il test').buffer), /ZIP|xlsx/);
});

test('trovaDoppione: esatto, possibile, nessuno', () => {
  const st = stato({ movimenti: [{ id: 'a', data: '2026-11-03', importo: 27.4, rif: '2026-11-03|-27.40|conad' }, { id: 'b', data: '2026-11-04', importo: 10 }] });
  assert.equal(L.trovaDoppione({ data: '2026-11-03', importo: -27.4, rif: '2026-11-03|-27.40|conad' }, st), 'esatto');
  assert.equal(L.trovaDoppione({ data: '2026-11-04', importo: -10, rif: 'x' }, st), 'possibile');
  assert.equal(L.trovaDoppione({ data: '2026-11-05', importo: -10, rif: 'y' }, st), null);
  assert.equal(L.trovaDoppione({ data: '2026-11-04', importo: 10, rif: 'z' }, st), null); // entrata: non confrontata con le uscite
});

test('indovinaVoce: regole imparate prima di quelle di base, solo su voci esistenti', () => {
  const st = stato();
  assert.equal(L.chiaveRegola('PAGAMENTO POS ESSELUNGA VIAREGGIO 12/03'), 'esselunga');
  assert.deepEqual(L.indovinaVoce('PAGAMENTO POS ESSELUNGA VIAREGGIO', st), { macro: 'needs', voce: 'alimentari' });
  assert.deepEqual(L.indovinaVoce('Bonifico Trade Republic', st), { macro: 'savings', voce: 'tr-fisso' });
  assert.equal(L.indovinaVoce('NEGOZIO SCONOSCIUTO', st), null);
  st.regoleBanca = { esselunga: { macro: 'wants', voce: 'altro-wants' } };
  assert.deepEqual(L.indovinaVoce('POS ESSELUNGA', st), { macro: 'wants', voce: 'altro-wants' });
  st.regoleBanca = { esselunga: { macro: 'wants', voce: 'voce-cancellata' } };      // regola obsoleta: ripiega sulla base
  assert.deepEqual(L.indovinaVoce('POS ESSELUNGA', st), { macro: 'needs', voce: 'alimentari' });
});

test('validaStato: regoleBanca ripulite (niente __proto__), origine banca e rif conservati', () => {
  const g = JSON.parse('{"regoleBanca":{"__proto__":{"macro":"needs","voce":"x"},"ok":{"macro":"wants","voce":"bar"},"brutta":{"macro":"altro","voce":"y"}}}');
  const base = L.copiaProfonda(L.STATO_DEFAULT); base.regoleBanca = g.regoleBanca;
  base.movimenti = [{ id: 'm', macro: 'wants', voce: 'bar', importo: 3, origine: 'banca', rif: 'r1' }];
  const ok = L.validaStato(base);
  assert.deepEqual(Object.keys(ok.regoleBanca), ['ok']);
  assert.equal(Object.getPrototypeOf(ok.regoleBanca), Object.prototype);
  assert.equal(ok.movimenti[0].origine, 'banca');
  assert.equal(ok.movimenti[0].rif, 'r1');
});

/* ---------------- Scontrini: Groq, OCR, analisi prodotti ---------------- */
const CATS = ['Ortofrutta', 'Latticini e Uova', 'Altro'];

test('normalizzaRispostaIA: righe valide, scarti e avvisi', () => {
  const raw = '```json\n' + JSON.stringify({ negozio: 'Penny', data: '03/11/2026', totale: 10.5, righe: [
    { prodotto: ' Mele  Golden ', categoria: 'Ortofrutta', prezzo: 2.5 },
    { prodotto: 'Latte', categoria: 'Boh', prezzo: '1,49' },
    { prodotto: 'Sconto', categoria: 'Altro', prezzo: -0.5 },
    { prodotto: '', prezzo: 3 }, 'x'
  ] }) + '\n```';
  const r = L.normalizzaRispostaIA(raw, 'Groq');
  assert.equal(r.data, '2026-11-03');
  assert.deepEqual(r.righe.map(x => [x.prodotto, x.prezzo]), [['Mele Golden', 2.5], ['Latte', 0.99]]);
  assert.equal(r.righe[0].categoria, undefined);
  assert.equal(r.negozio, undefined);
  assert.equal(r.totale, 3.49);                      // la riga "Sconto" −0.5 sotto Latte è il suo sconto
  assert.equal(r.totaleRiportato, 10.5);
  assert.equal(r.avvisi.length, 2);                  // 2 scartate + totale che non torna
  assert.equal(r.errori.length, 0);
});

test('normalizzaRispostaIA: sconto di riga', () => {
  const r = L.normalizzaRispostaIA({ totale: 0.99, righe: [{ prodotto: 'Latte', prezzo: 1.49, sconto: '0,50' }] }, 'Groq');
  assert.equal(r.righe[0].prezzo, 0.99);
  assert.equal(r.righe[0].prezzoLordo, 1.49);
  assert.equal(r.righe[0].sconto, 0.5);
  assert.equal(r.totale, 0.99);
  assert.equal(r.avvisi.length, 0);
});

test('normalizzaRispostaIA: sconto >= lordo o non valido ignorato con avviso', () => {
  const r = L.normalizzaRispostaIA({ righe: [
    { prodotto: 'A', prezzo: 1.49, sconto: 2 },
    { prodotto: 'B', prezzo: 3, sconto: -1 },
    { prodotto: 'C', prezzo: 3, sconto: 'abc' }
  ] }, 'Groq');
  assert.deepEqual(r.righe.map(x => [x.prezzo, x.sconto]), [[1.49, 0], [3, 0], [3, 0]]);
  assert.equal(r.avvisi.length, 3);
});

test('normalizzaRispostaIA: scontoComplessivo e totale coerente', () => {
  const r = L.normalizzaRispostaIA({ totale: 4, scontoComplessivo: 1, righe: [{ prodotto: 'A', prezzo: 3 }, { prodotto: 'B', prezzo: 2 }] }, 'Groq');
  assert.equal(r.scontoRipartito, 1);
  assert.equal(r.scontoComplessivo, 0);
  assert.equal(r.totale, 4);                         // prezzi già scontati: il totale è la loro somma
  assert.equal(L.round2(r.righe.reduce((a, x) => a + x.prezzo, 0)), 4);
  assert.deepEqual(r.righe.map(x => x.prezzo), [2.4, 1.6]);
  assert.equal(r.avvisi.length, 0);
});

test('normalizzaRispostaIA: riga negativa come prima riga -> sconto complessivo ripartito', () => {
  const r = L.normalizzaRispostaIA({ totale: 4, righe: [{ prodotto: 'Buono', prezzo: -1 }, { prodotto: 'A', prezzo: 5 }] }, 'Groq');
  assert.equal(r.scontoRipartito, 1);
  assert.equal(r.righe[0].prezzo, 4);
  assert.equal(r.righe.length, 1);
  assert.equal(r.avvisi.length, 0);
});

test('normalizzaRispostaIA: scontoComplessivo oltre la somma -> mai negativo, avviso', () => {
  const r = L.normalizzaRispostaIA({ totale: 2, scontoComplessivo: 9, righe: [{ prodotto: 'A', prezzo: 3 }] }, 'Groq');
  assert.equal(L.sommaAttesaLettura(r), 0);
  assert.equal(r.avvisi.length, 1);
});

test('promptScontrino: chiede lordo, sconto e scontoComplessivo', () => {
  const p = L.promptScontrino();
  assert.match(p, /"sconto"/);
  assert.match(p, /"scontoComplessivo"/);
});

test('normalizzaRispostaIA: input non valido -> errori, mai eccezioni', () => {
  assert.equal(L.normalizzaRispostaIA('non json', 'Groq').errori.length, 1);
  assert.equal(L.normalizzaRispostaIA(null, 'Groq').errori.length, 1);
  assert.equal(L.normalizzaRispostaIA({ righe: [] }, 'Groq').errori.length, 1);
  assert.equal(L.normalizzaRispostaIA({ righe: [{ prodotto: 'a', prezzo: 1 }], totale: 1 }, 'Groq').avvisi.length, 0);
});

test('promptScontrino: niente categoria/negozio, nome breve, forma JSON', () => {
  const p = L.promptScontrino();
  assert.doesNotMatch(p, /"categoria"|"localita"|"negozio":/);
  assert.match(p, /al massimo 4 parole/);
  assert.match(p, /"righe": \[\{"prodotto"/);
});

test('accorciaNome: max 4 parole, spazi normalizzati', () => {
  assert.equal(L.accorciaNome('  Latte   Parmalat Intero Fresco Alta Qualita 1L '), 'Latte Parmalat Intero Fresco');
  assert.equal(L.accorciaNome('Pane'), 'Pane');
});
test('normalizzaRispostaIA: nome prodotto accorciato a 4 parole', () => {
  const r = L.normalizzaRispostaIA({ righe: [{ prodotto: 'Biscotti Mulino Bianco Frollini Al Cioccolato 700g', prezzo: 2 }], totale: 2 }, 'Groq');
  assert.equal(r.righe[0].prodotto, 'Biscotti Mulino Bianco Frollini');
});
test('etichettaScontrino: GG/MM, senza negozio', () => {
  assert.equal(L.etichettaScontrino({ data: '2026-11-30', negozio: 'Penny' }), 'Scontrino 30/11');
  assert.equal(L.etichettaScontrino({}), 'Scontrino');
});

test('normalizzaRispostaIA: JSON in mezzo a testo, nome servizio nei messaggi', () => {
  const r = L.normalizzaRispostaIA('Ecco:\n```json\n{"righe":[{"prodotto":"Latte","prezzo":1.2}],"totale":1.2}\n```\nFine', 'Groq');
  assert.equal(r.righe.length, 1); assert.equal(r.errori.length, 0);
  assert.match(L.normalizzaRispostaIA('boh', 'Groq').errori[0], /Groq/);
  assert.match(L.normalizzaRispostaIA({ righe: [] }, 'Groq').errori[0], /Groq/);
});
test('controlloTotale: ok, diverso con delta, mancante', () => {
  assert.deepEqual(L.controlloTotale(10.1 + 0.2, 10.3), { stato: 'ok', delta: 0 });
  assert.deepEqual(L.controlloTotale(12.5, 10), { stato: 'diverso', delta: 2.5 });
  assert.deepEqual(L.controlloTotale(9, 10), { stato: 'diverso', delta: -1 });
  for (const t of [null, 0, NaN, undefined, -3]) assert.deepEqual(L.controlloTotale(5, t), { stato: 'mancante', delta: null });
});

test('sommaAttesaLettura: righe meno sconti; con controlloTotale scopre i prezzi assurdi dell\'OCR', () => {
  // parseScontrino mette totale = totaleRiportato: il confronto va fatto sulla somma delle righe.
  const ocr = { righe: [{ prezzo: 1.5 }, { prezzo: 60.4 }], scontoComplessivo: 0.5, totale: 23.4, totaleRiportato: 23.4 };
  assert.equal(L.sommaAttesaLettura(ocr), 61.4);
  assert.equal(L.controlloTotale(L.sommaAttesaLettura(ocr), ocr.totaleRiportato).stato, 'diverso');
  assert.equal(L.sommaAttesaLettura({ righe: [{ prezzo: 0.1 }, { prezzo: 0.2 }] }), 0.3);
  assert.equal(L.sommaAttesaLettura({ righe: [{ prezzo: 1 }], scontoComplessivo: 5 }), 0);
  assert.equal(L.sommaAttesaLettura(null), 0);
});

test('confrontaLetture: prezzi uguali + nome compatibile, ogni riga usata una sola volta', () => {
  const rif = [{ prodotto: 'Latte parzialmente scremato', prezzo: 1.49 }, { prodotto: 'Mele', prezzo: 2.5 }, { prodotto: 'Pane', prezzo: 1 }];
  const ocr = [{ prodotto: 'LATTE PARZ SCREM', prezzo: 1.49 }, { prodotto: 'MELE GOLD', prezzo: 2.5 }, { prodotto: 'XQZ', prezzo: 1.0 }, { prodotto: 'extra', prezzo: 9 }];
  const r = L.confrontaLetture(ocr, rif);
  assert.equal(r.righeUguali, 2);                    // "XQZ" ha il prezzo giusto ma nome diverso
  assert.equal(r.accuratezza, 0.5);                  // 2 su max(4,3)
  assert.equal(L.confrontaLetture([], []).accuratezza, 1);
  assert.equal(L.confrontaLetture([{ prodotto: 'a', prezzo: 1 }], [{ prodotto: 'a', prezzo: 1 }, { prodotto: 'a', prezzo: 1 }]).righeUguali, 1);
});

test('statisticheOcr: ultimi n casi, totale corretto', () => {
  const casi = [
    { creato: '2026-01-01', ocrRighe: [{ prodotto: 'a', prezzo: 1 }], finaleRighe: [{ prodotto: 'a', prezzo: 1 }], ocrTotale: 1, totaleFinale: 1 },
    { creato: '2026-01-02', ocrRighe: [{ prodotto: 'b', prezzo: 5 }], finaleRighe: [{ prodotto: 'b', prezzo: 2 }], ocrTotale: 5, totaleFinale: 2 },
    { creato: '2026-01-03', ocrRighe: null, finaleRighe: [{ prodotto: 'c', prezzo: 1 }] }   // solo Gemini: non conta
  ];
  const s = L.statisticheOcr(casi);
  assert.equal(s.n, 2); assert.equal(s.accuratezza, 0.5); assert.equal(s.totaleOk, 0.5);
  assert.equal(L.statisticheOcr(casi, 1).n, 1);
  assert.equal(L.statisticheOcr([]).accuratezza, null);
});

test('aggregaProdotti: per prodotto, nome pulito, maiuscole unite', () => {
  const righe = [
    { prodotto: 'Latte (lordo 1,80 € − sconto 0,31 €)', prezzo: 1.49, data: '2026-11-01' },
    { prodotto: 'LATTE', prezzo: 1.29, data: '2026-11-02' },
    { prodotto: 'Latte', prezzo: 1.59, data: '2026-11-05' },
    { prodotto: 'Mele', categoria: 'vecchia', negozio: 'Penny', prezzo: 2, data: '2026-11-05' },
    { prodotto: 'x', prezzo: 0 }
  ];
  const a = L.aggregaProdotti(righe);
  assert.equal(a.totale, 6.37);
  assert.deepEqual(a.perCategoria, undefined);
  const latte = a.perProdotto.find(p => p.chiave === 'latte');
  assert.equal(latte.n, 3); assert.equal(latte.min, 1.29); assert.equal(latte.ultimo, 1.59);
  assert.equal(L.nomeProdottoPulito('Pane  (lordo 2,00 € − sconto 0,50 €)'), 'Pane');
});

test('sezioneProdotti: riepilogo cumulativo, elenco per data, perMese con/senza dettaglio', () => {
  const st = {
    meseCorrente: 'Dic 2026',
    storicoProdotti: {
      'Latte||Altro': { prodotto: 'Latte', categoria: 'Altro', volte: 2, spesaTotale: 3 },
      'latte ||Latticini': { prodotto: 'latte ', categoria: 'Latticini', volte: 1, spesaTotale: 1.5 },
      'Mele||Altro': { prodotto: 'Mele', volte: 1, spesaTotale: 1.5 }
    },
    righeProdotto: [{ prodotto: 'Latte', prezzo: 1.5, data: '2026-12-01' }],
    scontrini: [{ totale: 1.5 }],
    archivioMesi: [
      { mese: 'Ott 2026', righeProdotto: [], scontrini: [{ totale: 10 }, { totale: 5 }] },
      { mese: 'Nov 2026', righeProdotto: [{ prodotto: 'Mele', prezzo: 1.5, data: '2026-11-03' }, { prodotto: 'Latte', prezzo: 1.5, data: '2026-11-02' }], scontrini: [{ totale: 3 }] }
    ]
  };
  const r = L.sezioneProdotti(st);
  assert.deepEqual(r.riepilogo.map(x => [x.prodotto, x.volte, x.spesaTotale, x.prezzoMedio, x.quota]),
    [['Latte', 3, 4.5, 1.5, 75], ['Mele', 1, 1.5, 1.5, 25]]);
  assert.deepEqual(r.elenco.map(x => x.data), ['2026-11-02', '2026-11-03', '2026-12-01']);
  assert.deepEqual(r.perMese.map(m => [m.mese, m.spesaTotale, m.dettaglio]), [['Dic 2026', 1.5, true], ['Nov 2026', 3, true], ['Ott 2026', 15, false]]);
  assert.deepEqual(r.perMese[1].prodotti.map(x => [x.prodotto, x.volte, x.spesa]), [['Mele', 1, 1.5], ['Latte', 1, 1.5]]);
  assert.deepEqual(r.perMese[2].prodotti, []);
});

test('archivio: le righe prodotto del mese seguono il dettaglio (separa/ricompone)', () => {
  const st = stato({ archivioMesi: [{ id: 'm1', mese: 'Gen', movimenti: [], scontrini: [], righeProdotto: [{ id: 'r', prodotto: 'Latte', prezzo: 1 }] }] });
  const { leggero, dettagli } = L.separaArchivio(st);
  assert.equal(dettagli.length, 1);
  assert.equal(leggero.archivioMesi[0].righeProdotto, undefined);
  assert.equal(leggero.archivioMesi[0].nRighe, 1);
  assert.deepEqual(L.ricomponiArchivio(leggero, dettagli).archivioMesi[0].righeProdotto, [{ id: 'r', prodotto: 'Latte', prezzo: 1 }]);
});

/* ---------- Groq ---------- */
const conf = o => JSON.stringify(o);
test('costruisciRichiestaGroq: modello, json, prompt e immagini come data URL', () => {
  const c = L.costruisciRichiestaGroq([{ mime: 'image/jpeg', base64: 'QUJD' }, { mime: 'image/png', base64: 'REVG' }], 'm1');
  assert.equal(c.model, 'm1'); assert.equal(c.temperature, 0);
  assert.deepEqual(c.response_format, { type: 'json_object' });
  const p = c.messages[0].content;
  assert.equal(p[0].type, 'text'); assert.match(p[0].text, /scontrini fiscali/);
  assert.deepEqual(p.slice(1).map(x => x.image_url.url), ['data:image/jpeg;base64,QUJD', 'data:image/png;base64,REVG']);
});
test('testoRispostaGroq: stringa, array di parti, vuoto', () => {
  assert.equal(L.testoRispostaGroq({ choices: [{ message: { content: '{"a":1}' } }] }), '{"a":1}');
  assert.equal(L.testoRispostaGroq({ choices: [{ message: { content: [{ text: 'a' }, { text: 'b' }] } }] }), 'ab');
  assert.equal(L.testoRispostaGroq({}), ''); assert.equal(L.testoRispostaGroq(null), '');
});
test('scegliModelloGroq: solo modelli che leggono immagini e attivi, preferenze, esclusioni, null', () => {
  const el = [
    { id: 'llama-3.3-70b-versatile', active: true },
    { id: 'meta-llama/llama-4-maverick-17b-128e-instruct', active: true },
    { id: 'meta-llama/llama-4-scout-17b-16e-instruct', active: true },
    { id: 'qualcosa-vision-preview', active: false },
    { id: 'whisper-large-v3', active: true }
  ];
  assert.equal(L.scegliModelloGroq(el), 'meta-llama/llama-4-scout-17b-16e-instruct');
  assert.equal(L.scegliModelloGroq(el, ['meta-llama/llama-4-scout-17b-16e-instruct']), 'meta-llama/llama-4-maverick-17b-128e-instruct');
  assert.equal(L.scegliModelloGroq([{ id: 'nuovo-x', input_modalities: ['text', 'image'] }]), 'nuovo-x');   // campo esplicito vince sul nome
  assert.equal(L.scegliModelloGroq([{ id: 'llama-3.3-70b-versatile' }, { id: 'whisper-large-v3' }]), null);
  assert.equal(L.scegliModelloGroq(null), null);
});
test('durataGroqMs: formati di Groq e valori non validi', () => {
  assert.equal(L.durataGroqMs('2m59.56s'), 179560); assert.equal(L.durataGroqMs('7.66s'), 7660);
  assert.equal(L.durataGroqMs('1h2m3s'), 3723000); assert.equal(L.durataGroqMs('250ms'), 250);
  assert.equal(L.durataGroqMs('30'), 30000); assert.equal(L.durataGroqMs(''), null); assert.equal(L.durataGroqMs('boh'), null);
});
test('classificaErroreGroq: chiave, modello, limite con e senza header, temporaneo, mai la chiave', () => {
  const t0 = 1_000_000;
  const k = L.classificaErroreGroq(401, { error: { message: 'Invalid API Key gsk_SEGRETA' } }, {}, t0);
  assert.equal(k.tipo, 'chiave'); assert.equal(k.pausaFino, null); assert.doesNotMatch(k.messaggio, /gsk_/);
  assert.equal(L.classificaErroreGroq(403, {}, {}, t0).tipo, 'chiave');
  assert.equal(L.classificaErroreGroq(404, { error: { code: 'model_not_found' } }, {}, t0).tipo, 'modello');
  assert.equal(L.classificaErroreGroq(400, { error: { code: 'model_decommissioned' } }, {}, t0).tipo, 'modello');
  assert.equal(L.classificaErroreGroq(429, {}, { 'retry-after': '12' }, t0).pausaFino, t0 + 12000);
  assert.equal(L.classificaErroreGroq(429, {}, { 'x-ratelimit-reset-requests': '2m59.56s' }, t0).pausaFino, t0 + 179560);
  const l = L.classificaErroreGroq(429, {}, {}, t0);
  assert.equal(l.tipo, 'limite'); assert.equal(l.pausaFino, t0 + 60000);
  assert.equal(L.classificaErroreGroq(503, {}, {}, t0).tipo, 'temporaneo');
  assert.equal(L.classificaErroreGroq(400, { error: { message: 'too many images' } }, {}, t0).tipo, 'richiesta');
});
test('leggiConfigGroq / aggiornaConfigGroq / configDaVecchiaIA: default, pulizia chiave, reset su chiave nuova', () => {
  const vuota = { attivo: false, chiave: '', modello: '', chiaveNonValida: false, salvaFoto: false };
  assert.deepEqual(L.leggiConfigGroq(null), vuota);
  assert.deepEqual(L.leggiConfigGroq('{rotto'), vuota);
  assert.deepEqual(L.leggiConfigGroq('[1]'), vuota);
  const prima = { attivo: true, chiave: 'gsk_A', modello: 'm1', chiaveNonValida: true, salvaFoto: false };
  const nuova = L.aggiornaConfigGroq(prima, { attivo: true, chiave: '  gsk_B\n', salvaFoto: true });
  assert.deepEqual(nuova, { attivo: true, chiave: 'gsk_B', modello: '', chiaveNonValida: false, salvaFoto: true });
  assert.deepEqual(L.aggiornaConfigGroq(prima, { attivo: false, chiave: 'gsk_A', salvaFoto: false }), { ...prima, attivo: false });
  assert.deepEqual(L.configDaVecchiaIA(conf({ attivo: true, chiave: 'AIza', salvaFoto: true, orChiave: 'sk-or' })), { ...vuota, salvaFoto: true });
  assert.deepEqual(L.configDaVecchiaIA('{rotto'), vuota);
});
test('leggiPausaGroq: valida, scaduta, rovinata', () => {
  assert.deepEqual(L.leggiPausaGroq(conf({ fino: 2000, motivo: 'limite' }), 1000), { fino: 2000, motivo: 'limite' });
  assert.equal(L.leggiPausaGroq(conf({ fino: 500, motivo: 'x' }), 1000), null);
  assert.equal(L.leggiPausaGroq('{rotto', 1000), null);
  assert.equal(L.leggiPausaGroq(null, 1000), null);
});
test('scansione: niente più gara a tempo né catena di servizi', () => {
  assert.doesNotMatch(html, /ATTESA_IA_DOPO_OCR_MS|catenaIA|aggiornaConfrontoIA|ocr-confronto/);
});
test('Groq: chiave solo nell\'header Authorization, mai nell\'URL', () => {
  assert.match(html, /Authorization['"]?\s*:\s*['"]Bearer ['"]\s*\+/);
  assert.doesNotMatch(html, /api\.groq\.com[^'"`]*[?&](key|api_key)=/i);
});
test('nessun resto di Gemini/OpenRouter nel codice dell\'app', () => {
  for (const f of ['index.html', 'logic.js', 'sw.js']) {
    // unica eccezione: il nome della vecchia chiave di localStorage, cancellata alla migrazione
    assert.doesNotMatch(fs.readFileSync(path.join(root, f), 'utf8').replace("'tenuta-spese.ia-pausa-openrouter'", ''), /gemini|openrouter|generativelanguage/i, f);
  }
});
test('Impostazioni Groq: "Prova" non sovrascrive i campi non ancora salvati', () => {
  const i = html.indexOf("getElementById('btn-groq-prova')");
  const j = html.indexOf('\n});', i);
  assert.ok(i > 0 && j > i);
  assert.doesNotMatch(html.slice(i, j), /renderIA\(/);
});
test('scegliModelloGroq: anche tra i modelli con campo esplicito valgono le preferenze', () => {
  const el = [
    { id: 'llama-guard-4-12b', input_modalities: ['text', 'image'] },
    { id: 'meta-llama/llama-4-scout-17b-16e-instruct', input_modalities: ['text', 'image'] }
  ];
  assert.equal(L.scegliModelloGroq(el), 'meta-llama/llama-4-scout-17b-16e-instruct');
});

test('importaStato: la sezione "prodotti" del backup è ignorata, vecchi campi categoria/negozio restano leggibili', () => {
  const r = L.importaStato({ ...L.copiaProfonda(L.STATO_DEFAULT), prodotti: { riepilogo: [{ prodotto: 'x' }] },
    scontrini: [{ id: 's', data: '2026-11-01', negozio: 'Penny', totale: 3 }], righeProdotto: [{ id: 'r', scontrinoId: 's', prodotto: 'Latte', categoria: 'Altro', prezzo: 3 }] });
  assert.equal(r.prodotti, undefined);
  assert.equal(r.scontrini[0].negozio, 'Penny');
  assert.equal(r.righeProdotto[0].prodotto, 'Latte');
});

/* ---------------- Budget a percentuali ---------------- */
test('riequilibraQuote: la differenza si prende dalla macro scelta, somma sempre 100', () => {
  const r = L.riequilibraQuote({ needs: 46, wants: 41, savings: 13 }, 'savings', 20, ['wants']);
  assert.deepEqual(r, { needs: 46, wants: 34, savings: 20 });
});
test('riequilibraQuote: più macro scelte -> in proporzione, resti a 0,1', () => {
  const r = L.riequilibraQuote({ needs: 50, wants: 30, savings: 20 }, 'savings', 30, ['needs', 'wants']);
  assert.equal(r.savings, 30);
  assert.equal(L.round2(r.needs + r.wants + r.savings), 100);
  assert.deepEqual([r.needs, r.wants], [43.7, 26.3]);
});
test('riequilibraQuote: se la macro scelta scende, la differenza va alle scelte; rifiuta se non basta', () => {
  assert.deepEqual(L.riequilibraQuote({ needs: 50, wants: 30, savings: 20 }, 'savings', 10, ['wants']), { needs: 50, wants: 40, savings: 10 });
  assert.throws(() => L.riequilibraQuote({ needs: 50, wants: 10, savings: 40 }, 'savings', 60, ['wants']), /non bastano/);
  assert.throws(() => L.riequilibraQuote({ needs: 50, wants: 30, savings: 20 }, 'savings', 101, ['wants']), /tra 0 e/);
  assert.throws(() => L.riequilibraQuote({ needs: 50, wants: 30, savings: 20 }, 'savings', 30, []), /almeno una/);
});
test('budgetDaQuote: interi con somma esatta', () => {
  const b = L.budgetDaQuote(1192, { needs: 46.1, wants: 41.4, savings: 12.5 });
  assert.equal(b.needs + b.wants + b.savings, 1192);
  assert.deepEqual(L.budgetDaQuote(100, { a: 0, b: 0 }), { a: 0, b: 0 });
});
test('riequilibraVoci: totale macro invariato, voci bloccate ferme', () => {
  const voci = [{ id: 'a', budget: 200 }, { id: 'b', budget: 100, bloccata: true }, { id: 'c', budget: 100 }, { id: 'd', budget: 100 }];
  const r = L.riequilibraVoci(voci, 'a', 300);
  assert.equal(r.b, 100);
  assert.equal(r.a + r.b + r.c + r.d, 500);
  assert.deepEqual([r.c, r.d], [50, 50]);
  assert.throws(() => L.riequilibraVoci(voci, 'a', 500), /non bastano/);
});
test('allocDaPercentuali: ripartizione entrata extra in %', () => {
  const a = L.allocDaPercentuali(100, { needs: 50, wants: 30, savings: 20 });
  assert.deepEqual(a, { needs: 50, wants: 30, savings: 20 });
  const b = L.allocDaPercentuali(100, { needs: 33.3, wants: 33.3, savings: 33.3 });
  assert.equal(L.round2(b.needs + b.wants + b.savings), 99.9);
  assert.throws(() => L.allocDaPercentuali(100, { needs: 80, wants: 30, savings: 0 }), /100/);
});
test('costoMedioVoci: media su tutti i mesi chiusi, mese corrente solo se sopra la media, zero = nessuno storico', () => {
  const mov = (voce, importo) => ({ macro: 'needs', voce, importo });
  const st = {
    macros: { needs: { voci: [{ id: 'x' }, { id: 'y' }, { id: 'z' }] } },
    movimenti: [mov('x', 150), mov('y', 10)], scontrini: [],
    archivioMesi: [
      { movimenti: [mov('x', 100), mov('y', 20)], scontrini: [] },
      { movimenti: [mov('x', 100)], scontrini: [] },
      { movimenti: [], scontrini: [] }          // mese senza dettaglio: ignorato
    ]
  };
  const r = L.costoMedioVoci(st);
  assert.equal(r.mesi, 2);
  assert.equal(r.medie['needs/x'], 116.67);     // (100+100+150)/3: il corrente supera la media 100
  assert.equal(r.medie['needs/y'], 10);         // (20+0)/2 = 10; corrente 10 non supera la media -> escluso
  assert.equal(r.medie['needs/z'], undefined);  // nessuna spesa -> nessuno storico
});
test('suggerisciVoci: bloccate e senza storico restano, le altre si dividono il resto', () => {
  const macro = { budget: 600, voci: [{ id: 'a', budget: 300 }, { id: 'b', budget: 100, bloccata: true }, { id: 'c', budget: 100 }, { id: 'd', budget: 100 }] };
  const r = L.suggerisciVoci(macro, { a: 300, c: 100, b: 999 });   // d senza storico -> fissa
  assert.equal(r.d, 100); assert.equal(r.b, 100);
  assert.equal(r.a + r.c, 400);
  assert.deepEqual([r.a, r.c], [300, 100]);
  assert.equal(r.a + r.b + r.c + r.d, 600);
});
test('importaStato: il lucchetto delle voci (bloccata) si conserva', () => {
  const d = L.copiaProfonda(L.STATO_DEFAULT); d.macros.needs.voci[0].bloccata = true;
  assert.equal(L.importaStato(d).macros.needs.voci[0].bloccata, true);
  assert.equal(L.importaStato(L.copiaProfonda(L.STATO_DEFAULT)).macros.needs.voci[0].bloccata, undefined);
});

test('costoMedioVoci: media mensile delle spese di voci eliminate, per macro', () => {
  const mov = (macro, voce, importo) => ({ macro, voce, importo });
  const st = {
    macros: { needs: { voci: [{ id: 'x' }] }, wants: { voci: [{ id: 'w' }] } },
    movimenti: [], scontrini: [],
    archivioMesi: [
      { movimenti: [mov('needs', 'x', 10), mov('wants', 'palestra', 40)], scontrini: [] },
      { movimenti: [mov('needs', 'x', 10), mov('wants', 'palestra', 20), mov('wants', 'w', 5)], scontrini: [] }
    ]
  };
  const r = L.costoMedioVoci(st);
  assert.deepEqual(r.eliminate, { wants: 30 });          // (40+20)/2; needs non ha voci eliminate
});

/* ---------------- Registrazione rapida e ricorrenti ---------------- */
const statoRapido = (o = {}) => ({ ...L.copiaProfonda(L.STATO_DEFAULT), ...o });
test('vociFrequenti: per uso decrescente, solo voci esistenti, max n, riempie con Needs/Wants', () => {
  const st = statoRapido({ usoVoci: { ['wants/' + L.STATO_DEFAULT.macros.wants.voci[1].id]: 5, 'needs/inesistente': 9, ['needs/' + L.STATO_DEFAULT.macros.needs.voci[2].id]: 7 } });
  const f = L.vociFrequenti(st, 4);
  assert.equal(f.length, 4);
  assert.deepEqual(f[0], { macro: 'needs', voce: L.STATO_DEFAULT.macros.needs.voci[2].id });
  assert.deepEqual(f[1], { macro: 'wants', voce: L.STATO_DEFAULT.macros.wants.voci[1].id });
  assert.ok(!f.some(x => x.voce === 'inesistente'));
  assert.equal(new Set(f.map(x => x.macro + '/' + x.voce)).size, 4);
});
test('vociFrequenti: senza usoVoci parte dai movimenti del mese', () => {
  const v = L.STATO_DEFAULT.macros.wants.voci[3].id;
  const st = statoRapido({ movimenti: [{ macro: 'wants', voce: v, importo: 1 }, { macro: 'wants', voce: v, importo: 2 }] });
  assert.deepEqual(L.vociFrequenti(st, 1), [{ macro: 'wants', voce: v }]);
});
test('ricorrentiDaAggiungere: giorno limitato al mese, niente doppioni', () => {
  const st = statoRapido({
    ricorrenti: [{ id: 'r1', macro: 'needs', voce: 'utenze', importo: 50, descrizione: 'Gas', giorno: 31 }, { id: 'r2', macro: 'needs', voce: 'utenze', importo: 20, descrizione: 'Acqua', giorno: 5 }],
    movimenti: [{ macro: 'needs', voce: 'utenze', importo: 20, rif: 'ric:r2' }]
  });
  const r = L.ricorrentiDaAggiungere(st, '2026-02-10');
  assert.deepEqual(r.map(x => [x.ricorrente.id, x.data]), [['r1', '2026-02-28']]);
  assert.deepEqual(L.ricorrentiDaAggiungere(statoRapido(), '2026-02-10'), []);
});
test('movimentoDaRicorrente: importo, rif anti-doppione, origine manuale', () => {
  const m = L.movimentoDaRicorrente({ id: 'r1', macro: 'needs', voce: 'utenze', importo: 49.999, descrizione: 'Gas', giorno: 3 }, '2026-02-03');
  assert.deepEqual([m.data, m.macro, m.voce, m.importo, m.descrizione, m.rif, m.origine], ['2026-02-03', 'needs', 'utenze', 50, 'Gas', 'ric:r1', 'manuale']);
  assert.ok(m.id);
});
test('importaStato: usoVoci e ricorrenti validati, backup vecchi senza questi campi ok', () => {
  const d = L.copiaProfonda(L.STATO_DEFAULT);
  d.usoVoci = { 'needs/x': 3, 'bad': 'a', '__proto__': 1 };
  d.ricorrenti = [{ id: 'r', macro: 'needs', voce: 'utenze', importo: '12.5', descrizione: 'Gas', giorno: 40 }, { id: 'z', macro: 'boh', voce: 'a', importo: 5, giorno: 1 }, { id: 'q', macro: 'needs', voce: 'a', importo: -3, giorno: 1 }];
  const r = L.importaStato(d);
  assert.deepEqual(r.usoVoci, { 'needs/x': 3 });
  assert.equal(r.ricorrenti.length, 1);
  assert.deepEqual([r.ricorrenti[0].importo, r.ricorrenti[0].giorno], [12.5, 31]);
  const vecchio = L.importaStato(L.copiaProfonda(L.STATO_DEFAULT));
  assert.deepEqual([vecchio.usoVoci, vecchio.ricorrenti], [{}, []]);
});
