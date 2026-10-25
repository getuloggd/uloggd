import { getSiteConfig } from "@/shared/constants/site-config";

export type LegalDocument =
  "terms" | "privacy" | "cookies" | "child-safety" | "arcade-developer-terms";

/**
 * The version of the Arcade developer terms a publisher accepts, kept in
 * `legal-versions.ts` so client pages can name it without this text. Any
 * change to the wording below is a new version and a new acceptance.
 *
 * DRAFT: the Arcade developer terms, and the Arcade paragraphs added to the
 * Privacy Policy, the Cookie Policy and the Terms of Use on 2026-10-13, were
 * written from `docs/architecture/arcade.md` (5.6, 5.7 and 10.2) for the owner
 * and counsel to review before the preview opens to any publisher.
 *
 * Missing before any publisher accepts: section 7 names the ANPD standard
 * contractual clauses as an annex, and the annex is not written yet. The
 * owner and counsel add it as a section of this document, so its text falls
 * inside the hash, and bump the version; until then no publisher whose
 * controller is outside Brazil is approved.
 */
export { ARCADE_DEVELOPER_TERMS_VERSION } from "./legal-versions";

type Section = { title: string; paragraphs: string[]; bullets?: string[] };
export type LegalContent = {
  title: string;
  intro: string;
  updated: string;
  sections: Section[];
};

const contact = "{{contactEmail}}";

