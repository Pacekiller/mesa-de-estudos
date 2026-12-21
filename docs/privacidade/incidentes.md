# Plano de resposta a incidentes de segurança com dados pessoais

LGPD art. 48, Resolução CD/ANPD nº 15/2024 (Regulamento de Comunicação de Incidente de
Segurança) e GDPR arts. 33 e 34. Documento interno de quem opera o servidor da Mesa de Estudos.
Leia uma vez por ano e depois de cada incidente; faça um ensaio (simulação) pelo menos uma vez
por ano.

**Incidente** é qualquer evento que comprometa a confidencialidade, a integridade ou a
disponibilidade de dados pessoais: acesso indevido, vazamento, perda, alteração ou destruição,
inclusive por erro (um backup público, uma regra de acesso errada, um disco descartado).

## Contatos

| Papel | Nome | Contato |
|---|---|---|
| Responsável pela resposta | André Luiz Iurko (controlador) | admin-mesa@pacekiller.com |
| Contato de privacidade (sem encarregado nomeado, Resolução CD/ANPD nº 2/2022) | André Luiz Iurko | privacidade@pacekiller.com |
| Hospedagem (suporte/abuso) | [PROVEDOR] | [CANAL DE SUPORTE] |
| Rede e proteção (proxy, DNS) | Cloudflare, Inc. | painel da Cloudflare > Support |
| Servidor de e-mail (SMTP) | André Luiz Iurko (servidor próprio) | admin-mesa@pacekiller.com |
| Assessoria jurídica | [NOME, SE HOUVER] | [CONTATO] |
| ANPD | Comunicação de Incidente de Segurança (CIS) | https://www.gov.br/anpd/pt-br/assuntos/incidente-de-seguranca (dúvidas: incidentes@anpd.gov.br) |
| Autoridade da UE (se houver titulares na UE) | [AUTORIDADE DE CADA PAÍS COM TITULARES AFETADOS] | [SITE] |

## 1. Detecção

Sinais a observar:

- logs do PocketBase (`/_/` > Logs): picos de 401/403/429, muitas requisições a um mesmo
  endereço, erros 5xx em série, acessos ao `/_/` fora do comum;
- aviso de alguém (usuário, pesquisador, provedor) por privacidade@pacekiller.com;
- alterações que ninguém fez: contas promovidas a Administrador, Settings mudadas, extensões
  publicadas sem avaliação, regras de coleções diferentes das migrações;
- alertas do provedor de hospedagem (uso de CPU/rede anormal, login SSH desconhecido);
- vazamento das chaves (Google, SMTP, S3) em repositório, chat ou log.

Ao suspeitar, **anote a hora em que soube** (o prazo de comunicação conta a partir daí) e abra
uma entrada no registro (seção 7).

## 2. Contenção (primeiras horas)

Preserve evidências antes de apagar qualquer coisa: copie `server/pb_data/auxiliary.db` (logs),
os logs do sistema e do proxy, e faça um snapshot do servidor se o provedor permitir.

Checklist técnico do PocketBase e da Mesa (faça o que se aplica ao caso):

- [ ] **Tirar do ar ou restringir** se o ataque continua: parar o serviço, ou deixar o `/_/` só
      por VPN/SSH túnel no proxy.
- [ ] **Derrubar todas as sessões:** pare o servidor e rode
      `./server/pocketbase mesa-revogar-sessoes superusuarios --dir server/pb_data --hooksDir server/pb_hooks`;
      suba de novo. Todo token de login e todo link de confirmação, troca de e-mail e
      redefinição de senha já emitido deixa de valer. (No painel, as opções de token da
      coleção, em `/_/` > Collections > users > Options, também invalidam os tokens emitidos;
      repita em `_superusers`.)
- [ ] **Trocar as senhas dos superusuários** (`./server/pocketbase superuser upsert EMAIL NOVA_SENHA`)
      e conferir a lista de superusuários: apague os que não reconhecer. Ligue MFA em `/_/`.
