import { useEffect, useState } from 'react';
import { get } from '../api.ts';

/** Courses only group students (to filter progress and the inbox); every staff member sees all of them. */
export interface Curso { id: number; nombre: string; alumnos: number }

export function useCursos(): Curso[] {
  const [cs, setCs] = useState<Curso[]>([]);
  useEffect(() => {
    get<{ cursos: Curso[] }>('/api/cursos').then((r) => setCs(r.cursos)).catch(() => {});
  }, []);
  return cs;
}

/** Course selector: '' = all students, 'sin' = students without a course, otherwise the course id. */
export function FiltroCurso({ cursos, valor, onCambio }: { cursos: Curso[]; valor: string; onCambio: (v: string) => void }) {
  if (!cursos.length) return null;
  return (
    <label className="filtro-curso">
      Curso{' '}
      <select value={valor} onChange={(e) => onCambio(e.target.value)}>
        <option value="">Todos</option>
        {cursos.map((c) => <option key={c.id} value={c.id}>{c.nombre} ({c.alumnos})</option>)}
        <option value="sin">Sin curso</option>
      </select>
    </label>
  );
}
