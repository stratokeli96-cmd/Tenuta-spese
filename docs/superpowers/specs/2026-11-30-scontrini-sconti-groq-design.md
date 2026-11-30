# Sconti negli scontrini letti con Groq — design

## Intento
Con Groq il totale risulta sbagliato quando lo scontrino ha sconti (di solito sotto il prodotto). Il calcolo deve tenerne conto in modo automatico e verificabile, senza dipendere dal modello che "sottrae a mente".

## Obiettivi
- Groq restituisce per ogni riga `prezzo` (lordo) e `sconto` (0 se assente); opzionale `scontoComplessivo` per buoni/sconti sul totale.
- Il netto lo calcola il codice: `prezzo = lordo − sconto` (stessa forma dell'OCR: `prezzoLordo`, `sconto`, `prezzo`).
- `sommaAttesaLettura` e `controlloTotale` (già esistenti) usano `scontoComplessivo`: niente più falso "il totale non torna".
- Anteprima: `Prodotto (lordo X − sconto Y)`, come per l'OCR.

## Non-obiettivi
- Nessuna euristica che "aggiusta" la somma al totale stampato (approccio 3, rimandato).
- Nessuna modifica all'OCR locale né al formato dei dati salvati.

## Anti-obiettivi
- Mai sconti che azzerano o rendono negativa una riga senza avviso; mai correzioni silenziose.

## Vincoli
- Logica pura in `logic.js` con test (CLAUDE.md); `escapeHtml` per i testi in `innerHTML`; importi con `round2`.
- Bump di `APP_VERSION` e `CACHE_VERSION` insieme.

## Approcci considerati
1. Solo prompt più preciso — scartato: dipende dal modello, errori silenziosi.
2. **Scelto:** lordo + sconto per riga, netto calcolato nel codice.
3. Come 2 più riparo sul totale — rimandato: euristica rischiosa.

## Decisioni
- Schema risposta: `{"righe":[{"prodotto","categoria","prezzo","sconto"}],"scontoComplessivo":0,...}`. Sono scelte mie, non discusse: lo sconto si indica come importo positivo; il prompt dice che `prezzo` è il prezzo prima dello sconto.
- Sconto ≥ prezzo lordo: la riga resta con netto 0 non ammesso → si tiene lordo, si scarta lo sconto e si aggiunge un avviso. Sconto negativo/non numerico: ignorato, con avviso.
- Righe negative restituite per errore dal modello: se subito dopo un prodotto, trattate come sconto di quella riga (compatibilità col vecchio comportamento).
- Il campo `totale` della lettura (somma righe) resta la somma dei netti; l'avviso di incoerenza usa la somma attesa meno `scontoComplessivo`.

## Lasciato a chi implementa
Formulazione esatta del prompt, nomi dei messaggi di avviso, test aggiuntivi sui casi limite.
