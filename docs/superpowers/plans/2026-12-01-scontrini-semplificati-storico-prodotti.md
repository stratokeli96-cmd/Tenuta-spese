# Scontrini semplificati e storico prodotti Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (scelto: esecuzione nativa). Steps use checkbox syntax.

**Goal:** Scontrino con solo prodotto+prezzo, senza categoria/negozio; layout leggibile; solo avviso "totale non torna"; sezione `prodotti` nel backup (riepilogo, elenco, perMese).

**Architecture:** Logica pura in `logic.js` (nome breve, etichetta scontrino, aggregazione senza categoria/negozio, `sezioneProdotti`), testata; `index.html` usa le funzioni e semplifica UI; l'export aggiunge la sezione derivata, l'import la ignora.

**Spec:** `docs/superpowers/specs/2026-12-01-scontrini-semplificati-storico-prodotti-design.md`

## Global Constraints
- Test con `node --test`; `escapeHtml` su tutto in `innerHTML`; `round2` sugli importi; date locali con `oggi()`.
- `APP_VERSION` (`index.html`) = `CACHE_VERSION` (`sw.js`): nuova `2026.12.01a`.
- Nome prodotto letto da Groq/OCR: max `MAX_PAROLE_PRODOTTO = 4` parole; testo scritto a mano non toccato.
- Nessuna cancellazione di dati vecchi; backup vecchi (con `categoria`/`negozio`) restano importabili.

## Review Focus
- Backup vecchio con `categoria`/`negozio` si importa; `prodotti` in un file importato è ignorato.
- Mesi chiusi senza righe: `perMese` con `dettaglio:false`.
- Prodotti con maiuscole/spazi diversi si uniscono; nome > 4 parole troncato.
- Nessuno scontrino senza negozio rifiutato al salvataggio.

### Task 1: Logica (`logic.js`, `tests/logic.test.js`)
**Produces:** `MAX_PAROLE_PRODOTTO`, `accorciaNome(s): string`, `etichettaScontrino(s): string` ("Scontrino GG/MM", data non valida → "Scontrino"), `promptScontrino(): string` (nome breve, niente categoria/negozio/località), `normalizzaRispostaIA(raw, servizio)` (righe `{prodotto, prezzo, prezzoLordo, sconto}`, nomi accorciati, niente negozio/località/categoria), `costruisciRichiestaGroq(immagini, modello)`, `aggregaProdotti(righe) -> {perProdotto, totale}`, `sezioneProdotti(stCompleto) -> {riepilogo, elenco, perMese}`.
- [ ] Aggiorna/scrivi test: accorciaNome (5 parole→4, spazi), etichettaScontrino, prompt senza "categoria"/"negozio", normalizza senza categoria e con nome corto, aggregaProdotti, sezioneProdotti (riepilogo da `storicoProdotti` unito per nome normalizzato con volte/spesaTotale/prezzoMedio/quota; elenco ordinato per data; perMese con `dettaglio` true/false; mesi senza righe usano il totale degli scontrini), `importaStato` ignora `prodotti`. Esegui: FAIL.
- [ ] Implementa; aggiorna i chiamanti dei test esistenti. Esegui `node --test`: PASS.
- [ ] Commit.

### Task 2: Interfaccia (`index.html`)
- [ ] Modulo: solo data; via negozio/località, menu categoria, tabella "Regola supermercato", testo grezzo OCR, avvisi non di totale. Riga: nome a larghezza piena (textarea auto-altezza o input con `white-space` che va a capo), prezzo e "×" a lato/sotto su mobile.
- [ ] Scansione: via nota Groq e riepilogo "voci estratte"; restano avviso rosso totale che non torna ed errori di lettura. Salvataggio: niente obbligo di negozio, `negozio: ''`, toast breve; conferma solo se totale non torna.
- [ ] Descrizioni (storico, CSV, mesi chiusi, trasazioni) con `etichettaScontrino`; `storicoProdotti` con chiave = nome normalizzato; "Dove spendo" senza categoria/negozio/risparmi; tabella Prodotti senza colonna Categoria e filtro.
- [ ] `node --test` PASS; controllo sintassi dello script; commit.

### Task 3: Backup e versione
- [ ] `statoPerEsportazione` aggiunge `prodotti: sezioneProdotti(completo)`; bump versione `2026.12.01a` in `index.html` e `sw.js`; `node --test` PASS; commit e push.
