/// <reference lib="webworker" />
import { corregir, ejecutar, type BoardSpec, type CheckContext, type ExerciseSpec, type FeatureId } from '@pg/lang-core';

export type RunRequest =
  | { id: number; tipo: 'ejecutar'; codigo: string; api?: string; biblioteca?: string; tablero: BoardSpec; invocacion: string; limite?: number }
  | { id: number; tipo: 'probar'; codigo: string; ejercicio: ExerciseSpec; enabled: FeatureId[]; tools: CheckContext['tools'] };

self.onmessage = (ev: MessageEvent<RunRequest>) => {
  const m = ev.data;
  try {
    if (m.tipo === 'ejecutar') {
      self.postMessage({ id: m.id, ok: true, data: ejecutar(m.codigo, m.api, m.tablero, m.invocacion, m.limite, m.biblioteca) });
    } else {
      const ctx: CheckContext = { enabled: new Set(m.enabled), tools: m.tools };
      self.postMessage({ id: m.id, ok: true, data: corregir(m.codigo, m.ejercicio, ctx, { withTrace: true }) });
    }
  } catch (e) {
    self.postMessage({ id: m.id, ok: false, error: String(e) });
  }
};
