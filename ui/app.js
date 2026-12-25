"use strict";

const invoke = window.__TAURI__.core.invoke;
const $ = (s) => document.querySelector(s);

const AIS = { chatgpt: "ChatGPT", claude: "Claude", gemini: "Gemini", copilot: "Copilot", perplexity: "Perplexity" };
const NAMES = { home: "", mail: "Mail", calendar: "Kalender", notes: "Notizen", ai: "KI" };
const PRESETS = {
  "iCloud": ["imap.mail.me.com", 993, "smtp.mail.me.com", 587],
  "Gmail": ["imap.gmail.com", 993, "smtp.gmail.com", 465],
  "GMX": ["imap.gmx.net", 993, "mail.gmx.net", 587],
  "Web.de": ["imap.web.de", 993, "smtp.web.de", 587],
  "Yahoo": ["imap.mail.yahoo.com", 993, "smtp.mail.yahoo.com", 465],
  "Anderer": ["", 993, "", 587],
};

// Alles, was aus Mails oder Eingaben stammt, wird nur als Text eingefügt, nie als HTML.
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c !== null && c !== undefined));
  return node;
}

let toastTimer;
function toast(message) {
  const t = $("#toast");
  t.textContent = String(message);
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 6000);
}

const pad = (n) => String(n).padStart(2, "0");
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const shortDate = (seconds) => {
  if (!seconds) return "";
  const d = new Date(seconds * 1000);
  return iso(d) === iso(new Date())
    ? d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })
    : d.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "2-digit" });
};

// ---------- Navigation ----------

let view = "home";

async function go(next) {
  if (view === "notes") await flushNote().catch(toast);
  view = next;
  document.body.dataset.view = next;
  $("#view-name").textContent = NAMES[next];
  for (const s of document.querySelectorAll(".view")) s.hidden = s.id !== next;
  $("#switcher").hidden = true;
  if (next !== "ai") await invoke("ai_hide").catch(toast);
  const load = { home: loadHome, mail: openMail, calendar: loadCalendar, notes: loadNotes, ai: () => showAi(currentAi) };
  await load[next]();
}

// Die KI-Ansicht liegt über der Oberfläche: für Menüs kurz ausblenden.
async function toggleSwitcher(open) {
  $("#switcher").hidden = !open;
  if (view === "ai") await (open ? invoke("ai_hide") : showAi(currentAi));
}

$("#switch-btn").onclick = (e) => {
  e.stopPropagation();
  toggleSwitcher($("#switcher").hidden).catch(toast);
};

document.addEventListener("click", (e) => {
  const target = e.target.closest("[data-go]");
  if (target) go(target.dataset.go).catch(toast);
  else if (!$("#switcher").hidden && !e.target.closest("#switcher")) toggleSwitcher(false).catch(toast);
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target.matches(".tile")) e.target.click();
});

// ---------- Dialog ----------

const dialog = $("#dialog");
const form = $("#dialog-form");
let dialogLocked = false; // während eines Updates nicht schließbar
dialog.addEventListener("cancel", (e) => { if (dialogLocked) e.preventDefault(); });

function field(label, name, props = {}) {
  const tag = props.tag || "input";
  const { tag: _, ...rest } = props;
  const input = el(tag, { name });
  Object.assign(input, rest);
  return el("label", {}, label, input);
}

