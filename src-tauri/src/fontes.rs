//! Fontes instaladas no computador (0.8.0, M4: temas com fontes próprias).
//!
//! Ler a lista não precisa de administrador: o `fontdb` só lê as pastas de fontes do sistema
//! e do usuário (no Linux, /usr/share/fonts e ~/.local/share/fonts; no Windows,
//! C:\Windows\Fonts e a pasta de fontes do usuário). Nada é instalado nem alterado.

use std::collections::BTreeMap;

/// Nomes das famílias de fontes instaladas, sem repetição e em ordem alfabética.
pub fn familias() -> Vec<String> {
    let mut db = fontdb::Database::new();
    db.load_system_fonts();
    nomes(db.faces().flat_map(|f| f.families.iter().map(|(nome, _)| nome.clone())))
}

/// Limpa e ordena: tira vazios, nomes ocultos (começam com "."), os que não cabem no CSS e
/// as repetidas (sem diferenciar maiúsculas; fica a primeira grafia).
pub fn nomes(lista: impl Iterator<Item = String>) -> Vec<String> {
    let mut vistos = BTreeMap::new();
    for n in lista {
        let n = n.trim().to_string();
        if n.is_empty() || n.starts_with('.') || n.len() > 64 || n.contains(['"', '\\', ';', '{', '}', '<', '>']) {
            continue;
        }
        vistos.entry(n.to_lowercase()).or_insert(n);
    }
    vistos.into_values().collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn limpa_ordena_e_tira_repetidas() {
        let entrada = ["Noto Sans", "  Arial ", "", ".SF NS", "noto sans", "Noto Sans", "Mal\"vada"].map(String::from);
        assert_eq!(nomes(entrada.into_iter()), vec!["Arial", "Noto Sans"]);
    }

    #[test]
    fn le_as_fontes_do_sistema_sem_falhar() {
        // Num servidor sem fontes a lista pode vir vazia; o que importa é não falhar.
        let _ = familias();
    }
}
