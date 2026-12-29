import { createTransport } from "nodemailer";

export interface Mail {
  to: string;
  subject: string;
  text: string;
}

export interface Mailer {
  /** false = nothing is sent, the letter is printed in the terminal. */
  sends: boolean;
  /** Address of the interface, for the links. Never taken from a request: it can be forged. */
  appUrl: string;
  send: (mail: Mail) => Promise<void>;
}

export interface MailConfig {
  smtpUrl: string;
  from: string;
  appUrl: string;
}

export function createMailer({ smtpUrl, from, appUrl }: MailConfig): Mailer {
  if (!smtpUrl) {
    return {
      sends: false,
      appUrl,
      send: async ({ to, subject, text }) => {
        console.log(`\nПошту не налаштовано (SMTP_URL), лист для ${to}:\n${subject}\n${text}\n`);
      },
    };
  }
  const timeouts = { connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000 };
  const transport = createTransport({ url: smtpUrl, ...timeouts });
  return {
    sends: true,
    appUrl,
    send: async (mail) => {
      await transport.sendMail({ from, ...mail });
    },
  };
}