/** Zeigt ein Formular. Bleibt bei Fehlern offen, damit nichts verloren geht. */
function openDialog(title, content, { ok = "Sichern", busy = ok, cancelLabel = "Abbrechen", submit, remove, removeLabel = "Löschen", lock = false }) {
  const error = el("p", { className: "error" });
  const cancel = el("button", { type: "button", textContent: cancelLabel, onclick: () => dialog.close() });
  const save = el("button", { className: "primary", textContent: ok });
  const actions = el("div", { className: "actions" });
  const run = async (action) => {
    save.disabled = true;
    save.textContent = busy;
    cancel.disabled = dialogLocked = lock;
    error.textContent = "";
    try {
      await action();
      dialog.close();
    } catch (e) {
      error.textContent = String(e);
    } finally {
      save.disabled = false;
      save.textContent = ok;
      cancel.disabled = dialogLocked = false;
    }
  };
  if (remove) actions.append(el("button", { type: "button", className: "danger", textContent: removeLabel, onclick: () => run(remove) }));
  actions.append(cancel, save);
  form.replaceChildren(el("h3", { textContent: title }), ...content, error, actions);
  form.onsubmit = (e) => {
    e.preventDefault();
    run(() => submit(Object.fromEntries(new FormData(form))));
  };
  dialog.showModal();
}

// ---------- Startseite ----------

function tileRows(id, rows, empty) {
  const items = rows.map(([a, b]) => el("li", {}, el("span", { textContent: a }), el("small", { textContent: b })));
  $(id).replaceChildren(...(items.length ? items : [el("li", {}, el("small", { textContent: empty }))]));
}

async function loadHome() {
  const now = new Date();
  const h = now.getHours();
  $("#greeting").textContent = h < 11 ? "Guten Morgen" : h < 18 ? "Guten Tag" : "Guten Abend";
  $("#today").textContent = now.toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const [mails, events, notes] = await Promise.all([
    invoke("mail_cached"),
    invoke("events_list", { from: iso(now), to: "9999-12-31" }),
    invoke("notes_list", { query: "" }),
  ]);
  tileRows("#tile-mail", mails.slice(0, 3).map((m) => [`${m.from}: ${m.subject}`, shortDate(m.date)]), "Noch keine Mails geladen");
  tileRows("#tile-calendar", events.slice(0, 3).map((e) => [e.title, `${new Date(e.date + "T00:00").toLocaleDateString("de-DE", { day: "numeric", month: "short" })} ${e.start}`]), "Keine anstehenden Termine");
  tileRows("#tile-notes", notes.slice(0, 3).map((n) => [n.title || n.body.split("\n")[0] || "Neue Notiz", shortDate(n.updated)]), "Noch keine Notizen");
}

// ---------- KI ----------

let currentAi = localStorage.getItem("ai") || "claude";

async function showAi(id) {
  currentAi = id;
  localStorage.setItem("ai", id);
  for (const b of $("#ai-tabs").children) b.classList.toggle("selected", b.dataset.ai === id);
  const top = Math.round($("#ai .toolbar").getBoundingClientRect().bottom);
  await invoke("ai_show", { provider: id, top }).catch(toast);
}

for (const [id, name] of Object.entries(AIS)) {
  const tab = el("button", { textContent: name, onclick: () => showAi(id) });
  tab.dataset.ai = id;
  $("#ai-tabs").append(tab);
  $("#tile-ai").append(el("button", {
    textContent: name,
    onclick: (e) => {
      e.stopPropagation();
      currentAi = id;
      go("ai").catch(toast);
    },
  }));
}
$("#ai-reload").onclick = () => invoke("ai_reload", { provider: currentAi }).catch(toast);

// ---------- Notizen ----------

let note = null;
let noteTimer = null;
let noteSaving = Promise.resolve();

async function loadNotes() {
  const notes = await invoke("notes_list", { query: $("#note-search").value });
  $("#note-list").replaceChildren(...notes.map((n) => {
    const li = el("li", { className: note && note.id === n.id ? "selected" : "" },
      el("div", {}, el("b", { textContent: n.title || "Neue Notiz" }), el("small", { textContent: shortDate(n.updated) })),
      el("p", { textContent: n.body.split("\n")[0] || "Kein weiterer Text" }));
    li.onclick = () => flushNote().then(() => showNote(n)).then(loadNotes).catch(toast);
    return li;
  }));
}

