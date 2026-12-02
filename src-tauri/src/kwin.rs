//! "Por cima" no KDE Plasma com Wayland (0.7.0, M5): lá o app não consegue se pôr acima das
//! outras janelas sozinho. Duas formas, nesta ordem:
//!
//! 1. Script do KWin: grava um script curto na pasta de dados do app, carrega pelo D-Bus
//!    (`org.kde.KWin`, `/Scripting`), roda e descarrega. O script liga `keepAbove` na janela
//!    cujo título leva a marca `[chave]` e confirma chamando o app pelo D-Bus de volta.
//! 2. Reserva, com confirmação da pessoa: uma regra "Manter acima" em `~/.config/kwinrulesrc`,
//!    sem tocar nas outras regras, e o KWin relê a configuração. Dá para remover depois.
//!
//! O texto do script e a edição do kwinrulesrc são funções puras, com testes.

/// Nome D-Bus do app enquanto espera a confirmação do script (um por processo).
pub fn nome_dbus() -> String {
  format!("io.github.pacekiller.MesaDeEstudos.p{}", std::process::id())
}
pub const OBJETO: &str = "/janelas";
pub const INTERFACE: &str = "io.github.pacekiller.MesaDeEstudos";

/// Script do KWin (Plasma 5 e 6) que liga ou desliga "manter acima" na janela da marca.
pub fn script(chave: &str, ligar: bool, nome_dbus: &str) -> String {
  format!(
    r#"// Mesa de Estudos: janela de widget por cima (gerado; pode apagar)
const marca = "[{chave}]";
const lista = workspace.windowList ? workspace.windowList() : workspace.clientList();
let achou = false;
for (const w of lista) {{
  if (w.caption && w.caption.indexOf(marca) >= 0) {{
    w.keepAbove = {ligar};
    achou = true;
  }}
}}
callDBus("{nome_dbus}", "{OBJETO}", "{INTERFACE}", "confirmar", "{chave}", achou);
"#
  )
}

pub fn nome_plugin(chave: &str) -> String {
  format!("mesa-por-cima-{chave}")
}

const GRUPO: &str = "mesa-de-estudos-";

/// Acrescenta (ou atualiza) a regra "Manter acima" da janela da chave, sem mexer nas outras.
pub fn com_regra(texto: &str, chave: &str) -> String {
  let id = format!("{GRUPO}{chave}");
  let mut ini = Ini::ler(&sem_regra(texto, chave));
  let mut regras = ini.lista("General", "rules");
  regras.push(id.clone());
  ini.definir("General", "rules", &regras.join(","));
  ini.definir("General", "count", &regras.len().to_string());
  ini.grupos.push((
    id,
    vec![
      ("Description".into(), Some(format!("Mesa de Estudos: janela de widget por cima ({chave})"))),
      ("above".into(), Some("true".into())),
      ("aboverule".into(), Some("2".into())),
      ("title".into(), Some(format!("[{chave}]"))),
      ("titlematch".into(), Some("2".into())),
      ("wmclasscomplete".into(), Some("false".into())),
      ("wmclassmatch".into(), Some("0".into())),
    ],
  ));
  ini.escrever()
}

/// Tira a regra da chave (se houver), sem mexer nas outras.
pub fn sem_regra(texto: &str, chave: &str) -> String {
  let id = format!("{GRUPO}{chave}");
  let mut ini = Ini::ler(texto);
  let antes = ini.grupos.len();
  ini.grupos.retain(|(g, _)| g != &id);
  let mut regras = ini.lista("General", "rules");
  let tinha = regras.iter().any(|r| r == &id);
  if !tinha && antes == ini.grupos.len() {
    return texto.to_string();
  }
  regras.retain(|r| r != &id);
  ini.definir("General", "rules", &regras.join(","));
  ini.definir("General", "count", &regras.len().to_string());
  ini.escrever()
}

pub fn tem_regra(texto: &str, chave: &str) -> bool {
  Ini::ler(texto).grupos.iter().any(|(g, _)| g == &format!("{GRUPO}{chave}"))
}

/// INI simples do KDE, preservando a ordem dos grupos e das chaves (e as linhas antes do
/// primeiro grupo). Linha que não é `chave=valor` (comentário) fica como está (valor None).
type Grupo = (String, Vec<(String, Option<String>)>);
struct Ini {
  topo: Vec<String>,
  grupos: Vec<Grupo>,
}

