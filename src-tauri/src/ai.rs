//! KI-Anbieter als eingebettete Webansichten. Jede Ansicht ist die echte Seite
//! des Anbieters; die Anmeldung bleibt im Speicher der App erhalten. Die Ansichten
//! haben keine Berechtigungen und erreichen die App-Funktionen nicht.

use std::sync::atomic::{AtomicU32, Ordering};

use tauri::{
    webview::{NewWindowResponse, WebviewBuilder},
    AppHandle, LogicalPosition, LogicalSize, Manager, Url, Webview, WebviewUrl, Window,
};

const PREFIX: &str = "ai-";
/// Höhe der eigenen Leisten über der KI-Ansicht (siehe styles.css).
static TOP: AtomicU32 = AtomicU32::new(104);

/// Auf dem Mac als Safari ausgeben (es ist dieselbe Engine), sonst lehnen manche Anmeldungen ab.
/// Unter Windows meldet sich WebView2 schon selbst als Edge.
#[cfg(target_os = "macos")]
const USER_AGENT: &str = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) \
AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";

fn url_of(provider: &str) -> Option<&'static str> {
    Some(match provider {
        "chatgpt" => "https://chatgpt.com/",
        "claude" => "https://claude.ai/",
        "gemini" => "https://gemini.google.com/app",
        "copilot" => "https://copilot.microsoft.com/",
        "perplexity" => "https://www.perplexity.ai/",
        _ => return None,
    })
}

fn bounds(window: &Window) -> tauri::Result<(LogicalPosition<f64>, LogicalSize<f64>)> {
    let size = window.inner_size()?.to_logical::<f64>(window.scale_factor()?);
    let top = f64::from(TOP.load(Ordering::Relaxed));
    Ok((
        LogicalPosition::new(0.0, top),
        LogicalSize::new(size.width, (size.height - top).max(0.0)),
    ))
}

fn ai_views(window: &Window) -> impl Iterator<Item = Webview> {
    window.webviews().into_iter().filter(|w| w.label().starts_with(PREFIX))
}

pub fn resize(window: &Window) {
    if let Ok((position, size)) = bounds(window) {
        for view in ai_views(window) {
            let _ = view.set_position(position);
            let _ = view.set_size(size);
        }
    }
}

fn main_window(app: &AppHandle) -> Result<Window, String> {
    app.get_window("main").ok_or_else(|| "Hauptfenster fehlt.".into())
}

#[tauri::command]
pub async fn ai_show(app: AppHandle, provider: String, top: u32) -> Result<(), String> {
    let url = url_of(&provider).ok_or("Unbekannter Anbieter.")?;
    let window = main_window(&app)?;
    let label = format!("{PREFIX}{provider}");
    TOP.store(top, Ordering::Relaxed);
    let mut found = false;
    for view in ai_views(&window) {
        if view.label() == label {
            found = true;
            view.show().map_err(|e| e.to_string())?;
            let _ = view.set_focus();
        } else {
            let _ = view.hide();
        }
    }
    if !found {
        let url: Url = url.parse().map_err(|_| "Ungültige Adresse.")?;
        let (position, size) = bounds(&window).map_err(|e| e.to_string())?;
        let builder = WebviewBuilder::new(label, WebviewUrl::External(url))
            // Anmeldefenster (z. B. "Mit Google anmelden") zulassen, nur über HTTPS.
            .on_new_window(|url, _| {
                if url.scheme() == "https" || url.as_str() == "about:blank" {
                    NewWindowResponse::Allow
                } else {
                    NewWindowResponse::Deny
                }
            });
        #[cfg(target_os = "macos")]
        let builder = builder.user_agent(USER_AGENT);
        window.add_child(builder, position, size).map_err(|e| e.to_string())?;
    }
    resize(&window);
    Ok(())
}

#[tauri::command]
pub async fn ai_hide(app: AppHandle) -> Result<(), String> {
    for view in ai_views(&main_window(&app)?) {
        view.hide().map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Lädt die Startseite des Anbieters neu.
#[tauri::command]
pub async fn ai_reload(app: AppHandle, provider: String) -> Result<(), String> {
    let url = url_of(&provider).ok_or("Unbekannter Anbieter.")?;
    if let Some(view) = app.get_webview(&format!("{PREFIX}{provider}")) {
        view.navigate(url.parse().map_err(|_| "Ungültige Adresse.")?).map_err(|e| e.to_string())?;
    }
    Ok(())
}
