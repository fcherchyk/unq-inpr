/**
 * Protection for a publicly exposed server: failed-attempt limits (brute force on login and password reset)
 * and security headers. Counters live in memory: there is a single app instance, and a restart only resets them.
 */
import type { FastifyRequest } from 'fastify';

/** Counts failures per key inside a window; after `max` failures the key is blocked until the window ends. */
export class LimiteIntentos {
  private readonly m = new Map<string, { n: number; hasta: number }>();
  constructor(readonly max: number, readonly ventanaMs: number) {}

  /** milliseconds left of the block, or 0 if not blocked */
  bloqueo(clave: string, ahora = Date.now()): number {
    const e = this.m.get(clave);
    if (!e || e.hasta <= ahora) return 0;
    return e.n >= this.max ? e.hasta - ahora : 0;
  }

  fallo(clave: string, ahora = Date.now()): void {
    const e = this.m.get(clave);
    if (!e || e.hasta <= ahora) this.m.set(clave, { n: 1, hasta: ahora + this.ventanaMs });
    else e.n++;
    if (this.m.size > 10_000) for (const [k, v] of this.m) if (v.hasta <= ahora) this.m.delete(k);
  }

  limpiar(clave: string): void {
    this.m.delete(clave);
  }
}

/**
 * The visitor's IP. Behind a tunnel or proxy (confiarProxy) every request comes from the proxy, so the real
 * address is in the headers: Cloudflare's CF-Connecting-IP, or the last entry of X-Forwarded-For (the one
 * the nearest proxy added; earlier entries can be forged by the client).
 */
export function ipCliente(req: FastifyRequest, confiarProxy: boolean): string {
  if (confiarProxy) {
    const cf = req.headers['cf-connecting-ip'];
    if (typeof cf === 'string' && cf) return cf.trim();
    const xff = req.headers['x-forwarded-for'];
    const ultimo = (Array.isArray(xff) ? xff.join(',') : xff ?? '').split(',').map((s) => s.trim()).filter(Boolean).pop();
    if (ultimo) return ultimo;
  }
  return req.ip;
}

export const minutos = (ms: number) => Math.max(1, Math.ceil(ms / 60_000));

/**
 * Security headers for every response. The CSP allows only what the web app uses: its own scripts and
 * workers, Google Fonts, inline styles (Blockly and CodeMirror inject <style>) and the YouTube embed.
 */
export function encabezadosSeguridad(https: boolean): Record<string, string> {
  const csp = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob:",
    "connect-src 'self'",
    "worker-src 'self' blob:",
    'frame-src https://www.youtube-nocookie.com',
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(https ? ['upgrade-insecure-requests'] : []),
  ].join('; ');
  return {
    'content-security-policy': csp,
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    'referrer-policy': 'strict-origin-when-cross-origin',
    'cross-origin-opener-policy': 'same-origin',
    'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    ...(https ? { 'strict-transport-security': 'max-age=31536000' } : {}),
  };
}
