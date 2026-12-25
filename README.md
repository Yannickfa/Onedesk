# Onedesk

Mac-App für E-Mail, Kalender, Notizen und deine KI, im Stil von iCloud.com. Geschrieben in Rust mit [Tauri](https://tauri.app).

## Herunterladen

### [⬇️ Onedesk für Mac herunterladen (.dmg)](https://github.com/Yannickfa/Onedesk/releases/latest/download/Onedesk.dmg)

Für Apple Silicon und Intel, ab macOS 11. Alle Versionen findest du unter [Releases](https://github.com/Yannickfa/Onedesk/releases).

## Installieren

1. `Onedesk.dmg` über den Link oben herunterladen.
2. Die Datei öffnen und Onedesk in **Programme** ziehen.
3. Die App ist nicht von Apple notarisiert. Falls macOS sie blockiert, einmal im Terminal ausführen:

```bash
xattr -dr com.apple.quarantine /Applications/Onedesk.app
```

## Selbst bauen

Benötigt [Rust](https://rustup.rs), [Node.js](https://nodejs.org) und die Xcode Command Line Tools.

```bash
npx @tauri-apps/cli@2 build
```

Die App liegt danach in `src-tauri/target/release/bundle/`.

Neue Version veröffentlichen: Versionsnummer in `src-tauri/tauri.conf.json` erhöhen und einen passenden Tag (z. B. `v0.2.0`) pushen. GitHub baut die `.dmg` und stellt sie als Release bereit.

## E-Mail einrichten

In **Mail** auf **Konto einrichten** klicken und den Anbieter wählen. Du brauchst meist ein **App-Passwort**:

| Anbieter | Wo |
|---|---|
| iCloud | account.apple.com → Anmelden und Sicherheit → App-spezifische Passwörter |
| Gmail | myaccount.google.com/apppasswords (Bestätigung in zwei Schritten nötig) |
| Yahoo | Kontosicherheit → App-Passwort |
| GMX, Web.de | IMAP in den Einstellungen des Postfachs aktivieren |

Outlook/Hotmail wird noch nicht unterstützt (Microsoft verlangt OAuth).

## KI

ChatGPT, Claude, Gemini, Microsoft Copilot und Perplexity. Du meldest dich auf der Seite des Anbieters mit deinem eigenen Konto an, ein API-Schlüssel ist nicht nötig.

## Was lokal bleibt

- Notizen und Termine liegen nur auf deinem Mac: `~/Library/Application Support/app.onedesk.desktop/`
- Das E-Mail-Passwort liegt im macOS-Schlüsselbund. Die Mail-Verbindung ist immer verschlüsselt.
- Die KI-Modelle laufen **nicht** lokal. Was du dort eingibst, geht an den jeweiligen Anbieter.

## Grenzen

- Kein Abgleich von Kalender und Notizen mit iCloud oder Google.
- Mail zeigt die neuesten 50 Nachrichten des Posteingangs als Text, ohne Anhänge.
- Google kann die Anmeldung bei Gemini in eingebetteten Fenstern ablehnen.
