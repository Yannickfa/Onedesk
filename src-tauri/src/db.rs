//! Lokale Datenbank für Notizen, Termine und Einstellungen.

use std::path::Path;
use std::sync::{Mutex, MutexGuard};

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use tauri::State;

pub struct Db(Mutex<Connection>);

#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct Note {
    pub id: Option<i64>,
    pub title: String,
    pub body: String,
    #[serde(default)]
    pub updated: i64,
}

#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct Event {
    pub id: Option<i64>,
    pub title: String,
    /// JJJJ-MM-TT
    pub date: String,
    /// HH:MM, leer = ganztägig
    pub start: String,
    pub end: String,
    pub location: String,
    pub notes: String,
}

fn text(e: rusqlite::Error) -> String {
    format!("Datenbankfehler: {e}")
}

impl Db {
    pub fn open(path: &Path) -> rusqlite::Result<Self> {
        Self::init(Connection::open(path)?)
    }

    fn init(c: Connection) -> rusqlite::Result<Self> {
        c.execute_batch(
            "CREATE TABLE IF NOT EXISTS notes(
                id INTEGER PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL,
                updated INTEGER NOT NULL);
             CREATE TABLE IF NOT EXISTS events(
                id INTEGER PRIMARY KEY, title TEXT NOT NULL, date TEXT NOT NULL,
                start TEXT NOT NULL, end TEXT NOT NULL, location TEXT NOT NULL,
                notes TEXT NOT NULL);
             CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);",
        )?;
        Ok(Self(Mutex::new(c)))
    }

    fn lock(&self) -> MutexGuard<'_, Connection> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn notes(&self, query: &str) -> Result<Vec<Note>, String> {
        let c = self.lock();
        // instr statt LIKE: % und _ in der Suche bleiben normale Zeichen.
        let mut s = c
            .prepare(
                "SELECT id,title,body,updated FROM notes
                 WHERE ?1='' OR instr(lower(title),lower(?1)) OR instr(lower(body),lower(?1))
                 ORDER BY updated DESC, id DESC",
            )
            .map_err(text)?;
        let rows = s
            .query_map([query], |r| {
                Ok(Note { id: r.get(0)?, title: r.get(1)?, body: r.get(2)?, updated: r.get(3)? })
            })
            .map_err(text)?;
        rows.collect::<Result<_, _>>().map_err(text)
    }

    pub fn save_note(&self, mut n: Note) -> Result<Note, String> {
        let c = self.lock();
        n.updated = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs() as i64)
            .unwrap_or(0);
        match n.id {
            Some(id) => {
                c.execute(
                    "UPDATE notes SET title=?1, body=?2, updated=?3 WHERE id=?4",
                    params![n.title, n.body, n.updated, id],
                )
                .map_err(text)?;
            }
            None => {
                c.execute(
                    "INSERT INTO notes(title,body,updated) VALUES(?1,?2,?3)",
                    params![n.title, n.body, n.updated],
                )
                .map_err(text)?;
                n.id = Some(c.last_insert_rowid());
            }
        }
        Ok(n)
    }

    pub fn delete_note(&self, id: i64) -> Result<(), String> {
        self.lock().execute("DELETE FROM notes WHERE id=?1", [id]).map(drop).map_err(text)
    }

    /// Termine im Zeitraum, beide Grenzen eingeschlossen.
    pub fn events(&self, from: &str, to: &str) -> Result<Vec<Event>, String> {
        let c = self.lock();
        let mut s = c
            .prepare(
                "SELECT id,title,date,start,end,location,notes FROM events
                 WHERE date BETWEEN ?1 AND ?2 ORDER BY date, start",
            )
            .map_err(text)?;
        let rows = s
            .query_map([from, to], |r| {
                Ok(Event {
                    id: r.get(0)?,
                    title: r.get(1)?,
                    date: r.get(2)?,
                    start: r.get(3)?,
                    end: r.get(4)?,
                    location: r.get(5)?,
                    notes: r.get(6)?,
                })
            })
            .map_err(text)?;
        rows.collect::<Result<_, _>>().map_err(text)
    }

    pub fn save_event(&self, mut e: Event) -> Result<Event, String> {
        if e.title.trim().is_empty() || e.date.is_empty() {
            return Err("Titel und Datum werden benötigt.".into());
        }
        if !e.start.is_empty() && !e.end.is_empty() && e.end < e.start {
            return Err("Das Ende liegt vor dem Beginn.".into());
        }
        let c = self.lock();
        match e.id {
            Some(id) => {
                c.execute(
                    "UPDATE events SET title=?1,date=?2,start=?3,end=?4,location=?5,notes=?6 WHERE id=?7",
                    params![e.title, e.date, e.start, e.end, e.location, e.notes, id],
                )
                .map_err(text)?;
            }
            None => {
                c.execute(
                    "INSERT INTO events(title,date,start,end,location,notes) VALUES(?1,?2,?3,?4,?5,?6)",
                    params![e.title, e.date, e.start, e.end, e.location, e.notes],
                )
                .map_err(text)?;
                e.id = Some(c.last_insert_rowid());
            }
        }
        Ok(e)
    }

    pub fn delete_event(&self, id: i64) -> Result<(), String> {
        self.lock().execute("DELETE FROM events WHERE id=?1", [id]).map(drop).map_err(text)
    }

    pub fn setting(&self, key: &str) -> Result<Option<String>, String> {
        self.lock()
            .query_row("SELECT value FROM settings WHERE key=?1", [key], |r| r.get(0))
            .optional()
            .map_err(text)
    }

    pub fn set_setting(&self, key: &str, value: &str) -> Result<(), String> {
        self.lock()
            .execute(
                "INSERT INTO settings(key,value) VALUES(?1,?2)
                 ON CONFLICT(key) DO UPDATE SET value=?2",
                [key, value],
            )
            .map(drop)
            .map_err(text)
    }

    pub fn remove_setting(&self, key: &str) -> Result<(), String> {
        self.lock().execute("DELETE FROM settings WHERE key=?1", [key]).map(drop).map_err(text)
    }
}

