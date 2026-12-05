import { SIEMPRE_HABILITADAS, avisosEstilo, quickCheck, reindentar, type BoardSpec, type CheckResult, type Diagnostic, type FeatureId, type TestResult, type ToolInfo } from '@pg/lang-core';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ApiError, ESTADO_TXT, OfflineError, REVISION_TXT, fecha, get, post, put, type Estado, type Revision } from '../api.ts';
import { useAuth } from '../auth.tsx';
import { Board, type Vestimenta } from '../components/Board.tsx';
import { EditorBloques, type CambioBloques } from '../components/EditorBloques.tsx';
import { desempaquetar, empaquetar } from '../bloques/serial.ts';
import { Icono } from '../components/Icono.tsx';
import { EditorTests } from '../components/EditorTests.tsx';
import { Editor, type Resaltado } from '../components/Editor.tsx';
import { PanelPrimitivas } from '../components/Primitivas.tsx';
import { PALABRAS, primitivasEjercicio, primitivasGobstones, type PrimitivaDisp } from '../primitivas.ts';
import { ListaComentarios, type Comentario } from '../components/Comentarios.tsx';
import { Markdown } from '../components/Markdown.tsx';
import { useOnline } from '../components/OfflineBanner.tsx';
import { borrarRespaldo, borrarRespaldoSi, guardarRespaldo, leerRespaldo } from '../respaldo.ts';
import { correr } from '../runner.ts';
import { Compartir, EmpezarVivo } from './Colaboracion.tsx';

interface Test { nombre: string; inicial?: BoardSpec; ejecutar?: string; esperado?: { celdas?: BoardSpec['celdas']; cabezal?: [number, number] | 'ignorar'; retorno?: unknown; boom?: boolean }; oculto?: boolean }
export interface EjercicioData {
  slug: string; titulo: string; seccion?: string; enunciado: string; api?: string; biblioteca?: boolean | string[]; contratos: string; estructura: unknown[];
  limite_pasos?: number; tablero?: BoardSpec; ejecutar: string; tests: Test[]; hints: string[]; borrador: boolean; fuente?: string;
  modo?: 'texto' | 'bloques'; bloques?: { visibles?: string[]; deshabilitados?: string[]; inicial?: string }; vestimenta?: Vestimenta; tableros?: BoardSpec[];
}
export type { Comentario };
interface Resp {
  /** hints this student already opened (recorded on the server) */
  pistasVistas?: number;
  /** their library: implementation (to run) and the primitives it adds (signature and contract) */
  biblioteca?: { hay: boolean; codigo: string; primitivas: { nombre: string; tipo: 'procedure' | 'function'; params: string[]; firma: string; contrato?: string; ejercicio: { slug: string; titulo: string } }[] };
  ejercicio: EjercicioData; unidad?: string;
  estado: { estado: Estado; revision: Revision | null; entregas: number } | null;
  codigo: string; guardado: string | null;
  ultimaEntrega: { id: number; aprobada: boolean; resultado: CheckResult; creado: string } | null;
  comentarios: Comentario[];
  contexto: { enabled: FeatureId[]; tools: ToolInfo[] };
  anterior: string | null; siguiente: string | null;
}
interface Ejecucion { pasos: { line: number; board: BoardSpec }[]; error?: Diagnostic; retorno?: string; titulo: string; esperado?: BoardSpec | null; mensaje?: string }

const PASOS_TXT: Record<keyof CheckResult['steps'], string> = { sintaxis: 'Sintaxis', herramientas: 'Herramientas', contratos: 'Contratos', estructura: 'Estructura', tests: 'Tests' };

function esperadoComoTablero(t: { inicial?: BoardSpec; esperado?: Test['esperado'] }): BoardSpec | null {
  if (!t.inicial || !t.esperado?.celdas) return null;
  const cab = t.esperado.cabezal;
  return { ancho: t.inicial.ancho, alto: t.inicial.alto, celdas: t.esperado.celdas, cabezal: Array.isArray(cab) ? cab : t.inicial.cabezal };
}

/** when the indentation is uneven: a one-click fix (it only moves spaces, the code does the same) */
function ArreglarIndentacion({ codigo, onArreglar }: { codigo: string; onArreglar: (c: string) => void }) {
  const n = useMemo(() => avisosEstilo(codigo, { subtareas: false }).length, [codigo]);
  if (!n) return null;
  return (
    <p className="aviso-indent small">
      Hay {n === 1 ? 'una línea' : `${n} líneas`} con la indentación despareja.{' '}
      <button className="link" onClick={() => onArreglar(reindentar(codigo))}>Arreglar indentación</button>
    </p>
  );
}

