export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

/** Outbound mail port. Sprint 1: dev console sink only (A-16). */
export interface MailPort {
  send(message: MailMessage): Promise<void>;
}

export const devConsoleMailPort: MailPort = {
  async send(message) {
    // Dev-only sink: the reset token is intentionally visible in the server
    // console (never in the HTTP response) so QA can complete the flow.
    console.info(
      `[MailPort:dev] to=${message.to} subject=${message.subject}\n${message.text}`,
    );
  },
};
