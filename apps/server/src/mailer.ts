import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export interface Mail {
  to: string;
  subject: string;
  text: string;
}

export interface Mailer {
  send(mail: Mail): Promise<void>;
}

/** Development mailer: writes each mail as a text file in the outbox directory. */
export function outboxMailer(dir: string): Mailer {
  return {
    async send(mail) {
      mkdirSync(dir, { recursive: true });
      const name = `${new Date().toISOString().replace(/[:.]/g, '-')}-${mail.to.replace(/[^\w@.-]/g, '_')}.txt`;
      writeFileSync(join(dir, name), `Para: ${mail.to}\nAsunto: ${mail.subject}\n\n${mail.text}\n`);
    },
  };
}

/** Collects mails in memory (tests). */
export function memoryMailer(): Mailer & { sent: Mail[] } {
  const sent: Mail[] = [];
  return { sent, async send(m) { sent.push(m); } };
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