function showNote(n) {
  note = n;
  $("#note-editor").hidden = !n;
  $("#note-empty").hidden = !!n;
  if (!n) return;
  $("#note-title").value = n.title;
  $("#note-body").value = n.body;
  $("#note-date").textContent = n.updated ? "Geändert: " + new Date(n.updated * 1000).toLocaleString("de-DE") : "";
}

/** Speichert eine ausstehende Änderung sofort; Speichervorgänge laufen nacheinander. */
function flushNote() {
  if (noteTimer === null) return noteSaving;
  clearTimeout(noteTimer);
  noteTimer = null;
  const snapshot = { ...note };
  noteSaving = noteSaving.catch(() => {}).then(() => invoke("note_save", { note: snapshot }));
  return noteSaving;
}

function noteChanged() {
  note.title = $("#note-title").value;
  note.body = $("#note-body").value;
  clearTimeout(noteTimer);
  noteTimer = setTimeout(() => flushNote().then(loadNotes).catch(toast), 500);
}

$("#note-title").oninput = noteChanged;
$("#note-body").oninput = noteChanged;
$("#note-search").oninput = () => loadNotes().catch(toast);
$("#note-new").onclick = async () => {
  try {
    await flushNote();
    $("#note-search").value = "";
    showNote(await invoke("note_save", { note: { id: null, title: "", body: "" } }));
    await loadNotes();
    $("#note-title").focus();
  } catch (e) { toast(e); }
};
$("#note-delete").onclick = () => openDialog("Notiz löschen?", [el("p", { textContent: "Das lässt sich nicht rückgängig machen." })], {
  ok: "Löschen",
  submit: async () => {
    await flushNote();
    await invoke("note_delete", { id: note.id });
    showNote(null);
    await loadNotes();
  },
});

// ---------- Kalender ----------

let month = new Date(new Date().getFullYear(), new Date().getMonth(), 1);

async function loadCalendar() {
  $("#cal-title").textContent = month.toLocaleDateString("de-DE", { month: "long", year: "numeric" });
  const offset = (month.getDay() + 6) % 7; // Woche beginnt am Montag
  const days = Array.from({ length: 42 }, (_, i) => new Date(month.getFullYear(), month.getMonth(), 1 - offset + i));
  const events = await invoke("events_list", { from: iso(days[0]), to: iso(days[41]) });
  $("#cal-grid").replaceChildren(...days.map((d) => {
    const key = iso(d);
    const cls = ["day", d.getMonth() !== month.getMonth() && "other", key === iso(new Date()) && "today"].filter(Boolean).join(" ");
    const cell = el("div", { className: cls, onclick: () => editEvent({ date: key }) }, el("b", { textContent: d.getDate() }));
    for (const ev of events.filter((e) => e.date === key)) {
      cell.append(el("button", {
        textContent: `${ev.start} ${ev.title}`.trim(),
        onclick: (e) => { e.stopPropagation(); editEvent(ev); },
      }));
    }
    return cell;
  }));
}

function editEvent(ev) {
  const e = { id: null, title: "", start: "", end: "", location: "", notes: "", ...ev };
  openDialog(e.id ? "Termin bearbeiten" : "Neuer Termin", [
    field("Titel", "title", { value: e.title, required: true }),
    field("Datum", "date", { type: "date", value: e.date, required: true }),
    el("div", { className: "row" }, field("Beginn", "start", { type: "time", value: e.start }), field("Ende", "end", { type: "time", value: e.end })),
    field("Ort", "location", { value: e.location }),
    field("Notizen", "notes", { tag: "textarea", rows: 3, value: e.notes }),
  ], {
    submit: async (values) => {
      await invoke("event_save", { event: { id: e.id, ...values } });
      await loadCalendar();
    },
    remove: e.id && (async () => {
      await invoke("event_delete", { id: e.id });
      await loadCalendar();
    }),
  });
}

