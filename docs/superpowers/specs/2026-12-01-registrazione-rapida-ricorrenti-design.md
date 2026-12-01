# Registrazione rapida e spese ricorrenti — design

## Intento
Registrare una spesa con il minimo di passaggi: importo + un tocco, e non dover ridigitare le spese fisse che tornano ogni mese.

## Obiettivi
1. **Nuova spesa "importo e un tocco".** Il "+" apre la tastiera numerica sull'importo. Sotto, fino a 6 pulsanti con le voci più usate (colore della macro, nome della voce): un tocco registra subito (data = oggi, descrizione vuota, macro implicita). "Altre voci…" apre il selettore attuale (macro + voce + Registra). "Data e nota" apre i campi data e descrizione, che restano nascosti di default.
2. **Voci frequenti.** Contatore `stato.usoVoci` (`{ "macro/voce": n }`), incrementato a ogni spesa manuale registrata; al primo uso si inizializza dai movimenti del mese corrente. I 6 più usati; senza storia: le prime voci di Needs e Wants.
3. **Annulla.** Dopo la registrazione con un tocco il messaggio resta 5 secondi con "Annulla" che rimuove quel movimento (e riporta il contatore).
4. **Spese ricorrenti.** Nuova sezione in Impostazioni: elenco di ricorrenti `{ id, macro, voce, importo, descrizione, giorno }` (giorno del mese 1–31). Nello storico/Home compare "Aggiungi le ricorrenti del mese (N)" se ce ne sono non ancora registrate questo mese; il tocco le registra tutte (una per ricorrente), con data = quel giorno del mese di oggi (giorno limitato alla lunghezza del mese). Evitare doppioni: il movimento ha `rif: 'ric:<id>'` e una ricorrente già registrata nel mese corrente non si riaggiunge.

## Non-obiettivi
- Nessun inserimento automatico senza tocco (le ricorrenti si registrano solo con il pulsante).
- Niente riga unica scritta/dettata né scorciatoia da Home (idee 2 e 4, in seguito).

## Anti-obiettivi
- Registrare per sbaglio senza poterlo annullare; ricorrenti duplicate; voce eliminata che resta tra i pulsanti.

## Vincoli
Logica pura in `logic.js` con test (frequenza voci, ricorrenti da aggiungere); `escapeHtml` in `innerHTML`; importi con `round2`; date locali con `oggi()`; `validaStato` conserva `usoVoci` e `ricorrenti` (assenti nei vecchi backup = vuoti); versione `APP_VERSION`/`CACHE_VERSION` bumpata insieme.

## Approcci
1. **Scelto:** pulsanti delle voci frequenti con salvataggio a un tocco + ricorrenti con pulsante.
2. Riga unica "12,50 bar" e scorciatoia da Home — rimandati.

## Mie scelte (da verificare)
- 6 pulsanti; contatore in `stato` (non ricalcolato dallo storico) per restare sincrono e veloce.
- Ricorrenti: solo con pulsante, mai automatiche; data = giorno impostato nel mese di oggi.
- La voce Alimentari (scontrini) tra i frequenti: il tocco apre la conferma esistente ("usa il modulo scontrino").
- Il tocco vale anche per le voci Savings.

## Lasciato a chi implementa
Aspetto grafico dei pulsanti, dove mettere il pulsante delle ricorrenti (storico o Home), meccanismo del messaggio "Annulla".
