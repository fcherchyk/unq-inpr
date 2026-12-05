import { useState } from 'react';
import { desempaquetar } from '../bloques/serial.ts';
import type { EjercicioData } from '../pages/Ejercicio.tsx';
import { Editor } from './Editor.tsx';
import { EditorBloques } from './EditorBloques.tsx';

/**
 * The code of an exercise, as text or as blocks (with its generated code), editable or read-only: used by
 * shared solutions and live classes.
 */
export function VistaCodigo({ ejercicio, codigo, soloLectura, onChange }: { ejercicio: EjercicioData; codigo: string; soloLectura: boolean; onChange?: (c: string) => void }) {
  const bloques = ejercicio.modo === 'bloques';
  // code written by hand (no blocks saved with it) opens in the "Código" tab
  const sinBloques = !desempaquetar(codigo).bloques && !!codigo.trim();
  const [vista, setVista] = useState<'bloques' | 'codigo'>(bloques && !sinBloques ? 'bloques' : 'codigo');
  return (
    <div className="vista-codigo">
      {bloques && (
        <div className="solapas-editor" role="tablist">
          <button role="tab" aria-selected={vista === 'bloques'} className={vista === 'bloques' ? 'activa' : ''} onClick={() => setVista('bloques')}>Bloques</button>
          <button role="tab" aria-selected={vista === 'codigo'} className={vista === 'codigo' ? 'activa' : ''} onClick={() => setVista('codigo')}>Código</button>
        </div>
      )}
      {bloques ? (
        <>
          <div className="vista-bloques" hidden={vista !== 'bloques'}>
            <EditorBloques
              valor={codigo}
              inicialXml={ejercicio.bloques?.inicial}
              api={ejercicio.api}
              visibles={ejercicio.bloques?.visibles}
              deshabilitados={ejercicio.bloques?.deshabilitados}
              soloLectura={soloLectura}
              onCambio={(c) => !c.inicial && onChange?.(c.texto)}
            />
          </div>
          {vista === 'codigo' && <Editor valor={desempaquetar(codigo).codigo} soloLectura alto="24rem" />}
        </>
      ) : (
        <Editor valor={codigo} soloLectura={soloLectura} onChange={(c) => onChange?.(c)} alto="28rem" />
      )}
    </div>
  );
}