const shiftMonth = (n) => { month = new Date(month.getFullYear(), month.getMonth() + n, 1); loadCalendar().catch(toast); };
$("#cal-prev").onclick = () => shiftMonth(-1);
$("#cal-next").onclick = () => shiftMonth(1);
$("#cal-today").onclick = () => { month = new Date(new Date().getFullYear(), new Date().getMonth(), 1); loadCalendar().catch(toast); };
$("#cal-new").onclick = () => editEvent({ date: iso(new Date()) });

// ---------- Mail ----------

let mails = [];
let openUid = null;

function mailMessage(text, button, onclick) {
  $("#mail-detail").replaceChildren(el("div", { className: "empty" }, el("p", { textContent: text }),
    button ? el("button", { className: "primary", textContent: button, onclick }) : null));
}

function renderMails() {
  $("#mail-list").replaceChildren(...mails.map((m) => {
    const cls = [!m.seen && "unread", m.uid === openUid && "selected"].filter(Boolean).join(" ");
    return el("li", { className: cls, onclick: () => readMail(m) },
      el("div", {}, el("b", { textContent: m.from }), el("small", { textContent: shortDate(m.date) })),
      el("p", { textContent: m.subject || "(kein Betreff)" }));
  }));
}

async function openMail() {
  const account = await invoke("mail_account");
  if (!account) {
    mails = [];
    renderMails();
    mailMessage("Verbinde dein E-Mail-Konto, um deine Mails hier zu sehen.", "Konto einrichten", () => mailSetup().catch(toast));
    return;
  }
  mails = await invoke("mail_cached");
  renderMails();
  if (openUid === null) mailMessage("Keine Mail ausgewählt");
  refreshMail();
}

async function refreshMail() {
  const button = $("#mail-refresh");
  button.disabled = true;
  try {
    mails = await invoke("mail_list");
    renderMails();
  } catch (e) {
    toast(e);
  } finally {
    button.disabled = false;
  }
}

async function readMail(summary) {
  const uid = summary.uid;
  openUid = uid;
  renderMails();
  mailMessage("Wird geladen …");
  try {
    const m = await invoke("mail_read", { uid });
    if (openUid !== uid) return; // inzwischen wurde eine andere Mail gewählt
    summary.seen = true;
    renderMails();
    const subject = /^(re|aw):/i.test(m.subject) ? m.subject : `Re: ${m.subject}`;
    const quote = "\n\n" + m.body.split("\n").map((l) => "> " + l).join("\n");
    $("#mail-detail").replaceChildren(
      el("div", { className: "toolbar" }, el("span", { className: "grow" }),
        el("button", { textContent: "↩ Antworten", onclick: () => compose(m.reply_to, subject, quote) })),
      el("div", { className: "message" },
        el("h2", { textContent: m.subject || "(kein Betreff)" }),
        el("div", { className: "meta" },
          el("div", { textContent: `Von: ${m.from}` }),
          el("div", { textContent: `An: ${m.to}` }),
          el("div", { textContent: m.date ? new Date(m.date * 1000).toLocaleString("de-DE") : "" })),
        el("pre", { textContent: m.body })));
  } catch (e) {
    if (openUid === uid) mailMessage(String(e));
  }
}

function compose(to = "", subject = "", body = "") {
  openDialog("Neue Mail", [
    field("An", "to", { value: to, required: true, placeholder: "name@beispiel.de" }),
    field("Betreff", "subject", { value: subject }),
    field("Nachricht", "body", { tag: "textarea", rows: 12, value: body }),
  ], {
    ok: "Senden",
    submit: async (values) => {
      await invoke("mail_send", values);
      toast("Mail gesendet");
    },
  });
}

