// Update-Test: "build" baut Version 0.0.1 und 9.9.9, "run" aktualisiert die eine über das Pop-up auf die andere.
import { execFile, execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import path from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const require = createRequire(import.meta.url);
const WIN = process.platform === "win32";
const OLD = "0.0.1";
const NEW = "9.9.9";
const DIR = path.resolve("update-test");
const PORT = 8123;
const URL = `http://127.0.0.1:${PORT}`;
const EXE = WIN ? path.join(process.env.LOCALAPPDATA, "Onedesk", "onedesk.exe") : "/Applications/Onedesk.app/Contents/MacOS/onedesk";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function until(what, check, seconds = 60) {
  let last;
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(1000)) {
    try {
      const value = await check();
      if (value) return console.log(`OK: ${what}`), value;
    } catch (e) { last = e; }
  }
  throw new Error(`Nicht eingetreten: ${what}${last ? ` (${last.message})` : ""}`);
}

function build() {
  fs.mkdirSync(DIR, { recursive: true });
  const cli = path.resolve(".github/node_modules/@tauri-apps/cli/tauri.js");
  const tauri = (args, env = {}) => execFileSync(process.execPath, [cli, ...args], { stdio: "inherit", env: { ...process.env, ...env } });
  const key = path.join(DIR, "key");
  tauri(["signer", "generate", "--ci", "-f", "-p", "test", "-w", key]);
  // Windows: Debug-Anschluss nur in den Testversionen öffnen, darüber wird die App bedient.
  const windows = JSON.parse(fs.readFileSync("src-tauri/tauri.conf.json", "utf8")).app.windows;
  windows[0].additionalBrowserArgs = "--remote-debugging-port=9222";
  for (const version of [OLD, NEW]) {
    const config = path.join(DIR, `${version}.json`);
    fs.writeFileSync(config, JSON.stringify({
      version,
      app: { windows },
      plugins: { updater: { pubkey: fs.readFileSync(`${key}.pub`, "utf8").trim(), endpoints: [`${URL}/latest.json`], dangerousInsecureTransportProtocol: true } },
      bundle: { createUpdaterArtifacts: true, targets: [WIN ? "nsis" : "app"] },
    }));
    tauri(["build", "--config", config], { TAURI_SIGNING_PRIVATE_KEY: fs.readFileSync(key, "utf8"), TAURI_SIGNING_PRIVATE_KEY_PASSWORD: "test" });
    const bundle = path.resolve("src-tauri/target/release/bundle", WIN ? "nsis" : "macos");
    const file = WIN ? `Onedesk_${version}_x64-setup.exe` : "Onedesk.app.tar.gz";
    for (const end of ["", ".sig"]) fs.copyFileSync(path.join(bundle, file + end), path.join(DIR, `${version}${end}`));
  }
  fs.writeFileSync(path.join(DIR, "latest.json"), JSON.stringify({
    version: NEW,
    notes: "Test",
    platforms: { [WIN ? "windows-x86_64" : `darwin-${process.arch === "arm64" ? "aarch64" : "x86_64"}`]: { signature: fs.readFileSync(path.join(DIR, `${NEW}.sig`), "utf8").trim(), url: `${URL}/${NEW}` } },
  }));
}

// ---------- Bedienung der echten App ----------

let app;
function start() {
  app = spawn(EXE, [], { stdio: "inherit" });
}

async function pids() {
  if (WIN) {
    const { stdout } = await run("tasklist", ["/FI", "IMAGENAME eq onedesk.exe", "/FO", "CSV", "/NH"]);
    return [...stdout.matchAll(/"onedesk\.exe","(\d+)"/gi)].map((m) => Number(m[1]));
  }
  return run("pgrep", ["-f", EXE]).then((r) => r.stdout.trim().split("\n").map(Number), () => []);
}

async function stop() {
  for (const pid of await pids()) process.kill(pid);
  await until("App beendet", async () => (await pids()).length === 0);
}