const pt: Record<LegalDocument, LegalContent> = {
  cookies: {
    title: "Política de Cookies",
    intro:
      "Esta política descreve os cookies e armazenamentos realmente utilizados pelo uloggd.",
    updated: "Última atualização: 25 de outubro de 2026",
    sections: [
      {
        title: "1. Uso atual",
        paragraphs: [
          "Atualmente, o uloggd usa cookies estritamente necessários da própria aplicação para manter a sessão de autenticação. O Cloudflare Turnstile pode usar dados técnicos e armazenamento necessário para prevenção de abuso. A interface também pode usar armazenamento local para preferências funcionais.",
          "O player opcional do spawnd.gg não é carregado automaticamente. Ao selecionar “Jogar agora”, seu navegador se conecta ao spawnd, que pode usar armazenamento e dados técnicos conforme a própria política.",
          "Os GIFs dos comentários vêm do KLIPY e são carregados direto dos servidores dele quando um comentário com GIF aparece na tela ou quando você abre o seletor de GIFs. Atualmente, essas conexões não gravam cookies; o KLIPY recebe seu endereço IP e dados técnicos do navegador, como descreve a Política de Privacidade.",
          "Os jogos do Arcade são carregados do site de cada desenvolvedor, nunca do uloggd, e só depois que você escolhe Jogar. Dentro de um jogo, o site do desenvolvedor e os serviços de terceiros que ele usa podem usar cookies e armazenamento no seu navegador conforme as próprias políticas; o uloggd não controla nem lê esses dados. O que um jogo guarda no armazenamento do navegador enquanto roda no uloggd fica separado do que ele guarda no próprio site e é apagado quando você limpa os dados do uloggd no navegador. Os cookies não ficam separados assim: em alguns navegadores, como o Chrome, os cookies do desenvolvedor e dos terceiros dele são os mesmos dentro do jogo e no site do próprio desenvolvedor, o que pode permitir que o jogo reconheça seu navegador entre os dois sites.",
        ],
      },
      {
        title: "2. Categorias",
        paragraphs: [],
        bullets: [
          "Necessários: autenticação, segurança, balanceamento e prevenção de fraude.",
          "Preferências: idioma e escolhas da interface, quando salvas.",
          "Analytics: não utilizados atualmente.",
          "Marketing: não utilizados atualmente.",
        ],
      },
      {
        title: "3. Suas escolhas",
        paragraphs: [
          "O aviso de cookies informa o uso atual e permite abrir as Configurações de cookies a qualquer momento pelo rodapé. Como não há analytics ou marketing ativos, não solicitamos um aceite enganoso para essas categorias. Cookies necessários não podem ser desativados pela interface sem impedir login e recursos de segurança. Se categorias opcionais forem adicionadas, permanecerão bloqueadas até uma escolha válida, com opções equivalentes para aceitar ou recusar.",
        ],
      },
    ],
  },
  terms: {
    title: "Termos de Uso",
    intro:
      "Estes termos definem as regras para usar o uloggd e manter a comunidade segura e útil para quem gosta de jogos.",
    updated: "Última atualização: 13 de outubro de 2026",
    sections: [
      {
        title: "1. Aceitação e elegibilidade",
        paragraphs: [
          "Ao acessar ou criar uma conta no uloggd, você concorda com estes Termos e com a Política de Privacidade. Se você não concordar, não utilize o serviço.",
          "Pessoas menores de 18 anos devem usar a plataforma com conhecimento e supervisão de seus responsáveis. Recursos sociais podem exigir confirmação de idade e autorização do responsável.",
        ],
      },
      {
        title: "2. Sua conta",
        paragraphs: [
          "Você é responsável pelas informações fornecidas, pela segurança de suas credenciais e pelas atividades realizadas em sua conta. Avise-nos imediatamente se suspeitar de acesso não autorizado.",
        ],
      },
      {
        title: "3. Conteúdo e conduta",
        paragraphs: [
          "Você mantém os direitos sobre o conteúdo que publica e concede ao uloggd licença limitada para hospedá-lo e exibi-lo dentro do serviço.",
        ],
        bullets: [
          "Não publique conteúdo ilegal, enganoso, discriminatório ou que viole direitos de terceiros.",
          "Não pratique assédio, ameaça, perseguição, exploração sexual ou exposição de dados pessoais.",
          "Não tente invadir, automatizar abusivamente, prejudicar ou contornar a segurança da plataforma.",
          "Conteúdo que coloque crianças ou adolescentes em risco é estritamente proibido.",
        ],
      },
      {
        title: "4. Moderação",
        paragraphs: [
          "Podemos remover conteúdo, limitar recursos ou suspender contas que violem estes termos. Em situações urgentes de segurança, podemos agir sem aviso prévio e preservar informações conforme exigido por lei.",
        ],
      },
      {
        title: "5. Dados de jogos e terceiros",
        paragraphs: [
          "Informações de jogos são fornecidas pela IGDB e podem conter erros ou mudar. Links e serviços externos possuem seus próprios termos e políticas.",
        ],
      },
      {
        title: "6. Arcade",
        paragraphs: [
          "Os jogos do Arcade são feitos e hospedados por desenvolvedores independentes, cada um no próprio site, e aparecem dentro do uloggd. O uloggd revisa cada jogo e cada mudança de endereço antes de publicar, mas o site do desenvolvedor pode mudar depois da revisão. A barra do uloggd acima do jogo mostra o nome dele e o site que o hospeda.",
          "Para jogar, é preciso entrar na sua conta e ter a idade mínima do jogo e do Arcade. Um jogo só fica sabendo quem você é se você permitir, e você pode revogar essa permissão a qualquer momento em Configurações > Arcade.",
          "O uloggd nunca pede sua senha dentro de um jogo. Não digite senhas, códigos de verificação ou dados de pagamento em um jogo, e denuncie pela barra do jogo qualquer jogo que peça isso, que mande você rodar comandos ou instalar programas, ou que coloque alguém em risco.",
        ],
      },
      {
        title: "7. Disponibilidade e responsabilidade",
        paragraphs: [
          "O uloggd é fornecido conforme disponível. Trabalhamos para manter o serviço seguro e confiável, mas não garantimos funcionamento ininterrupto. Nada nestes termos exclui direitos obrigatórios previstos na legislação brasileira.",
        ],
      },
      {
        title: "8. Alterações e contato",
        paragraphs: [
          `Podemos atualizar estes termos para refletir mudanças no serviço ou na lei. Alterações relevantes serão comunicadas de forma clara. Dúvidas podem ser enviadas para ${contact}.`,
        ],
      },
    ],
  },
  privacy: {
    title: "Política de Privacidade",
    intro:
      "Esta política explica quais dados o uloggd usa, para quê e quais escolhas você tem.",
    updated: "Última atualização: 25 de outubro de 2026",
    sections: [
      {
        title: "1. Dados tratados",
        paragraphs: [
          "Tratamos dados técnicos essenciais, como endereço IP, tipo de navegador e registros de segurança, além de e-mail, username, perfil, biblioteca, avaliações, listas, comentários, bloqueios, denúncias e preferências quando você usa esses recursos.",
          "No cadastro, coletamos sua data de nascimento para aplicar proteção etária conforme a Classificação Indicativa brasileira. Ela não aparece no perfil e, como medida de integridade, não pode ser alterada depois da confirmação. A data informada pelo usuário é uma autodeclaração e poderá ser complementada por métodos de aferição adequados ao risco.",
          "A autenticação é gerenciada pelo uloggd com Better Auth; o PostgreSQL atualmente hospedado no Supabase armazena os dados da conta; Resend entrega e-mails transacionais; Cloudflare Turnstile previne abuso; e Square Cloud Blob hospeda avatares, banners e imagens enviados voluntariamente. Google, Discord ou Twitch tratam dados quando você escolhe o respectivo login. Dados de catálogo vêm da IGDB.",
          "Quando você escolhe carregar uma demo incorporada, o player do spawnd.gg é conectado e pode tratar endereço IP, dados técnicos, cookies e informações da sessão de jogo conforme os termos e a política do próprio spawnd. O player permanece bloqueado até essa ação explícita.",
          "Os GIFs dos comentários vêm do KLIPY. Quando você abre o seletor de GIFs, seu navegador se conecta direto ao KLIPY, que recebe seu endereço IP, dados técnicos do navegador, o idioma do site e os termos que você pesquisa. Ao publicar um comentário com GIF, seu navegador avisa o KLIPY de que aquele GIF foi compartilhado, junto com o termo pesquisado que levou a ele. Sempre que um comentário com GIF aparece na tela, inclusive para quem não entrou na conta, seu navegador carrega o GIF dos servidores do KLIPY, que recebem seu endereço IP e dados técnicos do navegador. O comentário guarda só a referência do GIF escolhido no KLIPY (endereços, título e dimensões), nunca o arquivo. O KLIPY trata esses dados conforme os próprios termos e a própria política de privacidade.",
          "Quando você abre um jogo do Arcade, ele é carregado direto do site do desenvolvedor, fora do uloggd. Seu navegador se conecta aos servidores do desenvolvedor, que recebem seu endereço IP e dados técnicos do navegador e podem usar cookies, armazenamento e serviços de terceiros conforme a política de privacidade dele; o desenvolvedor é o controlador desses dados. Em alguns navegadores, como o Chrome, os cookies do desenvolvedor e dos terceiros dele são compartilhados com o site do próprio desenvolvedor, o que pode permitir que ele reconheça seu navegador fora do uloggd. O uloggd só informa a um jogo um identificador exclusivo daquele jogo e o apelido que você escolher, e só com a sua permissão; nunca envia seu e-mail, sua conta ou sua idade. Você pode revogar essa permissão em Configurações > Arcade, e avisamos o desenvolvedor quando você revoga, pede para esquecer o jogo, troca o apelido ou exclui a conta. Registramos as partidas (jogo, horário e duração) para segurança e moderação e as apagamos após 90 dias.",
          "Quando você solicita uma importação do Backloggd, enviamos ao serviço apenas a requisição necessária para ler a coleção pública indicada. Processamos somente links de jogos, validamos as correspondências com a IGDB e mantemos a prévia temporária pelo período necessário para sua confirmação; não coletamos credenciais, avaliações, notas ou diário do Backloggd.",
          "Usamos cookies de sessão necessários e armazenamento funcional conforme descrito na Política de Cookies. Não usamos atualmente analytics ou marketing.",
        ],
      },
      {
        title: "2. Finalidades",
        bullets: [
          "Fornecer, personalizar e melhorar a plataforma.",
          "Manter contas e preferências sincronizadas.",
          "Prevenir fraude, abuso e incidentes de segurança.",
          "Restringir jogos incompatíveis com a faixa etária registrada.",
          "Moderar conteúdo e proteger a comunidade.",
          "Cumprir obrigações legais e responder a solicitações válidas.",
        ],
        paragraphs: [],
      },
      {
        title: "3. Bases legais e compartilhamento",
        paragraphs: [
          "Tratamos dados conforme bases legais aplicáveis da LGPD, incluindo execução de contrato, consentimento, legítimo interesse avaliado e cumprimento de obrigação legal. Compartilhamos somente o necessário com provedores de infraestrutura, segurança e serviços solicitados por você. Não vendemos dados pessoais.",
        ],
      },
      {
        title: "4. Retenção e segurança",
        paragraphs: [
          "Mantemos dados pelo período necessário às finalidades informadas, obrigações legais e defesa de direitos. Aplicamos controles de acesso, minimização, comunicação criptografada e monitoramento, mas nenhum sistema é completamente imune a riscos.",
        ],
      },
      {
        title: "5. Seus direitos",
        paragraphs: [
          `Você pode solicitar confirmação, acesso, correção, portabilidade quando aplicável, anonimização, eliminação, informação sobre compartilhamento ou revisão de consentimento pelo e-mail ${contact}. Podemos pedir informações para confirmar sua identidade.`,
        ],
      },
      {
        title: "6. Crianças e adolescentes",
        paragraphs: [
          "O tratamento deve sempre observar o melhor interesse de crianças e adolescentes. O cadastro exige idade mínima de 12 anos; não oferecemos atualmente um fluxo de conta para crianças com consentimento de responsável. Aplicamos coleta mínima, linguagem acessível e configurações protetivas por padrão. Consulte nossa página de Segurança Infantil.",
        ],
      },
      {
        title: "7. Contato",
        paragraphs: [
          `Para questões de privacidade ou exercício de direitos, escreva para ${contact}.`,
        ],
      },
    ],
  },
  "child-safety": {
    title: "Segurança Infantil",
    intro:
      "O uloggd não tolera exploração, abuso ou qualquer conteúdo que coloque crianças e adolescentes em risco.",
    updated: "Última atualização: 12 de julho de 2026",
    sections: [
      {
        title: "Nossa abordagem",
        paragraphs: [
          "Projetamos recursos considerando o melhor interesse de crianças e adolescentes, privacidade elevada por padrão, coleta mínima de dados e limites apropriados para interações sociais. Recursos de mensagem e publicação deverão incluir denúncia, bloqueio e controles de visibilidade antes de serem lançados.",
        ],
      },
      {
        title: "Conteúdo estritamente proibido",
        bullets: [
          "Material de abuso ou exploração sexual infantil, real ou gerado artificialmente.",
          "Aliciamento, sexualização, chantagem, extorsão ou solicitação de imagens íntimas.",
          "Incentivo a automutilação, violência, desafios perigosos ou atividades ilegais.",
          "Exposição de localização, escola, contato ou outros dados pessoais de menores sem autorização.",
          "Assédio, perseguição, discurso de ódio ou tentativa de levar conversas para canais inseguros.",
        ],
        paragraphs: [],
      },
      {
        title: "Denúncia e resposta",
        paragraphs: [
          `Envie denúncias para ${contact} com o assunto “Segurança Infantil”. Informe o link, usuário e uma descrição objetiva. Não baixe, copie nem encaminhe material ilegal. Priorizaremos esses relatos, removeremos conteúdo quando necessário, preservaremos evidências e cooperaremos com autoridades competentes.`,
        ],
      },
      {
        title: "Ajuda imediata no Brasil",
        paragraphs: [
          "Se houver perigo imediato, procure a polícia. Violações contra crianças e adolescentes podem ser denunciadas pelo Disque 100, Conselho Tutelar, Polícia Civil ou Comunica PF. A SaferNet também oferece orientação e canal de denúncia. Uma denúncia ao uloggd não substitui a comunicação às autoridades.",
        ],
      },
      {
        title: "Famílias e responsáveis",
        paragraphs: [
          "Recomendamos diálogo frequente sobre privacidade, contatos desconhecidos e compartilhamento de imagens. Responsáveis podem solicitar informações, revisão ou exclusão de dados de uma criança pelo nosso canal de contato.",
        ],
      },
      {
        title: "Compromisso de evolução",
        paragraphs: [
          "Antes de liberar contas e recursos sociais, implementaremos aferição de idade adequada ao risco, consentimento parental quando aplicável, segurança por padrão, ferramentas de denúncia e procedimentos documentados de resposta.",
        ],
      },
    ],
  },
  // DRAFT for the owner and counsel (see ARCADE_DEVELOPER_TERMS_VERSION).
  "arcade-developer-terms": {
    title: "Termos do Arcade para Desenvolvedores",
    intro:
      "Estes termos valem para quem publica jogos no Arcade do uloggd. Eles se somam aos Termos de Uso e à Política de Privacidade, e você os aceita no portal de desenvolvedores antes de ativar o Arcade em um aplicativo.",
    updated: "Versão 2026-10-13 · Última atualização: 13 de outubro de 2026",
    sections: [
      {
        title: "1. Como o Arcade funciona",
        paragraphs: [
          "Você hospeda o jogo no seu próprio site, em HTTPS, e cadastra o endereço dele no portal. O uloggd exibe esse endereço dentro de uma página própria, com a barra do uloggd sempre visível acima do jogo. O uloggd nunca hospeda, copia nem repassa os arquivos do jogo: o site, o que ele carrega e o que ele faz são de sua responsabilidade.",
          "Cada jogo usa uma origem só dele (na prática, um subdomínio), comprovada pelo arquivo /.well-known/uloggd-arcade.json, sem redirecionamentos e com framing permitido para o uloggd. Nenhum endereço pode estar no uloggd ou imitar o nome dele.",
        ],
      },
      {
        title: "2. Quem pode publicar",
        paragraphs: [
          "Durante a prévia, só contas convidadas publicam. Além do convite, a conta precisa ter verificação em duas etapas ativa, e-mail verificado, pelo menos 30 dias de existência, nenhuma suspensão no site e pertencer a uma pessoa com 18 anos ou mais. O uloggd registra a versão destes termos que você aceitou e o resumo (sha256) do texto aceito.",
        ],
      },
      {
        title: "3. Revisão e o que pode mudar",
        paragraphs: [
          "Cada lançamento (endereço, permissões, capacidades, terceiros declarados e endereço de eventos de dados) e cada mudança da página da loja passam por revisão de uma pessoa da equipe antes de valer. A revisão certifica um momento: o uloggd verifica o endereço todos os dias, pode revisar o jogo de novo a qualquer momento e recebe denúncias dos jogadores.",
          "Sem um novo lançamento, você pode publicar correções e atualizações de conteúdo que caibam na descrição, na classificação, nas permissões e nos terceiros já revisados. Uma mudança de classificação vai pela página da loja. Precisam de um novo lançamento, e são avaliados pela seção 4, que proíbe alguns deles: nova coleta de dados, um novo terceiro, monetização, fluxos de login e qualquer comunicação entre usuários.",
          "Mostrar ao revisor ou à verificação um conteúdo diferente do que os jogadores recebem, ou mudar o comportamento do jogo depois da revisão para escapar dela, encerra a conta.",
        ],
      },
      {
        title: "4. Regras de conteúdo",
        paragraphs: [
          "Todo jogador do Arcade é tratado como alguém que pode ter 12 anos. Por isso, os jogos seguem estas regras:",
        ],
        bullets: [
          "O jogo funciona como descrito, e a autoclassificação indicativa (de L a 16 durante a prévia) é honesta.",
          "Nenhum formulário de login, senha, código de verificação ou pagamento, nem desenhado na tela do jogo. Qualquer pedido desses em um jogo leva à recusa e a uma sinalização da conta.",
          "Nenhuma instrução para rodar comandos, colar algo no sistema ou instalar programas ou extensões.",
          "Nenhuma caixa de recompensa ou item aleatório pago, nunca.",
          "Nenhum rastreador entre sites, anúncio comportamental ou direcionado, SDK de anúncios, ferramenta de gravação de sessão ou biblioteca de fingerprinting.",
          "Por enquanto, nenhum texto livre, voz, vídeo ou troca de conteúdo entre usuários. Mensagens prontas e emotes são permitidos.",
          "Nenhuma monetização durante a primeira fase do Arcade.",
          "Cada capacidade, permissão e serviço de terceiro tem justificativa, e todo terceiro que o jogo carrega está declarado no lançamento.",
          "Nenhum uso enganoso de marcas ou da identidade do uloggd, e nenhuma propriedade intelectual sem licença.",
          "Nenhum conteúdo sexual, nem nada que coloque crianças ou adolescentes em risco.",
        ],
      },
      {
        title: "5. Crianças e adolescentes",
        paragraphs: [
          "Você trata os dados dos jogadores sempre no melhor interesse da criança e do adolescente (art. 14 da LGPD) e respeita o Estatuto Digital da Criança e do Adolescente (Lei 15.211/2025). Como o jogo nunca sabe a idade de quem joga, essas proteções valem para todos os jogadores.",
        ],
      },
      {
        title: "6. Dados dos jogadores",
        paragraphs: [
          "O uloggd e você são controladores independentes: nenhum dos dois trata dados em nome do outro. Com o consentimento do jogador, o uloggd informa ao jogo apenas um identificador exclusivo daquele jogo e o apelido que o jogador escolheu. O que o seu site coleta por conta própria (endereço IP, dados de jogo, métricas) é tratamento seu.",
        ],
        bullets: [
          "Mantenha uma política de privacidade acessível que indique as bases legais, o controlador (nome e país) e o contato de privacidade informados na página da loja.",
          "Responda às solicitações dos titulares em até 15 dias.",
          "Ao pedir o identificador do jogador, informe um endereço de eventos de dados e aja em até 15 dias sobre cada evento (revogação, pedido para esquecer, troca de apelido e exclusão de conta).",
          "Verifique o token de identidade no seu servidor a cada início de sessão, e mantenha sessões de no máximo 24 horas.",
          "Não ligue os identificadores de jogos diferentes entre si nem a contas do uloggd, e não venda dados de jogadores.",
          "Avise o uloggd e a ANPD em até 3 dias úteis sobre qualquer incidente de segurança com dados de jogadores (Resolução CD/ANPD 15/2024) e coopere com a ANPD.",
          "Apague os dados dos jogadores quando o jogo for removido do Arcade, salvo obrigação legal de guardá-los.",
        ],
      },
      {
        title: "7. Transferência internacional",
        paragraphs: [
          "Se o controlador indicado na página da loja estiver fora do Brasil, os jogadores são avisados disso antes de consentir, e as cláusulas-padrão contratuais da ANPD (Resolução CD/ANPD 19/2024) passam a fazer parte destes termos como anexo, regendo os dados que o uloggd informa ao jogo.",
        ],
      },
      {
        title: "8. Suspensão, remoção e encerramento",
        paragraphs: [
          "O uloggd pode ocultar, suspender ou parar de exibir um jogo a qualquer momento, inclusive sem aviso prévio em situações de risco. Você pode remover o jogo do Arcade pelo portal. Depois da remoção, o uloggd guarda as evidências por 180 dias, e o nome do jogo no endereço e a origem dele não são reutilizados por ninguém.",
          "Mostrar conteúdo diferente para a revisão, mudar o comportamento do jogo para escapar dela e qualquer abuso contra crianças ou adolescentes encerram a conta.",
        ],
      },
      {
        title: "9. Marcas e conteúdo",
        paragraphs: [
          `Você mantém os direitos sobre o jogo e concede ao uloggd licença para exibir o nome, as imagens e os textos da página da loja dentro do serviço. Avisos de violação de direitos autorais podem ser enviados para ${contact}.`,
        ],
      },
      {
        title: "10. Responsabilidade",
        paragraphs: [
          "Você responde pelo seu site, pelo jogo e pelos dados que trata. O Arcade é oferecido conforme disponível, e o uloggd não garante funcionamento ininterrupto. Nada nestes termos exclui direitos obrigatórios previstos na legislação brasileira.",
        ],
      },
      {
        title: "11. Alterações e contato",
        paragraphs: [
          `Uma nova versão destes termos é apresentada no portal e precisa ser aceita para continuar publicando. Dúvidas podem ser enviadas para ${contact}.`,
        ],
      },
    ],
  },
};

