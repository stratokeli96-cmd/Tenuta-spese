# Budget a percentuali, riequilibrio e suggerimento dallo storico — design

## Intento
Gestire il reddito mensile per percentuali (Needs / Wants / Savings e voci interne): il totale resta sempre al 100%, ogni modifica si riequilibra da sola secondo regole decise dall'utente, le entrate extra si ripartiscono come e quanto vuole l'utente, e il sistema propone budget delle voci in base alla spesa media reale.

## Obiettivi
1. **Quote macro modificabili in %.** In Impostazioni → Budget per macro ogni macro ha una quota % editabile; la somma è sempre 100%. Cambiando una quota l'utente sceglie da quali altre macro prelevare (o a quali dare) la differenza; **Wants è sempre preselezionato**. Se sono scelte più macro, la differenza si divide in proporzione ai loro valori; se una arriva a 0 il resto va alle altre scelte; se le scelte non bastano, la modifica è rifiutata con messaggio (mai quote negative).
2. **Budget in euro derivato**: `budget macro = reddito × quota%` (come oggi in `recalibraDaPercentuali`), con arrotondamento a euro interi e ripartizione dei resti in modo che la somma delle macro sia esattamente il reddito. Il reddito resta modificabile; il preset 50/30/20 resta.
3. **Voci dentro una macro.** Il totale della macro è fisso. Se l'utente alza (o abbassa) una voce, le altre della stessa macro si riproporzionano in modo che il totale non cambi; per le voci non c'è scelta: tutte le altre in proporzione. Una voce non può superare il totale della macro. Le voci bloccate (🔒) non vengono toccate dal riequilibrio.
4. **Entrate extra.** L'utente decide come dividere ogni entrata extra tra le **tre macro**, inserendo percentuali **o** euro (i due campi si aggiornano a vicenda); il resto non ripartito resta "da assegnare" e finisce nell'avanzo alla chiusura (comportamento attuale invariato). I preset restano come scorciatoie, non come default imposto.
5. **Suggerimento dallo storico (su proposta).** Una vista "Suggerimento dallo storico" in Impostazioni mostra, per ogni macro e voce: budget attuale, costo medio mensile reale, budget proposto. Ogni voce ha un lucchetto; le bloccate restano ferme, le altre si dividono (budget macro − bloccate) in proporzione al costo medio. L'utente applica con un pulsante ("Applica suggerimento") o ignora; nulla cambia senza conferma.

## Non-obiettivi
- Nessun riequilibrio automatico senza conferma; nessun cambio ai budget dei mesi già chiusi.
- Le entrate extra non si ripartiscono sulle singole voci (solo sulle macro, come oggi).
- Nessuna modifica al formato dei backup: `quotaPct` già esiste; si aggiunge solo `bloccata` (booleano, facoltativo) sulle voci.

## Anti-obiettivi
- Quote che non sommano 100%, budget negativi, totale di macro che cambia dopo un riequilibrio di voci, arrotondamenti che fanno perdere o creare euro.

## Vincoli
Logica pura in `logic.js` con test (CLAUDE.md); `escapeHtml` in `innerHTML`; importi con `round2`; backup vecchi senza `bloccata` restano validi; `APP_VERSION`/`CACHE_VERSION` bumpati insieme.

## Approcci
1. **Scelto:** le percentuali sono la fonte, gli euro si calcolano (già così per `quotaPct` e `recalibraDaPercentuali`).
2. Euro come fonte, % derivate — scartato: il vincolo 100% andrebbe riverificato a ogni modifica e le % verrebbero con decimali scomodi.

## Funzioni previste in `logic.js` (interfaccia)
- `riequilibraQuote(quote, id, nuovo, daRidurre)` → `{ quote }` (somma 100, risoluzione 0,1%) o lancia `Error` se impossibile. Per macro e per voci (con `daRidurre` = tutte le altre non bloccate).
- `budgetDaQuote(totale, quote)` → budget interi con somma esatta (resti al più grande resto).
- `costoMedioVoci(st, dettagli, opzioni)` → `{ [voceId]: mediaMensile }` dalle spese per voce (movimenti, più scontrini per Alimentari tramite `stSpesoVoce`).
- `suggerisciVoci(macro, medie)` → budget proposti per voce.

## Mie scelte (da verificare)
- Le modifiche di % si applicano subito al mese corrente (come l'attuale "Salva budget").
- Costo medio (richiesta dell'utente): la finestra parte da 6 mesi e si estende col tempo fino a comprendere tutti i mesi chiusi disponibili, senza tetto, così la media diventa sempre più rappresentativa. Con meno di 6 mesi chiusi il suggerimento si mostra comunque, con la nota "basato su N mesi". Il mese corrente entra solo se la sua spesa finora supera la media (un mese a metà non abbassa la stima). Voci senza storico = trattate come bloccate (invariate).
- Risoluzione delle percentuali: 0,1%.
- Voce Alimentari non eliminabile (resta come oggi).

## Lasciato a chi implementa
Aspetto grafico esatto dei controlli, testi dei messaggi, nomi dei test.
