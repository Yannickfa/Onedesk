# Onedesk

App für Mac und Windows: E-Mail, Kalender, Notizen und deine KI, im Stil von iCloud.com. Geschrieben in Rust mit [Tauri](https://tauri.app).

## Herunterladen

### [⬇️ Onedesk für Mac herunterladen (.dmg)](https://github.com/Yannickfa/Onedesk/releases/latest/download/Onedesk.dmg)

### [⬇️ Onedesk für Windows herunterladen (.exe)](https://github.com/Yannickfa/Onedesk/releases/latest/download/Onedesk-Setup.exe)

Mac: Apple Silicon und Intel, ab macOS 11. Windows: 64 Bit, ab Windows 10. Alle Versionen findest du unter [Releases](https://github.com/Yannickfa/Onedesk/releases).

## Installieren

### Mac

1. `Onedesk.dmg` herunterladen, öffnen und Onedesk in **Programme** ziehen.
2. Onedesk aus **Programme** öffnen und die Meldung von macOS schließen. Nicht **In den Papierkorb legen** wählen.
3. In **Systemeinstellungen → Datenschutz & Sicherheit** nach unten scrollen, bei Onedesk auf **Dennoch öffnen** klicken und mit dem Administrator-Passwort bestätigen.

Das ist nur beim ersten Installieren nötig, weil die App nicht von Apple notarisiert ist. Neue Versionen kommen danach über das Pop-up.

**Hüpft nur das Symbol (macOS 27)?** Rechtsklick auf das Symbol → **Sofort beenden**, dann Schritt 3. Hilft das nicht: Onedesk löschen, den Mac neu starten und neu installieren.

### Windows

1. `Onedesk-Setup.exe` herunterladen und öffnen. Administratorrechte sind nicht nötig.
2. Die App hat kein kostenpflichtiges Zertifikat. Falls Windows warnt: **Weitere Informationen → Trotzdem ausführen**.

## Updates

Onedesk sucht bei jedem Start auf GitHub nach einer neuen Version. Gibt es eine, erscheint ein Pop-up:

- **Installieren** lädt die neue Version, installiert sie und startet Onedesk neu.
- **Überspringen** schließt das Pop-up. Beim nächsten Start wird wieder gefragt.

Von Hand suchen kannst du unten auf der Startseite. Auf dem Mac muss Onedesk für Updates im Ordner **Programme** liegen.

Version 0.1.0 kann das noch nicht und muss einmal von Hand ersetzt werden. Version 0.2.0 zeigt statt des Pop-ups noch einen Knopf oben rechts. Nach einem Update kann macOS erneut nach dem Zugriff auf den Schlüsselbund fragen.

## Selbst bauen

Benötigt [Rust](https://rustup.rs), [Node.js](https://nodejs.org) und auf dem Mac die Xcode Command Line Tools, unter Windows die Visual Studio Build Tools (C++).

```bash
npx @tauri-apps/cli@2 build
```

Die App liegt danach in `src-tauri/target/release/bundle/`.

Neue Version veröffentlichen: Versionsnummer in `src-tauri/tauri.conf.json` erhöhen und nach `main` übernehmen. GitHub baut beide Installer und stellt sie als Release bereit.

### Signaturschlüssel für Updates

Einmalig nötig, damit installierte Apps neue Versionen annehmen:

```bash
npx @tauri-apps/cli@2 signer generate -w ~/.tauri/onedesk.key
```

- `TAURI_SIGNING_PRIVATE_KEY` und `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` als Secrets unter **Settings → Secrets and variables → Actions** anlegen.
- Den Inhalt von `onedesk.key.pub` in `src-tauri/tauri.conf.json` bei `pubkey` eintragen.
- Den privaten Schlüssel sichern und nie veröffentlichen. Ohne ihn nehmen installierte Apps keine Updates mehr an.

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

- Notizen und Termine liegen nur auf deinem Computer: `~/Library/Application Support/app.onedesk.desktop/` (Mac) oder `%APPDATA%\app.onedesk.desktop\` (Windows)
- Das E-Mail-Passwort liegt im macOS-Schlüsselbund oder in der Windows-Anmeldeinformationsverwaltung. Die Mail-Verbindung ist immer verschlüsselt.
- Die KI-Modelle laufen **nicht** lokal. Was du dort eingibst, geht an den jeweiligen Anbieter.

## Grenzen

- Kein Abgleich von Kalender und Notizen mit iCloud oder Google.
- Mail zeigt die neuesten 50 Nachrichten des Posteingangs als Text, ohne Anhänge.
- Google kann die Anmeldung bei Gemini in eingebetteten Fenstern ablehnen.
