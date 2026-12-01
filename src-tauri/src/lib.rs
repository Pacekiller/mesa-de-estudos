mod google;

/// Contas e credenciais chegam do JavaScript; a autorização permanente nunca volta para ele.
#[tauri::command]
async fn google_sign_in(account: String, client_id: String, client_secret: String, scopes: Vec<String>) -> Result<google::Session, String> {
  google::sign_in(&google::Keyring, &google::Endpoints::default(), &account, &client_id, &client_secret, &scopes, |url| {
    open::that_detached(url).map_err(|e| format!("error: não foi possível abrir o navegador ({e})"))
  })
  .await
}

#[tauri::command]
async fn google_access_token(account: String, client_id: String, client_secret: String) -> Result<google::Session, String> {
  google::access_token(&google::Keyring, &google::Endpoints::default(), &account, &client_id, &client_secret).await
}

#[tauri::command]
async fn google_pick(account: String, client_id: String, client_secret: String) -> Result<google::Picked, String> {
  google::pick(&google::Endpoints::default(), &account, &client_id, &client_secret, "application/pdf", |url| {
    open::that_detached(url).map_err(|e| format!("error: não foi possível abrir o navegador ({e})"))
  })
  .await
}

#[tauri::command]
fn google_status(account: String) -> Result<Option<String>, String> {
  google::status(&google::Keyring, &account)
}

#[tauri::command]
async fn google_sign_out(account: String) -> Result<(), String> {
  google::sign_out(&google::Keyring, &google::Endpoints::default(), &account).await
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .setup(|app| {
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }
      Ok(())
    })
    .invoke_handler(tauri::generate_handler![google_sign_in, google_access_token, google_pick, google_status, google_sign_out])
    .run(tauri::generate_context!())
    .expect("error while building tauri application");
}
