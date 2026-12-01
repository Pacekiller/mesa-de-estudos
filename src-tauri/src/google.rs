//! Conexão com o Google no app instalado (etapa 5, fase 3).
//!
//! Fluxo recomendado pelo Google para apps de computador: o navegador do sistema abre a tela
//! de consentimento, o Google devolve um código para um endereço local temporário
//! (http://127.0.0.1:<porta>) e o app troca o código por tokens, com PKCE.
//!
//! A autorização permanente (refresh token) fica só no cofre de senhas do sistema
//! (Secret Service no Linux, Credential Manager no Windows, Keychain no macOS) e nunca vai
//! para o JavaScript nem para o servidor da Mesa. O JavaScript recebe apenas o token de
//! acesso, que vale cerca de 1 hora.
//!
//! Erros voltam como texto com um código no início, que a interface traduz:
//!   not-connected  nenhuma conta Google ligada a esta conta da Mesa neste dispositivo
//!   expired        a autorização venceu ou foi revogada (modo Teste: cerca de 7 dias)
//!   denied         a pessoa recusou na tela do Google
//!   timeout        a tela do Google não foi concluída a tempo
//!   offline        sem rede para falar com o Google
//!   error          qualquer outro problema (a mensagem segue depois de ": ")

use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use rand::{Rng, distr::Alphanumeric};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

/// Nome do serviço no cofre de senhas.
pub const SERVICE: &str = "io.github.pacekiller.mesa-de-estudos";
/// Tempo máximo para a pessoa concluir a tela do Google.
const SIGN_IN_TIMEOUT: Duration = Duration::from_secs(300);

/// Endereços do Google (trocados nos testes).
pub struct Endpoints {
    pub auth: String,
    pub token: String,
    pub revoke: String,
}

impl Default for Endpoints {
    fn default() -> Self {
        Self {
            auth: "https://accounts.google.com/o/oauth2/v2/auth".into(),
            token: "https://oauth2.googleapis.com/token".into(),
            revoke: "https://oauth2.googleapis.com/revoke".into(),
        }
    }
}

/// Onde a autorização permanente fica guardada.
pub trait SecretStore: Send + Sync {
    fn get(&self, account: &str) -> Result<Option<String>, String>;
    fn set(&self, account: &str, value: &str) -> Result<(), String>;
    fn delete(&self, account: &str) -> Result<(), String>;
}

/// Cofre de senhas do sistema operacional.
pub struct Keyring;

impl Keyring {
    fn entry(account: &str) -> Result<keyring::Entry, String> {
        keyring::Entry::new(SERVICE, &format!("google:{account}")).map_err(|e| format!("error: cofre de senhas indisponível ({e})"))
    }
}

impl SecretStore for Keyring {
    fn get(&self, account: &str) -> Result<Option<String>, String> {
        match Self::entry(account)?.get_password() {
            Ok(v) => Ok(Some(v)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(format!("error: cofre de senhas indisponível ({e})")),
        }
    }
    fn set(&self, account: &str, value: &str) -> Result<(), String> {
        Self::entry(account)?.set_password(value).map_err(|e| format!("error: não foi possível guardar no cofre de senhas ({e})"))
    }
    fn delete(&self, account: &str) -> Result<(), String> {
        match Self::entry(account)?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(format!("error: não foi possível apagar do cofre de senhas ({e})")),
        }
    }
}

/// O que o JavaScript recebe: o token de acesso (curto) e para quem ele vale.
#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Session {
    pub access_token: String,
    /// Fim da validade, em milissegundos desde 1970.
    pub expires_at: u64,
    pub scope: String,
    pub email: String,
}

/// O que fica no cofre.
#[derive(Serialize, Deserialize)]
struct Stored {
    refresh: String,
    email: String,
}

#[derive(Deserialize)]
struct TokenResponse {
    access_token: String,
    expires_in: u64,
    refresh_token: Option<String>,
    scope: Option<String>,
    id_token: Option<String>,
}

#[derive(Deserialize)]
struct TokenError {
    error: String,
    error_description: Option<String>,
}

/// Conta da Mesa: só [a-z0-9], como as chaves do servidor.
fn check_account(account: &str) -> Result<(), String> {
    if account.is_empty() || account.len() > 40 || !account.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit()) {
        return Err("error: conta inválida".into());
    }
    Ok(())
}

