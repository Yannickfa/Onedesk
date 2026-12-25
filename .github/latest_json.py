"""Schreibt latest.json für den Updater und prüft, ob Signaturen und öffentlicher Schlüssel zusammenpassen."""

import base64
import json
import pathlib
import sys

REPO = "https://github.com/Yannickfa/Onedesk"
FILES = {
    "darwin-aarch64": "Onedesk.app.tar.gz",
    "darwin-x86_64": "Onedesk.app.tar.gz",
    "windows-x86_64": "Onedesk-Setup.exe",
}


def key_id(encoded: str) -> bytes:
    """Schlüssel-Kennung aus einer base64-verpackten minisign-Datei."""
    line = base64.b64decode(encoded).decode().splitlines()[1]
    return base64.b64decode(line)[2:10]


def main() -> None:
    dist = pathlib.Path(sys.argv[1])
    config = json.loads(pathlib.Path("src-tauri/tauri.conf.json").read_text())
    version = config["version"]
    platforms = {}
    for platform, name in FILES.items():
        signature = (dist / f"{name}.sig").read_text().strip()
        try:
            matches = key_id(config["plugins"]["updater"]["pubkey"]) == key_id(signature)
        except (ValueError, IndexError):
            matches = False
        if not matches:
            sys.exit(f"::error::pubkey in tauri.conf.json passt nicht zur Signatur von {name}.")
        platforms[platform] = {"signature": signature, "url": f"{REPO}/releases/download/v{version}/{name}"}
    latest = {"version": version, "notes": "Verbesserungen und Fehlerbehebungen.", "platforms": platforms}
    (dist / "latest.json").write_text(json.dumps(latest, indent=2))


main()
