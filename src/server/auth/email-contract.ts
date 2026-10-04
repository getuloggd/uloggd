export type AuthEmail = {
  to: string;
  url: string;
  kind: "verify-email" | "reset-password" | "confirm-email-change";
  locale: "pt-BR" | "en" | "es";
};

export type AuthenticationMailer = {
  send(message: AuthEmail): Promise<void>;
};
