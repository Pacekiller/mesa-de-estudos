mod fontes;
mod google;
mod janelas;
mod kwin;
mod voz;

use tauri::Manager;
use tauri_plugin_dialog::DialogExt;

/// Contas e credenciais chegam do JavaScript; a autorização permanente nunca volta para ele.
/// Fontes instaladas no computador, para os temas (0.8.0). Fora da linha principal: ler as
/// pastas de fontes pode levar um instante.
#[tauri::command]
async fn fontes_sistema() -> Result<Vec<String>, String> {
  tauri::async_runtime::spawn_blocking(fontes::familias).await.map_err(|e| e.to_string())
}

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

/* ------------------------------------------------------------- salvar arquivo */

/// Nome sugerido seguro: sem pastas nem caracteres que algum sistema recusa.
fn nome_seguro(nome: &str) -> String {
  let limpo: String = nome.chars().map(|c| if c.is_control() || "<>:\"/\\|?*".contains(c) { '_' } else { c }).collect();
  let limpo = limpo.trim().trim_start_matches('.').to_string();
  if limpo.is_empty() { "arquivo".into() } else { limpo.chars().take(180).collect() }
}

/// "Salvar como" do sistema e grava os bytes recebidos (backup, exportações). Devolve o
/// caminho gravado, ou None se a pessoa cancelou.
#[tauri::command]
async fn arquivo_salvar(app: tauri::AppHandle, request: tauri::ipc::Request<'_>) -> Result<Option<String>, String> {
  let tauri::ipc::InvokeBody::Raw(dados) = request.body() else {
    return Err("conteúdo inválido".into());
  };
  let nome = request
    .headers()
    .get("x-nome")
    .and_then(|v| v.to_str().ok())
    .map(|v| url::form_urlencoded::parse(format!("n={v}").as_bytes()).next().map(|(_, n)| n.into_owned()).unwrap_or_default())
    .unwrap_or_default();
  let nome = nome_seguro(&nome);
  let mut dialogo = app.dialog().file().set_title("Salvar").set_file_name(&nome);
  if let Some((_, ext)) = nome.rsplit_once('.') {
    dialogo = dialogo.add_filter(ext.to_uppercase(), &[ext]);
  }
  let Some(destino) = dialogo.blocking_save_file() else { return Ok(None) };
  let caminho = destino.into_path().map_err(|e| format!("Caminho inválido: {e}"))?;
  tokio::fs::write(&caminho, dados).await.map_err(|e| format!("Não foi possível gravar {}: {e}", caminho.display()))?;
  Ok(Some(caminho.display().to_string()))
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
fn janela_esconder_mesa(app: tauri::AppHandle) -> Result<(), String> {
  janelas::esconder_mesa(&app)
}

#[tauri::command]
fn janela_mostrar_mesa(app: tauri::AppHandle) {
  janelas::mostrar_mesa(&app);
}

/// KDE Plasma com Wayland: "por cima" pelo script do KWin. Ok(true) quando o KWin confirmou.
#[tauri::command]
async fn janela_por_cima_kde(app: tauri::AppHandle, chave: String, ligar: bool) -> Result<bool, String> {
  janelas::rotulo(&chave)?;
  #[cfg(target_os = "linux")]
  {
    let pasta = app.path().app_data_dir().map_err(|e| e.to_string())?.join("kwin");
    kwin::dbus::por_cima(&pasta, &chave, ligar).await
  }
  #[cfg(not(target_os = "linux"))]
  {
    let _ = (app, ligar);
    Err("Só no KDE Plasma.".into())
  }
}

/// Reserva no KDE: regra de janela "Manter acima" (ligar) ou tirá-la, em ~/.config/kwinrulesrc.
/// Guarda uma cópia do arquivo antes da primeira mudança.
#[tauri::command]
async fn janela_regra_kde(chave: String, ligar: bool) -> Result<bool, String> {
  janelas::rotulo(&chave)?;
  #[cfg(target_os = "linux")]
  {
    let pasta = std::env::var_os("XDG_CONFIG_HOME")
      .map(std::path::PathBuf::from)
      .or_else(|| std::env::var_os("HOME").map(|h| std::path::PathBuf::from(h).join(".config")))
      .ok_or("Pasta de configuração não encontrada.")?;
    let arquivo = pasta.join("kwinrulesrc");
    let antes = std::fs::read_to_string(&arquivo).unwrap_or_default();
    let depois = if ligar { kwin::com_regra(&antes, &chave) } else { kwin::sem_regra(&antes, &chave) };
    if depois != antes {
      let copia = pasta.join("kwinrulesrc.mesa-de-estudos.bak");
      if !antes.is_empty() && !copia.exists() {
        std::fs::write(&copia, &antes).map_err(|e| e.to_string())?;
      }
      std::fs::write(&arquivo, &depois).map_err(|e| format!("Não foi possível gravar {}: {e}", arquivo.display()))?;
      kwin::dbus::reconfigurar().await?;
    }
    Ok(kwin::tem_regra(&depois, &chave))
  }
  #[cfg(not(target_os = "linux"))]
  {
    let _ = ligar;
    Err("Só no KDE Plasma.".into())
  }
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
    .plugin(tauri_plugin_opener::init())
    .manage(voz::Escolhidos::default())
    .setup(|app| {
      // Bandeja (0.7.0): sem ela (sistema sem bandeja), a mesa só não pode ser escondida.
      if let Err(e) = janelas::bandeja(app.handle()) {
        log::warn!("sem ícone na bandeja: {e}");
      }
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
      arquivo_salvar,
      fontes_sistema,
      janela_abrir,
      janela_fechar,
      janela_focar,
      janela_por_cima,
      janela_ambiente,
      janela_tamanho,
      janela_mover,
      janela_esconder_mesa,
      janela_mostrar_mesa,
      janela_por_cima_kde,
      janela_regra_kde
    ])
    .run(tauri::generate_context!())
    .expect("error while building tauri application");
}

#[cfg(test)]
mod testes {
  #[test]
  fn nome_seguro_sem_pastas() {
    assert_eq!(super::nome_seguro("mesa-de-estudos-2026-12-02.zip"), "mesa-de-estudos-2026-12-02.zip");
    assert_eq!(super::nome_seguro("../../etc/passwd"), "_.._etc_passwd");
    assert_eq!(super::nome_seguro("  "), "arquivo");
    assert_eq!(super::nome_seguro("a:b?.zip"), "a_b_.zip");
  }
}
