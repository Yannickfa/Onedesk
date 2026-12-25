mod ai;
mod db;
mod mail;
mod update;

use tauri::Manager;

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            app.manage(db::Db::open(&dir.join("onedesk.db"))?);
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::Resized(_) = event {
                ai::resize(window);
            }
        })
        .invoke_handler(tauri::generate_handler![
            db::notes_list,
            db::note_save,
            db::note_delete,
            db::events_list,
            db::event_save,
            db::event_delete,
            mail::mail_account,
            mail::mail_account_save,
            mail::mail_account_delete,
            mail::mail_cached,
            mail::mail_list,
            mail::mail_read,
            mail::mail_send,
            ai::ai_show,
            ai::ai_hide,
            ai::ai_reload,
            update::update_check,
            update::update_install,
        ])
        .run(tauri::generate_context!())
        .expect("Onedesk konnte nicht gestartet werden");
}