const en: Record<LegalDocument, LegalContent> = {
  cookies: {
    title: "Cookie Policy",
    intro:
      "This policy describes the cookies and storage uloggd actually uses.",
    updated: "Last updated: October 25, 2026",
    sections: [
      {
        title: "1. Current use",
        paragraphs: [
          "uloggd currently uses strictly necessary application cookies to maintain authentication sessions. Cloudflare Turnstile may use technical data and necessary storage to prevent abuse. The interface may also use local storage for functional preferences.",
          "The optional spawnd.gg player is not loaded automatically. When you select “Play now,” your browser connects to spawnd, which may use storage and technical data under its own policy.",
          "Comment GIFs come from KLIPY and load straight from its servers when a comment with a GIF appears on screen or when you open the GIF picker. These connections do not currently set cookies; KLIPY receives your IP address and technical browser data, as the Privacy Policy describes.",
          "Arcade games load from each developer's own site, never from uloggd, and only after you choose Play. Inside a game, the developer's site and the third-party services it uses may use cookies and storage in your browser under their own policies; uloggd neither controls nor reads that data. What a game keeps in browser storage while it runs on uloggd stays separate from what it keeps on its own site and is deleted when you clear uloggd's data in your browser. Cookies are not kept apart in the same way: in some browsers, such as Chrome, the cookies of the developer and its third parties are the same inside the game and on the developer's own site, which can let the game recognize your browser across the two sites.",
        ],
      },
      {
        title: "2. Categories",
        paragraphs: [],
        bullets: [
          "Necessary: authentication, security, load balancing, and fraud prevention.",
          "Preferences: language and interface choices, when saved.",
          "Analytics: not currently used.",
          "Marketing: not currently used.",
        ],
      },
      {
        title: "3. Your choices",
        paragraphs: [
          "The cookie notice explains current use, and Cookie settings can be reopened at any time from the footer. Because no analytics or marketing is active, we do not request misleading consent for those categories. Necessary cookies cannot be disabled in the interface without preventing sign-in and security features. If optional categories are added, they will remain blocked until a valid choice, with equivalent accept and reject options.",
        ],
      },
    ],
  },
  terms: {
    title: "Terms of Use",
    intro:
      "These terms set the rules for using uloggd and keeping the community safe and useful for people who enjoy games.",
    updated: "Last updated: October 13, 2026",
    sections: [
      {
        title: "1. Acceptance and eligibility",
        paragraphs: [
          "By accessing or creating an account on uloggd, you agree to these Terms and the Privacy Policy. If you do not agree, do not use the service.",
          "People under 18 must use the platform with the knowledge and supervision of a parent or guardian. Social features may require age confirmation and parental authorization.",
        ],
      },
      {
        title: "2. Your account",
        paragraphs: [
          "You are responsible for the information you provide, the security of your credentials, and activity performed through your account. Notify us immediately if you suspect unauthorized access.",
        ],
      },
      {
        title: "3. Content and conduct",
        paragraphs: [
          "You retain the rights to content you publish and grant uloggd a limited license to host and display it within the service.",
        ],
        bullets: [
          "Do not publish illegal, misleading, discriminatory content or content that violates third-party rights.",
          "Do not harass, threaten, stalk, sexually exploit, or expose another person's private information.",
          "Do not attempt to break into, abusively automate, damage, or bypass the platform's security.",
          "Content that puts children or teenagers at risk is strictly prohibited.",
        ],
      },
      {
        title: "4. Moderation",
        paragraphs: [
          "We may remove content, limit features, or suspend accounts that violate these terms. In urgent safety situations, we may act without prior notice and preserve information as required by law.",
        ],
      },
      {
        title: "5. Game data and third parties",
        paragraphs: [
          "Game information is provided by IGDB and may contain errors or change. External links and services are governed by their own terms and policies.",
        ],
      },
      {
        title: "6. Arcade",
        paragraphs: [
          "Arcade games are made and hosted by independent developers, each on their own site, and appear inside uloggd. uloggd reviews every game and every change of address before it is published, but a developer's site can change after review. The uloggd bar above the game shows its name and the site that hosts it.",
          "To play, you must be signed in and meet the minimum age of the game and of Arcade. A game only learns who you are if you allow it, and you can revoke that permission at any time in Settings > Arcade.",
          "uloggd never asks for your password inside a game. Do not type passwords, verification codes or payment details into a game, and report from the game's bar any game that asks for them, tells you to run commands or install software, or puts anyone at risk.",
        ],
      },
      {
        title: "7. Availability and liability",
        paragraphs: [
          "uloggd is provided as available. We work to keep the service safe and reliable but do not guarantee uninterrupted operation. Nothing in these terms excludes mandatory rights under Brazilian law.",
        ],
      },
      {
        title: "8. Changes and contact",
        paragraphs: [
          `We may update these terms to reflect changes to the service or the law. Material changes will be communicated clearly. Questions may be sent to ${contact}.`,
        ],
      },
    ],
  },
  privacy: {
    title: "Privacy Policy",
    intro:
      "This policy explains which data uloggd uses, why it is used, and the choices available to you.",
    updated: "Last updated: October 25, 2026",
    sections: [
      {
        title: "1. Data we process",
        paragraphs: [
          "We process essential technical data such as IP address, browser type, and security logs, as well as email, username, profile, game library, reviews, lists, comments, blocks, reports, and preferences when you use those features.",
          "During registration, we collect your birth date to apply age protection based on Brazil's age-rating system. It is not shown on your profile and, as an integrity measure, cannot be changed after confirmation. The date entered by the user is self-declared and may be supplemented by risk-appropriate age-assurance methods.",
          "uloggd manages authentication with Better Auth; PostgreSQL currently hosted on Supabase stores account data; Resend delivers transactional email; Cloudflare Turnstile prevents abuse; and Square Cloud Blob hosts avatars, banners, and images you voluntarily upload. Google, Discord, or Twitch process data when you choose that sign-in provider. Catalog data comes from IGDB.",
          "When you choose to load an embedded demo, the spawnd.gg player connects and may process your IP address, technical data, cookies, and play-session information under spawnd's own terms and privacy policy. The player remains blocked until that explicit action.",
          "Comment GIFs come from KLIPY. When you open the GIF picker, your browser connects directly to KLIPY, which receives your IP address, technical browser data, the site's language, and the terms you search for. When you publish a comment with a GIF, your browser tells KLIPY that the GIF was shared, along with the search term that led to it. Whenever a comment with a GIF appears on screen, including for people who are not signed in, your browser loads the GIF from KLIPY's servers, which receive your IP address and technical browser data. The comment stores only a reference to the chosen GIF on KLIPY (its addresses, title, and dimensions), never the file. KLIPY processes this data under its own terms and privacy policy.",
          "When you open an Arcade game, it loads directly from the developer's site, outside uloggd. Your browser connects to the developer's servers, which receive your IP address and technical browser data and may use cookies, storage, and third-party services under the developer's own privacy policy; the developer is the controller of that data. In some browsers, such as Chrome, the cookies of the developer and its third parties are shared with the developer's own site, which can let the developer recognize your browser outside uloggd. uloggd tells a game only an identifier unique to that game and the nickname you choose, and only with your permission; it never sends your email, your account, or your age. You can revoke that permission in Settings > Arcade, and we notify the developer when you revoke it, ask to forget the game, change the nickname, or delete your account. We record plays (game, time, and duration) for security and moderation and delete them after 90 days.",
          "When you request a Backloggd import, we send only the request needed to read the public collection you identify. We process game links only, validate matches against IGDB, and retain the temporary preview only as long as needed for your confirmation; we do not collect Backloggd credentials, reviews, notes, or journal data.",
          "We use necessary session cookies and functional storage as described in the Cookie Policy. We do not currently use analytics or marketing.",
        ],
      },
      {
        title: "2. Purposes",
        paragraphs: [],
        bullets: [
          "Provide, personalize, and improve the platform.",
          "Keep accounts and preferences synchronized.",
          "Prevent fraud, abuse, and security incidents.",
          "Restrict games that are incompatible with the registered age group.",
          "Moderate content and protect the community.",
          "Comply with legal obligations and respond to valid requests.",
        ],
      },
      {
        title: "3. Legal bases and sharing",
        paragraphs: [
          "We process data under the applicable legal bases of Brazil's LGPD, including contract performance, consent, assessed legitimate interests, and compliance with legal obligations. We share only what is necessary with infrastructure and security providers and services requested by you. We do not sell personal data.",
        ],
      },
      {
        title: "4. Retention and security",
        paragraphs: [
          "We keep data for as long as necessary for the stated purposes, legal obligations, and the defense of rights. We apply access controls, minimization, encrypted communications, and monitoring, but no system is completely immune to risk.",
        ],
      },
      {
        title: "5. Your rights",
        paragraphs: [
          `You may request confirmation, access, correction, portability where applicable, anonymization, deletion, information about sharing, or withdrawal of consent by emailing ${contact}. We may request information to verify your identity.`,
        ],
      },
      {
        title: "6. Children and teenagers",
        paragraphs: [
          "Processing must always consider the best interests of children and teenagers. Registration requires a minimum age of 12; we do not currently offer a child-account flow with parental consent. We apply data minimization, accessible language, and protective defaults. See our Child Safety page.",
        ],
      },
      {
        title: "7. Contact",
        paragraphs: [
          `For privacy questions or to exercise your rights, email ${contact}.`,
        ],
      },
    ],
  },
  "child-safety": {
    title: "Child Safety",
    intro:
      "uloggd does not tolerate exploitation, abuse, or any content that puts children and teenagers at risk.",
    updated: "Last updated: July 12, 2026",
    sections: [
      {
        title: "Our approach",
        paragraphs: [
          "We design features around the best interests of children and teenagers, high privacy by default, minimal data collection, and appropriate limits on social interactions. Messaging and publishing features must include reporting, blocking, and visibility controls before release.",
        ],
      },
      {
        title: "Strictly prohibited content",
        paragraphs: [],
        bullets: [
          "Child sexual abuse or exploitation material, whether real or artificially generated.",
          "Grooming, sexualization, blackmail, extortion, or requests for intimate images.",
          "Encouragement of self-harm, violence, dangerous challenges, or illegal activity.",
          "Exposure of a minor's location, school, contact details, or other personal information without authorization.",
          "Harassment, stalking, hate speech, or attempts to move conversations to unsafe channels.",
        ],
      },
      {
        title: "Reporting and response",
        paragraphs: [
          `Send reports to ${contact} with the subject “Child Safety.” Include the link, username, and a factual description. Do not download, copy, or forward illegal material. We will prioritize these reports, remove content when necessary, preserve evidence, and cooperate with the appropriate authorities.`,
        ],
      },
      {
        title: "Immediate help in Brazil",
        paragraphs: [
          "If someone is in immediate danger, contact the police. Violations against children and teenagers may be reported through Disque 100, the local Guardianship Council, Civil Police, or Comunica PF. SaferNet also provides guidance and a reporting channel. Reporting to uloggd does not replace notifying the authorities.",
        ],
      },
      {
        title: "Families and guardians",
        paragraphs: [
          "We recommend regular conversations about privacy, unknown contacts, and image sharing. Parents and guardians may request information, review, or deletion of a child's data through our contact channel.",
        ],
      },
      {
        title: "Commitment to improvement",
        paragraphs: [
          "Before releasing accounts and social features, we will implement risk-appropriate age assurance, parental consent where applicable, safety by default, reporting tools, and documented response procedures.",
        ],
      },
    ],
  },
  // DRAFT for the owner and counsel (see ARCADE_DEVELOPER_TERMS_VERSION).
  "arcade-developer-terms": {
    title: "Arcade Developer Terms",
    intro:
      "These terms apply to anyone who publishes games on uloggd Arcade. They add to the Terms of Use and the Privacy Policy, and you accept them in the developer portal before enabling Arcade on an app.",
    updated: "Version 2026-10-13 · Last updated: October 13, 2026",
    sections: [
      {
        title: "1. How Arcade works",
        paragraphs: [
          "You host the game on your own site, over HTTPS, and register its address in the portal. uloggd shows that address inside a page of its own, with the uloggd bar always visible above the game. uloggd never hosts, copies, or relays the game's files: the site, what it loads, and what it does are your responsibility.",
          "Each game uses an origin of its own (in practice, a subdomain), proven by the /.well-known/uloggd-arcade.json file, with no redirects and with framing allowed for uloggd. No address may be on uloggd or imitate its name.",
        ],
      },
      {
        title: "2. Who can publish",
        paragraphs: [
          "During the preview, only invited accounts can publish. Beyond the invitation, the account must have two-step verification turned on, a verified email, at least 30 days of age, and no site suspension, and must belong to a person aged 18 or over. uloggd records the version of these terms you accepted and the digest (sha256) of the text you accepted.",
        ],
      },
      {
        title: "3. Review and what may change",
        paragraphs: [
          "Every release (address, permissions, capabilities, declared third parties, and data events address) and every change to the store page is reviewed by a person on the team before it takes effect. A review certifies a moment: uloggd checks the address every day, may review the game again at any time, and receives reports from players.",
          "Without a new release, you may publish fixes and content updates that fit the description, rating, permissions, and third parties already reviewed. A rating change goes through the store page. A new release is needed for new data collection, a new third party, monetization, sign-in flows, and any communication between users, and these are judged against section 4, which forbids some of them.",
          "Showing the reviewer or the check different content from what players receive, or changing the game's behavior after review to escape it, ends the account.",
        ],
      },
      {
        title: "4. Content rules",
        paragraphs: [
          "Every Arcade player is treated as someone who may be 12 years old. Games therefore follow these rules:",
        ],
        bullets: [
          "The game works as described, and its self-assessed age rating (L to 16 during the preview) is honest.",
          "No sign-in, password, verification code, or payment form, not even drawn on the game's canvas. Any such request in a game leads to rejection and a flag on the account.",
          "No instructions to run commands, paste anything into the system, or install software or extensions.",
          "No loot boxes or paid random items, ever.",
          "No cross-site trackers, behavioral or targeted advertising, ad SDKs, session-replay tools, or fingerprinting libraries.",
          "For now, no free text, voice, video, or content exchange between users. Preset messages and emotes are allowed.",
          "No monetization during Arcade's first phase.",
          "Every capability, permission, and third-party service has a reason, and every third party the game loads is declared in the release.",
          "No deceptive use of trademarks or of uloggd's identity, and no unlicensed intellectual property.",
          "No sexual content, and nothing that puts children or teenagers at risk.",
        ],
      },
      {
        title: "5. Children and teenagers",
        paragraphs: [
          "You always process players' data in the best interest of children and teenagers (LGPD art. 14) and comply with Brazil's Digital Statute of Children and Adolescents (Law 15,211/2025). Because a game never knows a player's age, these protections apply to every player.",
        ],
      },
      {
        title: "6. Player data",
        paragraphs: [
          "uloggd and you are independent controllers: neither processes data on the other's behalf. With the player's consent, uloggd tells the game only an identifier unique to that game and the nickname the player chose. What your site collects on its own (IP address, gameplay data, metrics) is your own processing.",
        ],
        bullets: [
          "Keep an accessible privacy policy that states the legal bases, the controller (name and country), and the privacy contact given on the store page.",
          "Answer data-subject requests within 15 days.",
          "When you ask for the player's identifier, provide a data events address and act on each event (revocation, a request to forget, a nickname change, and account deletion) within 15 days.",
          "Verify the identity token on your server at every session start, and keep sessions to at most 24 hours.",
          "Do not link the identifiers of different games to each other or to uloggd accounts, and do not sell player data.",
          "Notify uloggd and the ANPD within 3 working days of any security incident involving player data (ANPD Resolution CD/ANPD 15/2024), and cooperate with the ANPD.",
          "Delete players' data when the game is removed from Arcade, unless the law requires you to keep it.",
        ],
      },
      {
        title: "7. International transfer",
        paragraphs: [
          "If the controller named on the store page is outside Brazil, players are told so before they consent, and the ANPD standard contractual clauses (Resolution CD/ANPD 19/2024) become part of these terms as an annex, governing the data uloggd tells the game.",
        ],
      },
      {
        title: "8. Suspension, removal, and termination",
        paragraphs: [
          "uloggd may hide, suspend, or stop showing a game at any time, including without prior notice when there is a risk. You can remove the game from Arcade in the portal. After removal, uloggd keeps the evidence for 180 days, and nobody reuses the game's name in the address or its origin.",
          "Showing different content to the review, changing the game's behavior to escape it, and any abuse of children or teenagers end the account.",
        ],
      },
      {
        title: "9. Trademarks and content",
        paragraphs: [
          `You keep the rights to the game and grant uloggd a license to show the store page's name, images, and text within the service. Copyright notices may be sent to ${contact}.`,
        ],
      },
      {
        title: "10. Liability",
        paragraphs: [
          "You are responsible for your site, the game, and the data you process. Arcade is provided as available, and uloggd does not guarantee uninterrupted operation. Nothing in these terms excludes mandatory rights under Brazilian law.",
        ],
      },
      {
        title: "11. Changes and contact",
        paragraphs: [
          `A new version of these terms is presented in the portal and must be accepted to keep publishing. Questions may be sent to ${contact}.`,
        ],
      },
    ],
  },
};

export function isLegalDocument(value: string): value is LegalDocument {
  return (
    value === "terms" ||
    value === "privacy" ||
    value === "cookies" ||
    value === "child-safety" ||
    value === "arcade-developer-terms"
  );
}

/**
 * These are binding documents, so they only exist in the languages they were
 * actually written in. A locale without its own version reads the English
 * text, and the page says so instead of pretending it was translated.
 */
export const legalLocales = ["pt-BR", "en"];

export function legalContentLocale(lang: string) {
  return lang === "pt-BR" ? "pt-BR" : "en";
}

export function getLegalContent(lang: string, document: LegalDocument) {
  const content = (legalContentLocale(lang) === "en" ? en : pt)[document];
  const { contactEmail } = getSiteConfig();
  return {
    ...content,
    sections: content.sections.map((section) => ({
      ...section,
      paragraphs: section.paragraphs.map((paragraph) =>
        paragraph.replaceAll(contact, contactEmail),
      ),
    })),
  };
}
