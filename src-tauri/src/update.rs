//! Updates über GitHub-Releases. Jede Version muss mit dem Schlüssel signiert sein,
//! dessen öffentlicher Teil in tauri.conf.json steht, sonst wird sie abgelehnt.

use serde::Serialize;
use tauri::AppHandle;
use tauri_plugin_updater::{Update, UpdaterExt};

#[derive(Serialize)]
pub struct Available {
    version: String,
    notes: String,
}

async fn find(app: &AppHandle) -> Result<Option<Update>, String> {
    let updater = app.updater().map_err(|e| format!("Update-Suche: {e}"))?;
    updater.check().await.map_err(|e| format!("Update-Suche fehlgeschlagen: {e}"))
}

#[tauri::command]
pub async fn update_check(app: AppHandle) -> Result<Option<Available>, String> {
    Ok(find(&app).await?.map(|u| Available {
        version: u.version.clone(),
        notes: u.body.clone().unwrap_or_default(),
    }))
}

/// Lädt, prüft und installiert die neueste Version und startet die App neu.
#[tauri::command]
pub async fn update_install(app: AppHandle) -> Result<(), String> {
    let update = find(&app).await?.ok_or("Onedesk ist schon aktuell.")?;
    update
        .download_and_install(|_, _| {}, || {})
        .await
        .map_err(|e| format!("Update fehlgeschlagen: {e}"))?;
    app.restart()
}
