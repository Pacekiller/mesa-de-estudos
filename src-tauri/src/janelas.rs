//! Widgets em janela própria no app instalado (0.7.0, M5).
//!
//! Cada widget aberto em janela é uma janela `float-<chave>` sem moldura do sistema (a barra é
//! a do próprio widget), sem transparência e redimensionável, carregando `index.html?float=<chave>`.
//! A mesa continua aberta: o caso de uso é o leitor num monitor e a mesa no outro.
//!
//! Só o Rust cria janelas (o JavaScript não tem a permissão de criar). O estado de quais widgets
//! estão em janela e onde fica guardado no próprio dispositivo, pelo JavaScript (localStorage).

use serde::{Deserialize, Serialize};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, WebviewUrl, WebviewWindowBuilder, Window, WindowEvent};

/// No máximo quatro janelas de widget ao mesmo tempo.
pub const MAX: usize = 4;
const PREFIXO: &str = "float-";

/// Rótulo da janela de um widget; a chave segue o padrão das chaves da mesa.
pub fn rotulo(chave: &str) -> Result<String, String> {
  let ok = (6..=40).contains(&chave.len()) && chave.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit());
  if ok { Ok(format!("{PREFIXO}{chave}")) } else { Err("chave de widget inválida".into()) }
}

/// Chave do widget a partir do rótulo da janela.
pub fn chave_de(rotulo: &str) -> Option<&str> {
  rotulo.strip_prefix(PREFIXO)
}

