import { createTransport } from "nodemailer";

export interface Mail {
  to: string;
  subject: string;
  text: string;
}

export type Mailer = (mail: Mail) => Promise<void>;

export interface MailConfig {
  smtpUrl: string;
  from: string;
}

/** Without a mail server the letter is printed in the terminal, so nothing has to be set up. */
export function createMailer({ smtpUrl, from }: MailConfig): Mailer {
  if (!smtpUrl) {
    return async ({ to, subject, text }) => {
      console.log(`\nПошту не налаштовано (SMTP_URL), лист для ${to}:\n${subject}\n${text}\n`);
    };
  }
  const timeouts = { connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000 };
  const transport = createTransport({ url: smtpUrl, ...timeouts });
  return async (mail) => {
    await transport.sendMail({ from, ...mail });
  };
}
