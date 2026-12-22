# Light Wars Real AR

Online-Lasertag im Browser: Die Handykamera erkennt echte Personen, die Shirtfarbe verrät, wer es ist, und ein Server entscheidet über jeden Treffer.

- **Räume** mit 4-stelligem Code oder Link (`?room=XXXX`), bis zu 6 Spieler
- **Modi**: Jeder gegen jeden oder Rot gegen Blau (3v3), 2, 3 oder 5 Minuten
- **Drei Waffen** plus Flash-EMP
- **Drohnenjagd** für einen Spieler: Drohnen fliegen im Kamerabild durchs Zimmer
- **Desktop-Simulation** ohne Kamera und Training gegen Bots

## Starten

Voraussetzung: Node.js ab 22.12.

```bash
npm install
```

```bash
npm run dev
```

Danach <http://localhost:5173> öffnen. Der Server läuft auf Port 3001, Vite leitet `/socket.io` dorthin weiter.

| Befehl | Zweck |
| --- | --- |
| `npm run build` | Typprüfung und Produktions-Build |
| `npm start` | Gebauten Server starten; liefert den gebauten Client auf Port 3001 mit aus |
| `npm test` | Tests für Farberkennung und Spielregeln |
| `npm run typecheck` | Nur Typprüfung |

## Auf dem Handy testen

Browser geben die Kamera nur über HTTPS frei. Lass `npm run dev` laufen und öffne in einem zweiten Terminal einen Tunnel:

```bash
npx cloudflared tunnel --url http://localhost:5173
```

oder mit ngrok:

```bash
ngrok http 5173
```

Die angezeigte `https://`-Adresse auf allen Handys öffnen. Ein Tunnel genügt, weil auch die Socket-Verbindung darüber läuft.

## So wird gespielt

1. Raum öffnen und den Link teilen.
2. In der Lobby die Farbe wählen, die man **wirklich trägt**. Jede Farbe gibt es pro Raum nur einmal.
3. Kamera erlauben und warten, bis die Personenerkennung bereit ist. Beim ersten Mal lädt sie ein KI-Modell aus dem Netz.
4. Person ins Fadenkreuz nehmen und feuern. Die obersten 18 % der erkannten Person zählen als Kopf (1,5-facher Schaden).

**Teamfarben:** Rot spielt in Rot, Gelb oder Lila, Blau in Blau, Cyan oder Grün. Trügen alle im Team dieselbe Farbe, ließe sich im 3v3 nicht feststellen, wer getroffen wurde.

**Unklare Farbe:** Im 1 gegen 1 zählt der Treffer trotzdem. Ab drei Spielern erscheint stattdessen ein Hinweis, und der Schuss geht daneben. Eindeutig fremde Farben gelten als Passanten.

**Desktop:** Maus zielt, Klick oder Leertaste feuert, `R` lädt nach, `E` löst den EMP aus.

| Waffe | Schaden | Feuerpause | Magazin | Nachladen |
| --- | --- | --- | --- | --- |
| Pulse Pistol | 20 | 260 ms | 12 | 1,2 s |
| Scatter Blaster | 45, breite Trefferzone | 850 ms | 5 | 2,0 s |
| Rail Beam | 75 | 1400 ms | 3 | 2,4 s |
| Flash-EMP | blendet 2,5 s | 25 s | – | – |

## Drohnenjagd (Solo)

Der Solo-Modus läuft komplett im Browser, ohne Raum, Server oder KI-Modell. Der Bewegungssensor bestimmt die Blickrichtung: Drohnen bleiben an ihrem Platz im Raum, während man sich dreht. Ohne Sensor zielt man per Maus oder Wischen, ohne Kamera in einem virtuellen Raum.

- Wellen werden größer und kommen nach und nach von allen Seiten; jede fünfte bringt einen Boss.
- Rot leuchtende Drohnen feuern nach 1,3 s. Ein Treffer bricht den Angriff ab.
- Treffer in die Mitte zählen 1,5-fach. Nach jeder Welle gibt es 30 Leben zurück.
- Der Rekord wird auf dem Gerät gespeichert.
- Drohnen kennen keine Wände oder Möbel und fliegen deshalb auch davor.

## Deployment

### 1. Server auf Render

1. In Render **New → Blueprint** wählen und dieses Repository verbinden. `render.yaml` wird erkannt.
2. `CLIENT_ORIGIN` darf zunächst leer bleiben; dann sind alle Herkünfte erlaubt.
3. Nach dem Deploy `https://DEIN-SERVICE.onrender.com/health` aufrufen. Erwartet wird `"status":"ok"`.

Im kostenlosen Tarif schläft der Server nach einer Pause ein. Die erste Verbindung dauert dann bis zu einer Minute.

### 2. Client auf Vercel

1. Repository importieren und das Root Directory auf der Repository-Wurzel lassen.
2. Unter **Environment Variables** `VITE_SERVER_URL` auf die eigene Render-Adresse setzen. Ohne die Variable gilt der Platzhalter aus `vercel.json`.
3. Deployen. Nach jeder Änderung der Variable neu deployen, sie wird beim Build eingebaut.

### 3. Zugriff einschränken

In Render `CLIENT_ORIGIN` auf die Vercel-Adresse setzen, zum Beispiel `https://light-wars-real-ar.vercel.app`.

Alternativ genügt ein einzelner Render-Dienst ohne Vercel: **New → Web Service**, Build Command `npm ci --include=dev && npm run build`, Start Command `npm start`. Der Server liefert den Client dann selbst aus. So läuft <https://light-wars-real-ar.onrender.com>.

## Aufbau

```
client/src/types/       Typen, Waffenwerte und Regeln (auch vom Server importiert)
client/src/services/    Audio, Farberkennung, KI-Anbindung, HUD-Zeichnung, Simulation
client/src/hooks/       Kamera, Zielerfassung, Socket, Wake Lock, Treffer-Feedback
client/src/components/  Oberfläche
server/src/rooms.ts     Räume, Codes, Farben, Wiederverbinden
server/src/gameLoop.ts  Phasen, Schaden, Respawn, Cooldowns, EMP, Bots
server/src/validation.ts  Prüfung aller eingehenden Daten
```

Zusätzlich zu den Kern-Events gibt es `room:leave` und `combat:reload`.

## Grenzen

- **Das Kamerabild bleibt auf dem Gerät.** Der Server sieht nur Ziel-ID und Kopftreffer. Er prüft Munition, Takt, Nachladen, Teams und Schutzzeiten, kann aber nicht nachprüfen, ob wirklich gezielt wurde. Ein manipulierter Client könnte also schummeln.
- Räume liegen im Arbeitsspeicher. Ein Serverneustart beendet laufende Matches, mehrere Instanzen sind nicht vorgesehen.
- Schwarz, Weiß und Grau werden nicht erkannt, Orange ist wegen der Nähe zu Hauttönen ausgenommen.
- iOS Safari unterstützt keine Vibration.
- Schaut beim Spielen auf eure Umgebung und spielt nicht im Straßenverkehr.
