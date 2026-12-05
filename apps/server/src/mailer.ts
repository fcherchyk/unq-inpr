import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import nodemailer from 'nodemailer';

export interface Mail {
  to: string;
  subject: string;
  text: string;
}

export interface Mailer {
  send(mail: Mail): Promise<void>;
  /** false when mails stay on disk (no SMTP): the admin screen then shows temporary passwords to hand over */
  entrega: boolean;
}

/** Development mailer: writes each mail as a text file in the outbox directory. */
export function outboxMailer(dir: string): Mailer {
  return {
    entrega: false,
    async send(mail) {
      mkdirSync(dir, { recursive: true });
      const name = `${new Date().toISOString().replace(/[:.]/g, '-')}-${mail.to.replace(/[^\w@.-]/g, '_')}.txt`;
      writeFileSync(join(dir, name), `Para: ${mail.to}\nAsunto: ${mail.subject}\n\n${mail.text}\n`);
    },
  };
}

/**
 * Real mail through SMTP: `SMTP_URL=smtps://user:pass@smtp.example.com:465` and `MAIL_FROM="Cátedra <no-responder@example.com>"`.
 * Failures are logged and rethrown, so the request that sent the mail reports it.
 */
export function smtpMailer(url: string, from: string): Mailer {
  const t = nodemailer.createTransport(url);
  return {
    entrega: true,
    async send(mail) {
      await t.sendMail({ from, to: mail.to, subject: mail.subject, text: mail.text });
    },
  };
}

/** Collects mails in memory (tests). */
export function memoryMailer(entrega = true): Mailer & { sent: Mail[] } {
  const sent: Mail[] = [];
  return { sent, entrega, async send(m) { sent.push(m); } };
}

export function resetMail(to: string, nombre: string, link: string): Mail {
  return {
    to,
    subject: 'Restablecer tu contraseña',
    text: `Hola ${nombre}:

Alguien (seguramente vos) pidió restablecer la contraseña de tu cuenta. Para elegir una nueva, entrá a:

    ${link}

El enlace vale por 1 hora y se puede usar una sola vez. Si no lo pediste, ignorá este mail: tu contraseña no cambia.`,
  };
}

export function accessMail(to: string, nombre: string, password: string, appUrl: string): Mail {
  return {
    to,
    subject: 'Tu acceso a la plataforma de programación',
    text: `Hola ${nombre}:

Ya podés entrar a ${appUrl} con tu email y esta contraseña temporal:

    ${password}

La contraseña vale por 14 días. La primera vez que entres te vamos a pedir que elijas una nueva.`,
  };
}

/** Notice of a comment, a reply or a review decision; the link opens the exercise. */
export function avisoMail(to: string, nombre: string, texto: string, link: string, base: string): Mail {
  return {
    to,
    subject: texto,
    text: `Hola ${nombre}:

${texto}.

Para verlo, entrá a:

    ${base}${link}

Si no querés recibir estos mails, desactivalos en ${base}/avisos (los avisos siguen apareciendo dentro de la plataforma).`,
  };
}
