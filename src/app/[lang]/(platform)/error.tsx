"use client";

import { House, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";
import { tri } from "@/shared/i18n/ui-text";
import {
  StatusScreen,
  StatusScreenLinks,
  useBoundaryLang,
} from "@/components/shared/status-screen";

export default function Error({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  const lang = useBoundaryLang();
  useEffect(() => {
    console.error(error);
    void fetch("/api/telemetry", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: String(error.message ?? error).slice(0, 500),
        digest: error.digest,
        stack: error.stack?.slice(0, 4000),
        path: window.location.pathname,
      }),
      keepalive: true,
    }).catch(() => undefined);
  }, [error]);
  return (
    <StatusScreen
      code={tri(lang, "Erro", "Error", "Error")}
      title={tri(
        lang,
        "Não foi possível carregar esta página",
        "This page could not be loaded",
        "No se pudo cargar esta página",
      )}
      description={tri(
        lang,
        "Foi um problema do nosso lado, não do que você fez. Tente de novo; se continuar, volte em alguns minutos.",
        "The problem was on our side, not something you did. Try again; if it keeps happening, come back in a few minutes.",
        "El problema fue de nuestro lado, no algo que hiciste. Inténtalo de nuevo; si sigue pasando, vuelve en unos minutos.",
      )}
    >
      <div className="status-screen-actions">
        <button
          type="button"
          className="status-screen-primary"
          onClick={() => retry()}
        >
          <RotateCcw size={15} aria-hidden />
          {tri(lang, "Tentar de novo", "Try again", "Reintentar")}
        </button>
        <Link className="status-screen-secondary" href={`/${lang}`}>
          <House size={15} aria-hidden />
          {tri(lang, "Ir para o início", "Go home", "Ir al inicio")}
        </Link>
      </div>
      {/* The digest is how a report finds this error in the logs; the
          message itself never reaches the browser in production. */}
      {error.digest && (
        <p className="status-screen-digest">
          {tri(lang, "Código do erro", "Error code", "Código del error")}{" "}
          <code>{error.digest}</code>
        </p>
      )}
      <StatusScreenLinks lang={lang} />
    </StatusScreen>
  );
}
