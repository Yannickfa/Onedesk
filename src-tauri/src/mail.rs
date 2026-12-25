//! E-Mail über IMAP (Lesen) und SMTP (Senden), immer verschlüsselt.
//! Das Passwort liegt nur im Passwortspeicher des Systems, nie in der Datenbank.

use lettre::message::{header::ContentType, Mailbox};
use lettre::transport::smtp::authentication::Credentials;
use lettre::{Message, SmtpTransport, Transport};
use mail_parser::{Address, MessageParser};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State};

use crate::db::Db;

const SERVICE: &str = "app.onedesk.mail";
const ACCOUNT_KEY: &str = "mail_account";
const CACHE_KEY: &str = "mail_cache";

#[derive(Serialize, Deserialize, Clone)]
pub struct Account {
    pub email: String,
    pub username: String,
    pub imap_host: String,
    pub imap_port: u16,
    pub smtp_host: String,
    pub smtp_port: u16,
}

#[derive(Serialize, Deserialize, Debug)]
pub struct Summary {
    pub uid: u32,
    pub from: String,
    pub subject: String,
    pub date: i64,
    pub seen: bool,
}

#[derive(Serialize, Debug)]
pub struct Mail {
    pub from: String,
    pub reply_to: String,
    pub to: String,
    pub subject: String,
    pub date: i64,
    pub body: String,
}

fn entry(email: &str) -> Result<keyring::Entry, String> {
    keyring::Entry::new(SERVICE, email).map_err(|e| format!("Passwortspeicher: {e}"))
}

fn account(db: &Db) -> Result<Option<Account>, String> {
    Ok(db.setting(ACCOUNT_KEY)?.and_then(|s| serde_json::from_str(&s).ok()))
}

fn credentials(db: &Db) -> Result<(Account, String), String> {
    let a = account(db)?.ok_or("Noch kein E-Mail-Konto eingerichtet.")?;
    let password = entry(&a.email)?
        .get_password()
        .map_err(|e| format!("Passwort nicht im Passwortspeicher: {e}"))?;
    Ok((a, password))
}

type Session = imap::Session<imap::Connection>;

fn open_inbox(a: &Account, password: &str) -> Result<(Session, u32), String> {
    // 143 = STARTTLS (Pflicht), sonst TLS ab dem ersten Byte. Nie unverschlüsselt.
    let mode = if a.imap_port == 143 {
        imap::ConnectionMode::StartTls
    } else {
        imap::ConnectionMode::Tls
    };
    let client = imap::ClientBuilder::new(a.imap_host.as_str(), a.imap_port)
        .mode(mode)
        .connect()
        .map_err(|e| format!("Verbindung zu {} fehlgeschlagen: {e}", a.imap_host))?;
    let mut session = client
        .login(&a.username, password)
        .map_err(|(e, _)| format!("Anmeldung fehlgeschlagen: {e}"))?;
    let exists = session.select("INBOX").map_err(|e| format!("Posteingang: {e}"))?.exists;
    Ok((session, exists))
}

fn addresses(a: Option<&Address>, with_address: bool) -> String {
    let Some(a) = a else { return String::new() };
    a.iter()
        .filter_map(|x| match (x.name(), x.address()) {
            (Some(n), Some(m)) if with_address => Some(format!("{n} <{m}>")),
            (Some(n), _) => Some(n.to_string()),
            (None, Some(m)) => Some(m.to_string()),
            _ => None,
        })
        .collect::<Vec<_>>()
        .join(", ")
}

fn summary(uid: u32, seen: bool, header: &[u8]) -> Summary {
    let m = MessageParser::default().parse(header);
    let m = m.as_ref();
    Summary {
        uid,
        seen,
        from: addresses(m.and_then(|m| m.from()), false),
        subject: m.and_then(|m| m.subject()).unwrap_or_default().to_string(),
        date: m.and_then(|m| m.date()).map(|d| d.to_timestamp()).unwrap_or(0),
    }
}

fn parse_mail(raw: &[u8]) -> Result<Mail, String> {
    let m = MessageParser::default().parse(raw).ok_or("Die Mail ist nicht lesbar.")?;
    let first = |a: Option<&Address>| {
        a.and_then(|a| a.first()).and_then(|x| x.address()).unwrap_or_default().to_string()
    };
    let reply_to = Some(first(m.reply_to())).filter(|s| !s.is_empty()).unwrap_or_else(|| first(m.from()));
    Ok(Mail {
        from: addresses(m.from(), true),
        reply_to,
        to: addresses(m.to(), true),
        subject: m.subject().unwrap_or_default().to_string(),
        date: m.date().map(|d| d.to_timestamp()).unwrap_or(0),
        // body_text wandelt auch reine HTML-Mails in Text um.
        body: m.body_text(0).map(|b| b.into_owned()).unwrap_or_default(),
    })
}

fn fetch_list(a: &Account, password: &str) -> Result<Vec<Summary>, String> {
    let (mut session, exists) = open_inbox(a, password)?;
    let mut list = Vec::new();
    if exists > 0 {
        let range = format!("{}:{exists}", exists.saturating_sub(49).max(1));
        let fetches = session
            .fetch(range, "(UID FLAGS BODY.PEEK[HEADER.FIELDS (FROM SUBJECT DATE)])")
            .map_err(|e| format!("Abrufen fehlgeschlagen: {e}"))?;
        for f in fetches.iter() {
            if let Some(uid) = f.uid {
                let seen = f.flags().contains(&imap::types::Flag::Seen);
                list.push(summary(uid, seen, f.header().unwrap_or_default()));
            }
        }
    }
    list.reverse();
    let _ = session.logout();
    Ok(list)
}

