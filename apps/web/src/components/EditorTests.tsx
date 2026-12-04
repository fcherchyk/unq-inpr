import { useEffect, useState } from 'react';
import { get, put } from '../api.ts';

/** Template for a new test, appended at the end of the list. */
const PLANTILLA = `- nombre: Nuevo test
  inicial:
    ancho: 4
    alto: 4
    cabezal: [0, 0]
    celdas: {}
  esperado:
    cabezal: ignorar
    celdas:
      0,0: { rojo: 1 }
`;

/**
 * Staff only: the exercise's tests as YAML, editable. Saving writes the exercise file and reloads the content;
 * the server refuses tests that do not validate or that the reference solution does not pass.
 */
export function EditorTests({ slug, onGuardado }: { slug: string; onGuardado?: () => void }) {
  const [original, setOriginal] = useState<string | null>(null);
  const [texto, setTexto] = useState('');
  const [estado, setEstado] = useState<{ t: 'ok' | 'error' | 'guardando'; msg: string } | null>(null);

  useEffect(() => {
    setOriginal(null);
    setEstado(null);
    get<{ yaml: string }>(`/api/docente/ejercicios/${slug}/tests`)
      .then((r) => {
        setOriginal(r.yaml);
        setTexto(r.yaml);
      })
      .catch((e) => setEstado({ t: 'error', msg: (e as Error).message }));
  }, [slug]);

  const guardar = async () => {
    setEstado({ t: 'guardando', msg: 'Guardando y verificando con la solución de referencia…' });
    try {
      const r = await put<{ tests: number }>(`/api/docente/ejercicios/${slug}/tests`, { yaml: texto });
      setOriginal(texto);
      setEstado({ t: 'ok', msg: `Guardado: ${r.tests} test${r.tests === 1 ? '' : 's'}. El contenido se recargó.` });
      onGuardado?.();
    } catch (e) {
      setEstado({ t: 'error', msg: (e as Error).message });
    }
  };

  const agregar = () => setTexto((t) => (t.trim() === '[]' || !t.trim() ? '' : t.trimEnd() + '\n') + PLANTILLA);
  const nombres = [...texto.matchAll(/^- nombre:\s*(.+)$/gm)].map((m) => m[1]!.replace(/^["']|["']$/g, ''));
  const cambiado = original !== null && texto !== original;

  if (original === null) return <div className="editor-tests">{estado ? <p className="error">{estado.msg}</p> : <p className="muted">Cargando tests…</p>}</div>;
  return (
    <div className="editor-tests">
      <p className="muted small">
        Lista de tests en YAML: cada uno tiene <code>nombre</code>, el tablero <code>inicial</code> y lo <code>esperado</code> (<code>celdas</code>,{' '}
        <code>cabezal</code> o <code>ignorar</code>, <code>retorno</code>, <code>boom</code>). Con <code>oculto: true</code> el alumno solo ve el nombre.
        Al guardar se verifica que la solución de referencia los pase.
      </p>
      {nombres.length > 0 && (
        <ol className="tests-nombres small">
          {nombres.map((n, i) => <li key={i}>{n}</li>)}
        </ol>
      )}
      <textarea className="yaml" value={texto} onChange={(ev) => setTexto(ev.target.value)} spellCheck={false} aria-label="Tests en YAML" />
      <div className="toolbar">
        <button onClick={agregar}>+ Agregar test</button>
        <button className="primary" onClick={guardar} disabled={!cambiado || estado?.t === 'guardando'}>Guardar tests</button>
        {cambiado && <button onClick={() => { setTexto(original); setEstado(null); }}>Descartar cambios</button>}
      </div>
      {estado && <p className={estado.t === 'error' ? 'error pre' : estado.t === 'ok' ? 'ok' : 'muted'}>{estado.msg}</p>}
    </div>
  );
}
