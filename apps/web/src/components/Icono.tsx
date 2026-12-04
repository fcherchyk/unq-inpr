/**
 * Icons with one geometry and several renderings: the active "iconos" option (temas.css) decides whether
 * the emoji or the SVG shows, and how the SVG is drawn (stroke width; `.f` shapes get a fill).
 */
const ICONOS = {
  ejecutar: { emoji: '▶', svg: <path className="f" d="M7.5 4.8v14.4a.8.8 0 0 0 1.2.7l11.2-7.2a.8.8 0 0 0 0-1.4L8.7 4.1a.8.8 0 0 0-1.2.7z" /> },
  tests: {
    emoji: '🧪',
    svg: (<><path d="M9 3h6M10 3.2v5.6L4.8 17.9A2 2 0 0 0 6.5 21h11a2 2 0 0 0 1.7-3.1L14 8.8V3.2" /><path className="f" d="M7.4 14.5h9.2l2.1 3.6a1 1 0 0 1-.9 1.5H6.2a1 1 0 0 1-.9-1.5z" /></>),
  },
  entregar: { emoji: '📤', svg: (<><path className="f" d="M20.5 3.5 3.5 10.6l6.8 3.1 3.1 6.8z" /><path d="M20.5 3.5l-10.2 10.2" /></>) },
  revision: { emoji: '🙋', svg: (<><path className="f" d="M5 4.5h14a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5H10l-5 4v-4.2A1.5 1.5 0 0 1 3.5 15V6A1.5 1.5 0 0 1 5 4.5z" /><path d="M8 9h8M8 12h5" /></>) },
  candado: { emoji: '🔒', svg: (<><path className="f" d="M6.5 10.5h11a1.5 1.5 0 0 1 1.5 1.5v7a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19v-7a1.5 1.5 0 0 1 1.5-1.5z" /><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" /></>) },
  ok: { emoji: '✓', svg: <path d="M5 12.5l4.5 4.5L19 7.5" /> },
  mal: { emoji: '✗', svg: <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" /> },
  disponible: { emoji: '○', svg: <circle cx="12" cy="12" r="7.5" /> },
  progreso: { emoji: '◐', svg: (<><circle cx="12" cy="12" r="7.5" /><path className="f lleno" d="M12 4.5a7.5 7.5 0 0 1 0 15z" /></>) },
  primero: { emoji: '⏮', svg: (<><path d="M6 5v14" /><path className="f" d="M18.5 5.5v13L9 12z" /></>) },
  anterior: { emoji: '◀', svg: <path className="f" d="M16.5 5.5v13L7 12z" /> },
  siguiente: { emoji: '▶', svg: <path className="f" d="M7.5 5.5v13L17 12z" /> },
  ultimo: { emoji: '⏭', svg: (<><path d="M18 5v14" /><path className="f" d="M5.5 5.5v13L15 12z" /></>) },
  video: { emoji: '▶', svg: (<><rect className="f" x="2.5" y="5" width="19" height="14" rx="3.5" /><path className="f lleno" d="M10 9.2v5.6l4.6-2.8z" /></>) },
} as const;

export type NombreIcono = keyof typeof ICONOS;

export function Icono({ n }: { n: NombreIcono }) {
  const i = ICONOS[n];
  return (
    <span className="icono-x" aria-hidden="true">
      <span className="ico-emoji">{i.emoji}</span>
      <svg className="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">{i.svg}</svg>
    </span>
  );
}