impl Ini {
  fn ler(texto: &str) -> Ini {
    let mut ini = Ini { topo: vec![], grupos: vec![] };
    for linha in texto.lines() {
      let t = linha.trim();
      if t.starts_with('[') && t.ends_with(']') {
        ini.grupos.push((t[1..t.len() - 1].to_string(), vec![]));
      } else if let Some((_, chaves)) = ini.grupos.last_mut() {
        if let Some((k, v)) = linha.split_once('=') {
          chaves.push((k.to_string(), Some(v.to_string())));
        } else if !t.is_empty() {
          chaves.push((linha.to_string(), None));
        }
      } else {
        ini.topo.push(linha.to_string());
      }
    }
    ini
  }

  fn lista(&self, grupo: &str, chave: &str) -> Vec<String> {
    self
      .grupos
      .iter()
      .find(|(g, _)| g == grupo)
      .and_then(|(_, c)| c.iter().find(|(k, v)| k == chave && v.is_some()))
      .and_then(|(_, v)| v.as_deref())
      .map(|v| v.split(',').map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).collect())
      .unwrap_or_default()
  }

  fn definir(&mut self, grupo: &str, chave: &str, valor: &str) {
    if !self.grupos.iter().any(|(g, _)| g == grupo) {
      self.grupos.insert(0, (grupo.to_string(), vec![]));
    }
    let (_, c) = self.grupos.iter_mut().find(|(g, _)| g == grupo).unwrap();
    match c.iter_mut().find(|(k, v)| k == chave && v.is_some()) {
      Some(par) => par.1 = Some(valor.to_string()),
      None => c.push((chave.to_string(), Some(valor.to_string()))),
    }
  }

  fn escrever(&self) -> String {
    let mut s = String::new();
    for l in &self.topo {
      s.push_str(l);
      s.push('\n');
    }
    for (i, (g, chaves)) in self.grupos.iter().enumerate() {
      if (i > 0 || !self.topo.is_empty()) && !s.ends_with("\n\n") && !s.is_empty() {
        s.push('\n');
      }
      s.push_str(&format!("[{g}]\n"));
      for (k, v) in chaves {
        match v {
          Some(v) => s.push_str(&format!("{k}={v}")),
          None => s.push_str(k),
        }
        s.push('\n');
      }
    }
    s
  }
}

#[cfg(target_os = "linux")]
pub mod dbus {
  use super::*;
  use std::time::Duration;

  struct Confirma(tokio::sync::mpsc::UnboundedSender<(String, bool)>);

  #[zbus::interface(name = "io.github.pacekiller.MesaDeEstudos")]
  impl Confirma {
    fn confirmar(&self, chave: String, achou: bool) {
      let _ = self.0.send((chave, achou));
    }
  }

  /// Roda o script e espera a confirmação. Ok(true): a janela foi achada e ajustada.
  pub async fn por_cima(pasta: &std::path::Path, chave: &str, ligar: bool) -> Result<bool, String> {
    let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel();
    let nome = nome_dbus();
    let conexao = zbus::connection::Builder::session()
      .and_then(|b| b.name(nome.as_str()))
      .and_then(|b| b.serve_at(OBJETO, Confirma(tx)))
      .map_err(|e| format!("D-Bus indisponível: {e}"))?
      .build()
      .await
      .map_err(|e| format!("D-Bus indisponível: {e}"))?;

    std::fs::create_dir_all(pasta).map_err(|e| e.to_string())?;
    let arquivo = pasta.join(format!("{}.js", nome_plugin(chave)));
    std::fs::write(&arquivo, script(chave, ligar, &nome)).map_err(|e| e.to_string())?;
    let plugin = nome_plugin(chave);
    let caminho = arquivo.to_string_lossy().to_string();

    // descarrega um anterior com o mesmo nome (ficou de uma vez em que o app fechou no meio)
    let _ = conexao.call_method(Some("org.kde.KWin"), "/Scripting", Some("org.kde.kwin.Scripting"), "unloadScript", &(plugin.as_str(),)).await;
    let resposta = conexao
      .call_method(Some("org.kde.KWin"), "/Scripting", Some("org.kde.kwin.Scripting"), "loadScript", &(caminho.as_str(), plugin.as_str()))
      .await
      .map_err(|e| format!("O KWin não aceitou o script: {e}"))?;
    let id: i32 = resposta.body().deserialize().map_err(|e| e.to_string())?;
    if id < 0 {
      return Err("O KWin não carregou o script.".into());
    }
    // Plasma 6: /Scripting/Script<id>; Plasma 5: /<id>
    let mut rodou = false;
    for obj in [format!("/Scripting/Script{id}"), format!("/{id}")] {
      if conexao.call_method(Some("org.kde.KWin"), obj.as_str(), Some("org.kde.kwin.Script"), "run", &()).await.is_ok() {
        rodou = true;
        break;
      }
    }
    let achou = if rodou {
      tokio::time::timeout(Duration::from_millis(1500), async {
        while let Some((c, a)) = rx.recv().await {
          if c == chave {
            return a;
          }
        }
        false
      })
      .await
      .unwrap_or(false)
    } else {
      false
    };
    let _ = conexao.call_method(Some("org.kde.KWin"), "/Scripting", Some("org.kde.kwin.Scripting"), "unloadScript", &(plugin.as_str(),)).await;
    let _ = std::fs::remove_file(&arquivo);
    Ok(achou)
  }

