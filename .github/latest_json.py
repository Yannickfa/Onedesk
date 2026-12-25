"""Schreibt latest.json für den Updater und prüft, ob Signatur und öffentlicher Schlüssel zusammenpassen."""

import base64
import json
import pathlib
import sys

REPO = "https://github.com/Yannickfa/Onedesk"


def key_id(encoded: str) -> bytes:
    """Schlüssel-Kennung aus einer base64-verpackten minisign-Datei."""
    line = base64.b64decode(encoded).decode().splitlines()[1]
    return base64.b64decode(line)[2:10]


def main() -> None:
    bundle = pathlib.Path(sys.argv[1])
    config = json.loads(pathlib.Path("src-tauri/tauri.conf.json").read_text())
    signature = (bundle / "Onedesk.app.tar.gz.sig").read_text().strip()
    try:
        matches = key_id(config["plugins"]["updater"]["pubkey"]) == key_id(signature)
    except (ValueError, IndexError):
        matches = False
    if not matches:
        sys.exit("::error::pubkey in tauri.conf.json passt nicht zum privaten Schlüssel.")
    version = config["version"]
    entry = {"signature": signature, "url": f"{REPO}/releases/download/v{version}/Onedesk.app.tar.gz"}
    latest = {
        "version": version,
        "notes": "Verbesserungen und Fehlerbehebungen.",
        "platforms": {"darwin-aarch64": entry, "darwin-x86_64": entry},
    }
    (bundle / "latest.json").write_text(json.dumps(latest, indent=2))


main()