async function installedVersion() {
  const { stdout } = WIN
    ? await run("powershell", ["-NoProfile", "-Command", `(Get-Item '${EXE}').VersionInfo.ProductVersion`])
    : await run("plutil", ["-extract", "CFBundleShortVersionString", "raw", "/Applications/Onedesk.app/Contents/Info.plist"]);
  return stdout.trim();
}

let browser;
async function page() {
  if (!browser?.isConnected()) browser = await require("playwright-core").chromium.connectOverCDP("http://127.0.0.1:9222");
  return browser.contexts()[0].pages()[0];
}

// Mac: über die Bedienungshilfen, denn WKWebView hat keinen Debug-Anschluss.
const JXA = `function run([label, press]) {
  const p = Application("System Events").processes.byName("onedesk");
  p.frontmost = true;
  const todo = [p.windows[0]];
  while (todo.length) {
    const e = todo.shift();
    let texts = [];
    for (const a of ["name", "description", "value", "title"]) { try { texts.push(String(e[a]())); } catch (_) {} }
    if (texts.some((t) => t.includes(label))) { if (press) e.actions.byName("AXPress").perform(); return "ja"; }
    try { todo.push(...e.uiElements()); } catch (_) {}
  }
  return "nein";
}`;
const mac = async (label, press) => (await run("osascript", ["-l", "JavaScript", "-e", JXA, label, ...(press ? ["1"] : [])])).stdout.trim() === "ja";

async function sees(text) {
  return WIN ? (await page()).getByText(text).first().isVisible() : mac(text);
}
async function press(label) {
  if (WIN) await (await page()).getByRole("button", { name: label, exact: true }).click();
  else if (!(await mac(label, true))) throw new Error(`Knopf fehlt: ${label}`);
}
async function picture(name) {
  const file = path.join(DIR, `${name}.png`);
  try {
    if (WIN) await (await page()).screenshot({ path: file });
    else await run("screencapture", ["-x", file]);
  } catch (e) { console.log(`Kein Bild: ${e.message}`); }
}

async function test() {
  const popup = `Onedesk ${NEW} ist verfügbar`;
  const server = http.createServer((req, res) => {
    console.log(`Abruf: ${req.url}`);
    fs.createReadStream(path.join(DIR, path.basename(req.url))).on("error", () => res.writeHead(404).end()).pipe(res);
  }).listen(PORT, "127.0.0.1");

  if (WIN) {
    const setup = path.join(DIR, "alt-setup.exe");
    fs.copyFileSync(path.join(DIR, OLD), setup);
    await run(setup, ["/S"]);
  } else await run("tar", ["-xzf", path.join(DIR, OLD), "-C", "/Applications"]);
  await until("alte Version installiert", async () => (await installedVersion()) === OLD);

  try {
    start();
    await until("Pop-up beim ersten Start", () => sees(popup));
    await picture("1-popup");
    await press("Überspringen");
    await until("Pop-up nach Überspringen weg", async () => !(await sees(popup)));
    if ((await installedVersion()) !== OLD) throw new Error("Trotz Überspringen aktualisiert.");
    await stop();

    start();
    await until("Pop-up beim nächsten Start wieder da", () => sees(popup));
    const before = await pids();
    await press("Installieren");
    await until("neue Version installiert", async () => (await installedVersion()) === NEW, 120);
    await until("App von selbst neu gestartet", async () => (await pids()).some((p) => !before.includes(p)));
    await stop();

    start();
    await until("neue Version läuft", () => sees(`Onedesk ${NEW}`));
    await sleep(4000);
    if (await sees(popup)) throw new Error("Pop-up trotz aktueller Version.");
    await picture("2-aktuell");
    await stop();
  } catch (e) {
    await picture("fehler");
    throw e;
  } finally {
    server.close();
  }
  console.log("UPDATE-TEST BESTANDEN");
  process.exit(0);
}

if (process.argv[2] === "build") build();
else await test();
