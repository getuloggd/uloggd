# Arcade phase 2: legal drafts for counsel

**RASCUNHO / DRAFT. Nada neste documento está em vigor. Nothing in this
document is live.**

## How this document works

- **Nothing here is live.** The site shows only what
  `src/features/legal/legal-content.ts` holds, and none of the texts below is
  in it yet.
- **Why the texts wait here.** `legal-content.ts` is hashed: the Arcade
  Developer Terms, in both languages, go into the sha256 that every
  publisher's acceptance stores (`src/features/arcade/server/terms.ts`,
  `docs/architecture/arcade.md` 5.6). Changing one word there is a new version
  that every publisher has to accept again. So approved text moves into
  `legal-content.ts` only in the counsel revision (sub-phase 2i), in one
  change that sets a new `ARCADE_DEVELOPER_TERMS_VERSION`, new "updated" dates
  and fills [What moved](#what-moved-filled-by-2i) below. The Terms of Use and
  the Privacy Policy are not hashed, but their Arcade drafts move in the same
  change, so the three documents always agree.
- **Each switch stays off until its text is live.** Every sub-phase lists its
  owner switches and the texts each one waits for. All of them default to off.
- **Languages.** Legal documents exist in pt-BR and en (`legalLocales`); each
  text appears below in both, pt-BR first. Spanish readers get the English
  text, as the site does today.
- **Placeholders.** `{{contactEmail}}` is the placeholder `legal-content.ts`
  already uses; the page replaces it with the contact address. Text in square
  brackets is for counsel to fill and never ships as is.
- **Where each text goes.** Each item names the document and the section of
  the current text (Arcade Developer Terms version 2026-10-13; Terms of Use
  and Privacy Policy updated 2026-10-13), and says whether it replaces or adds.
  The texts in quote blocks are meant to be copied verbatim once approved.
- **Later sub-phases** (2d, 2e, 2f, 2g, 2h) append their own section in the
  same shape: switches, texts per document, questions for counsel. The house
  rule holds for every addition: no long dash (U+2014) anywhere.

## 2b. Hardening and publishing controls

The 2b build (migrations 0130 to 0132) adds:

- **Open publishing**: a switch that lets any eligible account publish without
  an invitation, with a per-account cap on Arcade games for accounts that were
  not invited.
- **Publisher blocks**: staff can stop an account from publishing.
- **Terms re-acceptance**: when the terms version changes, the portal asks for
  the new version before anything is submitted or made live.
- **Hosting and domain checks**: the registrable domain from a vendored copy of
  the Public Suffix List, and, behind a switch, RDAP and RIPEstat lookups about
  the domain and the network; a staff denylist of networks and registrars; a
  minimum domain age for accounts that were not invited; on a site ban, the
  whole registrable domain can be denylisted.
- **Report holds**: a game can be taken down automatically by weighted player
  reports until a person reviews it.
- **Internationalized domain names (IDN)**: accepted behind a switch, and
  always shown in ASCII outside the staff review.

### Switches and the texts they wait for

| Switch (`private.arcade_settings`) | Default | Stays off until                                                                                                                                                                                                                                           | Also needs (owner to-dos)                                           |
| ---------------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `open_publishing`                  | off     | Developer Terms section 2 below is live with a new version. The database enforces it: turning the switch on is refused (`terms_not_ready`) until `open_publishing_min_terms`, which only the 2i migration sets, is at or below the current terms version. | a second named reviewer; `report_hold_mode` at least `child_safety` |
| `network_lookups`                  | off     | Developer Terms section 3 (checks) and the Privacy Policy paragraph on lookups are live                                                                                                                                                                   | RIPEstat and IANA RDAP bootstrap terms of use checked               |
| `min_domain_age_days`              | 0       | as `network_lookups`: the age comes from RDAP, so nothing happens without lookups                                                                                                                                                                         |                                                                     |
| `report_hold_mode`                 | `off`   | Developer Terms section 8 (report holds), the Terms of Use line on reports and the Privacy Policy paragraph on report weight are live                                                                                                                     | the phase 2 build on both replicas                                  |
| `allow_idn`                        | off     | the Developer Terms paragraph on IDN (section 1) is live                                                                                                                                                                                                  | the phase 2 build on both replicas                                  |

### Live with the 2b build, with no switch

- **Publisher blocks.** Staff can block an account from publishing as soon as
  2b is deployed.
- **The whole-domain denylist on a site ban.** It uses the registrable domain
  from the vendored Public Suffix List, so no data leaves uloggd, and it can
  send other accounts' games under that domain to re-review.
- **The terms re-acceptance flow.** It changes nothing until 2i bumps the
  version.

Until 2i, the first two rest on the current general texts: Terms of Use
section 4 ("limitar recursos ou suspender contas") and Developer Terms
section 8 ("ocultar, suspender ou parar de exibir um jogo a qualquer
momento"). Question 7 below asks counsel whether that is enough.

### Termos do Arcade para Desenvolvedores / Arcade Developer Terms

#### Section 1 (Como o Arcade funciona): IDN. Adds a third paragraph.

**pt-BR**

> Endereços com caracteres fora do ASCII, como letras acentuadas ou de outros alfabetos (os domínios internacionalizados), só são aceitos quando o uloggd os libera, e mesmo assim são recusados quando misturam alfabetos de forma suspeita, usam caracteres que se passam por outros ou lembram o nome do uloggd. A URL de desenvolvimento nunca os aceita. Para os jogadores e no portal, esses endereços aparecem sempre na forma ASCII, que começa com xn-- (jogo.ação.br aparece como jogo.xn--ao-siap.br), para que um endereço não se passe por outro.

**en**

> Addresses with characters outside ASCII, such as accented letters or letters from other scripts (internationalized domain names), are accepted only when uloggd allows them, and even then they are refused when they mix scripts in a suspicious way, use characters that pass for others, or resemble uloggd's name. The development URL never accepts them. To players and in the portal, these addresses always appear in their ASCII form, which starts with xn-- (jogo.ação.br appears as jogo.xn--ao-siap.br), so that no address passes for another.

#### Section 2 (Quem pode publicar): invitation, open publishing, cap and blocks. Replaces the whole section; the title stays.

**pt-BR**

> Enquanto a publicação no Arcade for só por convite, apenas contas convidadas pelo uloggd publicam. Quando o uloggd abrir a publicação, o convite deixa de ser exigido.
>
> Com ou sem convite, a conta precisa ter verificação em duas etapas ativa, e-mail verificado, pelo menos 30 dias de existência e nenhuma suspensão no site, pertencer a uma pessoa com 18 anos ou mais e ter aceitado a versão atual destes termos. O uloggd registra a versão destes termos que você aceitou e o resumo (sha256) do texto aceito.
>
> Com a publicação aberta, cada conta sem convite pode ter um número limitado de jogos no Arcade. O portal mostra esse limite e quantos jogos você já usa. O uloggd pode mudar o limite, mas uma redução não afeta os jogos que você já ativou. Contas convidadas seguem só o limite geral de aplicativos do portal.
>
> O uloggd pode bloquear uma conta para publicação no Arcade, com o motivo registrado pela equipe. Uma conta bloqueada não ativa jogos, não salva, verifica, envia nem coloca no ar lançamentos e páginas da loja e não usa a URL de desenvolvimento, mas continua podendo retirar o que enviou para revisão e remover jogos do Arcade. O bloqueio, sozinho, não tira do ar os jogos já publicados; isso segue a seção 8. Para pedir que um bloqueio seja revisto, escreva para {{contactEmail}}.

**en**

> While publishing on Arcade is by invitation only, only accounts invited by uloggd can publish. When uloggd opens publishing, the invitation is no longer required.
>
> With or without an invitation, the account must have two-step verification turned on, a verified email, at least 30 days of age, and no site suspension, must belong to a person aged 18 or over, and must have accepted the current version of these terms. uloggd records the version of these terms you accepted and the digest (sha256) of the text you accepted.
>
> When publishing is open, each account without an invitation may have a limited number of Arcade games. The portal shows the limit and how many games you already use. uloggd may change the limit, but lowering it does not affect games you have already enabled. Invited accounts follow only the portal's general app limit.
>
> uloggd may block an account from publishing on Arcade, with the reason recorded by the team. A blocked account cannot enable games, cannot save, check, submit, or make live releases and store pages, and cannot use the development URL, but it can still withdraw what it submitted for review and remove games from Arcade. A block alone does not take down games already published; that follows section 8. To ask for a block to be reviewed, write to {{contactEmail}}.

#### Section 3 (Revisão e o que pode mudar): hosting and domain checks. Adds two paragraphs after the first.

**pt-BR**

> A verificação do endereço também olha para o domínio e para a rede que hospedam o jogo. O uloggd identifica o domínio registrável do endereço (em jogo.exemplo.com.br, é exemplo.com.br) pela Public Suffix List, uma lista pública da qual o uloggd mantém uma cópia, sem consultar ninguém. Quando essas consultas estão ligadas, o uloggd também consulta serviços públicos: o RDAP do registro do domínio, para saber o registrador, as datas de registro, de expiração e da última alteração, o status e os servidores de nomes; e o RIPEstat, do RIPE NCC, para saber a rede (ASN), o titular da rede e o prefixo de cada endereço IP do servidor. O uloggd não guarda o nome nem os dados de contato de quem registrou o domínio. Esses dados ficam visíveis só para a equipe do uloggd e na exportação de dados da sua conta, e são guardados por 180 dias depois da última verificação que os usou. A verificação que aprovou o lançamento ao vivo, ou o anterior a ele, fica guardada com esses dados enquanto o lançamento for um dos dois.
>
> O uloggd pode impedir que um lançamento seja enviado, aprovado ou colocado no ar quando a rede ou o registrador do domínio estiver numa lista de bloqueio do uloggd ou, para contas sem convite, quando o domínio tiver sido registrado há menos tempo do que o mínimo exigido no momento. Outras informações, e algumas entradas dessa lista, só servem de sinal para quem revisa. Uma consulta que falha ou não traz a informação não reprova o lançamento. Para pedir que uma recusa dessas seja revista, escreva para {{contactEmail}}.

**en**

> The address check also looks at the domain and the network that host the game. uloggd identifies the address's registrable domain (for jogo.example.com.br, it is example.com.br) from the Public Suffix List, a public list of which uloggd keeps a copy, without asking anyone. When these lookups are turned on, uloggd also queries public services: the domain registry's RDAP service, for the registrar, the registration, expiry, and last-change dates, the status, and the name servers; and RIPEstat, run by RIPE NCC, for the network (ASN), the network's holder, and the prefix of each of the server's IP addresses. uloggd does not keep the name or contact details of whoever registered the domain. This data is visible only to uloggd's team and in your account's data export, and it is kept for 180 days after the last check that used it. The check that approved the live release, or the one before it, is kept with this data for as long as that release is one of the two.
>
> uloggd may prevent a release from being submitted, approved, or made live when the network or the domain's registrar is on a uloggd blocklist or, for accounts without an invitation, when the domain was registered more recently than the minimum required at the time. Other information, and some entries on that list, only flag the release for the reviewer. A lookup that fails or returns nothing does not fail the release. To ask for such a refusal to be reviewed, write to {{contactEmail}}.

#### Section 8 (Suspensão, remoção e encerramento): report holds and bans. Adds three paragraphs after the first.

The criteria are named without their numbers on purpose (weights,
thresholds, windows and daily caps stay in the migration), as the re-review
weights already do: a number developers can compute is one they can game.

**pt-BR**

> Um jogo também pode sair do ar automaticamente por denúncias de jogadores, enquanto a moderação as analisa. Para isso, o uloggd considera quantas pessoas diferentes denunciaram e em quanto tempo, a gravidade do motivo (denúncias de segurança infantil e de golpe pesam mais), se quem denunciou jogou o jogo e o histórico dessa pessoa com denúncias. Não contam denúncias da sua própria conta, de contas recentes, sem e-mail verificado ou suspensas, nem as feitas antes do lançamento que está no ar. Uma única denúncia de segurança infantil feita por uma conta confiável pode bastar. O uloggd não divulga os números desses critérios, para que não sirvam para burlar o sistema.
>
> Toda ocultação automática é revisada por uma pessoa da equipe, sem que você precise pedir, e o jogo só volta ao ar por decisão dela: uma nova verificação do endereço não o devolve. Você é avisado quando o jogo sai do ar e quando volta, e continua podendo testá-lo pelo portal. Para explicar o caso ou pedir que a decisão seja revista, escreva para {{contactEmail}}.
>
> Se a sua conta for banida do site, o uloggd pode deixar de aceitar o domínio registrável inteiro dos seus jogos, e não só os endereços exatos, e pode revisar de novo outros jogos publicados sob o mesmo domínio.

**en**

> A game may also be taken down automatically because of player reports, while moderation reviews them. To decide, uloggd considers how many different people reported it and over how long, how serious the reason is (child safety and scam reports weigh more), whether the person who reported it played the game, and that person's history with reports. Reports from your own account, from recent or suspended accounts or accounts without a verified email, and reports made before the release now live do not count. A single child safety report from a trusted account may be enough. uloggd does not publish the numbers behind these criteria, so that they cannot be used to game the system.
>
> Every automatic takedown is reviewed by a person on the team without your having to ask, and the game comes back only by that person's decision: a new check of the address does not bring it back. You are notified when the game is taken down and when it comes back, and you can still test it from the portal. To explain the case or ask for the decision to be reviewed, write to {{contactEmail}}.
>
> If your account is banned from the site, uloggd may stop accepting the whole registrable domain of your games, not only their exact addresses, and may review other games published under the same domain again.

#### Section 11 (Alterações e contato): what a pending new version allows. Replaces the paragraph.

Optional: the current sentence stays true. This one says what 2b's
re-acceptance flow actually allows while a new version waits.

**pt-BR**

> Quando estes termos mudam, o portal apresenta a nova versão, que precisa ser aceita para continuar publicando. Até aceitá-la, você continua podendo editar rascunhos, verificar endereços, usar a URL de desenvolvimento, retirar envios e remover jogos, mas não ativa novos jogos, não envia lançamentos nem páginas da loja para revisão e não coloca lançamentos no ar; os jogos já publicados continuam no ar. Dúvidas podem ser enviadas para {{contactEmail}}.

**en**

> When these terms change, the portal presents the new version, which must be accepted to keep publishing. Until you accept it, you can still edit drafts, check addresses, use the development URL, withdraw submissions, and remove games, but you cannot enable new games, submit releases or store pages for review, or make releases live; games already published stay live. Questions may be sent to {{contactEmail}}.

### Política de Privacidade / Privacy Policy

#### Section 1 (Dados tratados): network lookups and report weight. Adds two paragraphs right after the Arcade paragraph.

**pt-BR**

> Ao verificar o endereço de um jogo do Arcade, o uloggd consulta serviços públicos sobre o domínio e a rede que hospedam o jogo: o RDAP do registro do domínio, encontrado pela lista da IANA, e o RIPEstat, mantido pelo RIPE NCC nos Países Baixos. Enviamos a esses serviços apenas o domínio, os endereços IP do servidor do jogo e o número da rede (ASN). Guardamos o registrador, as datas de registro, de expiração e de alteração, o status e os servidores de nomes do domínio, e a rede, o titular e o prefixo de cada endereço IP; nunca o nome, o e-mail, o telefone ou o endereço de quem registrou o domínio. Usamos esses dados para prevenir fraude e abuso e proteger os jogadores, com base no legítimo interesse (art. 7º, IX, da LGPD), avaliado em um teste de balanceamento documentado. Alguns desses serviços ficam fora do Brasil, então a consulta é uma transferência internacional de dados, feita com base no art. 33, [inciso a definir pela assessoria], da LGPD. Os dados ficam visíveis só para a equipe de moderação e na exportação de dados do desenvolvedor, e são guardados por 180 dias depois da última verificação que os usou, ou enquanto fizerem parte da verificação que aprovou um lançamento ainda em uso.
>
> Quando você denuncia um jogo do Arcade, a denúncia pode ajudar a tirar o jogo do ar automaticamente até a análise da moderação. Para dar peso a cada denúncia, usamos dados da sua conta: há quanto tempo ela existe, se o e-mail está verificado, se você jogou o jogo e quantas das suas denúncias anteriores a moderação confirmou ou descartou. Esse uso também se baseia no legítimo interesse (art. 7º, IX), de evitar abuso das denúncias e proteger os jogadores. O uloggd não informa ao desenvolvedor quem denunciou.

**en**

> When uloggd checks the address of an Arcade game, it queries public services about the domain and the network that host the game: the domain registry's RDAP service, found through IANA's list, and RIPEstat, run by RIPE NCC in the Netherlands. We send these services only the domain, the IP addresses of the game's server, and the network number (ASN). We keep the domain's registrar, registration, expiry, and change dates, status, and name servers, and the network, holder, and prefix of each IP address; never the name, email, phone number, or postal address of whoever registered the domain. We use this data to prevent fraud and abuse and to protect players, on the basis of legitimate interests (LGPD art. 7, IX), assessed in a documented balancing test. Some of these services are outside Brazil, so the lookup is an international data transfer, made under LGPD art. 33, [item to be set by counsel]. The data is visible only to the moderation team and in the developer's data export, and it is kept for 180 days after the last check that used it, or for as long as it is part of the check that approved a release still in use.
>
> When you report an Arcade game, the report may help take the game down automatically until moderation reviews it. To weigh each report, we use data from your account: how long it has existed, whether its email is verified, whether you played the game, and how many of your earlier reports moderation upheld or dismissed. This use also rests on legitimate interests (LGPD art. 7, IX): preventing abuse of reports and protecting players. uloggd does not tell the developer who reported the game.

### Termos de Uso / Terms of Use

#### Section 6 (Arcade): reports. Adds a fourth paragraph.

**pt-BR**

> As denúncias são analisadas pela moderação. Denúncias de várias pessoas, ou uma denúncia grave, podem tirar um jogo do ar automaticamente até que uma pessoa da equipe as analise. Denuncie só o que você viu: denúncias falsas ou de má-fé contam contra quem denuncia, as próximas denúncias da conta passam a pesar menos, e o abuso pode levar às medidas da seção 4.

**en**

> Reports are reviewed by moderation. Reports from several people, or one serious report, may take a game down automatically until a person on the team reviews them. Report only what you saw: false or bad-faith reports count against the reporter, the account's later reports carry less weight, and abuse may lead to the measures in section 4.

#### Section 6 (Arcade): IDN in the bar. Optional; adds a sentence at the end of the first paragraph.

**pt-BR**

> Um site com acentos ou letras de outros alfabetos aparece ali na forma ASCII, que começa com xn--.

**en**

> A site whose address has accents or letters from other scripts appears there in its ASCII form, which starts with xn--.

### Perguntas para a assessoria (2b)

1. **Dados pessoais.** Os dados de registro do domínio e os endereços IP do servidor de um desenvolvedor pessoa física são dados pessoais? Os textos acima os tratam como se fossem.
2. **Base legal.** O legítimo interesse (art. 7º, IX), com teste de balanceamento (art. 10), serve para as consultas RDAP e RIPEstat e para o peso das denúncias? Para as consultas, a execução de contrato (art. 7º, V) seria mais adequada, já que a verificação faz parte do serviço que o desenvolvedor pede? O RIPD e o registro das operações (art. 37) precisam incluir os dois tratamentos.
3. **Transferência internacional.** A base do tratamento é o legítimo interesse, mas o art. 33, IX só cobre as hipóteses dos incisos II, V e VI do art. 7º. Em qual hipótese do art. 33 (ou da Resolução CD/ANPD 19/2024) cabe enviar o domínio e os IPs a servidores RDAP no exterior e ao RIPEstat, nos Países Baixos? O texto da Política de Privacidade deixa o inciso em branco.
4. **Decisões automatizadas (art. 20).** A ocultação por denúncias e as recusas por rede ou por idade do domínio são decisões automatizadas que afetam o desenvolvedor. Toda ocultação é revisada por uma pessoa sem pedido, e os textos divulgam os critérios sem os números, para evitar fraude (art. 20, §1º, segredo comercial e industrial). Isso basta? Um pedido de revisão por e-mail atende o art. 20?
5. **Peso das denúncias.** O peso usa o histórico de quem denuncia (denúncias confirmadas e descartadas), uma forma de perfilamento. Quem denuncia pode ser adolescente: a idade mínima do Arcade é 16 e pode baixar até 12. A divulgação nos Termos de Uso e na Política de Privacidade basta, considerando o melhor interesse (art. 14)?
6. **Publicação aberta.** Uma data de nascimento autodeclarada basta para exigir 18 anos de quem publica? Abrir a publicação muda a resposta sobre o Arcade ser uma loja de aplicativos (Lei 15.211/2025, arts. 2º, VI, e 12; `docs/architecture/arcade.md` 5.7)?
7. **O que já funciona antes dos textos.** Entre o deploy de 2b e a revisão 2i, o bloqueio de publicação e o bloqueio do domínio inteiro após um banimento já funcionam, apoiados só no texto geral (Termos de Uso, seção 4; Termos do Arcade, seção 8). Isso basta, ou algum deles deve esperar o texto?

**Questions for counsel (2b), in English**

1. **Personal data.** Are a natural-person developer's domain registration facts and server IP addresses personal data? The texts above treat them as such.
2. **Legal basis.** Do legitimate interests (art. 7, IX), with a balancing test (art. 10), cover the RDAP and RIPEstat lookups and the weighting of reports? For the lookups, would contract performance (art. 7, V) fit better, since the check is part of the service the developer asks for? The RIPD and the record of processing (art. 37) need to cover both.
3. **International transfer.** The processing rests on legitimate interests, but art. 33, IX only covers the bases of art. 7, II, V and VI. Under which art. 33 hypothesis (or Resolution CD/ANPD 19/2024) can uloggd send the domain and IP addresses to RDAP servers abroad and to RIPEstat in the Netherlands? The Privacy Policy text leaves the item blank.
4. **Automated decisions (art. 20).** Holds by reports and refusals by network or domain age are automated decisions that affect the developer. Every hold is reviewed by a person without a request, and the texts give the criteria without the numbers, to prevent fraud (art. 20, §1, commercial and industrial secrecy). Is that enough? Does a review request by email satisfy art. 20?
5. **Report weight.** The weight uses the reporter's history (upheld and dismissed reports), a form of profiling. Reporters may be teenagers: Arcade's minimum age is 16 and may go down to 12. Is the disclosure in the Terms of Use and the Privacy Policy enough, given the best-interest rule (art. 14)?
6. **Open publishing.** Is a self-declared birth date enough to require publishers to be 18 or over? Does opening publishing change the answer on whether Arcade is an app store (Law 15,211/2025, arts. 2, VI, and 12; `docs/architecture/arcade.md` 5.7)?
7. **What runs before the texts.** Between the 2b deploy and the 2i revision, publisher blocks and the whole-domain denylist on a ban already run, resting only on the general texts (Terms of Use section 4; Developer Terms section 8). Is that enough, or should either wait for its text?

## What moved (filled by 2i)

Sub-phase 2i records here, per item, the approved wording that moved into
`legal-content.ts`, the new `ARCADE_DEVELOPER_TERMS_VERSION`, and what counsel
changed or left out.

| Item | Moved in | Version | Counsel's changes |
| ---- | -------- | ------- | ----------------- |
