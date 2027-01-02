export const CHANGELOGS: Record<string, string[]> = {
  '1.0.363': [
    '🐛 Challenge-Jagd: Der Profit war zu hoch, wenn Konto und Spiel verschiedene Währungen haben, zum Beispiel SOL und USD. Gewinne zählten dann doppelt, sobald Stake die Wette abgerechnet hat. Jetzt zählt jeder Gewinn genau einmal',
    '⚠️ Verlust- und Gewinngrenze der Jagd haben dieselbe falsche Zahl benutzt: Die Verlustgrenze griff zu spät oder gar nicht, die Gewinngrenze zu früh. Beide rechnen jetzt mit dem richtigen Ergebnis',
    '🐛 Jagd und Telegram: Bruchteile eines Cents gehen nicht mehr verloren. Bei 0,01 $ Einsatz wurden aus 2,3× bisher 2×',
    '⚠️ „Heute“: Die gespeicherten Ergebnisse der Jagd aus 1.0.362 sind entfernt, weil sie falsch sein konnten. Die Jagd zählt ab dieser Version neu, alle anderen Bots bleiben unverändert',
  ],
  '1.0.362': [
    '✨ Neue Oberfläche: Unten steht jetzt immer „Heute“, das Ergebnis aller Bots zusammen. Ein Klick darauf zeigt im Konto, was Slots, Originals, Bonus Hunt, Jagd, Telegram, Guthaben-Regeln und Sport einzeln gebracht haben, auch für die letzten Tage. Gezählt wird ab dieser Version',
    '✨ Das Fenster öffnet sich wieder so groß und an der Stelle, wie du es geschlossen hast. Beim ersten Start ist es etwas größer als bisher',
    '✨ Kleine Fenster: Start und Stopp bleiben neben den Einstellungen sichtbar, und bei den Wettscheinen sind Angebot und Auszahlen nicht mehr abgeschnitten',
    '🐛 Wettscheine: Beim Wechsel zu den fertigen Scheinen blieb rechts der alte offene Schein stehen',
  ],
  '1.0.361': [
    '✨ Neue Oberfläche zum Ausprobieren: links fünf feste Bereiche, jeder Slot als Kachel, unten die Leiste mit allem, was läuft, samt „Alles stoppen“. In Hell und Dunkel, auf Deutsch und Englisch. Einschalten über „Try the new look“ unten links, zurück geht es jederzeit, laufende Bots spielen beim Wechsel weiter',
    '✨ Alle Seiten sind neu aufgebaut: Originals, Bonus Hunt, Guthaben-Regeln, Challenge-Jagd, Verlauf, Aktionen, Sport und Konto. Überall derselbe Aufbau, Start und Einstellungen stehen rechts',
    '✨ Der Bereich Import ist weg. Die Konto-Seite zeigt jetzt alle Guthaben in Dollar',
    '⚠️ Bitte nach dem Update Einsätze und Limits einmal prüfen. Viele Grenzen haben bisher nicht gegriffen und stoppen die Bots jetzt wirklich',
    '🐛 Einsätze: Fehlt der Kurs einer Währung, startet kein Bot mehr. Bisher wurden aus 0,01 $ dann 0,01 BTC (Originals, Dice Runner, Code, Sport kopieren)',
    '🐛 Stoppen heißt stoppen: Entfernte Slots, verlassene Spiele und gelöschte Jagden spielen nicht mehr unsichtbar weiter. Nach „Stoppen“ kommt kein weiterer Einsatz, und Stoppen mit sofortigem Starten spielt nicht mehr doppelt',
    '🐛 Slots: Ohne gewählten Einsatz gilt die kleinste Stufe statt 88,00. Die Auswahl bleibt nach einem Neustart erhalten',
    '🐛 Bonus Hunt: Die Verlustgrenze rechnet in Dollar statt in Cent, der Startwert ist die kleinste Stufe statt 110 €, und kein Slot spielt über deinem gewählten Höchsteinsatz',
    '🐛 Jagd: Verlust- und Gewinngrenze funktionieren jetzt, automatisches Einreihen auch ohne vorheriges Laden',
    '🐛 Telegram: Nachrichten starten nichts mehr von allein, und ein Einsatz aus einer Nachricht ist durch „Höchstens“ begrenzt (ab Werk 5 $)',
    '🐛 Originals: Turbo endet bei leerem Guthaben und läuft nicht mehr bei Strategien, die vom letzten Ergebnis abhängen. Stopps nach Serien, Tresor und eigene Regeln greifen',
    '🐛 Sport: Automatisches Auszahlen reagiert erst, wenn du die Zahl fertig eingegeben hast. Limits werden vor jedem Schein geprüft, eine Wette wird bei Netzfehlern nicht doppelt gesetzt, stornierte Scheine zählen nicht als verloren',
    '⚡ Deutlich weniger Last: Sechs laufende Slots brauchen in der neuen Oberfläche im Testaufbau rund 75 % weniger Rechenzeit',
  ],
  '1.0.359': [
    '🐛 Slots: „Stop all“ und danach „Start all“ spielt jetzt mit genau demselben Einsatz weiter. Bisher sprang der Einsatz beim Stoppen auf einen Platzhalter (z. B. von 0,20 auf 11,00, bei Pragmatic auf 5,00) und der nächste Start lief damit. Bitte die Einsätze nach dem Update einmal prüfen, denn falsch gespeicherte Werte bleiben stehen',
    '🐛 Slots: Der Einsatz bleibt auch nach einem Neustart der App erhalten. Läuft derselbe Slot mehrfach, behält jedes Fenster seinen eigenen Einsatz bei Stop all und Start all',
    '🐛 Slots: Wer „Start all“ drückt, während noch ein Spin offen ist, startet den Autospin nicht mehr doppelt. „Stop all“ greift auch, wenn die Session gerade erst startet. Das Zeitlimit gilt nach „Start all“ wieder',
  ],
  '1.0.358': [
    '🐛 Pop Up Last Night und Thumbs Up: Der Bot erkennt einen Bonus jetzt an mehreren Merkmalen (Bonus-Spins, Trigger und Scatter-Zahl). In 1.0.357 wurde eine Runde mit 1324x nicht als Bonus erkannt, der Autospin lief weiter. Lässt sich die Scatter-Zahl nicht lesen, stoppt der Bot sicherheitshalber',
    '✨ Slots und Bonus Hunt: Gewinne ab 100x ohne erkannten Bonus werden lokal gespeichert, damit sich fehlende Boni nachträglich prüfen lassen',
  ],
  '1.0.357': [
    '🐛 Pop Up Last Night: Der Bot erkennt jetzt, ob es ein 3er, 4er oder 5er Bonus ist. Bisher fehlte die Scatter-Zahl, deshalb stoppte „Scatter 4+“ auch bei einem 3er',
    '✨ Pop Up Thumbs Up: Die Boni mit 4, 5 und 6 Scattern zählen als Stufe 3, 4 und 5. „Scatter 4+“ stoppt dort also ab 5 Scattern, „5“ bei 6 Scattern. Noch nicht mit einem echten Bonus geprüft',
    '🐛 Bonus Hunt: Die Scatter-Zahl in Liste und Statistik stimmt jetzt auch bei Stake-Engine-Slots, vorher stand dort immer 3',
  ],
  '1.0.356': [
    '🐛 Challenge Hunter: Ein Gewinn aus einem gleichzeitig laufenden Slot zählt nicht mehr als Treffer. Der Bot hat Hacksaw-Gewinne aus dem Guthaben berechnet, das für das ganze Konto gilt. So wurde ein Gewinn bei Power of Merlin als 1706x bei Le Gift Grabber gemeldet und die Challenge beendet. Jetzt kommt der Gewinn immer aus der eigenen Spielrunde',
    '🐛 Gleicher Fix im Bonus Hunt und bei Pragmatic-Slots, die ihren Gewinn ebenfalls teilweise aus dem Guthaben berechnet haben',
    '🐛 Hacksaw in Slots, Autorun und Telegram-Hunter: Gewinne werden sofort mit dem Spin angezeigt, vorher standen sie dort zunächst als 0',
  ],
  '1.0.355': [
    '✨ Power of Thor Megaways (Pragmatic): Der Bot gamblet die Freispiele jetzt auch hier selbst hoch (10 → 14 → 18 → 22) und stoppt dann, damit du sie ausspielen kannst. Einstellung wie bei Power of Merlin über „Gamble FS to“ in den Slots und im Bonus Hunt. Sie gilt für beide Spiele: Steht sie auf 30, geht der Bot bei Thor bis 22',
    '⚠️ Ein verlorener Gamble kostet den ganzen Bonus. Von 10 auf 22 schaffen es laut den Chancen im Spiel rund 33 %. Danach dreht der Bot weiter',
    '🐛 Power of Thor: Bisher hat der Bot bei jedem Bonus ungefragt einmal gegamblet (10 → 14). Steht der Gamble auf „Off“, nimmt er jetzt immer die 10 Freispiele',
  ],
  '1.0.353': [
    '🐛 Pragmatic: Normale Gewinn-Spins werden nicht mehr als Bonus gemeldet. Der Bot hielt den Zähler für nachfallende Symbole für einen Bonus und stoppte dadurch bei fast jedem Gewinn (Power of Merlin, Sweet Bonanza, Gates of Olympus, Sugar Rush), bei Big Bass auch wegen der Geldsymbole. Jetzt zählen nur noch echte Bonusspiele und Freispiele',
    '✨ Power of Merlin: Nach einem gewonnenen Gamble stoppt der Bot immer und lässt die Freispiele ungespielt, auch wenn „On bonus“ aus ist. Die Scatter-Zahl (ab 4) wird erkannt, damit greift auch der Stopp ab X Scattern',
    '🐛 Pragmatic: Bei Stopp auf Bonus dreht der Bot nicht mehr in frisch ausgelöste Freispiele weiter, wenn der auslösende Spin selbst etwas gewonnen hat (z. B. Gates of Olympus)',
  ],
  '1.0.352': [
    '🐛 Stake hat den Wett-Typ „EvolutionBet“ aus seiner Schnittstelle entfernt, dadurch schlugen vier Abfragen komplett fehl. Wieder da: Weekly-Wrapped-Rangliste, Ranglisten in den Promotions, Bet-Details im Forum-Check und die Live-Abrechnung von Stake (Bet-IDs in der Slot-Historie)',
  ],
  '1.0.351': [
    '🐛 Pragmatic-Slots starten wieder (u. a. Power of Merlin): Pragmatic liefert Spiel-Link und Startseite in einem neuen Format. Der Bot fand darin den Spielnamen nicht und brach mit „Game-URL konnte nicht aufgelöst werden“ ab',
  ],
  '1.0.350': [
    '✨ Power of Merlin Megaways (Pragmatic): Trifft ein normaler Spin den Bonus, kann der Bot die Freispiele jetzt selbst hochgamblen (10 → 14 → 18 → 22 → 26 → 30). In den Slots unter „Gamble FS to“ das Ziel wählen, im Bonus Hunt „Gamble“ anhaken und das Ziel bei „Merlin FS to“ einstellen. Standard ist aus, dann nimmt der Bot wie bisher die 10 Freispiele',
    '⚠️ Ein verlorener Gamble kostet den ganzen Bonus. Von 10 auf 30 schaffen es laut den Chancen im Spiel nur rund 20 %. Nach einem verlorenen Gamble dreht der Bot weiter, bei Erfolg stoppt er wie bei jedem Bonus',
  ],
  '1.0.349': [
    '🐛 Hacksaw startet wieder (Promo Hunt, Challenge Hunter, Bonus Hunt, Slots): Hacksaw ist am 24.12. auf einen neuen Server umgezogen, den der eingebaute Proxy der App nicht kannte und mit „proxy-request … Invalid url“ blockierte. Künftige Serverwechsel dieser Art werden automatisch erlaubt',
  ],
  '1.0.348': [
    '🐛 Slots: „Extra“ bei Paperclip Lazy Santa kaufte statt des Ante-Spins den Super-Bonus. Der Bot hielt den Modus „SUPER“ für eine Super-Ante. Jetzt spielt „Extra“ dort den ANTE-Modus (3× Einsatz)',
    '🛡️ Stake Engine allgemein: Ein Modus, der mehr als 25× kostet, wird nie mehr als Extra Bet genommen, damit „Extra“ keinen Bonus-Buy auslösen kann',
  ],
  '1.0.347': [
    '🐛 Slots: „Extra“ bei Pop Up Atlas (Swaq Studios) spielt jetzt wirklich den PULL-TAB-Modus (3× Einsatz). Vorher kannte der Bot den Modus nicht und setzte stattdessen einen normalen Spin mit 5-fachem Einsatz',
    '🐛 Gleicher Fix für die anderen Swaq-Studios-Spiele: Hushbough (THREADCALL, 3×), Arkaforge (Feature Spins, 20×) und Dead After Dark (EXTRA_PLAY, 3×). Modi mit Namen wie EXTRA_PLAY werden auch bei anderen Stake-Engine-Studios erkannt',
    '🛡️ Stake-Engine-Slots ohne Extra-Bet-Modus: „Extra“ spielt dort einen normalen Spin zum eingestellten Einsatz statt eines 5×-Spins, die Statistik zählt den normalen Einsatz',
  ],
  '1.0.346': [
    '🐛 Slot-Statistik: Bei kleinen Einsätzen (z. B. 0,02 bei Pop Up Atlas) wurden viele kleine Gewinne doppelt gezählt. Ein 0,8×- oder 1,2×-Gewinn wird auf 2 Cent gerundet, die Stake-Abrechnung fand dadurch ihren eigenen Spin nicht und schrieb den Gewinn zusätzlich auf einen verlorenen Spin. Net, ROI, Total Won und die Kurve zeigten so Profit, obwohl das Guthaben sank',
    '🐛 Stake-Engine-Slots (Swaq Studios u. a.): Einsatz und Gewinn kommen jetzt immer direkt aus der Spielrunde, die Stake-Abrechnung liefert nur noch die Bet-ID. Ausnahme: gestoppte Boni, deren Gewinn erst nach dem Ausspielen feststeht. Bereits gezählte Spins einer laufenden Session bleiben falsch, bitte Session neu starten',
  ],
  '1.0.345': [
    '🐛 Slots: Pop Up Atlas (Swaq Studios) – Freispiel-Kapitel werden jetzt als Bonus erkannt, auch Retrigger und gekaufte Voyage/Grand/Uncharted-Runden. Die Scatter-Zahl kommt aus den Atlanten (3, 4 oder 5), damit greift auch „Stopp ab X Scattern“. Vorher lief der Bot bei jedem Bonus einfach weiter',
    '🐛 Bonus Hunt: Bei Pop Up Atlas ist das Kapitel schon in derselben Runde komplett ausgespielt – der Gewinn zählt jetzt in der Statistik, statt auf 0 gesetzt zu werden',
  ],
  '1.0.344': [
    '✨ AutoBet: neuer Bereich „Sports promotions“ – zeigt die aktuellen Sport- und Esport-Promos von Stake (direkt aus Stakes Promo-System). „Read with AI“ erklärt die Bedingungen (Einzel/Kombi, Mindesteinsatz, Märkte, Frist, was die Promo ungültig macht), sagt ehrlich, ob AutoBet das kann, und schlägt passende Einstellungen vor. Die Antwort wird gespeichert und kostet beim nächsten Öffnen nichts',
    '✨ Wett-Vorschau: „Check news“ – die KI sucht im Web nach Verletzungen, Aufstellungen und Spielverlegungen für die offenen Legs und markiert jedes Leg mit OK, Caution, Risk oder No info, mit Quellen-Links. Nur ein Hinweis, keine Garantie. Kostet wegen der Websuche mehr als die anderen KI-Helfer (Kosten werden angezeigt)',
  ],
  '1.0.343': [
    '✨ KI-Helfer (optional): In Settings → AI deinen eigenen Anthropic-API-Schlüssel eintragen (wird verschlüsselt gespeichert und bleibt im Hauptprozess). Modell wählbar (Opus 5.5, Sonnet 5.5, Haiku 5.5), Antwortsprache und Monatslimit (Standard 10 $), Kosten jedes Aufrufs werden angezeigt',
    '✨ Activity: „Why does AutoBet find nothing?“ – die KI erklärt anhand der Ablehnungszähler des letzten Scans und des Logs, warum nichts gesetzt wird, und schlägt Änderungen vor',
    '✨ AutoBet: „Describe a profile“ – Profil in einem Satz beschreiben (z. B. „Tennis heute, Quoten 1.3–1.6, 3 Beine, max 2 $“), die KI macht daraus Einstellungen. Optional direkt als Profil speichern',
    '✨ Results: „Analyse with AI“ – Bericht zu deinen Ergebnissen (was läuft, was nicht, Auffälligkeiten mit Stichprobengröße) und Vorschläge',
    '🛡️ Die KI setzt nie selbst Wetten. Vorschläge erscheinen als Vorher/Nachher-Liste und gelten erst nach „Apply“. Gelockerte Limits, höhere Einsätze oder Dry run aus sind rot markiert und nicht vorausgewählt',
  ],
  '1.0.342': [
    '✨ Fairer Cashout-Wert: In der Wett-Vorschau steht jetzt, was der Schein ohne Buchmacher-Marge wert ist und wie viel Prozent davon das Cashout-Angebot zahlt (z. B. „Angebot 87 % vom fairen Wert“), dazu die aktuelle Gewinnchance pro offenem Leg. In der Liste erscheint der zuletzt geprüfte Wert unter dem Cashout',
    '✨ Auto-Cashout: neuer Filter „Angebot ≥ 85/90/95/100 % vom fairen Wert“ – ausgezahlt wird nur noch, wenn das Angebot fair genug ist',
    '✨ Results: neue Tabelle „Calibration“ – gewinnen deine Scheine pro Quotenbereich so oft, wie die Quoten sagen? Mit Hinweis, ob der Unterschied echt oder Zufall ist',
    '✨ AutoBet-Einsatz: neben festem Betrag jetzt „% vom Guthaben“ oder „Kelly aus meinen Ergebnissen“ (1/10, 1/4 oder 1/2 Kelly), immer mit Mindest- und Höchsteinsatz. Kelly nutzt die Kalibrierung deiner AutoBet-Scheine der letzten 90 Tage und fällt bei zu wenig Daten auf den festen Betrag zurück',
  ],
  '1.0.341': [
    '✨ Neuer Tab „Results“ im AutoBet: zeigt Einsatz, Netto, ROI und Trefferquote deiner Wetten, aufgeteilt nach Strategie, Profil, Sport, Anzahl Legs, Quotenbereich, Shield, Live/Pre-Match, Quelle und Wochentag. Filter für AutoBet/Copy/alle und 7/30/90 Tage',
    '✨ Jede Wette von AutoBet und Copy wird jetzt mit Quelle, Profil, Strategie, Sport, Legs und Quote gespeichert, das Ergebnis (gewonnen, verloren, Cashout, void) wird automatisch nachgetragen. Auch andere abgeschlossene Wetten landen mit Ergebnis im Archiv (vorher nur gewonnene)',
    '✨ AutoBet prüft beim Start, ob die Stake-Abfragen noch funktionieren. Hat Stake etwas geändert, stoppt AutoBet sofort mit einer klaren Meldung statt mitten im Lauf abzubrechen',
    '✨ AutoBet „Dry run“: macht alles wie echt (Scan, Strategie, Limits), setzt aber nichts. Im Log steht, welche Scheine gesetzt worden wären',
  ],
  '1.0.340': [
    '🐛 AutoBet: Scan kommender Spiele (z. B. UFC) läuft wieder — Stake hat auch die UFC-„Front Row Seat“-Felder entfernt; alle Sport-Abfragen wurden gegen Stake geprüft, weitere entfernte Felder gibt es aktuell nicht',
  ],
  '1.0.339': [
    '✨ AutoBet-Strategien wirken jetzt wirklich: Favorites/Conservative nehmen die kürzesten Quoten, Underdogs/Aggressive die längsten, Balanced die Mitte deines Quotenbereichs, ValueHunter die Märkte mit der geringsten Buchmacher-Marge (vorher liefen alle außer RandomOdds gleich). Unter der Auswahl steht, was die Strategie macht',
    '✨ AutoBet-Limits: Stop-Loss und Take-Profit (Ergebnis der Session), maximaler Einsatz pro Session und pro Tag, maximale Scheine pro Outcome',
    '✨ AutoBet: dieselbe Kombination wird nie doppelt gesetzt, auch nicht über mehrere Scans oder wenn sie schon offen ist',
    '✨ AutoBet: einstellbar, ob Quotenänderungen akzeptiert oder abgelehnt werden',
    '✨ Auto-Cashout läuft im Hintergrund, auch wenn der Tab „Bet slips“ geschlossen ist, und merkt sich die Einstellungen. Neu: Ziel als Vielfaches vom Einsatz (z. B. 3×) und Filter „höchstens N offene Legs“',
  ],
  '1.0.338': [
    '🐛 AutoBet: Scan kommender Spiele (z. B. UFC) funktioniert wieder — Stake hat das Feld „liveWidgetUrl“ entfernt, deshalb brach jede Fixture-Abfrage mit einem Fehler ab',
  ],
  '1.0.337': [
    '🐛 Wechselkurse laden wieder: Stake hat die Kurs-Abfrage geändert, deshalb kamen gar keine Kurse mehr an — BTC, ETH, LTC, EUR & Co. werden jetzt überall wieder in USD umgerechnet (Slots-Statistik, Netto-Chart, Wallet, Challenges, Logger)',
    '🐛 Slots-Statistik: Balance wird wieder angezeigt — bei „All“ die Balance des zuletzt gespielten Slots',
    '🐛 Wenn die Kurse nicht laden, wird nach 15 Sekunden neu versucht und die letzten guten Kurse bleiben erhalten',
  ],
  '1.0.336': [
    '🐛 Slots-Statistik: Spins in BTC, ETH, LTC & Co. werden wieder in USD umgerechnet — Total wagered/won, Net, ROI, Balance und Netto-Chart zählen sie mit (vorher alles „FX not valued“ mit 0,00 USD)',
  ],
  '1.0.335': [
    '🐛 Forum-Challenge: Scan bricht nach Seite 1 nicht mehr bei Cloudflare ab — das Prüf-Fenster öffnet sich auf jeder Seite und bleibt offen, bis du bestätigt hast',
    '✨ Forum-Challenge: „Fehlende Seiten erneut laden“ in der Fehler-Box, Pause zwischen den Seiten, Fortschritt „Seite x/y“',
  ],
  '1.0.334': [
    '🐛 Forum-Challenge: bei „Request limit reached“ wird gewartet und wiederholt — vorher fehlten diese Wetten in der Auswertung',
    '✨ Forum-Challenge: kleine Fehler-Box unten — zeigt nicht geladene Seiten (z. B. Cloudflare), nicht erkannte Bet-IDs und fehlgeschlagene Wett-Abfragen, mit Kopieren-Button',
  ],
  '1.0.333': [
    '✨ Forum-Challenge: versteckte Wetten sind klar als „Anonym“ markiert; nicht ladbare Wetten stehen mit Grund in einer eigenen Liste',
    '🐛 Forum-Challenge: Bet-IDs mit Kommas, Leerzeichen oder als kodierter Link werden erkannt; Crash, Slide, Softswiss und Evolution werden mit abgefragt',
  ],
  '1.0.332': [
    '✨ Stop on Bonus: Button „Bonus öffnen“ direkt im roten Stopp-Hinweis — öffnet den Slot im Popup zum Ausspielen, unabhängig von der Spin-Liste',
  ],
  '1.0.331': [
    '🐛 Stop on Bonus (Stake Engine, z. B. Hushbough): Bonus-Zeile wird nicht mehr von der verspäteten Bet des vorherigen Spins überschrieben — sie bleibt mit „Open“ stehen, bis der Bonus ausgespielt ist',
  ],
  '1.0.330': [
    '🐛 Stop on Bonus (Stake Engine, z. B. Hushbough): die Bonus-Zeile behält den „Open“-Button, auch wenn Stake die Wette schon vorher meldet — Bonus im Popup öffnen und ausspielen',
  ],
  '1.0.329': [
    '🐛 Stop on Bonus: Stake-Engine-Boni im Format „scatterTrigger“ / „freeSpinsStart“ (z. B. Hushbough) werden erkannt — Autospin stoppt, Scatter-Anzahl für „Min. Scatter“ stimmt',
  ],
  '1.0.328': [
    '🐛 Slots: Stake-Engine-Spiele, die nur in der Kategorie „Engine“ stehen (z. B. Swaq Studios „Hushbough“), fehlen nicht mehr',
    '✨ Slots: Button „Slots aktualisieren“ lädt den kompletten Katalog neu (alle Kategorien + alle Provider, neue Studios automatisch) mit Fortschrittsbalken',
  ],
  '1.0.327': [
    '🐛 Slots: neue Releases werden wieder automatisch geladen (alle 15 Min im Hintergrund + Stake „New Releases“-Gruppe), nicht mehr nur über Challenges',
  ],
  '1.0.320': [
    '🐛 BetList: neueste Spins oben',
  ],
  '1.0.319': [
    '✨ AvatarUX: Spins über den Stake-Launcher (Authenticate, Freispiele, Collect)',
  ],
  '1.0.318': [
    '✨ Dice Runner: Vault-Anteil per Regler — z. B. ab $100 Gewinn 80% in den Tresor',
  ],
  '1.0.317': [
    '✨ Dice Runner: Gewinne vaulten (Nettogewinn oder ganze Auszahlung, optional ab einem Gewinn in $)',
    '✨ Conquer the Casino: höchstes Multi live vom Slot-Leaderboard; Hunt stoppt erst darüber',
  ],
  '1.0.316': [
    '✨ Sports Active Bets: Mehrfachauswahl (Checkbox) + Copy IDs für markierte Wetten (`sport:…`)',
  ],
  '1.0.315': [
    '🐛 Sportwetten Copy: immer `sport:…` (nie Link, nie `sports:sport:…`)',
  ],
  '1.0.314': [
    '✨ Finished Bets: gewonnene Wetten lokal cachen (über ~300 API-Fenster hinaus) — Won-Zähler + Liste bleiben dauerhaft',
  ],
  '1.0.313': [
    '✨ Autobet: Kickoff-Fenster — Only today oder Until date (lokal), filtert Fixtures ohne passende Anstoßzeit',
  ],
  '1.0.312': [
    '🐛 Finished Bets: Vollgewinne mit Status settled landen unter Won (nicht Lost) — Sektion nutzt payout/Cashout-Status wie die Anzeige',
  ],
  '1.0.311': [
    '🐛 Pragmatic: Cursor nach doInit counter+1 (nicht +2) — behebt SystemError/frozen (z. B. vsrar15thunwl); vsrar* sendet ind=0',
  ],
  '1.0.310': [
    '🐛 Keno: UI 1–40 → API 0–39 (fix NUMBERS can’t be above 39; Pick „1“ wird wieder mitgesendet)',
  ],
  '1.0.309': [
    '🐛 Release-Hotfix: Baccarat TS-Typ (state.result) — 1.0.308 Build wieder grün',
  ],
  '1.0.308': [
    '🐛 Keno: Board korrekt 1–40 (statt 39) — Patterns mit 10 Zahlen bleiben 10; Antebot 0-basiert + manuelle Picks vor randomNumbers',
  ],
  '1.0.307': [
    '✨ Luxury Chad (Axis Frame): Super Ante Extra Bet (mode ante2, 15×)',
  ],
  '1.0.306': [
    '🐛 HOTFIX: Sports/Casino infinite update loop crash (React error #185) — memoized displayedCurrencies, guarded currency setters',
  ],
  '1.0.305': [
    '✨ AutoBet: Wake/Resume (Visibility API) + Heartbeat-Anzeige (Last Scan) + Soft-Retry FX-Kurse (3x Backoff)',
    '✨ Config Profiles: Save/Load/Export/Import für AutoBet-, CopyBet- und Casino-Einstellungen',
    '⚡ Casino Store: Zustand-Store reduziert Prop-Drilling (CasinoView → 46% weniger Props)',
  ],
  '1.0.304': [
    '✨ Slots: rechte Statistik zeigt Bonus-Hits in der Session',
  ],
  '1.0.303': [
    '🐛 Originals: Bet-ID-Stops akzeptieren Komma-Listen (z. B. 3,6,9) wie im Original',
  ],
  '1.0.302': [
    '✨ Desk-UI: flaches Chrome, 12/13/15 Type-Scale, dichteres Layout',
    '✨ Eine Toast-Rail unten rechts (Casino, Session, Inbox); Login-Empty States vereinheitlicht',
    '✨ Casino: Hunter-Runbar, Hub ein Pane, Challenge→Slots Handoff, Start-all Session+Autospin',
    '✨ Sports: AutoBet wie Copy-Feed, gemeinsamer Sport-Slug; tote Fixture/Sidebar-UI entfernt',
  ],
  '1.0.301': [
    '🐛 Stake Engine: neue RGS-Host `rgs2.engine.io` im Proxy erlaubt — Challenge-Mode (Waylanders, Gas Money, …)',
    '🐛 Stake Engine: Launch-URL/Session ohne stake-engine.com-Host trotzdem parsen',
  ],
  '1.0.300': [
    '✨ Sports Copy: Max invest (USD) als Stop; Copies/min und Delay-Feld raus — Pace fest 125ms',
  ],
  '1.0.299': [
    '✨ Sports Copy: flaches Modul-Layout statt gestapelter Glaskarten (Filter + Live-Board)',
  ],
  '1.0.298': [
    '✨ Sports Copy: Alle Wetten / Highroller scannen und nach Filtern (Quote, Einsatz USD, Event, Sport, Legs) automatisch nachtippen',
    '✨ Copy-Feed: Scan-only, nur neue Wetten nach Start, User include/exclude, Hidden/SGM skip, Rate-Limit',
  ],
  '1.0.297': [
    '⚡ Code Mode: Standard-Intervall 90ms → 110ms (~9/s)',
  ],
  '1.0.296': [
    '⚡ Code Mode: Standard-Intervall 90ms (UI-Feld, unabhängig von Automatic 0ms)',
  ],
  '1.0.295': [
    '🐛 Sports: GraphQL-Feld `tvChannels` entfernt — Stake hat es von SportFixtureDataMatch genommen (HTTP 400 Starting Soon)',
  ],
  '1.0.294': [
    '🐛 Code Mode: 429-Pause stockt +15s pro Treffer (15/30/45…, max 120s) statt fest 15s',
  ],
  '1.0.293': [
    '⚡ Code Mode: 90ms Start-zu-Start (~11/s, Originals-Turbo) statt 160ms Extra-Pause — 429-Backoff bleibt',
  ],
  '1.0.292': [
    '🐛 Code Mode: Mindestabstand 160ms + stärkeres 429-Backoff — lange Sessions nicht mehr sofort rate-limited',
  ],
  '1.0.290': [
    '✨ Promotions als eigener Casino-Tab (Casino / Forum / Telegram); Challenges nur Hunter / Balance / Archive',
    '✨ Casino-Promos aus CMS + Forum, Hunt-all, kompakte Poster, manuell abhaken',
    '🐛 MintyFresh (Brew & Broom): play `mode:normal` + payload.requestType — kein ERR_VAL mehr',
    '🐛 Forum-Refresh: Scrape-Window serialisiert (kein MaxListeners-Leak)',
    '✨ Telegram-Hunter: Fallback-Einsatz USD wenn Min-Bet im Text fehlt',
  ],
  '1.0.289': [
    '✨ Slots: Seed-Reset immer in den Settings (auch Meta Gaming / unbekannte RGS-Studios); (?) erklärt: nur bei Stake RGS aktiv',
  ],
  '1.0.288': [
    '🐛 Login: disable-http2 entfernt — Cloudflare/Stake Login-Fenster hing durch erzwungenes HTTP/1.1',
  ],
  '1.0.287': [
    '🐛 Auto-Update HTTP 429: Feed über latest.yml (kein GitHub-API), 15-Min-Backoff, kein Error-Toast bei Rate-Limit',
  ],
  '1.0.286': [
    '🐛 Auto-Update: GitHub HTML/CSP-Fehlerseite nicht mehr als Toast dumpen; kurze Meldung + Retry; Feed-Header vereinfacht',
  ],
  '1.0.285': [
    '⚡ Header VIP + Weekly Wager: Poll-Intervall 60s → 30s (schnellere Aktualisierung oben)',
  ],
  '1.0.284': [
    '🐛 Auto-Update: HTTP/2 CDN-Fehler (ERR_HTTP2_SERVER_REFUSED_STREAM) — Force HTTP/1.1, Retry/Backoff, klarere Fehler-UI + Retry-Button',
    '🔧 Publish: sportslots-releases als primärer Feed (app-update.yml); dual-publish zu sportslots bleibt',
  ],
  '1.0.283': [
    '✨ BGaming Softswiss Extra Bet: Extra-Checkbox → play `purchased_feature:"buy_chance"` (Encore +50%); Normal-Spins ohne Feature-Feld',
    '✨ BGaming init: purchased_features / supportsExtraBet / extraBetMultiplier aus Softswiss-Config für Extra-UI',
  ],
  '1.0.282': [
    '✨ BGaming: Softswiss/JSON-RPC Provider (init/play + state_lock) statt Generic — Session aus ignition/interlayer (_subdomain + token)',
    '✨ BGaming (Stake.eu): SC/sweeps (+ GC) — Softswiss RGS `STKC` / attributes `SC|GC` → wallet sweeps/gold, subunits=100',
    '🐛 BGaming Softswiss: proxy Allowlist `*.bgaming-network.com` + Chrome-UA Fallback im Electron proxy-request',
    '🐛 BGaming: nur `{slot}.bgaming-network.com` / EU `gamma` — kein publishing.bgaming-system.com (DNS ENOTFOUND)',
    '🐛 BGaming Softswiss 403: HAR-Header (Accept + Referer `/?token=…` + Chrome-UA), Game-Page Warm-up, gamma-Fallback',
    '🐛 Slots BET ID: Softswiss/BGaming `house:…` Share-IDs in der Spins-Tabelle (Strict-Mode seen-key Fallthrough + kein house-iid als roundId)',
  ],
  '1.0.277': [],
  '1.0.276': [
    '✨ Weekly Wrapped: Große Gewinne (Big Wins / profitLeaderboard) Top-3 zusätzlich zu Beste Gewinne (Lucky Wins) pro Promo-Slot',
  ],
  '1.0.275': [
    '✨ Promos: Weekly Wrapped / Weekly RNG — Lucky Wins (Beste Gewinne) Top-3 per Slot via SlugKuratorGroup + SlugKuratorGameIndex (EU Session)',
    '🐛 Challenge Hub: Promotions-Tab wieder sichtbar als Primär-Tab (war unter „More“ versteckt) — Weekly Wrapped + Stake vs Eddie',
    '🐛 Weekly Wrapped: fehlende/leere Leaderboard-Usernames als „hidden“ anzeigen (statt leer)',
  ],
  '1.0.272': [
    '🐛 Auto Wager GC: nach Claim-Cooldown/Error hart bis VipMeta-ETA warten (lastClaim+Interval/5m bzw. nextClaimAt) — 45s-Poll nur noch ohne Meta-ETA und ohne retry-after',
  ],
  '1.0.271': [
    '✨ Stake.eu Auto Wager GC (Originals Dice): Top-Up Claim (1000 GC via Turnstile) → Dice Gold-Loop → Repeat',
    '🐛 Auto Wager GC: VipMeta HTTP 400 behoben (kein currency auf UserBalance; ungenutztes $dailyBonusEnabled entfernt)',
    '🐛 Auto Wager GC: Claim bei gold < 10; dynamischer Einsatz nahe Schwelle (Loss landet unter 10 GC)',
    '🐛 Auto Wager GC: Claim-Wartezeit aus VipMeta/lastClaim, GraphQL-Errors oder Poll (~45s) — kein festes Cooldown-Feld; nach Claim sofort weiter wetten',
    '✨ Auto Wager GC: Session-Stat „Wagered“ zeigt kumulierten GC-Einsatz',
  ],
  '1.0.263': [
    '⚡ Originals turbo: default/floor gelockert auf 90ms (~11/s) / min 70ms — aggressiver als Hunter; Hunter/Slots bleiben bei ~125ms Pace + Stake Engine Serialize',
  ],
  '1.0.262': [
    '⚡ Casino rate defaults from Dev probe: Originals turbo floor/default ~125ms (~8/s); Stake Engine play serialized per session; Challenge Hunter shared account pace ~125ms between placeBets',
    '🧹 Casino Dev tab / bet-speed probe entfernt (Ergebnisse als Produktions-Caps übernommen)',
  ],
  '1.0.261': [
    '✨ Casino Dev tab: bet-speed staircase probe (Originals dice/limbo + Stake Engine) at ~$0.01 — measures bets/s, 429/5xx, latency; recommend interval_ms only (not auto-applied)',
  ],
  '1.0.260': [
    '🔧 Auto-Update: Feed auf öffentliches Releases-Repo sportslots-releases (Source kann später privat werden) — Migration siehe docs/auto-update-feed.md',
  ],
  '1.0.259': [
    '🐛 Challenge Hunter: Session-Profit nicht mehr aufgeblasen — kein Win-Doppelbooking (houseBets≠Loss-Pending), placeBet-Win nie per Display-Multi überschreiben',
  ],
  '1.0.258': [
    '🐛 Challenge Hunter: große Wins wieder in Net/Session-P/L — Multi×Einsatz wenn placeBet win=0, houseBets top-up',
    '✨ Challenge Hub Resource mode: P/L, Bets/s, Session-Highest-Multis, Start/Stop All (weniger UI-Last, kein Bet-Feed)',
    '⚡ Session-Highest-Multis: sofort nach Spin (nicht erst nach houseBets-Defer)',
    '⚡ Hunter: Max-Speed Fast-Path — kein client-side Spin-Throttle / adaptive Pace / 429-Connection-Reset',
    '🐛 Challenges/Hunter: Claimed/Completed-Liste nutzt ChallengeFilterType finished (nicht completed/claimed → kein GraphQL 400)',
  ],
  '1.0.257': [
    '✨ LK7 Flower Poker (Stake Engine): Provider + Play mode "base" (HAR), ohne currency im play-Body',
  ],
  '1.0.256': [
    '🐛 Challenge Hub: Übersicht bleibt beim Wechsel zu Slots (Hub bleibt gemountet)',
    '🐛 Challenge Hub: neue Runs nicht mehr von Ref-Flush aus der Übersicht geworfen (spinnt ohne Karte)',
  ],
  '1.0.255': [
    '🐛 Stake.eu Stake Engine (Reel Racing): RGS-Currency XEC nur auf .eu als SC (1e6) — nicht mehr als Crypto → immer 10c; .com XEC bleibt eCash',
  ],
  '1.0.254': [
    '🐛 Stake.eu GC/SC: Reconcile-Guard gegen 100×-zu-kleine houseBets-Stakes (placeBet bleibt Quelle wenn House vergiftet)',
  ],
  '1.0.253': [
    '🐛 Stake.eu GC/SC: houseBets-Einsätze nicht mehr 100× zu klein (1 SC ≠ $0.01) — Bet-Liste/Hunter Feed + GC-Rundung wie Fiat',
  ],
  '1.0.252': [
    '✨ Originals EU (Gold/Sweeps): Stake-Slider 0–100000 GC + höhere Tip-Limits für große Einsätze',
  ],
  '1.0.251': [
    '🐛 Slots Stats/Chart: Wins nicht mehr kurz doppelt — House-Reconcile matcht per Multi (nicht blind FIFO) + net/gross-Schutz',
  ],
  '1.0.250': [
    '🐛 Slots Bet-Liste/Stats: 0×-Losses nicht mehr per Signatur wegdedupt — jeder Spin bleibt (kein Hoch/Runter-Springen mehr)',
  ],
  '1.0.249': [
    '🐛 Slots Bet-Liste/Stats: kein Springen mehr — Share-IDs nur per FIFO/Orphan, stabile Reihenfolge (kein addedAt-Resort), Scroll nur bei neuem Spin',
  ],
  '1.0.248': [
    '🐛 Slots Bet-Liste/Stats: gleiche Losses nicht mehr 60s wegdedupt; Share-IDs nur per Multi+Stake+FIFO — Liste springt nicht mehr / alle Spins zählen',
  ],
  '1.0.247': [
    '🐛 Slots Bet-IDs: Share-IDs per Multi+Zeit matchen (nicht Stake-FIFO) — korrekte Zuordnung zur X-Spalte; Stake Engine houseBets + kein myBetUpdated',
  ],
  '1.0.246': [
    '🐛 Slots Bet-IDs: houseBets.iid wieder durchreichen (Persistable-Gate entfernt) + Share-Patch wenn iid nach dem Settlement kommt',
  ],
  '1.0.245': [
    '🐛 Slots Bet-IDs: houseBets Source-Case-Fix (houseBets≠housebets) — Share-IDs werden wieder auf placeBet-Zeilen gepatcht',
  ],
  '1.0.244': [
    '🐛 Slots Bet-IDs: nur echte houseBets Share-IDs (house:/casino:) — keine RGS-roundId mehr; House-vor-placeBet Share-IDs werden gepuffert',
  ],
  '1.0.243': [
    '✨ Slots: Bet-ID-Spalte in der Spin-Liste + Top 10 Multis mit Bet-IDs im Stats-Panel',
    '✨ Packs/Originals Session-Log: neue Einträge oben (nicht unten)',
  ],
  '1.0.242': [
    '✨ Slots Autospin: Delay ms/spin einstellbar (wie Originals/Ante Request-Interval) — 0 = max. Tempo',
  ],
  '1.0.241': [
    '🐛 Stake.com Slots: USD wieder als Game-Währung wählbar (auch bei $0 USD-Wallet) — Account bleibt owned-only',
  ],
  '1.0.240': [
    '🐛 Pragmatic/Hacksaw: keine Doppelspins mehr — orphan houseBets vor placeBet werden übersprungen (eine Spin-Zeile)',
  ],
  '1.0.239': [
    '🐛 Stake.eu Pragmatic: playGame Cookie-Jar + mgckey aus Shell/SingleSessionAPI (kein html5Game.do) — Session startet wieder',
    '🐛 Hacksaw Spins: Leerspin+Ergebnis (houseBets vor placeBet) — reverse reconcile zu einer Zeile',
  ],
  '1.0.238': [
    '🐛 Release-Build: unused lastPacksCollected (TS6133) — latest.yml wieder verfügbar',
  ],
  '1.0.237': [
    '🐛 Stake.eu Hacksaw: partner=stake_eu, currency=XSWP, rgs-social + version.json (HAR) — Sessions starten wieder',
    '🐛 Stake.eu Pragmatic: doInit cver 398682 (Fat Panda HAR) zusätzlich zu 421122/406989',
  ],
  '1.0.236': [
    '🔧 Packs Hunt: Progress-Log/UI nur alle 8s (nicht nach jedem Bet) — Stop bei Collection weiterhin sofort',
  ],
  '1.0.235': [
    '🐛 Packs Hunt: Progress-Log bei jeder neuen Karte (nicht nur alle 5) — inkl. Card-IDs',
  ],
  '1.0.234': [
    '🐛 Fat Panda ≠ 777 Rush: keine Prefix-Hacks mehr (pragmatic-play-fat-panda ist ein Spiel), Session nur Stake-Slug + Name-Cache',
  ],
  '1.0.233': [
    '🐛 Pragmatic/Fat Panda: Session-Slug-Aliases (fatpanda-→fat-panda-/pragmatic-play-) + Provider-Map pragmatic-play-fat-panda — kein type.game cannot be found',
  ],
  '1.0.232': [
    '🐛 Stake.eu Packs/Originals: GC/SC-Einsatz 1:1 (kein FX) — 1000 GC bleibt 1000 (HAR), nicht ~8M durch gold.baseRate',
  ],
  '1.0.231': [
    '🐛 Packs Release-Build: placePacksRestBet Typen (cardsCollected) — TS2345 / CI grün',
  ],
  '1.0.230': [
    '✨ Packs: Collection-Progress (X/240, remaining) + Hunt packs cards (GC 1000 / SC 0.10 bis alle Karten oder Stop)',
  ],
  '1.0.229': [
    '🐛 Stake.eu SC BetList leer trotz Spins — RGS-Code XSWP (Hacksaw/Pragmatic) als SC, kein Number(null)→$0 Snapshot mehr',
  ],
  '1.0.228': [
    '🐛 CI/Lint: Autorun Site-Währung ohne setState-in-effect (effectiveConfig) — Build grün',
  ],
  '1.0.227': [
    '🐛 Stake.com Challenge Hunter: kein sweeps/gold mehr nach .eu→.com — Session nur EU bei preferredSite=eu, stale Filter/Queue bereinigt',
  ],
  '1.0.226': [
    '🐛 Stake.com: Challenge-Preise (USDC/USDT) nicht mehr ~$0 — Stablecoin-Rate 1:1 + Prize-USD-Berechnung',
  ],
  '1.0.225': [
    '🐛 Stake.eu: Spin-Liste leer trotz Stats — GC/SC als 1:1 USD für BetList/Stats (nicht mehr auf 0 gefiltert)',
  ],
  '1.0.224': [
    '🐛 Stake.eu: Bet-IDs — round.betID priorisieren, gold↔XGC houseBets-Match (Copy-ID / Reconcile)',
  ],
  '1.0.223': [
    '🐛 Stake.eu / Stake Engine: XGC/XSC = GC/SC — Einsätze korrekt (nicht mehr immer 1 GC)',
  ],
  '1.0.222': [
    '🐛 CI/Lint: Autorun EU-Currency + Originals Settings (kein setState-in-effect)',
  ],
  '1.0.221': [
    '🐛 Stake.eu / Stake Engine: GC/SC-Einsätze korrekt (1 GC ≠ 1.000.000) — Bet-Levels & Stats',
    '✨ Delete Cache: Cookies/Login/Session/Cache löschen und App neu starten (Header)',
  ],
  '1.0.220': [
    '🐛 Stake.eu: Slot / Bonus Hunt / Challenge Hunter / Telegram / Autorun — eine Währung (GC oder SC), kein Source→Target-Paar',
    '🐛 Stake.eu: startThirdPartySession setzt gold/sweeps mit source === target',
  ],
  '1.0.219': [
    '✨ Site-Switch Stake.com ↔ Stake.eu (parallele Cookies, aktive Origin für Login/API/WS)',
    '✨ Stake.eu: nur GC/SC (gold/sweeps), Sports-Tab ausgeblendet, Wallet nur vorhandene Währungen',
    '🐛 Stats/Code Mode: große Zahlen (10k+) nicht mehr abgeschnitten (rechts/Stats-Panel)',
  ],
  '1.0.218': [
    '✨ Slots: Stake-RGS Seed-Optionen (After spins / Multi / Wins / Losses / Streaks / Reset on loss) im Autospin',
    '🐛 Forum-Scraper: Cloudflare/403 Fix via BrowserWindow + Challenge-Fenster (Appeals-Monitor-Pattern)',
  ],
  '1.0.217': [
    '✨ Slots Workbench: gemeinsames Stats-Panel mit Filter All | Slot (unabhängig vom aktiven Tab)',
    '✨ Slots Workbench: Running-Dots in Tabs + Hinweis „Start all runs in parallel“',
    '🐛 Slots Workbench: All-Aggregate ohne Cross-Slot-Dedup (gleiche Einsätze bleiben getrennt)',
  ],
  '1.0.216': [
    '✨ Slots: Discovery-Landing (Last played / Favorites) + Workbench L/C/R nach Auswahl',
    '🐛 Slots: Bet-Liste, Stats und Chart nur noch in USD (kein SOL/ARS-Flicker)',
    '🐛 Slots: Chart stabiler (House-Settlement/Payout-Normierung, keine doppelten Events, ruhigere Labels)',
    '🐛 Keno: randomNumbers From/To werden für die Pick-Anzahl genutzt (nicht mehr fest auf 8)',
  ],
  '1.0.215': [
    '✨ Originals Workbench: schlankeres UX (Automatic + More, Advanced strategy, kein Manual)',
    '🐛 Originals Packs: kein Difficulty-Feld (nur Cases hat Difficulty)',
    '✨ Originals: Base-Bet 0 erlaubt (ohne Einsatz)',
  ],
  '1.0.214': [
    '✨ Originals Limbo: max Target-Multi 1.000.000× (nicht mehr 9900× wie Dice)',
  ],
  '1.0.213': [
    '🐛 Originals Settings: Fokus/Klicks wieder nutzbar (casino-root::before Hit-Test Fix)',
  ],
  '1.0.212': [
    '🐛 Originals Settings: Zahlenfelder tippbar (kein Snap/Fokusverlust)',
    '🐛 Originals Code Mode: Layout volle Breite (nicht mehr links in Sidebar-Spalte)',
  ],
  '1.0.211': [
    '✨ Originals Code Mode: bei API 429 automatisch langsameres Bet-Pacing (+10ms, max +500ms)',
  ],
  '1.0.210': [
    '✨ Originals Code Mode: bei API 429 automatisch langsameres Bet-Pacing (+50ms, max +500ms)',
  ],
  '1.0.209': [
    '✨ Sport Active Bets: Top-15-Tab + Copy Top 15 (Share-IDs)',
  ],
  '1.0.208': [
    '✨ Sport: Bets-Tab (kein Modal), kompakte Active-Bets-Liste + Preview',
    '✨ AutoBet: Market-Keyword-Filter (MMA Props), wide Settings/Logs/Bets UI',
    '✨ Originals: Dice Wager/Recovery-Presets für Script Mode',
    '🐛 Hacksaw: Stop-on-Bonus Win nicht mehr doppelt (Trigger + Settlement)',
    '✨ Nolimit: Session/Spin-Flow näher an SSP',
  ],
  '1.0.207': [
    '🐛 Sport: aktives Wetten-Limit auf 300 korrigiert (Stake-API)',
  ],
  '1.0.206': [
    '✨ Sport: aktives Wetten-Limit 150 → 500 (AutoBet Fill-Up, Sidebar, Bet-History)',
    '✨ Sport: zentrale Konstante sportsBetLimits.ts — API-Fehler-Erkennung flexibler',
  ],
  '1.0.205': [
    '🐛 Bet-IDs Stake-RGS: keine Registry mit round.betID (≠ houseBets bet.id/UUID)',
    '🐛 Bet-IDs Hunter: houseBets immer enqueuen + Single-Run Hub-Patch bei shareIid',
    '🐛 Bet-IDs Hunter: Amount-Toleranz bei eindeutigem Pending (Stake-RGS)',
  ],
  '1.0.204': [
    '🐛 Bet-IDs Hunter: WS-vor-HTTP Retry-Buffer wieder aktiv (2 parallele Slots)',
    '🐛 Bet-IDs Hunter: nur numerische CasinoBet.id für Registry — kein roundId-Mismatch',
    '🐛 Bet-IDs Hunter: parallele Pending-Matches bei gleichem Stake robuster',
  ],
  '1.0.203': [
    '🐛 CI: OriginalsScriptView UI-Flush-Lint (executeScriptUiFlush vor Deklaration)',
  ],
  '1.0.202': [
    '🧹 Bet-IDs: totes hunterHouseBetShareIdMap entfernt (ersetzt durch betShareIdRegistry)',
  ],
  '1.0.201': [
    '✨ Bet-IDs: einheitliches betShareIdRegistry (providerBetId ↔ house share-iid) für Hunter, Hub und Originals',
    '🐛 Bet-IDs: FIFO/Logger-Fallback entfernt — nur noch O(1)-Lookup via houseBets WebSocket',
    '🐛 Originals: Share-ID sofort nach linkApiId (kein 300ms-Poll mehr)',
  ],
  '1.0.200': [
    '🐛 Bet-IDs: Hub-Feed auch ohne Pending-Match (Hunter houseBets FIFO + Logger-Backfill)',
    '🐛 Originals: kurze WS-Warte vor onBetPlaced — Share-ID öfter direkt in der Bet-Liste',
    '🐛 Originals/Hunter: Profit-Chart Domain + Script-UI-Flush (visibility) aus lokaler Arbeit',
  ],
  '1.0.199': [
    '🐛 CI/Release: WindowTitleBar-Lint (setState in effect) behoben',
    '🐛 Originals: Settings-Modal wieder viewport-zentriert (casino-root nicht mehr auf Fixed-Overlay)',
  ],
  '1.0.198': [
    '🐛 Branding: Logo/Favicon im Installer wieder sichtbar (relative Pfade für file:// / Electron)',
  ],
  '1.0.197': [
    '🐛 Slots: Vollscan wieder 3000+ Spiele — Provider-Kuratoren einzeln wie SSP (kein globales Offset-Limit)',
    '🐛 Slots: number_less_equal abgefangen — Scan bricht sauber ab statt Fehler in der UI',
  ],
  '1.0.196': [
    '✨ UI: integrierte dunkle Titelleiste (Logo + swqbot + Fenster-Buttons) statt weißer File/Edit-Leiste',
    '🐛 Login: Cloudflare-Prüfung wieder möglich — Chrome User-Agent wie Antebot/SSP, Session-Capture nach CF-Cookie',
  ],
  '1.0.194': [
    '✨ Casino: Tab „Play“ heißt jetzt „Slots“ (Navigation + zugehörige UI-Texte)',
  ],
  '1.0.193': [
    '✨ Originals: Session-Log als einklappbares Panel rechts (Header-Toggle + Rand-Tab)',
    '✨ Originals: mehr Platz im Start-Bereich — Log nicht mehr unter Start/Chart',
  ],
  '1.0.192': [
    '✨ Originals: Profile pro Spiel getrennt (Strategy Manager, Load-on-Start, Last-Used je Game)',
    '✨ Originals: Challenge-Hub-Layout — Canvas, Pill-Tabs, keine Sidebar-interne Scrollbox',
    '✨ Originals: einklappbare Strategie-Sidebar, Stats standardmäßig schwebend, weniger Horizontal-Scroll',
  ],
  '1.0.191': [
    '✨ Originals: Antebot-Parität — Dice/Limbo Target+Result, Mines-Grid, Hilo-Kartenkette, Keno-Multi in Bet-List',
    '✨ Originals: Live-Wallet-Balance im Header (WS + shared Hook), draggable Stats-Fenster',
    '✨ Originals: Settings oben zentriert, Nonce-Spalte entfernt (# zeigt Bet-Index)',
    '✨ Wallet: einheitlicher Balance-Sync (userStore + walletBalanceSync) für Header, Slots, Workbench',
  ],
  '1.0.190': [
    '🐛 Originals Keno B2B: Combo-Engine überschrieb Einsatz nach Gewinn — plain B2B-Reinvest funktioniert wieder',
    '🐛 Originals: Bet-IDs nach Stop→Start — eindeutiger Bet-Index-Offset, kein Überschreiben mit null',
    '✨ Originals Keno: Picks/Drawn/Hits in Bet-List & Last-Result (Treffer zuerst, grün markiert)',
    '✨ Originals: B2B-Reset/Take-Profit-Panel, Sidebar-Layout, Settings-Modal zentriert',
  ],
  '1.0.189': [
    '🐛 Originals Keno: B2B-Reinvest greift — Win über payoutMultiplier > 1, onWin aus Workbench-Options',
    '✨ Originals Keno: Bet-List mit Picks, Drawn, Hits (Antebot-Parität)',
    '✨ Casino: gemeinsame OriginalsProfitChart in Slots, Hunter, Script, Archive & Workbench',
    '🐛 Workbench: Settings-Modal zentriert (Portal + Overlay, casino-card-Fix)',
  ],
  '1.0.188': [
    '✨ Originals: neues Workbench-UI (Dashboard, Automatic, Manual, Conditions, Turbo, flexible Layout/Stats)',
    '✨ Originals: B2B-Reinvest + Take-Profit, Combo, Pause/Resume, Vault-Deposit, erweiterte Stops & IF/THEN-Conditions',
    '✨ Originals: Plinko Expert 10.000×, Profit-Chart mit Fläche, Session-Stats (RTP, B2B-Streak)',
    '⚡ Originals Turbo: parallele Bets mit Rate-Limit-Backoff (B2B/Combo automatisch Normal-Modus)',
    '🐛 Originals: Bet-IDs via betApiId↔houseBets + myBetUpdated-WS-Fallback',
    '🐛 Originals: B2B-Streak/Win-Erkennung und Stop-Engine korrigiert',
    '🐛 Slots: KPI-Drift behoben — deduplizierte Bet-History, kein Autospin-Doppelzählen, WS Multi-Key-Dedup',
    '✨ Header: VIP/Wagered/Weekly-Wager Meta (Account-Query)',
  ],
  '1.0.187': [
    '✨ Challenge Hunter: StakeCruncher-Schwierigkeit (Lookup-Table, Badge, Sortierung, Analyze)',
    '✨ Challenge Hunter: Found-Liste — Sortierung nach Target-Multi, RGS-Slug ohne Publisher-Präfix',
    '✨ Telegram Hunter: Multi-Slot-Posts per StakeCruncher ranken (beste Trefferchance zuerst in Queue)',
    '🐛 StakeCruncher: Referer + Rate-Limit-Queue, Katalog-Match (Twist z. B. 25_97), Pocket/Donut-Prefix',
    '🐛 Script/Originals: houseBets Bet-ID-Matching vereinfacht (FIFO, nur eigene Wetten)',
  ],
  '1.0.186': [
    '🐛 Script/Originals: Bet-IDs wieder zuverlässig — frühes houseBets-Pending, Retry-Puffer, lockeres Match (Betrag Spiel/Währung)',
    '🐛 Script/Originals: casino:uuid Share-IDs in der Bet-Liste anzeigen (nicht nur house:…)',
  ],
  '1.0.185': [
    '🐛 Script/Originals: Bet-Liste — korrekte Multi (Stake payoutMultiplier), Bet-IDs auch bei Wins (houseBets-Match)',
    '🐛 Script/Originals: Session-Statistik (Wagered, Profit, Max×) auf tatsächlichem API-Einsatz statt internem USD-Ziel',
  ],
  '1.0.184': [
    '🐛 Challenge Hunter: Stake ChallengeList an Web-API angeglichen (Sort startAt/prize/wager/multiplier, direction, groupIds) — kein HTTP 400 mehr durch ungültige Sorts',
    '✨ Challenge Hunter: immer Vollscan (alle Seiten, Multi-Sort-Merge) — Slider „Pages to Load“ entfernt, ~1460+ Challenges sichtbar',
  ],
  '1.0.183': [
    '✨ Challenge Hunter: alle 15s Claimed-Check (Stake all-claimed, Seite 1) — stoppt laufende Runs automatisch wenn jemand anderes gewonnen hat, auch ohne Scan/Autorun',
  ],
  '1.0.182': [
    '✨ Dice Runner: Hunt → Moonshot — kleine Hunt-Spins bis Ziel-Multi, dann 1× Wette mit vollem Gewinn auf End-Multi (z. B. 9900×)',
    '🐛 Dice Runner: Moonshot-Verlust beendet Session nicht mehr fälschlich — Hunt läuft weiter; Jackpot nur bei echtem End-Multi-Treffer',
  ],
  '1.0.181': [
    '⚡ Playnetic: sb (set-bet) nur bei Einsatzwechsel — Autospin ~1 HTTP-Roundtrip schneller pro Spin',
    '⚡ Autospin: weniger UI-Re-Renders und Logging-Overhead während schneller Serien',
  ],
  '1.0.180': [
    '🐛 Slot-Statistik: placeBet-Dedup blockierte Spins (Playnetic `n` nicht eindeutig) — alle Spins sofort sichtbar',
    '🐛 houseBets-Reconcile: FIFO ohne strikten Betrag (PowerBet 15c vs Stake 10c), Einsatz aus placeBet behalten',
  ],
  '1.0.179': [
    '✨ Playnetic (Farmageddon): Hub88 gs/g API, gsplauncher-Auflösung, PowerBet 1.5× (10c→15c)',
    '🐛 Playnetic: Spin-Header (Referer+ss-wid) – leere states-Response behoben',
    '🐛 Playnetic: ss-sid nach jedem Spin hochzählen (2. Spin „Illegal SID“)',
    '🐛 SlotControl: houseBets-Match für Playnetic/Hub88 (Slug-Tail + Spielname)',
    '✨ Drittanbieter-Slots: Sofort-Statistik aus placeBet, houseBets reconciled per FIFO (kein 1.4s-Delay)',
  ],
  '1.0.178': [
    '🐛 Script-Chart: Endlosschleife (Too many re-renders) behoben',
    '🐛 CI: ESLint Chart-Domain + ungenutzte Logger-Helfer',
  ],
  '1.0.177': [
    '🐛 Pragmatic Sexy Rabbit (Big Duck Bonanza): vsrar-Linien, cver 421122, v3 gameService',
    '✨ Casino: Bet-Listen nur Session (Start/Schließen leeren IndexedDB + UI)',
    '✨ Script: Limbo B2B-Preset, Session-Stats, house:-Bet-IDs, Chart/Stats-Layout',
    '🐛 Script: B2B-Multi = Produkt der Win-Multis, Round-Profit in Bet-Liste',
  ],
  '1.0.176': [
    '🐛 Challenge Hunter: houseBets-iid direkt auf Run/Lifetime (ohne Pending-Match-Zwang)',
    '🐛 Bet-ID-Match: USD/USDC/USDT gleichwertig, High-Multi bei vielen Spins',
    '🐛 ThirdPartyBet: payoutMultiplier in houseBets-Subscription',
    '🐛 Run-Card: Bet ID record zeigt auch Run-bestBetId',
  ],
  '1.0.175': [
    '🐛 Hacksaw Challenge Hunter: Bonus wird durchgespielt (Continue/Drain statt Timeout-Abbruch)',
    '🐛 Hacksaw: Gewinn/Multi nach feature_exit und Balance-Delta (wie Bonus Hunt)',
    '🐛 Hacksaw: Continue-Retry bei Timeout, Keep-Alive vor Spins',
  ],
  '1.0.172': [
    '🐛 Dice Runner: Auto rerun stops on target hit (no restart after win)',
    '🎨 Dice Runner: removed helper/description text from UI',
  ],
  '1.0.171': [
    '🐛 Dice Runner: Win chance stays the same for Roll Over / Roll Under (display fix)',
  ],
  '1.0.170': [
    '✨ Originals: Dice Runner — flat USD bets, target multiplier, roll over/under',
    '✨ Dice Runner: optional seed rotation (every N spins / on target hit)',
    '✨ Dice Runner: Auto rerun — polls wallet and restarts when balance is back',
    '✨ Dice Runner: all currencies, spins/sec throttle, profit chart & bet log',
  ],
  '1.0.152': [
    '🐛 Stats: Wagered/Payout/Profit stabilisiert (HouseBets/HTTP-Reconcile + stärkeres Dedup)',
    '🐛 Stats: KPI-Summen aus USD-Snapshots statt nachträglicher FX-Neubewertung',
    '✨ Realtime: HouseBets-Parsing robuster (Batch-Payloads + dedup auf iid/id/betId)',
  ],
  '1.0.103': ['challenge updated'],
  '1.0.91': [
    '🐛 Hacksaw: Autospin stoppt bei Insufficient Funds, Session timeout, Invalid seq',
    '🐛 Hand of Anubis: Bonus-Erkennung (judgment=4 Scatter, underworld=3 Scatter)',
    '✨ Slot-Statistik: Reset bei App-Start und beim Abwählen eines Slots',
  ],
  '1.0.90': [
    '🎨 Login: Stylisches Design, Username/Passwort, Anmeldedaten speichern',
  ],
  '1.0.89': [
    '🐛 Pragmatic/Rabbit Heist: Einsatz-Mapping, Bet-Levels (VND/IDR/ARS 100–52M), houseBets, Kontostand',
  ],
  '1.0.88': [
    '🐛 Fix: USD-Anzeige in Autospin-Labels (nicht mehr als Variable)',
  ],
  '1.0.87': [
    '✨ Slot-Statistik: Immer USD-Anzeige mit Wechselkurs-Umrechnung',
  ],
  '1.0.86': [
    '✨ Slot: BetList & Stats ausschließlich aus houseBets WebSocket',
    '✨ Slot: Kontostand/Session Δ aus balanceUpdated WebSocket (wie Wallet)',
  ],
  '1.0.83': [
    '✨ Forum-Scraper: casino→house Fix, REST Bet-Preview Fallback, alle Seiten durchsuchen',
    '✨ Forum: Top 30 Leaderboard, alle gefundenen Bets (nicht mehr 500 Limit), parallele Abfragen (3x)',
    '🎨 Global Controls: Kompakt inline in Slot-Sets-Zeile, aufklappbar für Apply First / Shared Currency',
  ],
  '1.0.82': [
    '🎨 App-Theme: AutoBet, Active Bets, BetSlip und RightSidebar auf --app-* Variablen umgestellt',
    '🎨 Fixture-Cards: Kompakteres Layout, kleinere Abstände',
    '🐛 Live-Badge: Nur bei echten Live-Spielen (matchStatus live/in_play), nicht bei Upcoming',
    '🎨 Bonus-Hunt-Chart: Überarbeitetes Design (Hintergrund, Grid, Farben, Legende)',
    '🎨 Slot-Icons: Größere Darstellung (42px)',
    '⚙️ TipMenu aus AutoBet-Bereich entfernt',
  ],
  '1.0.75': [
    '✨ Wallet: Balance-Updates per WebSocket (balanceUpdated) – Echtzeit statt Polling',
    '✨ Slot: Multiplikator in Bet-Statistik (parseBetResponse)',
    '✨ Slot: Game-Name-Slugs erweitert (Ali Baba, Aladdin, Ragnas Rock, etc.)',
    '✨ Slot: Provider-Aliase prag, bg für Pragmatic/Blueprint',
    '🐛 Hacksaw: Bonus-Erkennung für bonus_spin, pick ergänzt',
    '🐛 Pragmatic: fs_total für Bonus-Detection',
  ],
  '1.0.74': [
    '✨ Play: Gleicher Slot in verschiedenen Währungen (Stake Engine, Pragmatic, NoLimit)',
    '🐛 Stake Engine: Multiplikatoren/Gewinne korrekt (payoutMultiplier statt winAmount)',
  ],
  '1.0.73': [
    '✨ Slot-Bets: WebSocket houseBets-Subscription – Echtzeit-Updates, keine RGS-Skalierung nötig',
    '🐛 Slot: Vault-Auszahlungen werden nicht mehr fälschlich als Spin-Gewinn gezählt',
    '🐛 Slot: Nur CasinoBet/SoftswissBet – Vault-/Transfer-Events gefiltert',
    '🐛 PKR: Einsatz-Anzeige korrigiert (pkr zu FIAT_CURRENCIES ergänzt)',
  ],
  '1.0.72': [
    '🐛 Build-Fix: shieldOddsCache (unused param)',
  ],
  '1.0.71': [
    '🐛 Active Bets: Shield-angepasste Odds werden nun korrekt angezeigt (nicht mehr die Original-Quote)',
    '🐛 Shield-Odds werden persistiert – auch nach Refresh/Neustart sichtbar',
  ],
  '1.0.70': [
    '✨ Sport-Filter: Auswahl und Live/Upcoming-Toggle werden gespeichert (bleiben nach Neustart/Update erhalten)',
    '✨ AutoBet: Alle Einstellungen (Sport, GameType, Odds, Shield, Event-Filter, etc.) werden persistiert',
  ],
  '1.0.48': [
    '✨ NEW: Auto Cashout Options - Now works for confirmed bets too!',
    '✨ NEW: AutoBet - Enter bet amount in USD instead of Crypto',
    '🐛 FIXED: Cashout value calculation improved (real provider margin)',
    '🐛 FIXED: Starting Soon scan limit now works correctly',
  ],
  '1.0.34': [
    'Feature: Active Bets - Auto Cashout (Profit Threshold)',
    'Feature: Active Bets - Real-time Cashout Preview',
    'Feature: Active Bets - Filter/Sort (Status, Time)',
    'Improvement: Reduced API Rate Limits (Error 1015 fix)',
    'Fix: Crash on Refresh Cashout Offers',
    'Fix: CasinoView Hook Dependencies'
  ],
  '1.0.27': [
    'Feature: "Uncheck Bonus" Button in Bonus Hunt (Removes "Has Bonus" from all slots)',
    'Fix: Hacksaw Session UUID missing error (Added retry logic)',
    'Improvement: Better error handling for Hacksaw API',
  ],
  '1.0.26': [
    'Feature: Quarter Line detection for Stake Shield exclusion',
    'Feature: Esport Filter updates (CS2, Crossfire)',
  ],
  '1.0.25': [
    'Feature: AutoChallengeHunter Availability Logic',
    'Fix: Active Bets iid Issue',
  ],
  '1.0.22': [
    'Feature: "Fill Up" Mode (Pauses at 150 bets, retries every 3 mins)',
    'Feature: "Cover with Shield" (Duplicate bet with Stake Shield)',
  ]
}

export const getChangelogForVersion = (version: string) => {
  return CHANGELOGS[version] || []
}
