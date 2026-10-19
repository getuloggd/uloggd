import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import {
  ArrowRight,
  BadgeCheck,
  Ban,
  Cake,
  Download,
  EyeOff,
  Flag,
  Fingerprint,
  Gavel,
  ImageOff,
  KeyRound,
  LifeBuoy,
  Lock,
  MonitorSmartphone,
  ShieldCheck,
  Trash2,
  UsersRound,
} from "lucide-react";
import {
  ExternalAction,
  IconTile,
  SectionHeading,
  pageColumnClass,
  pageTitleClass,
  primaryActionClass,
  secondaryActionClass,
} from "@/components/shared/page-sections";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { getSiteConfig } from "@/shared/constants/site-config";
import { cn } from "@/shared/utils/utils";
import {
  ENFORCEMENT_ID,
  GUIDELINES_ID,
  guidelineAnchor,
} from "@/features/moderation/guidelines";
import {
  reportReasonIcon,
  reportReasonLabel,
} from "@/features/moderation/report-reasons";

type Item = { icon: LucideIcon; title: string; body: string };

/** One group of tools: an icon, a heading, and the tools as small cards. */
function Pillar({
  id,
  eyebrow,
  title,
  lead,
  items,
}: {
  id: string;
  eyebrow: string;
  title: string;
  lead: string;
  items: Item[];
}) {
  return (
    <section
      className="grid gap-8 lg:grid-cols-[minmax(0,360px)_minmax(0,1fr)] lg:gap-14"
      aria-labelledby={id}
    >
      <div className="lg:sticky lg:top-24 lg:self-start">
        <SectionHeading id={id} eyebrow={eyebrow} title={title} lead={lead} />
      </div>
      <ul className="grid gap-3 sm:grid-cols-2">
        {items.map((item) => (
          <li
            key={item.title}
            className="flex flex-col gap-4 rounded-12 border border-line bg-panel p-5"
          >
            <IconTile icon={item.icon} />
            <div className="flex flex-col gap-1.5">
              <h3 className="text-15 font-semibold text-fg">{item.title}</h3>
              <p className="text-13 leading-relaxed text-dim">{item.body}</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * The safety centre: what keeps an account, a profile and the community safe,
 * in tools that exist today, and where to go when something is wrong.
 */
export function SafetyPage({
  lang,
  contactEmail,
}: {
  lang: UiLang;
  contactEmail: string;
}) {
  const t = (pt: string, en: string, es: string) => tri(lang, pt, en, es);

  const account: Item[] = [
    {
      icon: KeyRound,
      title: t(
        "Verificação em duas etapas",
        "Two-step verification",
        "Verificación en dos pasos",
      ),
      body: t(
        "Um código do seu app autenticador além da senha. Se alguém descobrir a senha, ainda não entra.",
        "A code from your authenticator app on top of the password. If someone learns the password, they still cannot get in.",
        "Un código de tu app autenticadora además de la contraseña. Si alguien descubre la contraseña, aún no puede entrar.",
      ),
    },
    {
      icon: Fingerprint,
      title: "Passkeys",
      body: t(
        "Entre com a biometria, o PIN do aparelho ou uma chave de segurança. Sem senha para vazar.",
        "Sign in with biometrics, your device PIN or a security key. No password to leak.",
        "Entra con biometría, el PIN del dispositivo o una llave de seguridad. Sin contraseña que filtrar.",
      ),
    },
    {
      icon: MonitorSmartphone,
      title: t("Suas sessões", "Your sessions", "Tus sesiones"),
      body: t(
        "Veja onde sua conta está conectada agora e desconecte o que não reconhecer.",
        "See where your account is signed in right now and sign out anything you don't recognise.",
        "Mira dónde está conectada tu cuenta ahora y desconecta lo que no reconozcas.",
      ),
    },
    {
      icon: ShieldCheck,
      title: t("Contra robôs", "Against bots", "Contra bots"),
      body: t(
        "Cadastro, login e recuperação de senha passam por uma verificação anti-abuso da Cloudflare.",
        "Sign-up, sign-in and password recovery go through Cloudflare's anti-abuse check.",
        "Registro, inicio de sesión y recuperación pasan por la verificación antiabuso de Cloudflare.",
      ),
    },
  ];

  const control: Item[] = [
    {
      icon: Lock,
      title: t("Conta privada", "Private account", "Cuenta privada"),
      body: t(
        "Deixe seu perfil só para quem você aprovar.",
        "Keep your profile to the people you approve.",
        "Deja tu perfil solo para quien apruebes.",
      ),
    },
    {
      icon: UsersRound,
      title: t(
        "Quem vê, quem comenta",
        "Who sees, who comments",
        "Quién ve, quién comenta",
      ),
      body: t(
        "Escolha se uma publicação é para todos ou só para seus seguidores, e quem pode comentar nela.",
        "Choose whether a post is for everyone or only your followers, and who can comment on it.",
        "Elige si una publicación es para todos o solo para tus seguidores, y quién puede comentarla.",
      ),
    },
    {
      icon: Ban,
      title: t("Bloquear", "Block", "Bloquear"),
      body: t(
        "Bloqueie uma pessoa e ela deixa de interagir com você e com o que você publica.",
        "Block someone and they stop interacting with you and what you post.",
        "Bloquea a alguien y deja de interactuar contigo y con lo que publicas.",
      ),
    },
    {
      icon: EyeOff,
      title: t(
        "Biblioteca reservada",
        "A private library",
        "Biblioteca reservada",
      ),
      body: t(
        "O que você joga também pode ser só seu: a biblioteca tem a própria privacidade.",
        "What you play can be yours alone too: the library has its own privacy setting.",
        "Lo que juegas también puede ser solo tuyo: la biblioteca tiene su propia privacidad.",
      ),
    },
  ];

  const community: Item[] = [
    {
      icon: Flag,
      title: t("Denúncias", "Reports", "Denuncias"),
      body: t(
        "Perfis, avaliações, sessões, listas, shots, clips e comentários podem ser denunciados direto onde aparecem. Toda denúncia vai para a moderação.",
        "Profiles, reviews, sessions, lists, shots, clips and comments can be reported right where they appear. Every report goes to moderation.",
        "Perfiles, reseñas, sesiones, listas, shots, clips y comentarios se pueden denunciar justo donde aparecen. Toda denuncia va a moderación.",
      ),
    },
    {
      icon: Gavel,
      title: t("Moderação humana", "Human moderation", "Moderación humana"),
      body: t(
        "Pessoas revisam as denúncias, removem o que viola as regras e suspendem contas quando é preciso.",
        "People review reports, remove what breaks the rules and suspend accounts when needed.",
        "Personas revisan las denuncias, eliminan lo que viola las reglas y suspenden cuentas cuando es necesario.",
      ),
    },
    {
      icon: ImageOff,
      title: t("Imagens verificadas", "Screened images", "Imágenes revisadas"),
      body: t(
        "As imagens que você envia, dos shots ao avatar, e os quadros dos seus clips passam por uma checagem de conteúdo adulto.",
        "The images you upload, from shots to your avatar, and the frames of your clips go through a check for adult content.",
        "Las imágenes que subes, de los shots al avatar, y los fotogramas de tus clips pasan por una revisión de contenido adulto.",
      ),
    },
    {
      icon: BadgeCheck,
      title: t(
        "Contas verificadas",
        "Verified accounts",
        "Cuentas verificadas",
      ),
      body: t(
        "O selo confirma que uma conta é de quem diz ser, para não cair em imitação.",
        "The badge confirms an account belongs to who it says, so impersonation does not fool you.",
        "La insignia confirma que una cuenta es de quien dice ser, para no caer en imitaciones.",
      ),
    },
  ];

  const data: Item[] = [
    {
      icon: Cake,
      title: t(
        "Jogos para a idade certa",
        "Games for the right age",
        "Juegos para la edad correcta",
      ),
      body: t(
        "Jogos com classificação indicativa alta pedem a confirmação da idade antes de mostrar o conteúdo. Sem conta, a data não é guardada.",
        "Games with a high age rating ask you to confirm your age before showing their content. Signed out, the date is not stored.",
        "Los juegos con clasificación alta piden confirmar la edad antes de mostrar su contenido. Sin cuenta, la fecha no se guarda.",
      ),
    },
    {
      icon: Download,
      title: t("Leve seus dados", "Take your data", "Llévate tus datos"),
      body: t(
        "Baixe tudo o que você registrou: biblioteca, avaliações, diário e listas.",
        "Download everything you logged: library, reviews, journal and lists.",
        "Descarga todo lo que registraste: biblioteca, reseñas, diario y listas.",
      ),
    },
    {
      icon: Trash2,
      title: t(
        "Apague quando quiser",
        "Delete whenever you want",
        "Borra cuando quieras",
      ),
      body: t(
        "Limpe uma categoria de dados de cada vez ou exclua a conta inteira.",
        "Clear one kind of data at a time, or delete the whole account.",
        "Borra un tipo de datos a la vez o elimina la cuenta entera.",
      ),
    },
    {
      icon: ShieldCheck,
      title: t("Só o necessário", "Only what is needed", "Solo lo necesario"),
      body: t(
        "Coletamos o mínimo para o site funcionar, e os cookies são só os essenciais.",
        "We collect the minimum the site needs to work, and the cookies are only the essential ones.",
        "Recogemos lo mínimo para que el sitio funcione, y las cookies son solo las esenciales.",
      ),
    },
  ];

  const policies = [
    {
      label: t(
        "Diretrizes da comunidade",
        "Community guidelines",
        "Normas de la comunidad",
      ),
      href: `#${GUIDELINES_ID}`,
    },
    {
      label: t("Segurança Infantil", "Child Safety", "Seguridad Infantil"),
      href: `/${lang}/legal/child-safety`,
    },
    {
      label: t("Termos de Uso", "Terms of Use", "Términos de Uso"),
      href: `/${lang}/legal/terms`,
    },
    {
      label: t(
        "Política de Privacidade",
        "Privacy Policy",
        "Política de Privacidad",
      ),
      href: `/${lang}/legal/privacy`,
    },
    {
      label: t("Política de Cookies", "Cookie Policy", "Política de Cookies"),
      href: `/${lang}/legal/cookies`,
    },
    {
      label: t("Verificação", "Verification", "Verificación"),
      href: `/${lang}/verification`,
    },
  ];

  const reportHref = `mailto:${contactEmail}?subject=${encodeURIComponent(
    t("Segurança", "Safety", "Seguridad"),
  )}`;

  return (
    // Every section and rule here is an anchor that other pages link to
    // (`guidelinesHref`), so each one lands below the sticky site header with
    // the same room the paginated lists leave, instead of flush against the
    // top of the window.
    <main className={cn(pageColumnClass, "[&_[id]]:scroll-mt-24")}>
      {/* Hero. From the top, not centred: the tiles are taller than the
          words, and centring them against the tiles put the title about 60px
          below where Sobre's and Desenvolvedores' start. */}
      <section
        className="grid items-start gap-10 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-16"
        aria-labelledby="safety-title"
      >
        <div className="flex flex-col gap-5">
          <h1 id="safety-title" className={pageTitleClass}>
            {t("Segurança", "Safety", "Seguridad")}
          </h1>
          <p className="max-w-[600px] text-16 leading-relaxed text-dim">
            {t(
              "Um lugar pra registrar sua vida com jogos só funciona se você se sentir à vontade nele. Aqui estão as ferramentas que protegem sua conta, o controle sobre quem vê o quê, e o que fazemos quando algo dá errado.",
              "A place to log your life with games only works if you feel at ease in it. Here are the tools that protect your account, the control over who sees what, and what we do when something goes wrong.",
              "Un lugar para registrar tu vida con los juegos solo funciona si te sientes a gusto en él. Aquí están las herramientas que protegen tu cuenta, el control sobre quién ve qué, y lo que hacemos cuando algo sale mal.",
            )}
          </p>
          <div className="flex flex-wrap gap-3 pt-1">
            <a className={primaryActionClass} href={reportHref} data-ui>
              <Flag size={16} aria-hidden />
              {t(
                "Relatar um problema",
                "Report a problem",
                "Reportar un problema",
              )}
            </a>
            <Link
              className={secondaryActionClass}
              href={`/${lang}/settings`}
              data-ui
            >
              {t(
                "Revisar minhas configurações",
                "Review my settings",
                "Revisar mi configuración",
              )}
            </Link>
          </div>
        </div>
        <ul
          className="grid grid-cols-2 gap-3 max-lg:max-w-[340px] max-sm:hidden"
          aria-hidden
        >
          {[ShieldCheck, Lock, Flag, Fingerprint].map((Icon, index) => (
            <li
              key={index}
              className={
                index === 0
                  ? "grid aspect-square place-items-center rounded-16 bg-brand text-white"
                  : "grid aspect-square place-items-center rounded-16 border border-brand/25 bg-brand-wash text-brand-bright"
              }
            >
              <Icon size={40} strokeWidth={1.6} />
            </li>
          ))}
        </ul>
      </section>

      <Pillar
        id="safety-account"
        eyebrow={t("Sua conta", "Your account", "Tu cuenta")}
        title={t("Só você entra", "Only you get in", "Solo tú entras")}
        lead={t(
          "Uma senha forte é o começo. Estas camadas cuidam do resto.",
          "A strong password is the start. These layers take care of the rest.",
          "Una contraseña fuerte es el comienzo. Estas capas se ocupan del resto.",
        )}
        items={account}
      />
      <Pillar
        id="safety-control"
        eyebrow={t("Seu espaço", "Your space", "Tu espacio")}
        title={t(
          "Você decide quem vê",
          "You decide who sees",
          "Tú decides quién ve",
        )}
        lead={t(
          "Compartilhar é bom quando é escolha sua. Tudo isto fica nas configurações.",
          "Sharing is good when it is your choice. All of this lives in your settings.",
          "Compartir está bien cuando es tu elección. Todo esto está en tu configuración.",
        )}
        items={control}
      />
      <Pillar
        id="safety-community"
        eyebrow={t("A comunidade", "The community", "La comunidad")}
        title={t(
          "Regras que valem de verdade",
          "Rules that actually hold",
          "Reglas que se cumplen",
        )}
        lead={t(
          "Opinião diferente é bem-vinda. Assédio, ódio e golpe não são.",
          "Different opinions are welcome. Harassment, hate and scams are not.",
          "Las opiniones distintas son bienvenidas. El acoso, el odio y las estafas no.",
        )}
        items={community}
      />
      <Pillar
        id="safety-data"
        eyebrow={t("Seus dados", "Your data", "Tus datos")}
        title={t(
          "O que é seu continua seu",
          "What is yours stays yours",
          "Lo tuyo sigue siendo tuyo",
        )}
        lead={t(
          "Da idade que você confirma aos registros que você escreve.",
          "From the age you confirm to the entries you write.",
          "Desde la edad que confirmas hasta los registros que escribes.",
        )}
        items={data}
      />

      <Guidelines lang={lang} supportEmail={getSiteConfig().supportEmail} />

      {/* Children */}
      <section
        className="flex flex-col gap-8 rounded-16 border border-line bg-panel p-6 sm:p-10"
        aria-labelledby="safety-children"
      >
        <div className="flex flex-col gap-5 sm:flex-row sm:gap-6">
          <IconTile icon={LifeBuoy} size="lg" />
          <div className="flex max-w-[720px] flex-col gap-3">
            <h2
              id="safety-children"
              className="text-[clamp(1.5rem,3vw,2rem)] leading-[1.1] font-[740] tracking-[-0.035em] text-balance text-fg"
            >
              {t(
                "Crianças e adolescentes",
                "Children and teenagers",
                "Niños y adolescentes",
              )}
            </h2>
            <p className="text-14 leading-relaxed text-dim">
              {t(
                "O uloggd não tolera exploração, abuso ou qualquer conteúdo que coloque crianças e adolescentes em risco. Menores de 18 anos devem usar o site com o conhecimento e a supervisão dos responsáveis.",
                "uloggd does not tolerate exploitation, abuse or any content that puts children and teenagers at risk. People under 18 should use the site with their guardians' knowledge and supervision.",
                "uloggd no tolera la explotación, el abuso ni ningún contenido que ponga en riesgo a niños y adolescentes. Los menores de 18 años deben usar el sitio con el conocimiento y la supervisión de sus responsables.",
              )}
            </p>
            <p className="text-14 leading-relaxed text-dim">
              {t(
                "Para denunciar, escreva com o assunto “Segurança Infantil”, com o link, o usuário e uma descrição objetiva. Não baixe, copie nem encaminhe material ilegal.",
                "To report, write with the subject “Child Safety”, including the link, the user and a factual description. Do not download, copy or forward illegal material.",
                "Para denunciar, escribe con el asunto “Seguridad Infantil”, con el enlace, el usuario y una descripción objetiva. No descargues, copies ni reenvíes material ilegal.",
              )}
            </p>
          </div>
        </div>
        <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_auto] md:items-center">
          <p className="rounded-12 border border-warning/30 bg-warning/10 px-4 py-3 text-13 leading-relaxed text-fg">
            {t(
              "Perigo imediato? Ligue 190. No Brasil, violações contra crianças e adolescentes também podem ser denunciadas pelo Disque 100 e pela SaferNet. Uma denúncia ao uloggd não substitui as autoridades.",
              "In immediate danger? Call your local emergency number. In Brazil, violations against children and teenagers can also be reported to Disque 100 and SaferNet. A report to uloggd does not replace the authorities.",
              "¿Peligro inmediato? Llama al número de emergencias local. En Brasil, las violaciones contra niños y adolescentes también se pueden denunciar al Disque 100 y a SaferNet. Una denuncia a uloggd no sustituye a las autoridades.",
            )}
          </p>
          <div className="flex flex-wrap gap-3">
            <a
              className={primaryActionClass}
              href={`mailto:${contactEmail}?subject=${encodeURIComponent(
                t("Segurança Infantil", "Child Safety", "Seguridad Infantil"),
              )}`}
              data-ui
            >
              <Flag size={16} aria-hidden />
              {t("Denunciar", "Report", "Denunciar")}
            </a>
            <ExternalAction
              href="https://new.safernet.org.br/denuncie"
              className={secondaryActionClass}
            >
              SaferNet
            </ExternalAction>
          </div>
        </div>
      </section>

      {/* Policies */}
      <section
        className="flex flex-col gap-10"
        aria-labelledby="safety-policies"
      >
        <SectionHeading
          id="safety-policies"
          eyebrow={t("Políticas", "Policies", "Políticas")}
          title={t(
            "As regras, por escrito",
            "The rules, in writing",
            "Las reglas, por escrito",
          )}
        />
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {policies.map((policy) => (
            <li key={policy.href}>
              <Link
                className="flex items-center justify-between gap-3 rounded-12 border border-line bg-panel px-5 py-4 text-14 font-semibold text-fg no-underline transition-colors duration-(--motion-quick) hover:border-brand/40 hover:bg-hover hover:text-fg focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-brand-bright"
                href={policy.href}
                data-ui
              >
                {policy.label}
                <ArrowRight
                  size={16}
                  className="flex-none text-muted"
                  aria-hidden
                />
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}

type Rule = { reason: string; title?: string; body: string };

/**
 * The community guidelines: what each report reason means, and what
 * moderation does about it.
 *
 * The rules were four bullets in the Terms and nothing a report dialog could
 * point at. Each rule has its own anchor (`guidelineAnchor`), and every
 * report dialog, the suspension screen and the infractions card in settings
 * link to them. Only rules the site enforces, with the tools it has: a
 * report, a removal, a spoiler mark, a warning, a suspension.
 */
function Guidelines({
  lang,
  supportEmail,
}: {
  lang: UiLang;
  supportEmail: string;
}) {
  const t = (pt: string, en: string, es: string) => tri(lang, pt, en, es);
  const rules: Rule[] = [
    {
      reason: "HARASSMENT",
      body: t(
        "Discorde da opinião, não da pessoa. Ataques pessoais, perseguição, ameaças e mensagens insistentes para quem não quer recebê-las são assédio.",
        "Disagree with the opinion, not the person. Personal attacks, stalking, threats and insistent messages to someone who does not want them are harassment.",
        "Discrepa de la opinión, no de la persona. Los ataques personales, la persecución, las amenazas y los mensajes insistentes a quien no los quiere son acoso.",
      ),
    },
    {
      reason: "HATE_SPEECH",
      body: t(
        "Nada que ataque pessoas pela raça, etnia, religião, gênero, orientação sexual, deficiência ou origem, nem em tom de piada.",
        "Nothing that attacks people for their race, ethnicity, religion, gender, sexual orientation, disability or origin, not even as a joke.",
        "Nada que ataque a personas por su raza, etnia, religión, género, orientación sexual, discapacidad u origen, ni en broma.",
      ),
    },
    {
      reason: "SPOILER",
      title: "Spoilers",
      body: t(
        "Avaliações, sessões, shots e clips que revelam a história levam a marcação de spoiler. Sem ela, a moderação pode marcar por você em vez de remover. Em comentários, avise antes de contar.",
        "Reviews, sessions, shots and clips that give the story away carry the spoiler mark. Without it, moderation can mark it for you instead of removing it. In comments, warn before telling.",
        "Las reseñas, sesiones, shots y clips que revelan la historia llevan la marca de spoiler. Sin ella, moderación puede marcarla por ti en lugar de quitarla. En los comentarios, avisa antes de contar.",
      ),
    },
    {
      reason: "SEXUAL_CONTENT",
      body: t(
        "Nada de conteúdo sexual explícito, em texto ou imagem. As imagens enviadas passam por uma checagem de conteúdo adulto.",
        "No explicit sexual content, in text or images. Uploaded images go through a check for adult content.",
        "Nada de contenido sexual explícito, en texto o imagen. Las imágenes subidas pasan por una revisión de contenido adulto.",
      ),
    },
    {
      reason: "CHILD_SAFETY",
      body: t(
        "Tolerância zero com qualquer conteúdo que coloque crianças e adolescentes em risco. A conta é suspensa, e as informações são preservadas como a lei exige.",
        "Zero tolerance for any content that puts children and teenagers at risk. The account is suspended, and information is preserved as the law requires.",
        "Tolerancia cero con cualquier contenido que ponga en riesgo a niños y adolescentes. La cuenta se suspende, y la información se conserva como exige la ley.",
      ),
    },
    {
      reason: "VIOLENCE",
      title: t(
        "Violência e automutilação",
        "Violence and self-harm",
        "Violencia y autolesión",
      ),
      body: t(
        "Nada que incentive violência contra alguém ou automutilação, nem imagens de violência real. Se alguém parece em perigo, denuncie; em perigo imediato, procure as autoridades.",
        "Nothing that encourages violence against someone or self-harm, and no images of real violence. If someone seems to be in danger, report it; in immediate danger, contact the authorities.",
        "Nada que incite a la violencia contra alguien o a la autolesión, ni imágenes de violencia real. Si alguien parece en peligro, denúncialo; en peligro inmediato, acude a las autoridades.",
      ),
    },
    {
      reason: "IMPERSONATION",
      body: t(
        "Não se passe por outra pessoa, criador, marca ou estúdio. O selo de verificação confirma de quem uma conta é.",
        "Do not pretend to be another person, creator, brand or studio. The verification badge confirms whose account it is.",
        "No te hagas pasar por otra persona, creador, marca o estudio. La insignia de verificación confirma de quién es una cuenta.",
      ),
    },
    {
      reason: "PRIVACY",
      body: t(
        "Não exponha dados pessoais de ninguém: endereço, telefone, documentos, conversas ou fotos privadas.",
        "Do not expose anyone's personal information: address, phone, documents, private conversations or photos.",
        "No expongas datos personales de nadie: dirección, teléfono, documentos, conversaciones o fotos privadas.",
      ),
    },
    {
      reason: "SPAM",
      body: t(
        "Nada de divulgação repetida, links em massa ou o mesmo texto colado em vários lugares.",
        "No repeated self-promotion, mass links or the same text pasted in many places.",
        "Nada de promoción repetida, enlaces masivos o el mismo texto pegado en muchos lugares.",
      ),
    },
  ];

  const steps = [
    {
      title: t("Denúncia", "Report", "Denuncia"),
      body: t(
        "Uma pessoa da equipe lê cada denúncia. Quem foi denunciado não fica sabendo quem denunciou, e quem denunciou não recebe o resultado.",
        "A person on the team reads every report. Whoever is reported is not told who reported them, and the reporter is not told the outcome.",
        "Una persona del equipo lee cada denuncia. Quien es denunciado no sabe quién lo denunció, y quien denuncia no recibe el resultado.",
      ),
    },
    {
      title: t("Remoção", "Removal", "Eliminación"),
      body: t(
        "O que viola estas diretrizes sai do ar, e o autor é avisado com o motivo. Um spoiler sem aviso pode só ganhar a marcação.",
        "What breaks these guidelines comes down, and the author is notified with the reason. An unmarked spoiler may just get the mark.",
        "Lo que incumple estas normas se quita, y se avisa al autor con el motivo. Un spoiler sin aviso puede solo recibir la marca.",
      ),
    },
    {
      title: t("Aviso", "Warning", "Aviso"),
      body: t(
        "Um aviso chega na caixa de notificações e fica registrado no card Infrações, em Configurações. A conta continua funcionando.",
        "A warning arrives in your notifications and is recorded in the Infractions card, in Settings. The account keeps working.",
        "Un aviso llega a tus notificaciones y queda registrado en la tarjeta Infracciones, en Ajustes. La cuenta sigue funcionando.",
      ),
    },
    {
      title: t("Suspensão", "Suspension", "Suspensión"),
      body: t(
        "Por 1, 7 ou 30 dias, ou permanente nos casos graves. A conta não publica nem interage, e o que ela publicou deixa de aparecer até o fim. Nada é apagado.",
        "For 1, 7 or 30 days, or permanent in serious cases. The account cannot post or interact, and what it posted stops showing until the end. Nothing is deleted.",
        "Por 1, 7 o 30 días, o permanente en los casos graves. La cuenta no publica ni interactúa, y lo que publicó deja de mostrarse hasta el final. No se borra nada.",
      ),
    },
  ];

  const appealHref = `mailto:${supportEmail}?subject=${encodeURIComponent(
    t("Contestação", "Appeal", "Apelación"),
  )}`;

  return (
    <section className="flex flex-col gap-10" aria-labelledby={GUIDELINES_ID}>
      <SectionHeading
        id={GUIDELINES_ID}
        eyebrow={t("Diretrizes", "Guidelines", "Normas")}
        title={t(
          "Diretrizes da comunidade",
          "Community guidelines",
          "Normas de la comunidad",
        )}
        lead={t(
          "O que não cabe no uloggd, o que cada motivo de denúncia quer dizer, e o que a moderação faz quando uma regra é quebrada.",
          "What does not belong on uloggd, what each report reason means, and what moderation does when a rule is broken.",
          "Lo que no tiene cabida en uloggd, qué significa cada motivo de denuncia, y qué hace moderación cuando se rompe una regla.",
        )}
      />
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {rules.map((rule) => {
          const Icon = reportReasonIcon(rule.reason);
          return (
            <li
              key={rule.reason}
              id={guidelineAnchor(rule.reason)}
              className="flex flex-col gap-3 rounded-12 border border-line bg-panel p-5 target:border-brand/60"
            >
              <span className="flex items-center gap-3">
                <span
                  className="grid size-9 flex-none place-items-center rounded-10 border border-brand/25 bg-brand-wash text-brand-bright"
                  aria-hidden
                >
                  <Icon size={17} />
                </span>
                <h3 className="text-15 font-semibold text-fg">
                  {rule.title ?? reportReasonLabel(rule.reason, lang)}
                </h3>
              </span>
              <p className="text-13 leading-relaxed text-dim">{rule.body}</p>
            </li>
          );
        })}
      </ul>

      <div
        id={ENFORCEMENT_ID}
        className="flex flex-col gap-5 rounded-16 border border-line bg-panel p-6 sm:p-8"
      >
        <h3 className="text-[clamp(1.25rem,2.4vw,1.5rem)] leading-tight font-[700] tracking-[-0.03em] text-fg">
          {t(
            "Como a moderação age",
            "How moderation acts",
            "Cómo actúa moderación",
          )}
        </h3>
        <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {steps.map((step, index) => (
            <li key={step.title} className="flex flex-col gap-1.5">
              <span className="text-12 font-semibold text-brand-bright tabular-nums">
                {String(index + 1).padStart(2, "0")}
              </span>
              <h4 className="text-14 font-semibold text-fg">{step.title}</h4>
              <p className="text-13 leading-relaxed text-dim">{step.body}</p>
            </li>
          ))}
        </ol>
        <p className="text-13 leading-relaxed text-dim">
          {t(
            "Toda decisão pode ser contestada: escreva para o suporte com o seu @ e o que aconteceu. Uma pessoa lê cada contestação, e a decisão pode ser revertida. ",
            "Every decision can be appealed: write to support with your handle and what happened. A person reads every appeal, and a decision can be reversed. ",
            "Toda decisión se puede apelar: escribe a soporte con tu @ y lo que pasó. Una persona lee cada apelación, y la decisión puede revertirse. ",
          )}
          <a
            className="font-semibold text-brand-bright underline decoration-(--underline-quiet) underline-offset-3 hover:decoration-current"
            href={appealHref}
            data-ui
          >
            {t(
              "Contestar uma decisão",
              "Appeal a decision",
              "Apelar una decisión",
            )}
          </a>
        </p>
      </div>
    </section>
  );
}
