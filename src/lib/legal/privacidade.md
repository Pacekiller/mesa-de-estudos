# Política de Privacidade da Mesa de Estudos

Versão {{VERSAO}}, em vigor desde {{DATA}}.

Esta política explica quais dados pessoais a Mesa de Estudos trata quando você usa este servidor, para quê, com quem eles são compartilhados e como você exerce os seus direitos. Ela segue a Lei Geral de Proteção de Dados (LGPD, Lei nº 13.709/2018) e, para quem está na União Europeia, o Regulamento Geral sobre a Proteção de Dados (GDPR, Regulamento (UE) 2016/679).

## 1. Quem é o controlador

O controlador dos dados tratados neste servidor é André Luiz Iurko, pessoa física, com contato pelo e-mail admin-mesa@pacekiller.com.

**Encarregado pelo tratamento de dados pessoais (DPO):** Por se enquadrar como agente de tratamento de pequeno porte (Resolução CD/ANPD nº 2/2022), não há encarregado nomeado. Pedidos de titulares, dúvidas e reclamações sobre privacidade devem ser enviados para privacidade@pacekiller.com.

## 2. Quais dados tratamos

**Dados da conta:** nome, e-mail, senha (guardada só como hash, nunca em texto), papel da conta (Leitor, Usuário, Avaliador ou Administrador), se o e-mail foi confirmado, preferências (aparência, temas, atalhos, onde guardar PDFs), a versão desta política e dos Termos que você aceitou e a data do aceite.

**Conteúdo que você cria:** mesas e widgets (notas, cadernos, tarefas, kanban, calendário, cards, repetição espaçada, notas Cornell, fichamentos, mapas mentais, cronômetro), a Gaveta de ideias, tags, o mapa global, a Bibliografia (referências, comentários e progresso de leitura), anotações em PDFs (destaques, desenhos e notas), imagens e PDFs que você envia e as extensões que você publica.

**Dados sociais:** pedidos de amizade, amizades, mesas que você compartilha e o histórico desses compartilhamentos (com os nomes das duas pessoas).

**Dados técnicos:** data e hora, navegador (user agent), endereço pedido e resultado, nos registros (logs) de acesso do servidor, usados para segurança e para investigar abusos. Quando uma conta é excluída, o identificador interno dela (sem nome nem e-mail) fica nos logs pelo mesmo prazo, para refazer a exclusão caso seja preciso restaurar uma cópia de segurança. O seu endereço IP é usado só no momento da requisição, em memória, para limitar tentativas repetidas (por exemplo, de senha); ele não é gravado nos nossos logs. A Cloudflare, por onde passa o tráfego, também trata o seu IP (seção 4).

**No seu dispositivo:** uma cópia da sua mesa (para abrir sem rede), as imagens e PDFs já baixados, o token de sessão e preferências de tela ficam no armazenamento do navegador ou do app instalado. No app instalado, a autorização do Google fica no cofre de senhas do sistema.

**O que não tratamos:** a Mesa não grava áudio nem usa o microfone. A leitura em voz alta só sintetiza voz a partir do texto. Não há publicidade, rastreadores nem ferramentas de análise de uso.

**Dados sensíveis:** a Mesa não pede dados sensíveis (saúde, religião, opinião política, origem racial, vida sexual, biometria etc.). Se você escrever dados assim no seu conteúdo, eles ficam guardados como o resto do conteúdo, só para você e para quem você escolher compartilhar. Evite incluir dados sensíveis de outras pessoas.

## 3. Para que usamos e com que base legal

| Finalidade | Dados | Base legal (LGPD art. 7º / GDPR art. 6º) |
|---|---|---|
| Criar e manter a sua conta, guardar e sincronizar a sua mesa entre dispositivos | conta e conteúdo | execução de contrato (LGPD art. 7º, V / GDPR art. 6(1)(b)) |
| Confirmar o e-mail e enviar avisos da conta (confirmação, troca de e-mail, troca de senha) | nome e e-mail | execução de contrato |
| Amizades e mesas compartilhadas em somente leitura | conta, conteúdo da mesa compartilhada e dados sociais | consentimento, dado a cada pedido e a cada compartilhamento, revogável a qualquer momento (LGPD art. 7º, I / GDPR art. 6(1)(a)) |
| Guardar PDFs no seu Google Drive | os PDFs que você escolher e o token de acesso | consentimento, dado ao conectar a conta Google, revogável em "Google Drive" > "Desconectar" |
| Segurança, prevenção de fraude e de abuso, limite de requisições | dados técnicos (logs) | legítimo interesse (LGPD art. 7º, IX / GDPR art. 6(1)(f)) |
| Avaliação e auditoria de extensões | código e dados da extensão, histórico de decisões | legítimo interesse e execução de contrato |
| Cumprir obrigações legais e atender autoridades | o que a lei exigir | obrigação legal (LGPD art. 7º, II / GDPR art. 6(1)(c)) |