export function Resultados({ r, onVer }: { r: CheckResult; onVer?: (t: TestResult) => void }) {
  return (
    <div className="resultados">
      <ol className="pasos">
        {(Object.keys(PASOS_TXT) as (keyof CheckResult['steps'])[]).map((k) => (
          <li key={k} className={r.steps[k]}>
            {r.steps[k] === 'ok' ? '✓' : r.steps[k] === 'error' ? '✗' : '–'} {PASOS_TXT[k]}
          </li>
        ))}
      </ol>
      {r.diagnostics.length > 0 && (
        <ul className="diags">
          {r.diagnostics.map((d, i) => (
            <li key={i}>
              {d.loc && <span className="linea">línea {d.loc.line}</span>} {d.message}
            </li>
          ))}
        </ul>
      )}
      {(r.avisos?.length ?? 0) > 0 && (
        <details className="avisos-estilo">
          <summary>Sugerencias de estilo ({r.avisos!.length}) · no afectan la entrega</summary>
          <ul>
            {r.avisos!.map((d, i) => (
              <li key={i}>
                {d.loc && <span className="linea">línea {d.loc.line}</span>} {d.message}
              </li>
            ))}
          </ul>
        </details>
      )}
      {r.tests.length > 0 ? (
        <>
          <p className="tests-resumen">
            <strong>Pasaron {r.tests.filter((t) => t.ok).length} de {r.tests.length} tests.</strong>
          </p>
          {(['ok', 'mal'] as const).map((k) => {
            const ts = r.tests.map((t, i) => ({ t, i })).filter(({ t }) => (k === 'ok') === t.ok);
            if (!ts.length) return null;
            return (
              <div key={k}>
                <h4 className={'tests-titulo ' + k}>{k === 'ok' ? 'Lo que anda' : 'Lo que falta'}</h4>
                <ul className="tests">
                  {ts.map(({ t, i }) => (
                    <li key={i} className={k}>
                      <span>{t.ok ? '✓' : '✗'} {t.nombre} {t.oculto && <span className="tag gris">oculto</span>}</span>
                      {!t.ok && t.mensaje && <div className="msg">{t.mensaje}</div>}
                      {onVer && t.trace && <button className="link" onClick={() => onVer(t)}>ver paso a paso</button>}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </>
      ) : (
        r.steps.tests !== 'ok' && <p className="muted small">Los tests no se corrieron: primero hay que resolver los errores de arriba.</p>
      )}
    </div>
  );
}

export function Ejercicio() {
  const { slug = '' } = useParams();
  const { usuario } = useAuth();
  const nav = useNavigate();
  const online = useOnline();
  const alumno = usuario?.rol === 'alumno';
  const staff = usuario?.rol === 'docente' || usuario?.rol === 'admin';
  const [d, setD] = useState<Resp | null>(null);
  const [panel, setPanel] = useState<'compartir' | 'vivo' | null>(null);
  const [error, setError] = useState('');
  const [codigo, setCodigo] = useState('');
  const [guardado, setGuardado] = useState<{ t: 'ok' | 'pendiente' | 'guardando' | 'offline' | 'error'; msg?: string }>({ t: 'ok' });
  const [tableroSel, setTableroSel] = useState('ej');
  const [ejec, setEjec] = useState<Ejecucion | null>(null);
  const [paso, setPaso] = useState(0);
  const [corriendo, setCorriendo] = useState('');
  const [resultado, setResultado] = useState<{ r: CheckResult; tipo: 'prueba' | 'entrega'; aprobada?: boolean } | null>(null);
  const [siguiente, setSiguiente] = useState<{ slug: string; titulo: string; estado: Estado } | null>(null);
  const [pistas, setPistas] = useState(0);
  const [aviso, setAviso] = useState('');
  // side panels start collapsed; the board opens by itself when running
  // left side: one panel, switched by the "Enunciado" / "Comentarios" tabs
  const [verIzq, setVerIzq] = useState(false);
  const [params, setParams] = useSearchParams();
  const [izq, setIzq] = useState<'enunciado' | 'comentarios' | 'primitivas'>('enunciado');
  /** primitive to show in the "Primitivas" panel (n changes so the same name can be shown again) */
  const [primSel, setPrimSel] = useState<{ nombre: string; n: number } | null>(null);
  const pestañaIzq = (p: 'enunciado' | 'comentarios' | 'primitivas') => {
    if (verIzq && izq === p) return setVerIzq(false);
    setIzq(p);
    setVerIzq(true);
  };
  const [verTablero, setVerTablero] = useState(false);
  /** blocks mode: whether the blocks make complete code, and which block produced each line */
  const [bloques, setBloques] = useState<Pick<CambioBloques, 'error' | 'lineas'> | null>(null);
  const [verVestimenta, setVerVestimenta] = useState(true);
  const [resaltadoBloque, setResaltadoBloque] = useState<string | null>(null);
  /** main editor tab; "Bloques" only exists in blocks activities, "Tests" only for staff */
  const [vista, setVista] = useState<'bloques' | 'codigo' | 'tests'>('codigo');
  /** blocks activities: the code was edited by hand and no longer matches the blocks */
  const [aMano, setAMano] = useState(false);
  /** text shown in the "Código" tab of a blocks activity (the code without the blocks marker, as typed) */
  const [textoCodigo, setTextoCodigo] = useState('');
  /** initial boards edited by hand, by board id */
  const [editados, setEditados] = useState<Record<string, BoardSpec>>({});
  const timer = useRef<number>(0);
  const pistasKey = `pistas:${usuario?.id}:${slug}`;
  /** set when the editor was filled from the local backup instead of the server copy */
  const [recuperado, setRecuperado] = useState<{ servidor: string } | null>(null);
  const uid = usuario?.id ?? 0;

  useEffect(() => {
    setD(null); setError(''); setPistas(0); setRecuperado(null); setEjec(null); setResultado(null); setSiguiente(null); setAviso(''); setTableroSel('ej'); setEditados({}); setVerIzq(false); setIzq('enunciado'); setPrimSel(null); setVerTablero(false); setBloques(null); setResaltadoBloque(null); setVerVestimenta(true); setAMano(false);
    get<Resp>(`/api/ejercicios/${slug}`)
      .then((r) => {
        setD(r);
        // hints used to live only in the browser: a larger local count is sent to the server once
        const pistasLocal = Number(localStorage.getItem(pistasKey) ?? 0);
        setPistas(Math.max(r.pistasVistas ?? 0, pistasLocal));
        if (alumno && pistasLocal > (r.pistasVistas ?? 0)) post(`/api/ejercicios/${slug}/pistas`, { vistas: pistasLocal }).then(() => localStorage.removeItem(pistasKey)).catch(() => {});
        else localStorage.removeItem(pistasKey);
        setVista(r.ejercicio.modo === 'bloques' ? 'bloques' : 'codigo');
        // coming from a notice: open the comments
        if (params.get('ver') === 'comentarios' && r.comentarios.length) {
          setIzq('comentarios');
          setVerIzq(true);
          setParams({}, { replace: true });
        }
        // opening the exercise marked its notices as read: refresh the bell
        window.dispatchEvent(new Event('avisos-leidos'));
        const local = alumno ? leerRespaldo(uid, slug) : null;
        // the local backup wins when it differs from the server copy and is newer than the last save
        if (local && local.codigo !== r.codigo && (!r.guardado || local.t > Date.parse(r.guardado))) {
          setCodigo(local.codigo);
          setRecuperado({ servidor: r.codigo });
          setGuardado({ t: 'pendiente', msg: 'Cambios recuperados, sin guardar' });
          guardar(local.codigo);
        } else {
          if (local) borrarRespaldo(uid, slug);
          setCodigo(r.codigo);
          setGuardado({ t: 'ok', msg: r.guardado ? 'Guardado ' + fecha(r.guardado) : '' });
        }
        if (r.ultimaEntrega) setResultado({ r: r.ultimaEntrega.resultado, tipo: 'entrega', aprobada: r.ultimaEntrega.aprobada });
      })
      .catch((e) => setError(e.message));
  }, [slug, pistasKey]); // eslint-disable-line react-hooks/exhaustive-deps

  /** after editing the tests: fetch the exercise again, keeping the code being edited */
  const responder = async (id: number, texto: string) => {
    await post(`/api/comentarios/${id}/respuestas`, { texto });
    const r = await get<Resp>(`/api/ejercicios/${slug}`);
    setD((prev) => (prev ? { ...prev, comentarios: r.comentarios } : r));
  };

  const recargar = () => {
    get<Resp>(`/api/ejercicios/${slug}`).then((r) => setD((prev) => (prev ? { ...prev, ejercicio: r.ejercicio } : r))).catch(() => {});
  };

  const guardar = useCallback(async (c: string) => {
    if (!alumno) return;
    setGuardado({ t: 'guardando' });
    try {
      const r = await put<{ guardado: string; estado: Estado }>(`/api/ejercicios/${slug}/borrador`, { codigo: c });
      setGuardado({ t: 'ok', msg: 'Guardado ' + fecha(r.guardado) });
      borrarRespaldoSi(uid, slug, c);
      setD((prev) => (prev && prev.estado ? { ...prev, estado: { ...prev.estado, estado: r.estado } } : prev));
    } catch (e) {
      setGuardado(e instanceof OfflineError ? { t: 'offline', msg: 'Sin conexión: no se guardó' } : { t: 'error', msg: (e as Error).message });
    }
  }, [alumno, slug, uid]);

  const onChange = (c: string) => {
    setCodigo(c);
    if (!alumno) return;
    guardarRespaldo(uid, slug, c);
    setGuardado({ t: 'pendiente', msg: 'Cambios sin guardar' });
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => guardar(c), 1500);
  };
  const onCambioBloques = (c: CambioBloques) => {
    setBloques({ error: c.error, lineas: c.lineas });
    if (!c.error) setResaltadoBloque(null);
    const generado = desempaquetar(c.texto).codigo;
    if (c.inicial) {
      // the first report only reflects what was loaded: nothing to save. If the saved code was edited by hand, keep it
      const guardadoTxt = desempaquetar(codigo).codigo;
      if (guardadoTxt.trim() && guardadoTxt.trim() !== generado.trim()) {
        setAMano(true);
        setTextoCodigo(guardadoTxt);
      } else {
        setAMano(false);
        setCodigo(c.texto);
        setTextoCodigo(generado);
      }
      return;
    }
    if (aMano) setAviso('Cambiaste los bloques: el código editado a mano se reemplazó por el de los bloques.');
    setAMano(false);
    setTextoCodigo(generado);
    onChange(c.texto);
  };
  /** "Código" tab of a blocks activity: the typed code is saved together with the current blocks */
  const onCambioTexto = (t: string) => {
    setTextoCodigo(t);
    setAMano(true);
    onChange(empaquetar(t, desempaquetar(codigo).bloques));
  };
  /** code that uses a tool not unlocked yet does not run: show which one and where */
  const herramientasBloqueadas = () => {
    const bloqueadas = diagnosticos(codigo).filter((x) => x.code === 'TOOL_LOCKED');
    if (!bloqueadas.length) return false;
    const enBloques = d?.ejercicio.modo === 'bloques' && !aMano;
    setAviso('Error: ' + bloqueadas.map((x) => (x.loc && !enBloques ? `línea ${x.loc.line}: ` : '') + x.message).join(' · '));
    return true;
  };
  /** in blocks mode, incomplete blocks cannot run: say which one */
  const bloquesIncompletos = () => {
    if (aMano || !bloques?.error) return false;
    setAviso('Todavía no se puede ejecutar: ' + bloques.error.mensaje);
    setResaltadoBloque(bloques.error.bloque);
    return true;
  };

  // warn before leaving with changes the server does not have yet (they stay in the local backup anyway)
  useEffect(() => {
    if (guardado.t !== 'pendiente' && guardado.t !== 'guardando' && guardado.t !== 'offline' && guardado.t !== 'error') return;
    const h = (ev: BeforeUnloadEvent) => ev.preventDefault();
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [guardado.t]);

  const usarVersionServidor = () => {
    if (!recuperado) return;
    clearTimeout(timer.current);
    borrarRespaldo(uid, slug);
    setCodigo(recuperado.servidor);
    setTextoCodigo(desempaquetar(recuperado.servidor).codigo);
    setRecuperado(null);
    guardar(recuperado.servidor);
  };

  // retry saving when the connection comes back
  useEffect(() => {
    if (online && guardado.t === 'offline') guardar(codigo);
  }, [online]); // eslint-disable-line react-hooks/exhaustive-deps

  const ctx = useMemo(() => (d ? { enabled: new Set(d.contexto.enabled), tools: d.contexto.tools } : null), [d]);
  const bibCodigo = d?.biblioteca?.codigo || undefined;
  const diagnosticos = useCallback((c: string) => (ctx ? quickCheck(c, ctx, d?.ejercicio.api, bibCodigo) : []), [ctx, d?.ejercicio.api, bibCodigo]);
  /** what can be used without defining it: the exercise's primitives, the library and Gobstones' unlocked ones */
  const primitivas = useMemo((): PrimitivaDisp[] => {
    if (!d) return [];
    return [
      ...primitivasEjercicio(d.ejercicio.api),
      ...(d.biblioteca?.primitivas ?? []).map((p): PrimitivaDisp => ({ ...p, origen: 'biblioteca' })),
      ...primitivasGobstones(new Set(d.contexto.enabled)),
    ];
  }, [d]);
  const palabras = useMemo(() => PALABRAS.filter((p) => SIEMPRE_HABILITADAS.has(p.feature) || d?.contexto.enabled.includes(p.feature)).map((p) => p.palabra), [d]);
  const irAPrimitiva = useCallback((p: PrimitivaDisp) => {
    setIzq('primitivas');
    setVerIzq(true);
    setPrimSel((s) => ({ nombre: p.nombre, n: (s?.n ?? 0) + 1 }));
  }, []);

  const tableros = useMemo(() => {
    if (!d) return [];
    const e = d.ejercicio;
    const out: { id: string; nombre: string; tablero: BoardSpec; invocacion: string; test?: Test }[] = [];
    const base = e.tablero ?? e.tests.find((t) => t.inicial)?.inicial ?? { ancho: 5, alto: 5 };
    out.push({ id: 'ej', nombre: 'Tablero del ejercicio', tablero: base, invocacion: e.ejecutar });
    (e.tableros ?? []).forEach((t, i) => out.push({ id: 'x' + i, nombre: `Tablero ${i + 2}`, tablero: t, invocacion: e.ejecutar }));
    e.tests.forEach((t, i) => {
      if (t.inicial && !t.oculto) out.push({ id: 't' + i, nombre: 'Test: ' + t.nombre, tablero: t.inicial, invocacion: t.ejecutar ?? e.ejecutar, test: t });
    });
    // a hand-edited board is no longer the test's board: it keeps the invocation but drops the expected result
    return out.map((t) => (editados[t.id] ? { ...t, nombre: t.nombre + ' (modificado)', tablero: editados[t.id]!, test: undefined } : t));
  }, [d, editados]);
  const sel = tableros.find((t) => t.id === tableroSel) ?? tableros[0];
  /** the board matters when running a program or a procedure; a function only describes a value */
  const usaTablero = (inv: string) => inv.trim() === 'program' || /^[A-ZÁÉÍÓÚÑ]/.test(inv.trim());

  const ejecutar = async () => {
    if (!d || !sel || bloquesIncompletos() || herramientasBloqueadas()) return;
    setCorriendo('ejecutar');
    try {
      const r = await correr<{ ok: boolean; final?: BoardSpec; error?: Diagnostic; retorno?: string; trace: { line: number; board: BoardSpec }[] }>({
        tipo: 'ejecutar', codigo, api: d.ejercicio.api, biblioteca: bibCodigo, tablero: sel.tablero, invocacion: sel.invocacion, limite: d.ejercicio.limite_pasos,
      });
      const pasos = [{ line: 0, board: sel.tablero }, ...r.trace];
      if (r.final && JSON.stringify(pasos.at(-1)!.board) !== JSON.stringify(r.final)) pasos.push({ line: 0, board: r.final });
      setEjec({ pasos, error: r.error, retorno: r.retorno, titulo: `${sel.invocacion === 'program' ? 'program' : sel.invocacion} — ${sel.nombre}`, esperado: sel.test ? esperadoComoTablero(sel.test) : null });
      setPaso(pasos.length - 1);
      if (usaTablero(sel.invocacion)) setVerTablero(true);
      else if (!verTablero) setAviso(r.error ? `Error: ${r.error.message}` : `${sel.invocacion} = ${r.retorno}`);
    } catch (e) {
      setEjec({ pasos: [{ line: 0, board: sel.tablero }], titulo: sel.nombre, mensaje: (e as Error).message });
      setPaso(0);
    } finally {
      setCorriendo('');
    }
  };

  const probar = async () => {
    if (!d || bloquesIncompletos() || herramientasBloqueadas()) return;
    setCorriendo('probar');
    try {
      const visibles = d.ejercicio.tests.filter((t) => t.inicial && t.esperado) as Required<Pick<Test, 'inicial' | 'esperado'>>[];
      const r = await correr<CheckResult>({ tipo: 'probar', codigo, ejercicio: { ...d.ejercicio, tests: visibles, codigoBiblioteca: bibCodigo } as never, enabled: d.contexto.enabled, tools: d.contexto.tools });
      setResultado({ r, tipo: 'prueba' });
    } catch (e) {
      setAviso((e as Error).message);
    } finally {
      setCorriendo('');
    }
  };

  const entregar = async () => {
    if (!d || bloquesIncompletos() || herramientasBloqueadas()) return;
    clearTimeout(timer.current);
    setCorriendo('entregar');
    setAviso('');
    try {
      const r = await post<{ aprobada: boolean; resultado: CheckResult; estado: Resp['estado']; siguiente: typeof siguiente }>(`/api/ejercicios/${slug}/entregas`, { codigo });
      setResultado({ r: r.resultado, tipo: 'entrega', aprobada: r.aprobada });
      setD({ ...d, estado: r.estado });
      setSiguiente(r.aprobada ? r.siguiente : null);
      setGuardado({ t: 'ok', msg: 'Guardado con la entrega' });
      borrarRespaldoSi(uid, slug, codigo);
    } catch (e) {
      setAviso(e instanceof OfflineError ? 'Sin conexión: la entrega no se pudo enviar. Probá de nuevo cuando vuelva la conexión.' : (e as Error).message);
    } finally {
      setCorriendo('');
    }
  };

  const pedirRevision = async () => {
    if (!d) return;
    try {
      const r = await post<{ yaPedida: boolean }>(`/api/ejercicios/${slug}/pedir-revision`);
      setD({ ...d, estado: d.estado && { ...d.estado, revision: 'to_review' } });
      setAviso(r.yaPedida ? 'Ya habías pedido revisión de este ejercicio.' : 'Listo: le avisamos a la cátedra que querés una revisión.');
    } catch (e) {
      setAviso((e as Error).message);
    }
  };

  const verTest = (t: TestResult) => {
    const pasos = [{ line: 0, board: t.inicial }, ...(t.trace ?? [])];
    if (t.final && JSON.stringify(pasos.at(-1)!.board) !== JSON.stringify(t.final)) pasos.push({ line: 0, board: t.final });
    setEjec({ pasos, titulo: 'Test: ' + t.nombre, esperado: t.esperado ? esperadoComoTablero({ inicial: t.inicial, esperado: t.esperado as Test['esperado'] }) : null, mensaje: t.ok ? undefined : t.mensaje });
    setPaso(pasos.length - 1);
    setVerTablero(true);
  };

  const verPista = () => {
    const n = Math.min(pistas + 1, d?.ejercicio.hints.length ?? 0);
    setPistas(n);
    // if it cannot be recorded now (no connection), keep it locally: it is sent the next time the exercise opens
    if (alumno) post(`/api/ejercicios/${slug}/pistas`, { vistas: n }).catch(() => localStorage.setItem(pistasKey, String(n)));
  };

  const resaltar = useMemo<Resaltado[]>(() => {
    const out: Resaltado[] = [];
    for (const c of d?.comentarios ?? []) if (c.linea_desde && !c.historico) out.push({ desde: c.linea_desde, hasta: c.linea_hasta ?? c.linea_desde, clase: 'cm-comentario' });
    const l = ejec?.pasos[paso]?.line;
    if (l) out.push({ desde: l, hasta: l, clase: 'cm-paso' });
    return out;
  }, [d?.comentarios, ejec, paso]);

  if (error)
    return (
      <div className="card">
        <p className="error">{error}</p>
        <Link to="/">← Volver a la guía</Link>
      </div>
    );
  if (!d) return <p className="muted">Cargando…</p>;
  const e = d.ejercicio;
  const est = d.estado;
  const actual = ejec?.pasos[paso];
  const vigentes = d.comentarios.filter((c) => !c.historico).length;
  const vest = e.vestimenta && verVestimenta ? e.vestimenta : null;
  const puedeRevision = alumno && est && (est.estado === 'tests_ok' || est.estado === 'tests_fallidos') && est.revision !== 'to_review';

  return (
    <div className="ejercicio">
      <div className="ej-head">
        <Link to="/">← Guía</Link>
        <span className="muted">{d.unidad}{e.seccion ? ' · ' + e.seccion : ''}</span>
        <h1>{e.titulo}</h1>
        {est && <span className={'estado ' + est.estado}>{ESTADO_TXT[est.estado]}</span>}
        {est?.revision && <span className={'flag ' + est.revision}>{REVISION_TXT[est.revision]}</span>}
        <span className="nav">
          {d.anterior && <button onClick={() => nav('/ejercicio/' + d.anterior)}>← Anterior</button>}
          {d.siguiente && <button onClick={() => nav('/ejercicio/' + d.siguiente)}>Siguiente →</button>}
        </span>
      </div>

      <div className="ej-grid">
        <div className={'acordeon izq' + (verIzq ? ' abierto' : '')}>
          <div className="pestañas">
            <button className={'pestaña' + (verIzq && izq === 'enunciado' ? ' activa' : '')} onClick={() => pestañaIzq('enunciado')} aria-expanded={verIzq && izq === 'enunciado'} aria-controls="panel-izq">
              Enunciado <span className="flecha">{verIzq && izq === 'enunciado' ? '◂' : '▸'}</span>
            </button>
            {e.modo !== 'bloques' && (
              <button className={'pestaña' + (verIzq && izq === 'primitivas' ? ' activa' : '')} onClick={() => pestañaIzq('primitivas')} aria-expanded={verIzq && izq === 'primitivas'} aria-controls="panel-izq">
                Primitivas <span className="flecha">{verIzq && izq === 'primitivas' ? '◂' : '▸'}</span>
              </button>
            )}
            {d.comentarios.length > 0 && (
              <button
                className={'pestaña pestaña-comentarios' + (verIzq && izq === 'comentarios' ? ' activa' : '')}
                onClick={() => pestañaIzq('comentarios')}
                aria-expanded={verIzq && izq === 'comentarios'}
                aria-controls="panel-izq"
                title={vigentes ? `${vigentes} comentario${vigentes > 1 ? 's' : ''} nuevo${vigentes > 1 ? 's' : ''}` : 'Comentarios de revisiones anteriores'}
              >
                Comentarios {vigentes > 0 && <span className="badge">{vigentes}</span>} <span className="flecha">{verIzq && izq === 'comentarios' ? '◂' : '▸'}</span>
              </button>
            )}
          </div>
          <div className="acordeon-contenido" id="panel-izq" inert={!verIzq}>
        {izq === 'primitivas' && e.modo !== 'bloques' ? (
          <aside className="col-enunciado">
            <PanelPrimitivas primitivas={primitivas} sel={primSel} hayBiblioteca={!!d.biblioteca?.hay} implementacion={alumno ? undefined : e.api} />
          </aside>
        ) : izq === 'comentarios' && d.comentarios.length > 0 ? (
          <aside className="col-enunciado">
            <h3>Comentarios de la cátedra</h3>
            <ListaComentarios comentarios={d.comentarios} onResponder={responder} />
          </aside>
        ) : (
        <aside className="col-enunciado">
          {e.biblioteca && e.modo !== 'bloques' && (
            <p className="tag tag-biblioteca" title="Lo que definas en este ejercicio queda en tu biblioteca cuando lo resuelvas, y lo podés usar en los siguientes sin volver a escribirlo.">
              Biblioteca: lo que definas acá queda disponible en los ejercicios siguientes
            </p>
          )}
          <Markdown texto={e.enunciado} />
          {e.fuente && <p className="muted small">Fuente: {e.fuente}</p>}
          {e.borrador && <p className="aviso">Este ejercicio todavía no tiene tests automáticos: no se puede aprobar solo. Resolvelo y pedí revisión.</p>}
          {e.contratos !== 'ninguno' && (
            <p className="muted small">
              Contratos: {e.contratos === 'proposito' ? 'se pide PROPÓSITO.' : 'se piden PROPÓSITO y PRECONDICIONES (y PARÁMETROS / TIPO cuando corresponda).'}
            </p>
          )}
          {e.api && e.modo !== 'bloques' && primitivas.some((p) => p.origen === 'ejercicio') && (
            <p className="small">
              Este ejercicio trae primitivas propias:{' '}
              {primitivas.filter((p) => p.origen === 'ejercicio').map((p, i) => (
                <span key={p.nombre}>{i > 0 && ', '}<button className="link" onClick={() => irAPrimitiva(p)}><code>{p.nombre}</code></button></span>
              ))}
              .
            </p>
          )}
          {e.hints.length > 0 && (
            <div className="pistas">
              <h3>Pistas</h3>
              <ol>{e.hints.slice(0, pistas).map((h, i) => <li key={i}><Markdown texto={h} className="inline" /></li>)}</ol>
              {pistas < e.hints.length && <button onClick={verPista}>Ver pista {pistas + 1} de {e.hints.length}</button>}
            </div>
          )}
        </aside>
        )}
          </div>
        </div>

        <section className="col-editor">
          <div className="toolbar">
            <button onClick={ejecutar} disabled={!!corriendo}><Icono n="ejecutar" /> Ejecutar</button>
            <button onClick={probar} disabled={!!corriendo}><Icono n="tests" /> Probar tests</button>
            {alumno && <button className="primary" onClick={entregar} disabled={!!corriendo || !online}><Icono n="entregar" /> Entregar</button>}
            {puedeRevision && <button onClick={pedirRevision} disabled={!online}><Icono n="revision" /> Pedir revisión</button>}
            {alumno && <span className={'guardado ' + guardado.t}>{guardado.t === 'guardando' ? 'Guardando…' : guardado.msg}</span>}
            {corriendo && <span className="muted">Corriendo…</span>}
            <span className="toolbar-extra">
              <button onClick={() => setPanel(panel === 'compartir' ? null : 'compartir')} aria-expanded={panel === 'compartir'} disabled={!online}>Compartir</button>
              {!alumno && <button onClick={() => setPanel(panel === 'vivo' ? null : 'vivo')} aria-expanded={panel === 'vivo'} disabled={!online}>● Clase en vivo</button>}
            </span>
          </div>
          {panel === 'compartir' && <Compartir slug={e.slug} codigo={codigo} onCerrar={() => setPanel(null)} />}
          {panel === 'vivo' && <EmpezarVivo slug={e.slug} codigo={codigo} onCerrar={() => setPanel(null)} />}
          <div className="solapas-editor" role="tablist">
            {e.modo === 'bloques' && (
              <button role="tab" aria-selected={vista === 'bloques'} className={vista === 'bloques' ? 'activa' : ''} onClick={() => setVista('bloques')}>Bloques</button>
            )}
            <button role="tab" aria-selected={vista === 'codigo'} className={vista === 'codigo' ? 'activa' : ''} onClick={() => setVista('codigo')}>Código</button>
            {staff && (
              <button role="tab" aria-selected={vista === 'tests'} className={vista === 'tests' ? 'activa' : ''} onClick={() => setVista('tests')}>Tests ({e.tests.length})</button>
            )}
          </div>
          {e.modo === 'bloques' && (
            <div className="solapa-panel" hidden={vista !== 'bloques'}>
              {aMano && <p className="aviso small">El código fue editado a mano y ya no coincide con estos bloques. Si cambiás los bloques, el código se reemplaza por el que generan.</p>}
              <EditorBloques
                valor={codigo}
                inicialXml={e.bloques?.inicial}
                api={e.api}
                visibles={e.bloques?.visibles}
                deshabilitados={e.bloques?.deshabilitados}
                onCambio={onCambioBloques}
                resaltado={(!aMano && ejec && actual?.line ? bloques?.lineas.get(actual.line) : null) ?? resaltadoBloque}
              />
            </div>
          )}
          <div className="solapa-panel" hidden={vista !== 'codigo'}>
            {e.modo === 'bloques' ? (
              <>
                {!aMano && bloques?.error && <p className="aviso small">Los bloques están incompletos ({bloques.error.mensaje}), por eso no hay código todavía. Podés escribirlo acá.</p>}
                <ArreglarIndentacion codigo={textoCodigo} onArreglar={onCambioTexto} />
                <Editor valor={textoCodigo} onChange={onCambioTexto} diagnosticos={diagnosticos} resaltar={resaltar} primitivas={primitivas} palabras={palabras} onIrAPrimitiva={irAPrimitiva} onAviso={setAviso} />
              </>
            ) : (
              <>
                <ArreglarIndentacion codigo={codigo} onArreglar={onChange} />
                <Editor valor={codigo} onChange={onChange} diagnosticos={diagnosticos} resaltar={resaltar} primitivas={primitivas} palabras={palabras} onIrAPrimitiva={irAPrimitiva} onAviso={setAviso} />
              </>
            )}
          </div>
          {staff && vista === 'tests' && <EditorTests slug={slug} onGuardado={recargar} />}
          {recuperado && (
            <div className="aviso recuperado">
              Recuperamos cambios que habías escrito y no se llegaron a guardar (por ejemplo, porque estabas sin conexión).{' '}
              <button className="link" onClick={() => setRecuperado(null)}>Entendido</button>
              {' · '}
              <button className="link" onClick={usarVersionServidor}>Descartarlos y usar la versión guardada</button>
            </div>
          )}
          {aviso && <p className="aviso">{aviso}</p>}
          {siguiente && (
            <div className="aprobado">
              🎉 ¡Pasaste todos los tests!{' '}
              {siguiente.estado !== 'bloqueado' ? (
                <Link to={'/ejercicio/' + siguiente.slug}>Siguiente: {siguiente.titulo} →</Link>
              ) : (
                <span className="muted">El siguiente ejercicio ({siguiente.titulo}) se habilita cuando la cátedra desbloquee sus herramientas.</span>
              )}
            </div>
          )}
          {resultado && (
            <div className="panel">
              <h3>
                {resultado.tipo === 'prueba' ? 'Prueba local (solo tests visibles)' : resultado.aprobada ? 'Última entrega: aprobada ✓' : 'Última entrega: no aprobada'}
              </h3>
              <Resultados r={resultado.r} onVer={verTest} />
            </div>
          )}
        </section>

        <div className={'acordeon der' + (verTablero ? ' abierto' : '')}>
          <div className="acordeon-contenido" id="panel-tablero" inert={!verTablero}>
        <section className="col-tablero">
          <label className="sel">
            Tablero inicial:{' '}
            <select value={sel?.id} onChange={(ev) => { setTableroSel(ev.target.value); setEjec(null); }}>
              {tableros.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
            </select>
          </label>
          {e.vestimenta && (
            <label className="switch small">
              <input type="checkbox" checked={verVestimenta} onChange={(ev) => setVerVestimenta(ev.target.checked)} /> Ver con vestimenta ({e.vestimenta.nombre})
            </label>
          )}
          {!ejec && sel && (
            <>
              <Board board={sel.tablero} vestimenta={vest} titulo="Tablero inicial" onEditar={(b) => setEditados({ ...editados, [sel.id]: b })} />
              {editados[sel.id] && (
                <button onClick={() => { const { [sel.id]: _, ...resto } = editados; setEditados(resto); }}>↺ Restaurar tablero original</button>
              )}
            </>
          )}
          {ejec && <button className="link small" onClick={() => setEjec(null)}>← Volver al tablero inicial (para editarlo)</button>}
          {ejec && actual && (
            <>
              <div className="muted small">{ejec.titulo}</div>
              <Board board={actual.board} vestimenta={vest} marcar={paso === ejec.pasos.length - 1 && ejec.esperado ? ejec.esperado : undefined} boom={paso === ejec.pasos.length - 1 && ejec.error ? ejec.error.message : null} titulo={paso === 0 ? 'Inicial' : paso === ejec.pasos.length - 1 ? 'Final' : `Paso ${paso}`} />
              {ejec.pasos.length > 1 && (
                <div className="stepper">
                  <button onClick={() => setPaso(0)} disabled={paso === 0} aria-label="Primer paso"><Icono n="primero" /></button>
                  <button onClick={() => setPaso(Math.max(0, paso - 1))} disabled={paso === 0} aria-label="Paso anterior"><Icono n="anterior" /></button>
                  <input type="range" min={0} max={ejec.pasos.length - 1} value={paso} onChange={(ev) => setPaso(Number(ev.target.value))} />
                  <button onClick={() => setPaso(Math.min(ejec.pasos.length - 1, paso + 1))} disabled={paso === ejec.pasos.length - 1} aria-label="Paso siguiente"><Icono n="siguiente" /></button>
                  <button onClick={() => setPaso(ejec.pasos.length - 1)} disabled={paso === ejec.pasos.length - 1} aria-label="Último paso"><Icono n="ultimo" /></button>
                  <span className="muted small">{paso}/{ejec.pasos.length - 1}{actual.line ? ` · línea ${actual.line}` : ''}</span>
                </div>
              )}
              {ejec.retorno !== undefined && <p>Resultado: <b>{ejec.retorno}</b></p>}
              {ejec.error && paso === ejec.pasos.length - 1 && <p className="error">{ejec.error.loc && e.modo !== 'bloques' ? `Línea ${ejec.error.loc.line}: ` : ''}{ejec.error.message}</p>}
              {ejec.mensaje && <p className="error">{ejec.mensaje}</p>}
              {ejec.esperado && <Board board={ejec.esperado} vestimenta={vest} titulo="Esperado" tamaño={32} />}
            </>
          )}
        </section>
          </div>
          <button className="pestaña" onClick={() => setVerTablero(!verTablero)} aria-expanded={verTablero} aria-controls="panel-tablero">
            Tablero <span className="flecha">{verTablero ? '▸' : '◂'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export { ApiError };
