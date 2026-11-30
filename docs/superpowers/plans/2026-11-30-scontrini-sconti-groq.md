# Sconti negli scontrini Groq — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Con Groq il netto di ogni riga e il totale atteso tengono conto degli sconti (di riga e complessivi), calcolati dal codice.

**Architecture:** Groq restituisce `prezzo` lordo + `sconto` per riga e `scontoComplessivo`. `normalizzaRispostaIA` calcola il netto con gli stessi campi dell'OCR (`prezzoLordo`, `sconto`, `prezzo`) e valorizza `scontoComplessivo`, già usato da `sommaAttesaLettura`. L'anteprima mostra già "lordo − sconto" per le righe con `sconto > 0`.

**Tech Stack:** JS vanilla, `node --test`.

**Spec:** `docs/superpowers/specs/2026-11-30-scontrini-sconti-groq-design.md`

## Global Constraints

- Logica pura in `logic.js` con test in `tests/logic.test.js`; importi sempre con `round2`.
- `APP_VERSION` (`index.html:2094`) e `CACHE_VERSION` (`sw.js:13`) bumpati insieme (un test lo verifica); versione attuale `2026.11.24a`, nuova `2026.11.30a`.
- Sconto = importo positivo. Nessuna correzione silenziosa: ogni sconto ignorato produce un avviso in `avvisi`.
- Fuori scopo: correzione automatica del totale, OCR locale, formato dei dati salvati.

## Review Focus

- Sconto ≥ prezzo lordo: riga a lordo, sconto ignorato, avviso.
- Sconto non numerico, negativo o stringa con virgola (`"0,50"`): `"0,50"` valido; negativo/non numerico ignorato con avviso.
- Riga con prezzo negativo restituita come riga a sé subito dopo un prodotto: sconto di quel prodotto; se è la prima riga: sconto complessivo.
- `scontoComplessivo` maggiore della somma delle righe: nessun netto negativo, avviso di totale che non torna.
- Totale stampato = somma dei lordi − sconti: nessun avviso di incoerenza.

---

### Task 1: Sconti in `normalizzaRispostaIA` e nel prompt

**Files:**
- Modify: `logic.js:554-608` (`promptScontrino`, `normalizzaRispostaIA`)
- Test: `tests/logic.test.js:325-356`

**Interfaces:**
- Consumes: `parseImportoBanca`, `round2`, `_str` (già in `logic.js`).
- Produces: la lettura di `normalizzaRispostaIA` ha in più `scontoComplessivo: number`; ogni riga è `{ prodotto, categoria, prezzo (netto), prezzoLordo, sconto }`. `out.totale` = somma dei netti. `sommaAttesaLettura` resta invariata.

- [ ] **Step 1: Aggiorna e aggiungi i test** in `tests/logic.test.js`
  - Nel test esistente "righe valide…" la riga `Sconto` −0.5 dopo `Latte` ora è sconto di Latte: aspettative nuove `[['Mele Golden','Ortofrutta',2.5],['Latte','Altro',0.99]]`, `totale` 3.49, scarti 2 (riga senza nome + `'x'`), `avvisi.length` 2 (scartate + totale che non torna).
  - `test('normalizzaRispostaIA: sconto di riga')`: righe `{prodotto:'Latte',prezzo:1.49,sconto:'0,50'}` → `prezzo 0.99`, `prezzoLordo 1.49`, `sconto 0.5`; `totale 0.99`.
  - `test('normalizzaRispostaIA: sconto >= lordo o non valido viene ignorato con avviso')`: `sconto:2` su prezzo 1.49 e `sconto:-1`/`'abc'` → prezzo invariato, `sconto 0`, un avviso per riga.
  - `test('normalizzaRispostaIA: scontoComplessivo e totale coerente')`: righe 3.00 + 2.00, `scontoComplessivo:1`, `totale:4` → `out.scontoComplessivo 1`, `avvisi.length 0`, `L.sommaAttesaLettura(out) === 4`.
  - `test('normalizzaRispostaIA: riga negativa come prima riga va in scontoComplessivo')`.
  - `test('promptScontrino: chiede lordo, sconto e scontoComplessivo')` con `assert.match` su `"sconto"` e `"scontoComplessivo"`.

- [ ] **Step 2: Esegui `node --test`** — Expected: i nuovi test FALLISCONO.

- [ ] **Step 3: Implementa in `logic.js`**
  - `promptScontrino`: "prezzo" = importo della riga PRIMA dello sconto; "sconto" = importo positivo dello sconto stampato sotto quel prodotto (0 se assente); "scontoComplessivo" = sconti/buoni sull'intero scontrino non legati a un prodotto; niente righe negative. Forma risposta: `{"negozio":"","localita":"","data":"","totale":0,"scontoComplessivo":0,"righe":[{"prodotto":"","categoria":"","prezzo":0,"sconto":0}]}`.
  - `normalizzaRispostaIA`: per ogni riga leggere `sconto` con `parseImportoBanca`; valido se finito e `> 0` e `< prezzo`, altrimenti sconto 0 e avviso (solo se il campo era presente e non vuoto/0). Riga con `prezzo < 0`: se esiste un prodotto precedente, applicarla come sconto a quel prodotto (stessa validazione), altrimenti sommarla a `scontoComplessivo`; non conta come scartata. Netto = `round2(lordo − sconto)`. `scontoComplessivo` letto da `o.scontoComplessivo` (≥ 0, altrimenti 0) più eventuali righe negative iniziali. L'avviso di incoerenza confronta `sommaAttesaLettura(out)` con `totaleRiportato`.

- [ ] **Step 4: Esegui `node --test`** — Expected: tutti i test PASS.

- [ ] **Step 5: Commit**

```bash
git add logic.js tests/logic.test.js
git commit -m "Scontrini Groq: sconti per riga e complessivi calcolati nel codice"
```

### Task 2: Anteprima, riepilogo e versione

**Files:**
- Modify: `index.html` (controllo totale ~3727, `popolaPreviewDaParser` ~4743, `APP_VERSION` 2094), `sw.js:13`
- Test: `tests/logic.test.js` (test versioni già esistente)

**Interfaces:**
- Consumes: lettura con `scontoComplessivo`, righe con `prezzoLordo`/`sconto` (Task 1).
- Produces: nulla di nuovo.

- [ ] **Step 1:** Verifica con `grep -n "scontoComplessivo\|sconto" index.html` che `popolaPreviewDaParser`, `sommaAttesaLettura(parsed)` e il toast "N con sconto" funzionino con righe Groq senza modifiche (usano `r.sconto`, `r.prezzoLordo`, `parsed.scontoComplessivo`). Se `scontoComplessivo > 0`, aggiungi al toast/avviso informativo "sconto complessivo X €" (testo costruito con `fmt`, nessun dato utente in `innerHTML`).
- [ ] **Step 2:** Il salvataggio usa `nomeProdottoPulito` per togliere il suffisso "(lordo … − sconto …)": verifica con un controllo manuale su una riga con sconto che il prodotto salvato sia senza suffisso (nessuna modifica attesa).
- [ ] **Step 3:** Bump `APP_VERSION` e `CACHE_VERSION` a `2026.11.30a`.
- [ ] **Step 4: Esegui `node --test`** — Expected: tutti PASS (incluso il test versioni sincronizzate e escape HTML).
- [ ] **Step 5: Commit**

```bash
git add index.html sw.js
git commit -m "Scontrini Groq: riepilogo sconti e versione 2026.11.30a"
```
