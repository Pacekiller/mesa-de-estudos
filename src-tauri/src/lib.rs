mod google;
mod janelas;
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

/* ------------------------------------------------ widgets em janela (0.7.0, M5) */

#[tauri::command]
async fn janela_abrir(app: tauri::AppHandle, abrir: janelas::Abrir) -> Result<(), String> {
  janelas::abrir(&app, abrir)
}

/// Fecha a janela do widget (depois que o JavaScript dela gravou e avisou a mesa).
#[tauri::command]
async fn janela_fechar(app: tauri::AppHandle, chave: String) -> Result<(), String> {
  match janelas::com_janela(&app, &chave, |j| j.destroy()) {
    Err(e) if e.contains("não está aberta") => Ok(()),
    r => r,
  }
}

#[tauri::command]
async fn janela_focar(app: tauri::AppHandle, chave: String) -> Result<(), String> {
  janelas::com_janela(&app, &chave, |j| {
    let _ = j.unminimize();
    j.show()?;
    j.set_focus()
  })
}

/// Por cima das outras janelas. No Windows e no X11 o app decide; no Wayland é o compositor
/// (a resposta diz se funcionou de fato).
#[tauri::command]
async fn janela_por_cima(app: tauri::AppHandle, chave: String, ligar: bool) -> Result<bool, String> {
  janelas::com_janela(&app, &chave, |j| j.set_always_on_top(ligar))?;
  Ok(!janelas::ambiente().wayland)
}

#[tauri::command]
fn janela_ambiente() -> janelas::Ambiente {
  janelas::ambiente()
}

#[tauri::command]
async fn janela_tamanho(app: tauri::AppHandle, chave: String, w: f64, h: f64) -> Result<(), String> {
  janelas::tamanho(&app, &chave, w, h)
}

#[tauri::command]
async fn janela_mover(app: tauri::AppHandle, chave: String, x: f64, y: f64) -> Result<(), String> {
  janelas::mover(&app, &chave, x, y)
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
    .on_window_event(janelas::evento)
    .invoke_handler(tauri::generate_handler![
      google_sign_in,
      google_access_token,
      google_pick,
      google_status,
      google_sign_out,
      voz_escolher,
      voz_ler,
      janela_abrir,
      janela_fechar,
      janela_focar,
      janela_por_cima,
      janela_ambiente,
      janela_tamanho,
      janela_mover
    ])
    .run(tauri::generate_context!())
    .expect("error while building tauri application");
}
