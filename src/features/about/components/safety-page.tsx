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
            className="flex flex-col gap-4 rounded-14 border border-line bg-panel p-5"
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
        "Listas, capturas e comentários podem ser denunciados direto onde aparecem. Toda denúncia vai para a moderação.",
        "Lists, screenshots and comments can be reported right where they appear. Every report goes to moderation.",
        "Listas, capturas y comentarios se pueden denunciar justo donde aparecen. Toda denuncia va a moderación.",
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
        "As imagens que você envia, das capturas ao avatar, passam por uma checagem de conteúdo adulto.",
        "The images you upload, from screenshots to your avatar, go through a check for adult content.",
        "Las imágenes que subes, de las capturas al avatar, pasan por una revisión de contenido adulto.",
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
        "Baixe tudo o que você registrou: biblioteca, reviews, diário e listas.",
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
    <main className={pageColumnClass}>
      {/* Hero */}
      <section
        className="grid items-center gap-10 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-16"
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
              className="text-[clamp(1.5rem,3vw,2rem)] leading-[1.1] font-[740] tracking-[-0.035em] text-fg"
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
                className="flex items-center justify-between gap-3 rounded-14 border border-line bg-panel px-5 py-4 text-14 font-semibold text-fg no-underline transition-colors duration-(--motion-quick) hover:border-brand/40 hover:bg-hover hover:text-fg focus-visible:outline-2 focus-visible:outline-brand-bright"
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