async function mailSetup() {
  const account = await invoke("mail_account");
  const provider = el("select", {}, ...Object.keys(PRESETS).map((name) => el("option", { textContent: name })));
  const imapHost = field("IMAP-Server", "imap_host", { required: true });
  const imapPort = field("Port", "imap_port", { type: "number", required: true });
  const smtpHost = field("SMTP-Server", "smtp_host", { required: true });
  const smtpPort = field("Port", "smtp_port", { type: "number", required: true });
  const fill = (values) => [imapHost, imapPort, smtpHost, smtpPort].forEach((f, i) => (f.lastChild.value = values[i]));
  provider.onchange = () => fill(PRESETS[provider.value]);
  if (account) {
    const current = [account.imap_host, account.imap_port, account.smtp_host, account.smtp_port];
    provider.value = Object.keys(PRESETS).find((k) => PRESETS[k][0] === account.imap_host) || "Anderer";
    fill(current);
  } else {
    fill(PRESETS.iCloud);
  }
  openDialog("E-Mail-Konto", [
    el("p", { className: "hint", textContent: "Bei iCloud, Gmail und Yahoo brauchst du ein App-Passwort, nicht dein normales Passwort. Es wird sicher im Passwortspeicher deines Systems abgelegt." }),
    el("label", {}, "Anbieter", provider),
    field("E-Mail-Adresse", "email", { type: "email", required: true, value: account?.email || "" }),
    field("Benutzername (falls abweichend)", "username", { value: account?.username || "" }),
    field("Passwort", "password", { type: "password", required: true }),
    el("div", { className: "row" }, imapHost, imapPort),
    el("div", { className: "row" }, smtpHost, smtpPort),
  ], {
    ok: "Verbinden",
    removeLabel: "Konto entfernen",
    remove: account && (async () => {
      await invoke("mail_account_delete");
      openUid = null;
      await openMail();
    }),
    submit: async ({ password, ...v }) => {
      await invoke("mail_account_save", {
        password,
        account: { ...v, username: v.username || v.email, imap_port: Number(v.imap_port), smtp_port: Number(v.smtp_port) },
      });
      openUid = null;
      await openMail();
    },
  });
}

$("#mail-refresh").onclick = async () => {
  if (await invoke("mail_account")) refreshMail();
};
$("#mail-settings").onclick = () => mailSetup().catch(toast);
$("#mail-compose").onclick = async () => {
  if (await invoke("mail_account")) compose();
  else mailSetup().catch(toast);
};

// ---------- Updates ----------

async function showUpdate(update) {
  // Einen offenen Dialog nie ersetzen, sonst gingen Eingaben verloren.
  while (dialog.open) await new Promise((done) => dialog.addEventListener("close", done, { once: true }));
  // Der Dialog läge sonst unter der KI-Ansicht.
  if (view === "ai") {
    await invoke("ai_hide");
    dialog.addEventListener("close", () => { if (view === "ai") showAi(currentAi); }, { once: true });
  }
  openDialog(`Onedesk ${update.version} ist verfügbar`, [
    el("p", { className: "message-text", textContent: update.notes }),
    el("p", { className: "hint", textContent: "Onedesk lädt die neue Version, installiert sie und startet neu. Deine Daten bleiben erhalten." }),
  ], {
    ok: "Installieren",
    busy: "Wird installiert …",
    cancelLabel: "Überspringen",
    lock: true,
    submit: async () => {
      await flushNote();
      await invoke("update_install");
    },
  });
}

$("#update-check").onclick = async (e) => {
  const button = e.currentTarget;
  button.disabled = true;
  try {
    const update = await invoke("update_check");
    if (update) await showUpdate(update);
    else toast("Onedesk ist aktuell.");
  } catch (error) {
    toast(error);
  } finally {
    button.disabled = false;
  }
};
window.__TAURI__.app.getVersion().then((v) => ($("#version").textContent = `Onedesk ${v}`)).catch(toast);

// Bei jedem Start suchen; Überspringen gilt nur bis zum nächsten Start. Ohne Internet still bleiben.
invoke("update_check").then((update) => update && showUpdate(update)).catch(() => {});

go("home").catch(toast);
