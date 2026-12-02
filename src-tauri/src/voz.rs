//! Importar a voz neural (Phonon 40M) de uma pasta, no app instalado.
//!
//! O WebView do Linux (WebKitGTK) não deixa a página escolher uma pasta inteira, então o
//! seletor de pastas nativo abre aqui. Só os arquivos da voz encontrados na pasta escolhida
//! (pt/, en/, voices/ e vozes.json) ficam liberados para leitura, e só até a próxima escolha.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

#[derive(Default)]
pub struct Escolhidos(pub Mutex<HashMap<String, PathBuf>>);

#[derive(serde::Serialize)]
pub struct Arquivo {
  /// Caminho dentro da pasta phonon/, como o app o guarda (ex.: "pt/model.q8.gguf").
  pub nome: String,
  pub tamanho: u64,
}

const DO_IDIOMA: [&str; 4] = ["config.json", "tokenizer.json", "model.q8.gguf", "default-voice.safetensors"];

/// O caminho de um arquivo da voz dentro de phonon/, procurando a partir de qualquer pasta de
/// cima (a pessoa pode escolher a phonon/, a .tts-model/ ou outra acima). `None` se não for da voz.
pub fn nome_da_voz(partes: &[&str]) -> Option<String> {
  for i in 0..partes.len() {
    let t = &partes[i..];
    let ok = match t {
      [l, f] if (*l == "pt" || *l == "en") && DO_IDIOMA.contains(f) => true,
      ["vozes.json"] => true,
      ["voices", f] => {
        f.ends_with(".safetensors")
          && f.len() > ".safetensors".len()
          && f.trim_end_matches(".safetensors").chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
      }
      _ => false,
    };
    if ok {
      return Some(t.join("/"));
    }
  }
  None
}

/// Arquivos da voz dentro de `raiz` (até 4 níveis abaixo dela).
pub fn procurar(raiz: &Path) -> HashMap<String, (PathBuf, u64)> {
  let mut achados = HashMap::new();
  let mut fila = vec![(raiz.to_path_buf(), 0usize)];
  while let Some((dir, nivel)) = fila.pop() {
    let Ok(itens) = std::fs::read_dir(&dir) else { continue };
    for item in itens.flatten() {
      let caminho = item.path();
      let Ok(meta) = std::fs::metadata(&caminho) else { continue };
      if meta.is_dir() {
        if nivel < 4 {
          fila.push((caminho, nivel + 1));
        }
      } else if meta.is_file() {
        let Ok(rel) = caminho.strip_prefix(raiz) else { continue };
        let partes: Vec<&str> = rel.iter().filter_map(|p| p.to_str()).collect();
        if let Some(nome) = nome_da_voz(&partes) {
          achados.entry(nome).or_insert((caminho.clone(), meta.len()));
        }
      }
    }
  }
  achados
}

#[cfg(test)]
mod testes {
  use super::*;

  #[test]
  fn reconhece_os_arquivos_da_voz() {
    assert_eq!(nome_da_voz(&["pt", "model.q8.gguf"]).as_deref(), Some("pt/model.q8.gguf"));
    assert_eq!(nome_da_voz(&["phonon", "en", "config.json"]).as_deref(), Some("en/config.json"));
    assert_eq!(nome_da_voz(&[".tts-model", "phonon", "vozes.json"]).as_deref(), Some("vozes.json"));
    assert_eq!(nome_da_voz(&["phonon", "voices", "_6Aslh2DxfmnRLmP.safetensors"]).as_deref(), Some("voices/_6Aslh2DxfmnRLmP.safetensors"));
  }

  #[test]
  fn recusa_o_resto() {
    assert_eq!(nome_da_voz(&["pt", "outro.txt"]), None);
    assert_eq!(nome_da_voz(&["de", "model.q8.gguf"]), None);
    assert_eq!(nome_da_voz(&["voices", "../x.safetensors"]), None);
    assert_eq!(nome_da_voz(&["voices", ".safetensors"]), None);
    assert_eq!(nome_da_voz(&["onnx", "tts.json"]), None);
  }

  #[test]
  fn procura_na_pasta_escolhida() {
    let raiz = std::env::temp_dir().join(format!("mesa-voz-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&raiz);
    for f in ["phonon/pt/model.q8.gguf", "phonon/voices/abc.safetensors", "phonon/vozes.json", "onnx/vocoder.onnx"] {
      let p = raiz.join(f);
      std::fs::create_dir_all(p.parent().unwrap()).unwrap();
      std::fs::write(&p, b"1234").unwrap();
    }
    let a = procurar(&raiz);
    let mut nomes: Vec<_> = a.keys().cloned().collect();
    nomes.sort();
    assert_eq!(nomes, vec!["pt/model.q8.gguf", "voices/abc.safetensors", "vozes.json"]);
    assert_eq!(a["vozes.json"].1, 4);
    std::fs::remove_dir_all(&raiz).unwrap();
  }
}