- [ ] **Conferir os Administradores:** em Conta > Administração (ou `/_/` > users, filtro
      `role = "admin"`), rebaixe quem não deveria ser.
- [ ] **Rotacionar a chave de API do Google** (Google Cloud Console > APIs e serviços >
      Credenciais): crie uma nova restrita por referenciador e API, ponha em Conta >
      Administração > Google e apague a antiga. Se o cliente OAuth vazou, gere um novo segredo
      do cliente "App para computador" e, se preciso, um novo cliente.
- [ ] **Trocar a senha do SMTP** no servidor de e-mail e em `/_/` > Settings > Mail settings.
- [ ] **Trocar as chaves do S3** (se o backup para S3 estiver ligado) e a chave do cofre externo.
      Se a chave **privada** das cópias cifradas vazou, gere um par novo, troque
      `MESA_BACKUP_RECIPIENT` e apague as cópias cifradas com a chave antiga.
- [ ] **Chaves de acesso ao servidor:** trocar as chaves SSH, revogar as que não reconhecer,
      conferir `crontab -l`, usuários do sistema e processos estranhos.
- [ ] **Conferir as regras de acesso:** compare as regras das coleções em `/_/` com as
      migrações (`server/pb_migrations`) e rode `npm run test:server` contra o código da versão
      publicada.
- [ ] **Extensões:** em Extensões > avaliação, despublique as suspeitas.
- [ ] **Atualizar** o PocketBase, o sistema e o app para versões com as correções de segurança.
- [ ] **Restaurar** de uma cópia limpa, se dados foram alterados ou apagados
      (`scripts/backup-cifrado.sh restaurar`; antes, guarde `scripts/backup-cifrado.sh excluidas`).

## 3. Avaliação de risco

Responda e registre:

1. Quais dados foram afetados (ver `ropa.md`): conta (nome, e-mail, hash de senha), conteúdo
   das mesas, arquivos, dados sociais, logs, cópias de segurança?
2. Quantos titulares e quais? Há crianças e adolescentes, ou dados sensíveis escritos no
   conteúdo?
3. Os dados estavam ilegíveis para quem os obteve (cópia cifrada com a chave intacta, disco
   cifrado)? Se sim, o risco costuma ser baixo.
4. Quais consequências são prováveis: acesso às contas, exposição de anotações pessoais,
   phishing com os e-mails, discriminação, dano à reputação, perda de trabalho acadêmico?
5. O incidente está contido? Os dados podem ser recuperados?

**Comunique à ANPD e aos titulares** quando o incidente puder acarretar **risco ou dano
relevante** aos titulares (LGPD art. 48; a Resolução nº 15/2024 dá os critérios, por exemplo
dados em larga escala ou que afetam significativamente interesses e direitos). Pela GDPR,
comunique à autoridade salvo se for improvável que resulte em risco, e aos titulares quando o
risco for elevado (arts. 33 e 34). Na dúvida, comunique.

## 4. Comunicação à ANPD

- **Prazo:** 3 dias úteis (Resolução CD/ANPD nº 15/2024), contados de quando o controlador
  soube que o incidente afetou dados pessoais. Se faltar informação, faça uma comunicação
  preliminar no prazo e complemente em até 20 dias úteis.
  [CONFIRME NO TEXTO DA RESOLUÇÃO SE HÁ PRAZO DIFERENCIADO PARA AGENTE DE PEQUENO PORTE.]
- **Como:** formulário de Comunicação de Incidente de Segurança no peticionamento eletrônico
  da ANPD (SEI), a partir de https://www.gov.br/anpd/pt-br/assuntos/incidente-de-seguranca.
- **Conteúdo:** natureza e categorias de dados e de titulares, número de titulares, medidas
  técnicas de segurança que protegiam os dados, riscos e impactos possíveis, motivos de
  eventual demora, medidas tomadas e previstas para reverter ou mitigar, data em que soube do
  incidente e data do incidente, contato de privacidade
  (privacidade@pacekiller.com).