/// Netzwerkzugriffe laufen abseits der Oberfläche.
async fn background<T: Send + 'static>(
    f: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn mail_account(db: State<Db>) -> Result<Option<Account>, String> {
    account(&db)
}

/// Prüft die Anmeldung, bevor etwas gespeichert wird.
#[tauri::command]
pub async fn mail_account_save(app: AppHandle, account: Account, password: String) -> Result<(), String> {
    background(move || {
        let (mut session, _) = open_inbox(&account, &password)?;
        let _ = session.logout();
        entry(&account.email)?
            .set_password(&password)
            .map_err(|e| format!("Passwortspeicher: {e}"))?;
        let db = app.state::<Db>();
        db.set_setting(ACCOUNT_KEY, &serde_json::to_string(&account).map_err(|e| e.to_string())?)?;
        db.remove_setting(CACHE_KEY)
    })
    .await
}

#[tauri::command]
pub fn mail_account_delete(db: State<Db>) -> Result<(), String> {
    if let Some(a) = account(&db)? {
        let _ = entry(&a.email)?.delete_credential();
    }
    db.remove_setting(ACCOUNT_KEY)?;
    db.remove_setting(CACHE_KEY)
}

/// Zuletzt geladene Liste, ohne Netzwerk (für die Startseite).
#[tauri::command]
pub fn mail_cached(db: State<Db>) -> Result<Vec<Summary>, String> {
    Ok(db.setting(CACHE_KEY)?.and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default())
}

#[tauri::command]
pub async fn mail_list(app: AppHandle) -> Result<Vec<Summary>, String> {
    background(move || {
        let db = app.state::<Db>();
        let (a, password) = credentials(&db)?;
        let list = fetch_list(&a, &password)?;
        db.set_setting(CACHE_KEY, &serde_json::to_string(&list).map_err(|e| e.to_string())?)?;
        Ok(list)
    })
    .await
}

#[tauri::command]
pub async fn mail_read(app: AppHandle, uid: u32) -> Result<Mail, String> {
    background(move || {
        let (a, password) = credentials(&app.state::<Db>())?;
        let (mut session, _) = open_inbox(&a, &password)?;
        let fetches = session
            .uid_fetch(uid.to_string(), "BODY[]")
            .map_err(|e| format!("Abrufen fehlgeschlagen: {e}"))?;
        let raw = fetches.iter().find_map(|f| f.body()).ok_or("Mail nicht gefunden.")?;
        let mail = parse_mail(raw);
        let _ = session.logout();
        mail
    })
    .await
}

fn build_message(from: &str, to: &str, subject: &str, body: String) -> Result<Message, String> {
    let mailbox = |s: &str| {
        s.trim().parse::<Mailbox>().map_err(|_| format!("Ungültige Adresse: {}", s.trim()))
    };
    let mut builder = Message::builder().from(mailbox(from)?).subject(subject);
    for recipient in to.split([',', ';']).filter(|s| !s.trim().is_empty()) {
        builder = builder.to(mailbox(recipient)?);
    }
    builder
        .header(ContentType::TEXT_PLAIN)
        .body(body)
        .map_err(|e| format!("Mail unvollständig: {e}"))
}

#[tauri::command]
pub async fn mail_send(app: AppHandle, to: String, subject: String, body: String) -> Result<(), String> {
    background(move || {
        let (a, password) = credentials(&app.state::<Db>())?;
        let message = build_message(&a.email, &to, &subject, body)?;
        // 465 = TLS ab dem ersten Byte, sonst STARTTLS (Pflicht).
        let builder = if a.smtp_port == 465 {
            SmtpTransport::relay(&a.smtp_host)
        } else {
            SmtpTransport::starttls_relay(&a.smtp_host)
        }
        .map_err(|e| format!("SMTP: {e}"))?;
        builder
            .port(a.smtp_port)
            .credentials(Credentials::new(a.username, password))
            .build()
            .send(&message)
            .map(drop)
            .map_err(|e| format!("Senden fehlgeschlagen: {e}"))
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    const RAW: &[u8] = b"From: =?UTF-8?Q?J=C3=BCrgen?= <j@example.com>\r\n\
To: a@example.com\r\nSubject: =?UTF-8?Q?Gr=C3=BC=C3=9Fe?=\r\n\
Date: Fri, 25 Dec 2026 10:00:00 +0000\r\nContent-Type: text/html; charset=utf-8\r\n\r\n\
<p>Hallo <b>Welt</b></p>";

    #[test]
    fn decodes_headers_and_html() {
        let s = summary(7, false, RAW);
        assert_eq!((s.from.as_str(), s.subject.as_str()), ("Jürgen", "Grüße"));
        let m = parse_mail(RAW).unwrap();
        assert_eq!(m.reply_to, "j@example.com");
        assert!(m.body.contains("Hallo Welt") && !m.body.contains("<b>"), "{}", m.body);
    }

    #[test]
    fn builds_messages() {
        assert!(build_message("a@example.com", "b@example.com; c@example.com,", "Hi", "x".into()).is_ok());
        assert!(build_message("a@example.com", "kaputt", "Hi", "x".into()).is_err());
        assert!(build_message("a@example.com", "", "Hi", "x".into()).is_err());
    }
}
