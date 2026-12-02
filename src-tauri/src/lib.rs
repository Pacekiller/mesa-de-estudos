mod google;
mod voz;

use tauri_plugin_dialog::DialogExt;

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

/// Seletor de pastas nativo: devolve os arquivos da voz achados na pasta escolhida (vazio se a
/// pessoa cancelou). Só eles ficam liberados para `voz_ler`.
#[tauri::command]
async fn voz_escolher(app: tauri::AppHandle, estado: tauri::State<'_, voz::Escolhidos>) -> Result<Vec<voz::Arquivo>, String> {
  let pasta = app.dialog().file().set_title("Escolha a pasta phonon da voz neural").blocking_pick_folder();
  let Some(pasta) = pasta else { return Ok(vec![]) };
  let raiz = pasta.into_path().map_err(|e| format!("Pasta inválida: {e}"))?;
  let achados = voz::procurar(&raiz);
  let mut lista: Vec<voz::Arquivo> = achados.iter().map(|(n, (_, t))| voz::Arquivo { nome: n.clone(), tamanho: *t }).collect();
  lista.sort_by(|a, b| a.nome.cmp(&b.nome));
  *estado.0.lock().map_err(|_| "estado da voz indisponível".to_string())? = achados.into_iter().map(|(n, (c, _))| (n, c)).collect();
  Ok(lista)
}

/// Lê um dos arquivos liberados pela última escolha, em bytes (sem passar por JSON).
#[tauri::command]
async fn voz_ler(nome: String, estado: tauri::State<'_, voz::Escolhidos>) -> Result<tauri::ipc::Response, String> {
  let caminho = estado.0.lock().map_err(|_| "estado da voz indisponível".to_string())?.get(&nome).cloned();
  let Some(caminho) = caminho else { return Err(format!("{nome} não foi escolhido")) };
  let dados = tokio::fs::read(&caminho).await.map_err(|e| format!("Não foi possível ler {nome}: {e}"))?;
  Ok(tauri::ipc::Response::new(dados))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .plugin(tauri_plugin_dialog::init())
    .manage(voz::Escolhidos::default())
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
    .invoke_handler(tauri::generate_handler![google_sign_in, google_access_token, google_pick, google_status, google_sign_out, voz_escolher, voz_ler])
    .run(tauri::generate_context!())
    .expect("error while building tauri application");
}
