import type { RunRequest } from './runner.worker.ts';

type Pending = { resolve: (v: any) => void; reject: (e: Error) => void; timer: number };
let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, Pending>();

function getWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL('./runner.worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (ev) => {
    const p = pending.get(ev.data.id);
    if (!p) return;
    pending.delete(ev.data.id);
    clearTimeout(p.timer);
    if (ev.data.ok) p.resolve(ev.data.data);
    else p.reject(new Error(ev.data.error));
  };
  return worker;
}

type DistOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** Runs code in a Web Worker so a long program never freezes the page; kills it after `ms`. */
export function correr<T = any>(req: DistOmit<RunRequest, 'id'>, ms = 8000): Promise<T> {
  const id = nextId++;
  const w = getWorker();
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      pending.delete(id);
      w.terminate();
      worker = null;
      for (const [, p] of pending) p.reject(new Error('Se reinició el ejecutor.'));
      pending.clear();
      reject(new Error('El programa tardó demasiado y se detuvo.'));
    }, ms);
    pending.set(id, { resolve, reject, timer });
    w.postMessage({ ...req, id });
  });
}