#[tauri::command]
pub fn notes_list(db: State<Db>, query: String) -> Result<Vec<Note>, String> {
    db.notes(&query)
}

#[tauri::command]
pub fn note_save(db: State<Db>, note: Note) -> Result<Note, String> {
    db.save_note(note)
}

#[tauri::command]
pub fn note_delete(db: State<Db>, id: i64) -> Result<(), String> {
    db.delete_note(id)
}

#[tauri::command]
pub fn events_list(db: State<Db>, from: String, to: String) -> Result<Vec<Event>, String> {
    db.events(&from, &to)
}

#[tauri::command]
pub fn event_save(db: State<Db>, event: Event) -> Result<Event, String> {
    db.save_event(event)
}

#[tauri::command]
pub fn event_delete(db: State<Db>, id: i64) -> Result<(), String> {
    db.delete_event(id)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn db() -> Db {
        Db::init(Connection::open_in_memory().unwrap()).unwrap()
    }

    #[test]
    fn notes_save_search_delete() {
        let db = db();
        let mut n = db
            .save_note(Note { id: None, title: "Einkauf".into(), body: "100% Saft".into(), updated: 0 })
            .unwrap();
        n.title = "Liste".into();
        db.save_note(n.clone()).unwrap();
        assert_eq!(db.notes("").unwrap().len(), 1);
        assert_eq!(db.notes("saft").unwrap()[0].title, "Liste");
        assert!(db.notes("_").unwrap().is_empty());
        db.delete_note(n.id.unwrap()).unwrap();
        assert!(db.notes("").unwrap().is_empty());
    }

    #[test]
    fn events_range_and_validation() {
        let db = db();
        let e = Event {
            id: None,
            title: "Zahnarzt".into(),
            date: "2027-01-10".into(),
            start: "09:00".into(),
            end: "10:00".into(),
            location: String::new(),
            notes: String::new(),
        };
        db.save_event(e.clone()).unwrap();
        assert_eq!(db.events("2027-01-01", "2027-01-31").unwrap().len(), 1);
        assert!(db.events("2027-02-01", "2027-02-28").unwrap().is_empty());
        assert!(db.save_event(Event { end: "08:00".into(), ..e.clone() }).is_err());
        assert!(db.save_event(Event { title: " ".into(), ..e }).is_err());
    }

    #[test]
    fn settings() {
        let db = db();
        db.set_setting("a", "1").unwrap();
        db.set_setting("a", "2").unwrap();
        assert_eq!(db.setting("a").unwrap().as_deref(), Some("2"));
        db.remove_setting("a").unwrap();
        assert_eq!(db.setting("a").unwrap(), None);
    }
}