## 5. Comunicação à autoridade da UE (quando a GDPR se aplicar)

- **Prazo:** sem demora injustificada e, se possível, em até **72 horas** depois de tomar
  conhecimento (GDPR art. 33). Depois disso, explique o motivo do atraso. Pode ser feita em
  etapas.
- **A quem:** sem estabelecimento nem representante na UE, a autoridade de cada Estado-membro
  com titulares afetados.
- **Conteúdo:** o mesmo da seção 4 (art. 33(3)).

## 6. Comunicação aos titulares

- **Prazo:** pela Resolução nº 15/2024, também em 3 dias úteis; pela GDPR, sem demora
  injustificada quando o risco for elevado (art. 34).
- **Como:** e-mail individual para as contas afetadas (o SMTP do servidor ou o provedor) e,
  se não for possível individualizar, aviso no login do app. Linguagem simples.

### Modelo de comunicado

> **Assunto:** Incidente de segurança na Mesa de Estudos
>
> Olá, [NOME].
>
> Em [DATA], soubemos de um incidente de segurança no servidor da Mesa de Estudos
> (estudos.pacekiller.com) que envolveu dados da sua conta.
>
> **O que aconteceu:** [DESCRIÇÃO CURTA E HONESTA, SEM JARGÃO].
>
> **Quais dados:** [EX.: NOME E E-MAIL; O CONTEÚDO DAS SUAS MESAS; AS SENHAS NÃO FORAM EXPOSTAS
> EM TEXTO, SÓ COMO HASH].
>
> **Riscos para você:** [EX.: E-MAILS FALSOS EM NOME DA MESA; ACESSO ÀS SUAS ANOTAÇÕES].
>
> **O que já fizemos:** [EX.: ENCERRAMOS TODAS AS SESSÕES, CORRIGIMOS A FALHA, TROCAMOS AS
> CHAVES, COMUNICAMOS À ANPD].
>
> **O que recomendamos:** entre de novo e troque a sua senha (Esqueci a senha, no login); se
> usava a mesma senha em outro lugar, troque lá também; desconfie de e-mails pedindo senha ou
> pagamento.
>
> [SE HOUVE DEMORA: MOTIVO DA DEMORA NA COMUNICAÇÃO.]
>
> Dúvidas: privacidade@pacekiller.com.
>
> André Luiz Iurko

## 7. Registro de incidentes

Registre **todo** incidente, comunicado ou não, e guarde o registro por pelo menos 5 anos
(Resolução nº 15/2024 [CONFIRME O PRAZO NO TEXTO]; GDPR art. 33(5)). Guarde fora do servidor da Mesa, em local restrito:
[LOCAL DO REGISTRO].

| Campo | Exemplo |
|---|---|
| Nº / data em que soube / data do incidente | 2027-001 · 2027-03-02 14h · 2027-03-01 |
| Como foi detectado | aviso de usuário |
| Descrição | regra de acesso errada expôs a lista de amigos |
| Dados e titulares afetados (categorias, quantidade) | nome e e-mail de 12 contas |
| Avaliação de risco e conclusão | risco baixo / relevante, e por quê |
| Medidas de contenção e correção | migração corrigida, sessões revogadas |
| Comunicado à ANPD? Quando, nº do processo | não (risco baixo) / sim, SEI nº ... |
| Comunicado à autoridade da UE? | não se aplica / sim, em ... |
| Comunicado aos titulares? Quando, como | e-mail em ... |
| Lições aprendidas e ações | teste novo na bateria `test:server` |
| Responsável | André Luiz Iurko |

## 8. Depois do incidente

- Escreva o que aconteceu, a causa e o que muda; transforme a causa num teste
  (`scripts/test-server.sh`) quando for uma regra de acesso.
- Revise `ropa.md`, este plano e a política de privacidade se algo mudou.
- Avise os usuários quando o serviço voltar ao normal.