  /// O KWin relê as regras de janela.
  pub async fn reconfigurar() -> Result<(), String> {
    let c = zbus::Connection::session().await.map_err(|e| e.to_string())?;
    c.call_method(Some("org.kde.KWin"), "/KWin", Some("org.kde.KWin"), "reconfigure", &())
      .await
      .map_err(|e| format!("O KWin não releu as regras: {e}"))?;
    Ok(())
  }
}

#[cfg(test)]
mod testes {
  use super::*;

  #[test]
  fn script_liga_pela_marca_e_confirma() {
    let s = script("abc123def", true, "io.x.p1");
    assert!(s.contains(r#"const marca = "[abc123def]";"#));
    assert!(s.contains("w.keepAbove = true;"));
    assert!(s.contains("workspace.windowList ? workspace.windowList() : workspace.clientList()"));
    assert!(s.contains(r#"callDBus("io.x.p1", "/janelas", "io.github.pacekiller.MesaDeEstudos", "confirmar", "abc123def", achou);"#));
    assert!(script("abc123def", false, "x").contains("w.keepAbove = false;"));
  }

  const EXISTENTE: &str = "[General]\ncount=2\nrules=1a2b,3c4d\n\n[1a2b]\nDescription=Firefox\nwmclass=firefox\nwmclassmatch=1\n\n[3c4d]\nDescription=Terminal por cima\nabove=true\naboverule=3\n";

  #[test]
  fn regra_entra_sem_mexer_nas_outras() {
    let t = com_regra(EXISTENTE, "abc123def");
    assert!(t.contains("count=3\n"));
    assert!(t.contains("rules=1a2b,3c4d,mesa-de-estudos-abc123def\n"));
    assert!(t.contains("[1a2b]\nDescription=Firefox\nwmclass=firefox\nwmclassmatch=1\n"));
    assert!(t.contains("[3c4d]\nDescription=Terminal por cima\nabove=true\naboverule=3\n"));
    assert!(t.contains("[mesa-de-estudos-abc123def]\nDescription=Mesa de Estudos: janela de widget por cima (abc123def)\nabove=true\naboverule=2\ntitle=[abc123def]\ntitlematch=2\n"));
    assert!(tem_regra(&t, "abc123def"));
    // de novo: não duplica
    let t2 = com_regra(&t, "abc123def");
    assert_eq!(t2.matches("[mesa-de-estudos-abc123def]").count(), 1);
    assert!(t2.contains("count=3\n"));
  }

  #[test]
  fn tirar_a_regra_devolve_o_resto_igual() {
    let t = sem_regra(&com_regra(EXISTENTE, "abc123def"), "abc123def");
    assert!(!tem_regra(&t, "abc123def"));
    assert!(t.contains("count=2\nrules=1a2b,3c4d\n"));
    assert!(t.contains("[3c4d]\nDescription=Terminal por cima\nabove=true\naboverule=3\n"));
    assert_eq!(sem_regra(EXISTENTE, "naoexiste1"), EXISTENTE, "sem a regra, o arquivo fica igual");
  }

  #[test]
  fn arquivo_vazio_ganha_general() {
    let t = com_regra("", "abc123def");
    assert!(t.starts_with("[General]\nrules=mesa-de-estudos-abc123def\ncount=1\n"), "{t}");
    assert!(tem_regra(&t, "abc123def"));
  }
}
