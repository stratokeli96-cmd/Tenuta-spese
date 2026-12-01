# Scontrini semplificati e storico prodotti — design

## Intento
Rendere l'inserimento di uno scontrino più pulito (solo data, prodotti con prezzo già scontato, totale) e avere nel backup uno storico dei prodotti pensato per l'analisi: quanto e quante volte si spende per prodotto, anche mese per mese, per decidere dove tagliare.

## Obiettivi
1. **Niente categoria.** Groq/OCR non assegnano più categorie; la riga è solo `prodotto` + `prezzo`. Via il menu categoria dalla riga, via `categoria` dal prompt Groq, dalla normalizzazione e dalle nuove righe salvate.
2. **Niente negozio/località.** Via i campi dal modulo, dalla lettura Groq/OCR e dall'obbligo di salvare. Al posto del negozio, le descrizioni (storico movimenti, export CSV, mesi chiusi) usano l'etichetta `Scontrino GG/MM`.
3. **Layout.** Riga prodotto con nome a larghezza piena (può andare su più righe, mai troncato) e prezzo a lato; modulo ridotto a data + righe + totale + Registra/Pulisci. Su mobile (≤640px) nome sopra, prezzo e "×" sotto.
4. **Avvisi.** Restano solo: (a) avviso rosso "il totale non torna" (anteprima e conferma al salvataggio); (b) errori che impediscono la lettura (es. Groq non risponde e l'OCR non parte). Spariscono: nota "Scontrino letto da Groq…", riepilogo "N voci estratte, N con sconto", avviso giallo "totale non letto", avvisi sullo sconto ripartito, tooltip/bordi "bassa confidenza", testo grezzo OCR, riquadro "Regola supermercato". Il totale mancante resta nel conteggio come "da verificare" solo se serve alla conferma di salvataggio.
5. **Sezione `prodotti` nel backup** (derivata all'esportazione, mai salvata né importata):
   - `riepilogo`: per prodotto `{prodotto, volte, spesaTotale, prezzoMedio, quota}` (quota % sulla spesa totale), ordinato per spesa decrescente. Fonte: `storicoProdotti` cumulativo (include i mesi chiusi prima del 06/11), unito per nome normalizzato senza categoria.
   - `elenco`: `{data, prodotto, prezzo}` cronologico di tutte le righe disponibili (mese corrente + mesi chiusi con dettaglio).
   - `perMese`: per ogni mese `{mese, spesaTotale, nProdotti, dettaglio: true|false, prodotti:[{prodotto, volte, spesa}]}`, mesi dal più recente. Per i mesi senza righe prodotto (chiusi prima del 06/11): `dettaglio:false`, solo `spesaTotale` degli scontrini e `prodotti: []`.
6. **Nome prodotto breve.** I nomi letti da Groq/OCR sono al massimo `MAX_PAROLE_PRODOTTO = 4` parole (mia scelta: es. "Latte Parmalat Intero 1L"): il prompt chiede un nome breve (prodotto + marca/tipo essenziale, niente codici o descrizioni) e il codice tronca comunque a 4 parole. Il testo scritto a mano non viene toccato.
7. L'app mantiene il selettore di periodo di "Dove spendo" (già presente) per la stessa analisi a schermo; la tabella Prodotti perde la colonna Categoria.

## Non-obiettivi
- Nessuna cancellazione di dati: categoria/negozio restano nei vecchi record e nei vecchi backup, ma non vengono mostrati né calcolati.
- Nessuno storico permanente separato (una terza copia dei dati).
- Nessuna ricostruzione dei prodotti dei mesi senza righe.

## Anti-obiettivi
- Backup che non si importa più, o import che duplica prodotti: la sezione `prodotti` è ignorata da `importaStato`.
- Totali che non coincidono tra anteprima, salvataggio e backup.

## Vincoli
Logica pura in `logic.js` con test; `escapeHtml` su tutto ciò che va in `innerHTML`; importi con `round2`; `APP_VERSION` e `CACHE_VERSION` bumpati insieme; compatibilità con backup vecchi (campi `categoria`/`negozio` presenti o assenti).

## Approcci
1. **Scelto:** sezione `prodotti` derivata all'esportazione, riepilogo dal conteggio cumulativo.
2. Tutto ricalcolato dalle sole righe — scartato: perde la storia prima del 06/11.
3. Archivio permanente separato — scartato: terza copia, contro la regola "mai due copie".

## Mie scelte (da verificare)
- La divisione per mese va nel backup (e la vista a schermo resta il selettore di periodo esistente), non in una nuova schermata.
- Chiave di raggruppamento dei prodotti: nome normalizzato (`normTesto`), così "Latte" e "latte " sono lo stesso prodotto; nomi diversi della stessa cosa non si uniscono.
- Etichetta senza negozio: `Scontrino GG/MM`. Il nuovo scontrino salva `negozio: ''`.
- Le righe nuove non hanno `categoria`; chi legge dati vecchi usa `'Altro'` come default già presente.

## Lasciato a chi implementa
Struttura CSS esatta della riga, testi dei messaggi d'errore, nome dei test.