/// Título da janela: o nome do widget e, no fim, a marca com a chave (usada pelo KWin para achar
/// a janela ao fixar por cima no KDE Wayland).
pub fn titulo(nome: &str, chave: &str) -> String {
  let nome: String = nome.chars().filter(|c| !c.is_control()).take(80).collect();
  format!("{} · Mesa de Estudos [{chave}]", if nome.trim().is_empty() { "Widget" } else { nome.trim() })
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Retangulo {
  pub x: f64,
  pub y: f64,
  pub w: f64,
  pub h: f64,
}

/// A posição guardada só vale se a janela cair (pelo menos a barra) dentro de um monitor
/// conectado; senão ela abre no lugar padrão (monitor desconectado, resolução mudou).
pub fn posicao_valida(x: f64, y: f64, w: f64, monitores: &[Retangulo]) -> bool {
  monitores.iter().any(|m| x + w.min(120.0) > m.x && x + 40.0 < m.x + m.w && y >= m.y - 4.0 && y + 32.0 < m.y + m.h)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Abrir {
  pub chave: String,
  pub nome: String,
  pub w: f64,
  pub h: f64,
  pub x: Option<f64>,
  pub y: Option<f64>,
  pub por_cima: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Ambiente {
  pub sistema: &'static str,
  pub wayland: bool,
  pub area: String,
}

/// Onde o app roda: o "fixar por cima" depende disso (no Wayland o app não decide sozinho).
pub fn ambiente() -> Ambiente {
  let sistema = if cfg!(windows) { "windows" } else if cfg!(target_os = "macos") { "macos" } else { "linux" };
  let wayland = cfg!(target_os = "linux")
    && (std::env::var("XDG_SESSION_TYPE").map(|v| v.eq_ignore_ascii_case("wayland")).unwrap_or(false) || std::env::var_os("WAYLAND_DISPLAY").is_some());
  Ambiente { sistema, wayland, area: std::env::var("XDG_CURRENT_DESKTOP").unwrap_or_default() }
}

fn monitores(app: &AppHandle) -> Vec<Retangulo> {
  app
    .available_monitors()
    .unwrap_or_default()
    .iter()
    .map(|m| {
      let f = m.scale_factor();
      let p = m.position().to_logical::<f64>(f);
      let s = m.size().to_logical::<f64>(f);
      Retangulo { x: p.x, y: p.y, w: s.width, h: s.height }
    })
    .collect()
}

pub fn abertas(app: &AppHandle) -> usize {
  app.webview_windows().keys().filter(|k| k.starts_with(PREFIXO)).count()
}

pub fn abrir(app: &AppHandle, a: Abrir) -> Result<(), String> {
  let rot = rotulo(&a.chave)?;
  if let Some(j) = app.get_webview_window(&rot) {
    let _ = j.unminimize();
    let _ = j.show();
    let _ = j.set_focus();
    return Ok(());
  }
  if abertas(app) >= MAX {
    return Err(format!("No máximo {MAX} widgets em janela ao mesmo tempo."));
  }
  let url = WebviewUrl::App(format!("index.html?float={}", a.chave).into());
  let w = a.w.clamp(240.0, 4000.0);
  let h = a.h.clamp(160.0, 3000.0);
  let mut b = WebviewWindowBuilder::new(app, &rot, url)
    .title(titulo(&a.nome, &a.chave))
    .decorations(false)
    .transparent(false)
    .resizable(true)
    .inner_size(w, h)
    .min_inner_size(240.0, 160.0)
    .always_on_top(a.por_cima)
    .focused(true);
  match (a.x, a.y) {
    (Some(x), Some(y)) if !ambiente().wayland && posicao_valida(x, y, w, &monitores(app)) => b = b.position(x, y),
    _ => b = b.center(),
  }
  b.build().map_err(|e| format!("Não foi possível abrir a janela: {e}"))?;
  atualizar_bandeja(app);
  Ok(())
}

/* ------------------------------------------------------- mesa escondida e bandeja */

const BANDEJA: &str = "mesa";

/// Ícone na bandeja do sistema: Mostrar a mesa, as janelas de widget abertas e Sair. Clicar no
/// ícone também traz a mesa. (Sem bandeja, como no GNOME sem extensão, a mesa não se esconde.)
pub fn bandeja(app: &AppHandle) -> tauri::Result<()> {
  let menu = menu_bandeja(app)?;
  let mut b = TrayIconBuilder::with_id(BANDEJA)
    .tooltip("Mesa de Estudos")
    .menu(&menu)
    .show_menu_on_left_click(false)
    .on_menu_event(|app, ev| {
      let id = ev.id().as_ref().to_string();
      if id == "mostrar" {
        mostrar_mesa(app);
      } else if id == "sair" {
        sair(app);
      } else if let Some(j) = app.get_webview_window(&id) {
        let _ = j.unminimize();
        let _ = j.show();
        let _ = j.set_focus();
      }
    })
    .on_tray_icon_event(|t, ev| {
      if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = ev {
        mostrar_mesa(t.app_handle());
      }
    });
  if let Some(i) = app.default_window_icon() {
    b = b.icon(i.clone());
  }
  b.build(app)?;
  Ok(())
}

fn menu_bandeja(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
  let menu = Menu::new(app)?;
  menu.append(&MenuItem::with_id(app, "mostrar", "Mostrar a mesa", true, None::<&str>)?)?;
  let mut janelas: Vec<_> = app.webview_windows().into_iter().filter(|(k, _)| k.starts_with(PREFIXO)).collect();
  janelas.sort_by(|a, b| a.0.cmp(&b.0));
  if !janelas.is_empty() {
    menu.append(&PredefinedMenuItem::separator(app)?)?;
    for (rot, j) in janelas {
      let t = j.title().unwrap_or_default();
      let nome = t.split(" · Mesa de Estudos").next().unwrap_or(&t).to_string();
      menu.append(&MenuItem::with_id(app, rot, nome, true, None::<&str>)?)?;
    }
  }
  menu.append(&PredefinedMenuItem::separator(app)?)?;
  menu.append(&MenuItem::with_id(app, "sair", "Sair", true, None::<&str>)?)?;
  Ok(menu)
}

pub fn atualizar_bandeja(app: &AppHandle) {
  if let (Some(t), Ok(m)) = (app.tray_by_id(BANDEJA), menu_bandeja(app)) {
    let _ = t.set_menu(Some(m));
  }
}

pub fn tem_bandeja(app: &AppHandle) -> bool {
  app.tray_by_id(BANDEJA).is_some()
}

pub fn mostrar_mesa(app: &AppHandle) {
  if let Some(m) = app.get_webview_window("main") {
    let _ = m.unminimize();
    let _ = m.show();
    let _ = m.set_focus();
  }
}

pub fn esconder_mesa(app: &AppHandle) -> Result<(), String> {
  if !tem_bandeja(app) {
    return Err("Este sistema não mostrou o ícone da Mesa na bandeja: sem ele não haveria como trazer a mesa de volta, então ela fica aberta.".into());
  }
  app.get_webview_window("main").ok_or("Mesa não encontrada.")?.hide().map_err(|e| e.to_string())
}

/// Sair: as janelas de widget gravam primeiro (o mesmo aviso de fechar a mesa).
pub fn sair(app: &AppHandle) {
  let _ = app.emit("mesa:sair", ());
  let app = app.clone();
  tauri::async_runtime::spawn(async move {
    tokio::time::sleep(std::time::Duration::from_millis(700)).await;
    app.exit(0);
  });
}

pub fn com_janela<T>(app: &AppHandle, chave: &str, f: impl FnOnce(tauri::WebviewWindow) -> tauri::Result<T>) -> Result<T, String> {
  let j = app.get_webview_window(&rotulo(chave)?).ok_or("A janela deste widget não está aberta.")?;
  f(j).map_err(|e| e.to_string())
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Geometria {
  pub x: f64,
  pub y: f64,
  pub w: f64,
  pub h: f64,
}

fn geometria(j: &Window) -> Option<Geometria> {
  let f = j.scale_factor().ok()?;
  let p = j.outer_position().ok()?.to_logical::<f64>(f);
  let s = j.inner_size().ok()?.to_logical::<f64>(f);
  Some(Geometria { x: p.x, y: p.y, w: s.width, h: s.height })
}

/// Eventos das janelas: a mesa principal, ao fechar, avisa as de widget (que gravam) e só então
/// encerra o app; a janela de widget fechada pelo sistema (Alt+F4) devolve o widget à mesa pelo
/// JavaScript dela; mover e redimensionar informa a janela, que guarda onde está.
pub fn evento(j: &Window, e: &WindowEvent) {
  let app = j.app_handle().clone();
  match e {
    WindowEvent::CloseRequested { api, .. } if j.label() == "main" => {
      if abertas(&app) == 0 {
        return;
      }
      api.prevent_close();
      sair(&app);
    }
    WindowEvent::CloseRequested { api, .. } if chave_de(j.label()).is_some() => {
      api.prevent_close();
      let rot = j.label().to_string();
      let _ = app.emit_to(&rot, "janela:fechar", ());
      // se o JavaScript da janela não responder (travou), fecha assim mesmo
      tauri::async_runtime::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_millis(2500)).await;
        if let Some(w) = app.get_webview_window(&rot) {
          let _ = w.destroy();
        }
      });
    }
    WindowEvent::Destroyed if chave_de(j.label()).is_some() => {
      atualizar_bandeja(&app);
      // a última janela fechou com a mesa escondida: a mesa volta (o app não fica invisível)
      let resta = app.webview_windows().keys().any(|k| k.starts_with(PREFIXO) && k != j.label());
      if !resta && app.get_webview_window("main").and_then(|m| m.is_visible().ok()) == Some(false) {
        mostrar_mesa(&app);
      }
    }
    WindowEvent::Moved(_) | WindowEvent::Resized(_) if chave_de(j.label()).is_some() => {
      if let Some(g) = geometria(j) {
        let _ = app.emit_to(j.label(), "janela:geometria", g);
      }
    }
    _ => {}
  }
}

pub fn tamanho(app: &AppHandle, chave: &str, w: f64, h: f64) -> Result<(), String> {
  com_janela(app, chave, |j| j.set_size(LogicalSize::new(w.clamp(240.0, 4000.0), h.clamp(160.0, 3000.0))))
}

pub fn mover(app: &AppHandle, chave: &str, x: f64, y: f64) -> Result<(), String> {
  com_janela(app, chave, |j| j.set_position(LogicalPosition::new(x, y)))
}

#[cfg(test)]
mod testes {
  use super::*;

  #[test]
  fn rotulo_so_com_chave_valida() {
    assert_eq!(rotulo("abc123def").unwrap(), "float-abc123def");
    assert!(rotulo("ABC123def").is_err());
    assert!(rotulo("abc").is_err());
    assert!(rotulo("../../x0000").is_err());
    assert_eq!(chave_de("float-abc123def"), Some("abc123def"));
    assert_eq!(chave_de("main"), None);
  }

  #[test]
  fn titulo_leva_a_marca_da_chave() {
    assert_eq!(titulo("PDF · Silva2020", "abc123def"), "PDF · Silva2020 · Mesa de Estudos [abc123def]");
    assert_eq!(titulo("  ", "abc123def"), "Widget · Mesa de Estudos [abc123def]");
    assert_eq!(titulo("a\nb", "abc123def"), "ab · Mesa de Estudos [abc123def]");
  }

  #[test]
  fn posicao_so_dentro_de_um_monitor() {
    let dois = [Retangulo { x: 0.0, y: 0.0, w: 1920.0, h: 1080.0 }, Retangulo { x: 1920.0, y: 0.0, w: 1280.0, h: 1024.0 }];
    assert!(posicao_valida(100.0, 100.0, 800.0, &dois));
    assert!(posicao_valida(2000.0, 50.0, 800.0, &dois), "segundo monitor");
    assert!(!posicao_valida(3300.0, 50.0, 800.0, &dois), "à direita de tudo");
    assert!(!posicao_valida(2000.0, 50.0, 800.0, &dois[..1]), "segundo monitor desconectado");
    assert!(!posicao_valida(100.0, 1070.0, 800.0, &dois[..1]), "barra abaixo da tela");
  }
}