fn random(n: usize) -> String {
    rand::rng().sample_iter(&Alphanumeric).take(n).map(char::from).collect()
}

/// Par PKCE: o verificador fica com o app; o desafio vai na URL.
pub fn pkce() -> (String, String) {
    let verifier = random(64);
    let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
    (verifier, challenge)
}

pub fn auth_url(ep: &Endpoints, client_id: &str, redirect: &str, scopes: &[String], challenge: &str, state: &str) -> String {
    let mut u = url::Url::parse(&ep.auth).expect("endereço de autorização válido");
    u.query_pairs_mut()
        .append_pair("client_id", client_id)
        .append_pair("redirect_uri", redirect)
        .append_pair("response_type", "code")
        .append_pair("scope", &scopes.join(" "))
        .append_pair("code_challenge", challenge)
        .append_pair("code_challenge_method", "S256")
        .append_pair("state", state)
        // offline + consent: o Google devolve a autorização permanente (refresh token).
        .append_pair("access_type", "offline")
        .append_pair("prompt", "consent");
    u.to_string()
}

/// O que o Google devolve ao endereço local.
#[derive(Debug, PartialEq)]
pub struct Callback {
    pub code: String,
    pub state: String,
    /// Seletor do Drive (trigger_onepick): ids dos arquivos escolhidos.
    pub picked: Vec<String>,
}

/// Lê a primeira linha do pedido que o navegador faz ao endereço local.
/// Devolve Ok(None) para pedidos que não são o retorno (ex.: /favicon.ico).
pub fn parse_callback(request_line: &str) -> Result<Option<Callback>, String> {
    let path = request_line.split_whitespace().nth(1).unwrap_or("");
    if !path.starts_with("/?") && path != "/" {
        return Ok(None);
    }
    let u = url::Url::parse(&format!("http://127.0.0.1{path}")).map_err(|_| "error: retorno inválido do Google".to_string())?;
    let mut code = None;
    let mut state = None;
    let mut error = None;
    let mut picked = Vec::new();
    for (k, v) in u.query_pairs() {
        match k.as_ref() {
            "code" => code = Some(v.into_owned()),
            "state" => state = Some(v.into_owned()),
            "error" => error = Some(v.into_owned()),
            "picked_file_ids" => picked = v.split(',').map(str::trim).filter(|s| !s.is_empty()).map(str::to_string).collect(),
            _ => {}
        }
    }
    if let Some(e) = error {
        return Err(if e == "access_denied" { "denied".into() } else { format!("error: {e}") });
    }
    match (code, state) {
        (Some(code), Some(state)) => Ok(Some(Callback { code, state, picked })),
        _ => Ok(None),
    }
}

