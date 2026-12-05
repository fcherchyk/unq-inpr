import { soloFirma } from '@pg/lang-core';
import { useEffect, useMemo, useRef } from 'react';
import type { PrimitivaDisp } from '../primitivas.ts';
import { Codigo, resaltarGobstones } from './Codigo.tsx';

/** One "file" of signatures and contracts (no implementations); the selected one is highlighted. */
function Archivo({ titulo, ps, sel, nota }: { titulo: string; ps: PrimitivaDisp[]; sel?: string; nota?: (p: PrimitivaDisp) => string | undefined }) {
  return (
    <div className="ide archivo-firmas">
      <div className="ide-bar">
        <span className="dot r" /><span className="dot y" /><span className="dot g" />
        <span className="ide-tit">{titulo}</span>
      </div>
      {ps.map((p) => (
        <div key={p.nombre} id={`prim-${p.nombre}`} className={'firma' + (sel === p.nombre ? ' sel' : '')}>
          {nota?.(p) && <div className="nota">{nota(p)}</div>}
          <pre><code dangerouslySetInnerHTML={{ __html: resaltarGobstones(soloFirma(p)) }} /></pre>
        </div>
      ))}
    </div>
  );
}

/**
 * What can be used in the exercise besides what the student defines: its own primitives, their library and
 * Gobstones' unlocked primitives. Only signature and contract: the implementation is provided by the system.
 */
export function PanelPrimitivas({
  primitivas,
  sel,
  hayBiblioteca,
  implementacion,
}: {
  primitivas: PrimitivaDisp[];
  /** name to scroll to and highlight (Ctrl+click in the editor) */
  sel?: { nombre: string; n: number } | null;
  /** the guide has library exercises (otherwise the section is not shown) */
  hayBiblioteca: boolean;
  /** staff: the exercise's given code, to look at the implementation */
  implementacion?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const del = (o: PrimitivaDisp['origen']) => primitivas.filter((p) => p.origen === o);
  const ejercicio = del('ejercicio');
  const biblioteca = del('biblioteca');
  const gobstones = del('gobstones');
  const invocables = gobstones.filter((p) => p.tipo !== 'valor');
  const valores = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const p of gobstones.filter((x) => x.tipo === 'valor')) m.set(p.tipoValor!, [...(m.get(p.tipoValor!) ?? []), p.nombre]);
    return [...m];
  }, [gobstones]);

  useEffect(() => {
    if (!sel) return;
    const el = ref.current?.querySelector(`#prim-${CSS.escape(sel.nombre)}`);
    if (!el) return;
    el.closest('details')?.setAttribute('open', '');
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [sel]);

  return (
    <div className="panel-primitivas" ref={ref}>
      <h3>Primitivas</h3>
      <p className="muted small">
        Se pueden usar sin definirlas: acá está la firma y el contrato de cada una; la implementación la pone el sistema.
        En el editor, {/Mac/.test(navigator.platform) ? '⌘' : 'Ctrl'}+clic sobre un nombre te trae acá.
      </p>

      {ejercicio.length > 0 && (
        <section>
          <h4>Del ejercicio</h4>
          <Archivo titulo="primitivas del ejercicio" ps={ejercicio} sel={sel?.nombre} />
          {implementacion && (
            <details className="small">
              <summary>Ver la implementación (solo staff)</summary>
              <Codigo codigo={implementacion} titulo="código del ejercicio" />
            </details>
          )}
        </section>
      )}

      {hayBiblioteca && (
        <section>
          <h4>Biblioteca</h4>
          {biblioteca.length ? (
            <Archivo titulo="biblioteca" ps={biblioteca} sel={sel?.nombre} nota={(p) => p.ejercicio && `de «${p.ejercicio.titulo}»`} />
          ) : (
            <p className="muted small">Todavía está vacía: cuando resuelvas un ejercicio de biblioteca, lo que definas en él aparece acá para usarlo en los siguientes.</p>
          )}
        </section>
      )}

      <section>
        <h4>Gobstones</h4>
        <details open={gobstones.some((p) => p.nombre === sel?.nombre)}>
          <summary>Comandos y expresiones primitivas ({invocables.length})</summary>
          <Archivo titulo="gobstones" ps={invocables} sel={sel?.nombre} />
        </details>
        {valores.length > 0 && (
          <dl className="valores small">
            {valores.map(([tipo, vs]) => (
              <div key={tipo}>
                <dt>{tipo}</dt>
                <dd>{vs.map((v) => <code key={v} id={`prim-${v}`} className={sel?.nombre === v ? 'sel' : ''}>{v}</code>)}</dd>
              </div>
            ))}
          </dl>
        )}
        <p className="muted small">Solo aparece lo que habilitan las herramientas que ya viste.</p>
      </section>
    </div>
  );
}