Não usamos os seus dados para decisões automatizadas com efeitos sobre você, nem para criar perfis de comportamento.

## 4. Com quem compartilhamos (operadores e terceiros)

- **Hospedagem:** Contabo GmbH (Munique, Alemanha), num servidor em datacenter na União Europeia, guarda o servidor, o banco de dados, os arquivos e as cópias de segurança.
- **Rede e proteção:** Cloudflare, Inc. (EUA) fica entre o seu dispositivo e o servidor, para proteger o serviço contra ataques e entregar as páginas. O tráfego passa pela rede dela, que o decifra e volta a cifrar: ela trata, em nosso nome, o seu endereço IP, os dados técnicos da conexão e o conteúdo em trânsito (inclusive o que você envia ao entrar na conta).
- **Tela de acesso da Cloudflare:** enquanto o site estiver protegido pela tela de login da Cloudflare (Cloudflare Access), que aparece antes da Mesa, a Cloudflare também trata, em nosso nome, o e-mail que você informa ali, o seu IP e o registro dos acessos, e grava um cookie para liberar a entrada. Sem essa tela, nada disso é coletado.
- **Envio de e-mails:** os e-mails da conta saem de um servidor de e-mail próprio, operado pelo controlador, sem serviço de envio de terceiros. Ele usa o seu nome e e-mail só para isso.
- **Google (Google LLC, EUA):** só se você conectar a sua conta Google. A Mesa recebe o e-mail da conta Google e um token de acesso, e envia ao seu Google Drive os PDFs que você escolher guardar lá. O Google trata esses dados segundo a política dele (policies.google.com/privacy). O servidor da Mesa não recebe a sua autorização do Google.
- **Crossref (EUA):** quando você busca uma referência pelo DOI, o DOI digitado e o seu IP vão para api.crossref.org. Nenhum dado da conta é enviado.
- **Vozes do sistema:** se você escolher uma voz do navegador ou do sistema que funciona pela internet (por exemplo, algumas vozes "Google" do Chrome ou as vozes online do Edge), o texto lido é enviado ao fornecedor dessa voz (Google ou Microsoft). Por padrão, a Mesa só oferece as vozes locais ("Só vozes locais" ligado); as vozes online aparecem marcadas como "online" depois que você desliga essa opção e confirma o aviso. A voz neural da Mesa e as vozes locais do sistema funcionam no seu dispositivo, sem enviar o texto.
- **Pessoas que você escolhe:** amigos com quem você compartilha uma mesa veem o conteúdo dela em somente leitura enquanto o compartilhamento valer. Quem administra o servidor vê a lista de contas (nome, e-mail, papel) e o histórico de extensões e compartilhamentos.
- **Autoridades:** quando a lei ou uma ordem judicial exigir.

Não vendemos nem alugamos dados pessoais.

## 5. Transferência internacional

O servidor da Mesa fica na União Europeia. Para quem está no Brasil, guardar os dados ali é uma transferência internacional, feita para executar o contrato com você (LGPD art. 33, IX) com a proteção do GDPR, ao qual o provedor de hospedagem, uma empresa alemã, está sujeito. O tráfego entre o seu dispositivo e o servidor passa pela rede da Cloudflare, empresa dos Estados Unidos com servidores em vários países; por isso, os dados em trânsito e o seu IP podem ser tratados lá. Essa transferência é necessária para prestar o serviço com segurança (LGPD art. 33, IX) e, para quem está na União Europeia, apoia-se no EU-US Data Privacy Framework, ao qual a Cloudflare declara ter aderido, e nas cláusulas-padrão do contrato dela.

Outros dados só vão para os Estados Unidos a partir do seu dispositivo e por escolha sua: os dados do Google, se você conectar o Google Drive; o DOI e o IP, se você buscar uma referência na Crossref; e o texto lido, se você liberar uma voz online do navegador ou do sistema (Google ou Microsoft). Essas transferências opcionais acontecem a seu pedido e se apoiam no seu consentimento e na execução do serviço que você pediu (LGPD art. 33, VIII e IX; GDPR art. 49(1)(a) e (b)), além dos mecanismos que esses fornecedores adotam, como o EU-US Data Privacy Framework. O uso desses três recursos é opcional.

## 6. Por quanto tempo guardamos