/// E-mail da conta Google, lido do id_token (só para mostrar; não é usado para autorizar).
pub fn email_from_id_token(id_token: &str) -> String {
    let Some(payload) = id_token.split('.').nth(1) else { return String::new() };
    let Ok(bytes) = URL_SAFE_NO_PAD.decode(payload.trim_end_matches('=')) else { return String::new() };
    serde_json::from_slice::<serde_json::Value>(&bytes)
        .ok()
        .and_then(|v| v.get("email").and_then(|e| e.as_str()).map(str::to_string))
        .unwrap_or_default()
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

fn http() -> reqwest::Client {
    reqwest::Client::builder().timeout(Duration::from_secs(20)).build().expect("cliente HTTP")
}

/// Chama o endpoint de token e traduz os erros.
async fn token_call(ep: &Endpoints, form: &[(&str, &str)]) -> Result<TokenResponse, String> {
    let res = http().post(&ep.token).form(form).send().await.map_err(|e| format!("offline: {e}"))?;
    let status = res.status();
    let body = res.text().await.map_err(|e| format!("offline: {e}"))?;
    if status.is_success() {
        return serde_json::from_str(&body).map_err(|e| format!("error: resposta inesperada do Google ({e})"));
    }
    let err: TokenError = serde_json::from_str(&body).unwrap_or(TokenError { error: format!("http {status}"), error_description: None });
    if err.error == "invalid_grant" {
        return Err("expired".into());
    }
    Err(format!("error: {}{}", err.error, err.error_description.map(|d| format!(" ({d})")).unwrap_or_default()))
}

const PAGE_OK: &str = "<!doctype html><meta charset=utf-8><title>Mesa de Estudos</title><body style=\"font:16px system-ui;padding:40px\"><h2>Conta Google conectada.</h2><p>Pode fechar esta aba e voltar para a Mesa de Estudos.</p>";
const PAGE_FAIL: &str = "<!doctype html><meta charset=utf-8><title>Mesa de Estudos</title><body style=\"font:16px system-ui;padding:40px\"><h2>A conexão não foi concluída.</h2><p>Volte para a Mesa de Estudos e tente de novo.</p>";

async fn respond(sock: &mut tokio::net::TcpStream, status: &str, body: &str) {
    let msg = format!("HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len());
    let _ = sock.write_all(msg.as_bytes()).await;
    let _ = sock.shutdown().await;
}

/// Espera o navegador voltar ao endereço local com o código.
async fn wait_for_code(listener: &TcpListener, expected_state: &str) -> Result<Callback, String> {
    loop {
        let (mut sock, _) = listener.accept().await.map_err(|e| format!("error: {e}"))?;
        let mut buf = vec![0u8; 8192];
        let n = tokio::time::timeout(Duration::from_secs(10), sock.read(&mut buf)).await.map_err(|_| "timeout".to_string())?.unwrap_or(0);
        let text = String::from_utf8_lossy(&buf[..n]);
        let line = text.lines().next().unwrap_or("");
        match parse_callback(line) {
            Ok(None) => respond(&mut sock, "404 Not Found", "").await,
            Ok(Some(cb)) => {
                if cb.state != expected_state {
                    respond(&mut sock, "400 Bad Request", PAGE_FAIL).await;
                    return Err("error: retorno do Google não confere (state)".into());
                }
                respond(&mut sock, "200 OK", PAGE_OK).await;
                return Ok(cb);
            }
            Err(e) => {
                respond(&mut sock, "200 OK", PAGE_FAIL).await;
                return Err(e);
            }
        }
    }
}

/// Conecta uma conta Google à conta `account` da Mesa neste dispositivo.
/// `open` abre a URL no navegador do sistema.
pub async fn sign_in<F>(
    store: &dyn SecretStore,
    ep: &Endpoints,
    account: &str,
    client_id: &str,
    client_secret: &str,
    scopes: &[String],
    open: F,
) -> Result<Session, String>
where
    F: FnOnce(&str) -> Result<(), String>,
{
    check_account(account)?;
    let listener = TcpListener::bind("127.0.0.1:0").await.map_err(|e| format!("error: {e}"))?;
    let port = listener.local_addr().map_err(|e| format!("error: {e}"))?.port();
    let redirect = format!("http://127.0.0.1:{port}");
    let (verifier, challenge) = pkce();
    let state = random(24);
    open(&auth_url(ep, client_id, &redirect, scopes, &challenge, &state))?;
    let code = tokio::time::timeout(SIGN_IN_TIMEOUT, wait_for_code(&listener, &state)).await.map_err(|_| "timeout".to_string())??.code;
    drop(listener);
    let t = token_call(
        ep,
        &[
            ("code", code.as_str()),
            ("client_id", client_id),
            ("client_secret", client_secret),
            ("redirect_uri", redirect.as_str()),
            ("grant_type", "authorization_code"),
            ("code_verifier", verifier.as_str()),
        ],
    )
    .await?;
    let refresh = t.refresh_token.clone().ok_or("error: o Google não devolveu a autorização permanente")?;
    let email = t.id_token.as_deref().map(email_from_id_token).unwrap_or_default();
    let stored = serde_json::to_string(&Stored { refresh, email: email.clone() }).map_err(|e| format!("error: {e}"))?;
    store.set(account, &stored)?;
    Ok(Session { access_token: t.access_token, expires_at: now_ms() + t.expires_in * 1000, scope: t.scope.unwrap_or_default(), email })
}

/// Resultado do seletor do Drive para apps de computador.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Picked {
    pub file_ids: Vec<String>,
    /// Token curto só com `drive.file`, para ler o que foi escolhido. Não é guardado.
    pub access_token: String,
}

/// Seletor do Drive para apps de computador (trigger_onepick): roda numa aba do navegador do
/// sistema, dentro da tela de consentimento do Google. O Google só aceita `drive.file`
/// sozinho nesse modo, então a autorização é à parte: o token serve para ler os arquivos
/// escolhidos e é descartado; a autorização guardada no cofre não muda.
pub async fn pick<F>(ep: &Endpoints, account: &str, client_id: &str, client_secret: &str, mime: &str, open: F) -> Result<Picked, String>
where
    F: FnOnce(&str) -> Result<(), String>,
{
    check_account(account)?;
    let listener = TcpListener::bind("127.0.0.1:0").await.map_err(|e| format!("error: {e}"))?;
    let port = listener.local_addr().map_err(|e| format!("error: {e}"))?.port();
    let redirect = format!("http://127.0.0.1:{port}");
    let (verifier, challenge) = pkce();
    let state = random(24);
    let mut u = url::Url::parse(&ep.auth).map_err(|e| format!("error: {e}"))?;
    u.query_pairs_mut()
        .append_pair("client_id", client_id)
        .append_pair("redirect_uri", &redirect)
        .append_pair("response_type", "code")
        .append_pair("scope", "https://www.googleapis.com/auth/drive.file")
        .append_pair("code_challenge", &challenge)
        .append_pair("code_challenge_method", "S256")
        .append_pair("state", &state)
        .append_pair("prompt", "consent")
        .append_pair("trigger_onepick", "true")
        .append_pair("mimetypes", mime);
    open(u.as_str())?;
    let cb = tokio::time::timeout(SIGN_IN_TIMEOUT, wait_for_code(&listener, &state)).await.map_err(|_| "timeout".to_string())??;
    drop(listener);
    if cb.picked.is_empty() {
        return Ok(Picked { file_ids: vec![], access_token: String::new() });
    }
    let t = token_call(
        ep,
        &[
            ("code", cb.code.as_str()),
            ("client_id", client_id),
            ("client_secret", client_secret),
            ("redirect_uri", redirect.as_str()),
            ("grant_type", "authorization_code"),
            ("code_verifier", verifier.as_str()),
        ],
    )
    .await?;
    Ok(Picked { file_ids: cb.picked, access_token: t.access_token })
}

/// Token de acesso novo a partir da autorização guardada.
pub async fn access_token(store: &dyn SecretStore, ep: &Endpoints, account: &str, client_id: &str, client_secret: &str) -> Result<Session, String> {
    check_account(account)?;
    let raw = store.get(account)?.ok_or("not-connected")?;
    let stored: Stored = serde_json::from_str(&raw).map_err(|_| "not-connected".to_string())?;
    let t = match token_call(
        ep,
        &[("refresh_token", stored.refresh.as_str()), ("client_id", client_id), ("client_secret", client_secret), ("grant_type", "refresh_token")],
    )
    .await
    {
        Err(e) if e == "expired" => {
            // Vencida ou revogada: não adianta guardar.
            let _ = store.delete(account);
            return Err(e);
        }
        r => r?,
    };
    Ok(Session { access_token: t.access_token, expires_at: now_ms() + t.expires_in * 1000, scope: t.scope.unwrap_or_default(), email: stored.email })
}

/// E-mail da conta Google ligada, se houver (sem falar com o Google).
pub fn status(store: &dyn SecretStore, account: &str) -> Result<Option<String>, String> {
    check_account(account)?;
    Ok(store.get(account)?.and_then(|raw| serde_json::from_str::<Stored>(&raw).ok()).map(|s| s.email))
}

/// Desconecta: revoga no Google (se houver rede) e apaga do cofre.
pub async fn sign_out(store: &dyn SecretStore, ep: &Endpoints, account: &str) -> Result<(), String> {
    check_account(account)?;
    if let Some(raw) = store.get(account)?
        && let Ok(s) = serde_json::from_str::<Stored>(&raw)
    {
        let _ = http().post(&ep.revoke).form(&[("token", s.refresh.as_str())]).send().await;
    }
    store.delete(account)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;
    use std::sync::Mutex;

    #[derive(Default)]
    struct Mem(Mutex<HashMap<String, String>>);
    impl SecretStore for Mem {
        fn get(&self, a: &str) -> Result<Option<String>, String> {
            Ok(self.0.lock().unwrap().get(a).cloned())
        }
        fn set(&self, a: &str, v: &str) -> Result<(), String> {
            self.0.lock().unwrap().insert(a.into(), v.into());
            Ok(())
        }
        fn delete(&self, a: &str) -> Result<(), String> {
            self.0.lock().unwrap().remove(a);
            Ok(())
        }
    }

    /// Servidor de token falso: responde conforme o grant_type e guarda os pedidos.
    async fn fake_token_server(log: std::sync::Arc<Mutex<Vec<String>>>, refresh_ok: bool) -> String {
        let l = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = l.local_addr().unwrap();
        tokio::spawn(async move {
            loop {
                let (mut s, _) = l.accept().await.unwrap();
                let mut buf = vec![0u8; 16384];
                let n = s.read(&mut buf).await.unwrap();
                let req = String::from_utf8_lossy(&buf[..n]).to_string();
                let body = req.split("\r\n\r\n").nth(1).unwrap_or("").to_string();
                log.lock().unwrap().push(body.clone());
                let id_payload = URL_SAFE_NO_PAD.encode(br#"{"email":"ana@gmail.com"}"#);
                let (status, json) = if body.contains("grant_type=authorization_code") {
                    ("200 OK", format!(r#"{{"access_token":"at1","expires_in":3599,"refresh_token":"rt1","scope":"s","id_token":"x.{id_payload}.y"}}"#))
                } else if body.contains("grant_type=refresh_token") && refresh_ok {
                    ("200 OK", r#"{"access_token":"at2","expires_in":3599,"scope":"s"}"#.to_string())
                } else if body.contains("grant_type=refresh_token") {
                    ("400 Bad Request", r#"{"error":"invalid_grant","error_description":"Token has been expired or revoked."}"#.to_string())
                } else {
                    ("200 OK", "{}".to_string())
                };
                let msg = format!("HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{json}", json.len());
                s.write_all(msg.as_bytes()).await.unwrap();
            }
        });
        format!("http://{addr}")
    }

    fn endpoints(base: &str) -> Endpoints {
        Endpoints { auth: "https://accounts.example/auth".into(), token: format!("{base}/token"), revoke: format!("{base}/revoke") }
    }

    /// Faz o papel do navegador: segue a URL de consentimento até o endereço local.
    fn browser(state_override: Option<&'static str>) -> impl FnOnce(&str) -> Result<(), String> {
        browser_with(state_override, "")
    }

    fn browser_with(state_override: Option<&'static str>, extra: &'static str) -> impl FnOnce(&str) -> Result<(), String> {
        move |auth: &str| {
            let u = url::Url::parse(auth).unwrap();
            let q: HashMap<_, _> = u.query_pairs().into_owned().collect();
            assert_eq!(q["code_challenge_method"], "S256");
            if extra.is_empty() {
                assert_eq!(q["access_type"], "offline");
            } else {
                assert_eq!(q["trigger_onepick"], "true");
                assert_eq!(q["scope"], "https://www.googleapis.com/auth/drive.file");
            }
            let redirect = q["redirect_uri"].clone();
            let state = state_override.map(str::to_string).unwrap_or_else(|| q["state"].clone());
            tokio::spawn(async move {
                let addr = redirect.trim_start_matches("http://").to_string();
                // primeiro um pedido qualquer (o navegador pede o ícone), depois o retorno
                let mut s = tokio::net::TcpStream::connect(&addr).await.unwrap();
                s.write_all(b"GET /favicon.ico HTTP/1.1\r\nHost: x\r\n\r\n").await.unwrap();
                let mut sink = Vec::new();
                let _ = s.read_to_end(&mut sink).await;
                let mut s = tokio::net::TcpStream::connect(&addr).await.unwrap();
                s.write_all(format!("GET /?state={state}&code=c0de&scope=s{extra} HTTP/1.1\r\nHost: x\r\n\r\n").as_bytes()).await.unwrap();
                let _ = s.read_to_end(&mut sink).await;
            });
            Ok(())
        }
    }

    #[tokio::test]
    async fn fluxo_completo() {
        let log = std::sync::Arc::new(Mutex::new(Vec::new()));
        let base = fake_token_server(log.clone(), true).await;
        let ep = endpoints(&base);
        let store = Mem::default();
        let scopes = vec!["openid".to_string(), "email".to_string()];
        let s = sign_in(&store, &ep, "abc123", "cid", "sec", &scopes, browser(None)).await.unwrap();
        assert_eq!(s.access_token, "at1");
        assert_eq!(s.email, "ana@gmail.com");
        let first = log.lock().unwrap()[0].clone();
        assert!(first.contains("code=c0de") && first.contains("code_verifier=") && first.contains("redirect_uri=http%3A%2F%2F127.0.0.1"));
        assert_eq!(status(&store, "abc123").unwrap().as_deref(), Some("ana@gmail.com"));
        let s2 = access_token(&store, &ep, "abc123", "cid", "sec").await.unwrap();
        assert_eq!(s2.access_token, "at2");
        assert_eq!(s2.email, "ana@gmail.com");
        assert!(log.lock().unwrap()[1].contains("refresh_token=rt1"));
        sign_out(&store, &ep, "abc123").await.unwrap();
        assert_eq!(status(&store, "abc123").unwrap(), None);
        assert_eq!(access_token(&store, &ep, "abc123", "cid", "sec").await.unwrap_err(), "not-connected");
    }

    #[tokio::test]
    async fn seletor_do_drive_nao_mexe_no_cofre() {
        let log = std::sync::Arc::new(Mutex::new(Vec::new()));
        let base = fake_token_server(log.clone(), true).await;
        let store = Mem::default();
        store.set("abc123", r#"{"refresh":"guardado","email":"ana@gmail.com"}"#).unwrap();
        let p = pick(&endpoints(&base), "abc123", "cid", "sec", "application/pdf", browser_with(None, "&picked_file_ids=f1,f2")).await.unwrap();
        assert_eq!(p.file_ids, vec!["f1".to_string(), "f2".to_string()]);
        assert_eq!(p.access_token, "at1");
        assert!(store.get("abc123").unwrap().unwrap().contains("guardado"), "a autorização guardada não muda");
        // sem escolha: nada é trocado
        let n = log.lock().unwrap().len();
        let p = pick(&endpoints(&base), "abc123", "cid", "sec", "application/pdf", browser_with(None, "&picked_file_ids=")).await.unwrap();
        assert!(p.file_ids.is_empty());
        assert_eq!(log.lock().unwrap().len(), n);
    }

    #[tokio::test]
    async fn autorizacao_vencida_e_apagada() {
        let log = std::sync::Arc::new(Mutex::new(Vec::new()));
        let base = fake_token_server(log, false).await;
        let ep = endpoints(&base);
        let store = Mem::default();
        store.set("abc123", r#"{"refresh":"velho","email":"ana@gmail.com"}"#).unwrap();
        assert_eq!(access_token(&store, &ep, "abc123", "cid", "sec").await.unwrap_err(), "expired");
        assert_eq!(status(&store, "abc123").unwrap(), None);
    }

    #[tokio::test]
    async fn state_diferente_e_recusado() {
        let log = std::sync::Arc::new(Mutex::new(Vec::new()));
        let base = fake_token_server(log.clone(), true).await;
        let store = Mem::default();
        let err = sign_in(&store, &endpoints(&base), "abc123", "cid", "sec", &[], browser(Some("outro"))).await.unwrap_err();
        assert!(err.contains("state"), "{err}");
        assert!(log.lock().unwrap().is_empty(), "não pode trocar o código");
        assert_eq!(status(&store, "abc123").unwrap(), None);
    }

    #[test]
    fn retorno_do_navegador() {
        assert_eq!(parse_callback("GET /?code=a&state=b HTTP/1.1").unwrap(), Some(Callback { code: "a".into(), state: "b".into(), picked: vec![] }));
        assert_eq!(parse_callback("GET /?code=a&state=b&picked_file_ids=x1,x2 HTTP/1.1").unwrap().unwrap().picked, vec!["x1".to_string(), "x2".to_string()]);
        assert_eq!(parse_callback("GET /favicon.ico HTTP/1.1").unwrap(), None);
        assert_eq!(parse_callback("GET /?error=access_denied&state=b HTTP/1.1").unwrap_err(), "denied");
    }

    #[test]
    fn conta_invalida() {
        assert!(check_account("../x").is_err());
        assert!(check_account("").is_err());
        assert!(check_account("abc123").is_ok());
    }

    #[test]
    fn pkce_confere() {
        let (v, c) = pkce();
        assert_eq!(v.len(), 64);
        assert_eq!(c, URL_SAFE_NO_PAD.encode(Sha256::digest(v.as_bytes())));
    }
}
