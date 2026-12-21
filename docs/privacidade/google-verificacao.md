# Verificação do app no Google (sair do modo Teste)

Checklist para publicar o projeto do Google Cloud da Mesa ("Google Auth Platform", antiga
"tela de consentimento OAuth") como **Em produção**. Requisitos conferidos nas páginas
oficiais do Google em 17/12/2026; confira de novo antes de enviar, porque o Google muda essas
regras.

Fontes:

- [Verificação de apps OAuth](https://support.google.com/cloud/answer/13463073)
- [Requisitos de verificação](https://support.google.com/cloud/answer/13464321)
- [Branding (marca e domínios do app)](https://support.google.com/cloud/answer/15549049)
- [Público do app (Teste x Em produção)](https://support.google.com/cloud/answer/15549945)
- [Verificação da marca](https://developers.google.com/identity/protocols/oauth2/production-readiness/brand-verification)
- [Escopos da API do Drive](https://developers.google.com/workspace/drive/api/guides/api-specific-auth)
- [Escopos sensíveis](https://support.google.com/cloud/answer/9110914)

## Situação da Mesa

| Item | Valor |
|---|---|
| Escopos | `openid`, `email` (userinfo.email) e `https://www.googleapis.com/auth/drive.file` |
| Classificação | todos **não sensíveis**: o `drive.file` está na lista de não sensíveis da API do Drive, que o recomenda para a maioria dos casos |
| Página inicial pública | `https://estudos.pacekiller.com/sobre/` (estática, sem login, gerada no build) |
| Política de Privacidade | `https://estudos.pacekiller.com/privacidade/` |
| Termos de Uso | `https://estudos.pacekiller.com/termos/` |
| Tipo de usuário | Externo |

## O que muda ao publicar

- **Em Teste:** até 100 usuários de teste cadastrados, e a autorização de cada um vence em
  7 dias (o token de atualização também). A exceção para apps só com `openid`, `email` e
  `profile` **não vale** para a Mesa, porque ela pede também `drive.file`.
- **Só escopos não sensíveis:** a verificação do app não é obrigatória para publicar. Sem a
  **verificação da marca**, a tela de consentimento mostra só o domínio do app, sem nome nem
  logo. Para mostrar o nome "Mesa de Estudos" e o logo, é preciso a verificação da marca,
  mais leve que a verificação de escopos.
- **Vídeo de demonstração:** só é exigido para escopos sensíveis ou restritos. Não se aplica à
  Mesa enquanto ela pedir só esses três escopos.
- **Limite sem verificação:** o Google cita um limite de 100 usuários novos no total para
  apps que mostram a tela de "app não verificado". As páginas consultadas não deixam claro se
  um app só com escopos não sensíveis mostra essa tela. Faça a verificação da marca de
  qualquer jeito.

## Por que as rotas /sobre/, /privacidade/ e /termos/

As páginas do Google pedem que a página inicial seja pública, não seja só uma tela de login,
descreva o que o app faz e tenha um link para a política de privacidade, e que a política
fique no mesmo domínio da página inicial. Elas não falam de endereços com `#`. Mesmo assim,
`/#privacidade` é a tela de login da Mesa que depois abre um diálogo por JavaScript: quem
revisa ou um robô sem JavaScript veria só a tela de login. Por isso o build gera páginas
estáticas de verdade (`vite.config.ts`, plugin `legalPages`), que o PocketBase serve de
`dist/`:

- `/sobre/`: o que a Mesa faz, como ela usa a conta Google (escopos, para quê, o que não
  faz, como desconectar) e os links para a política e os termos;
- `/privacidade/` e `/termos/`: os mesmos textos do app (`src/lib/legal/*.md`).

Os endereços `/#privacidade` e `/#termos` continuam abrindo o diálogo dentro do app. A tela
de entrada tem um link "Sobre a Mesa" para `/sobre/` (só na web).

## Checklist

### 1. Antes de tudo

- [ ] Preencher os trechos entre colchetes de `src/lib/legal/privacidade.md`,
      `src/lib/legal/termos.md` e `src/lib/legal/sobre.md` (nome do controlador, e-mail de
      contato etc.) e rodar `npm run build`. O Google recusa página com texto provisório.
- [ ] Publicar o servidor com HTTPS no domínio definitivo e conferir que `/sobre/`,
      `/privacidade/` e `/termos/` abrem numa janela anônima, sem login.
- [ ] Conferir que a página inicial descreve o app e tem o link da política (a `/sobre/`
      tem os dois).

### 2. Domínio

- [ ] Verificar a propriedade do domínio no [Google Search Console](https://search.google.com/search-console)
      com uma conta que seja proprietária do projeto no Google Cloud. O Google verifica o
      domínio principal (ex.: `exemplo.org` para `mesa.exemplo.org`).
- [ ] Em **Branding → Domínios autorizados**, adicionar esse domínio **antes** de informar os
      endereços abaixo e as origens e URIs de redirecionamento dos clientes OAuth.

### 3. Branding (Google Auth Platform → Branding)

- [ ] **Nome do app:** "Mesa de Estudos". Não usar nomes de produtos do Google (ex.: "Drive").
- [ ] **E-mail de suporte ao usuário** e **e-mail de contato do desenvolvedor**.
- [ ] **Logo** (opcional; se enviado, entra na verificação da marca).
- [ ] **Página inicial do aplicativo:** `https://estudos.pacekiller.com/sobre/`.
- [ ] **Link da Política de Privacidade:** `https://estudos.pacekiller.com/privacidade/` (o mesmo link
      que está na página inicial).
- [ ] **Link dos Termos de Serviço:** `https://estudos.pacekiller.com/termos/`.

### 4. Acesso a dados (Google Auth Platform → Acesso a dados)

- [ ] Cadastrar só `openid`, `.../auth/userinfo.email` e `.../auth/drive.file`. Um escopo a
      mais (sobretudo sensível ou restrito, como `drive` ou `drive.readonly`) exige a
      verificação completa, com justificativa e vídeo.

### 5. Clientes OAuth

- [ ] Cliente "Aplicativo da Web": origem JavaScript `https://estudos.pacekiller.com` (veja "Configurar o
      Google" no README).
- [ ] Cliente "App para computador" para o app instalado (Tauri).

### 6. Publicar

- [ ] **Público → Publicar app** (de Teste para Em produção).
- [ ] **Verificação da marca:** enviar pela Central de verificação. O resultado vale por
      7 dias e precisa ser publicado nesse prazo.
- [ ] Responder ao e-mail do Google, se pedirem ajustes, pelo e-mail de contato do
      desenvolvedor.

### 7. Depois

- [ ] Testar o login do Google e o seletor do Drive com uma conta que não seja usuária de
      teste.
- [ ] Ao mudar a política ou os termos, trocar `LEGAL_VERSION` (app e servidor) e rodar
      `npm run build` para atualizar as páginas estáticas.
- [ ] Se algum dia a Mesa pedir um escopo sensível ou restrito, refazer a verificação
      (justificativa por escopo e vídeo de demonstração).