- **Conta e conteúdo:** enquanto a conta existir. Ao excluir a conta (menu da conta > Minha conta > Excluir minha conta), tudo é apagado do servidor na hora.
- **Cópias de segurança:** o servidor faz uma cópia diária e guarda as 7 últimas. Depois de excluída, a conta some das cópias em até 7 dias, quando a última cópia que a contém é substituída. As cópias só são usadas para recuperar o servidor em caso de falha.
- **Imagens que nenhum widget usa:** apagadas automaticamente depois de 7 dias.
- **Compartilhamentos vencidos:** saem automaticamente. O histórico deles fica enquanto as contas existirem e, depois da exclusão de uma conta, aparece como "conta excluída".
- **Registros de acesso (logs):** 14 dias; depois o servidor os apaga automaticamente.
- **No seu dispositivo:** até você sair da conta escolhendo apagar os dados do dispositivo, excluir a conta ou limpar os dados do navegador/app.

## 7. Seus direitos

Pela LGPD (art. 18) você pode pedir: confirmação de que tratamos seus dados; acesso; correção de dados incompletos, inexatos ou desatualizados; anonimização, bloqueio ou eliminação de dados desnecessários ou tratados em desconformidade; portabilidade; eliminação dos dados tratados com base no consentimento; informação sobre com quem compartilhamos; informação sobre a possibilidade de não consentir e as consequências; e revogação do consentimento. Você também pode se opor a um tratamento feito com base em outra hipótese legal, se ele descumprir a lei.

Pela GDPR (arts. 15 a 22) você tem os direitos de acesso, retificação, apagamento ("direito ao esquecimento"), limitação do tratamento, portabilidade, oposição (inclusive ao tratamento baseado em legítimo interesse) e de não ficar sujeito a decisões exclusivamente automatizadas.

**Como exercer, direto no app:**

- **Acesso e portabilidade:** botão Backup (ícone de disquete) > Baixar backup: um arquivo .zip com todas as suas mesas, widgets, Gaveta, mapa, Bibliografia, anotações e, se quiser, imagens e PDFs. A Bibliografia também sai em .bib.
- **Correção:** menu da conta > Minha conta, para nome e e-mail; o conteúdo você edita na própria mesa.
- **Eliminação:** menu da conta > Minha conta > Excluir minha conta.
- **Revogar consentimentos:** desconectar o Google, desfazer amizades e revogar compartilhamentos a qualquer momento.

Para o resto, ou se tiver dúvidas, escreva para privacidade@pacekiller.com. Respondemos em até 15 dias. Podemos pedir uma confirmação de identidade antes de atender.

Você também pode reclamar à Autoridade Nacional de Proteção de Dados (ANPD, www.gov.br/anpd) ou, na União Europeia, à autoridade de proteção de dados do seu país.

## 8. Segurança e incidentes

O acesso ao servidor é feito só por HTTPS. As senhas são guardadas como hash. Cada pessoa só lê e altera os próprios dados (regras de acesso conferidas pelo servidor), os arquivos só são entregues com um token de curta duração, há limite de tentativas de login e de cadastro, e o servidor envia cabeçalhos de segurança (como a Content Security Policy). As extensões de terceiros rodam isoladas, sem acesso à rede nem aos seus outros dados. As cópias de segurança guardadas fora do servidor são cifradas com uma chave pública antes de sair dele, e a chave que as abre não fica no servidor.

Se acontecer um incidente de segurança que possa trazer risco ou dano relevante, avisaremos as pessoas afetadas e a ANPD em até 3 dias úteis (Resolução CD/ANPD nº 15/2024) e, quando a GDPR se aplicar, a autoridade competente em até 72 horas, com o que aconteceu, os dados envolvidos e as medidas tomadas.

## 9. Idade mínima

A Mesa é destinada só a pessoas com 18 anos ou mais. Ao criar uma conta, você declara ter essa idade. Não coletamos de propósito dados de crianças e adolescentes. Se souber de uma conta de alguém com menos de 18 anos, avise pelo e-mail privacidade@pacekiller.com.

## 10. Cookies e armazenamento local

A Mesa não usa cookies próprios de rastreamento nem de publicidade. Ela guarda no seu navegador (localStorage e IndexedDB) o necessário para funcionar: a sessão, a cópia da mesa para abrir sem rede e preferências de tela. Ao conectar o Google, os serviços do Google podem gravar cookies próprios, conforme a política deles.

## 11. Mudanças nesta política

Quando esta política mudar de forma relevante, a versão muda e o app pede o seu aceite de novo no próximo login. As versões anteriores ficam disponíveis mediante pedido em admin-mesa@pacekiller.com.
