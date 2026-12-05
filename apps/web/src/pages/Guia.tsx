import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ESTADO_TXT, REVISION_TXT, fecha, get, type Estado, type Revision } from '../api.ts';
import { useAuth } from '../auth.tsx';
import { Codigo } from '../components/Codigo.tsx';
import { Markdown } from '../components/Markdown.tsx';
import { Icono, type NombreIcono } from '../components/Icono.tsx';
import { BotonesPaginas } from './Colaboracion.tsx';

interface Slide { titulo: string; puntos: string[]; codigo?: string }
interface Video { youtube: string; titulo: string; duracion?: string; capitulos: { t: string; titulo: string }[]; diapositivas: Slide[] }
interface EjItem { slug: string; titulo: string; seccion?: string; borrador: boolean; estado: Estado; revision: Revision | null; entregas: number; compartidos?: { id: number; autor: string; propio: boolean; creado: string }[] }
interface Unidad {
  slug: string; numero: number; titulo: string; resumen: string; guia?: string; herramientas: string[]; abierta: boolean; abiertaAlumnos?: boolean;
  videos: Video[]; actividades_papel: { titulo: string; enunciado: string }[]; ejercicios: EjItem[];
}
interface GuiaResp { titulo: string; herramientas: { slug: string; nombre: string; descripcion: string; habilitada: boolean }[]; unidades: Unidad[] }

const ICONO: Record<Estado, NombreIcono> = { bloqueado: 'candado', disponible: 'disponible', en_progreso: 'progreso', tests_fallidos: 'mal', tests_ok: 'ok' };

const segundos = (t: string) => t.split(':').reduce((a, n) => a * 60 + Number(n), 0);

function VideoCard({ v }: { v: Video }) {
  const [inicio, setInicio] = useState<number | null>(null);
  const [verVideo, setVerVideo] = useState(false);
  return (
    <article className="video">
      <header>
        <h4>{v.titulo}</h4>
        {v.duracion && <span className="muted">{v.duracion}</span>}
        <a href={`https://www.youtube.com/watch?v=${v.youtube}`} target="_blank" rel="noreferrer">Ver en YouTube ↗</a>
      </header>
      <div className="slides">
        {v.diapositivas.map((s, i) => (
          <section key={i} className="slide">
            <h5>{s.titulo}</h5>
            <ul>{s.puntos.map((p, j) => <li key={j}><Markdown texto={p} className="inline" /></li>)}</ul>
            {s.codigo && <Codigo codigo={s.codigo} />}
          </section>
        ))}
      </div>
      {verVideo ? (
        <div className="yt">
          <iframe
            src={`https://www.youtube-nocookie.com/embed/${v.youtube}?rel=0${inicio ? `&start=${inicio}&autoplay=1` : ''}`}
            title={v.titulo}
            allow="accelerometer; encrypted-media; picture-in-picture"
            allowFullScreen
          />
        </div>
      ) : (
        <button onClick={() => setVerVideo(true)}><Icono n="video" /> Ver el video acá</button>
      )}
      {v.capitulos.length > 0 && (
        <details>
          <summary>Capítulos</summary>
          <ol className="capitulos">
            {v.capitulos.map((c) => (
              <li key={c.t}>
                <button className="link" onClick={() => { setInicio(segundos(c.t)); setVerVideo(true); }}>{c.t}</button> {c.titulo}
              </li>
            ))}
          </ol>
        </details>
      )}
    </article>
  );
}

export function Guia() {
  const { usuario } = useAuth();
  const [g, setG] = useState<GuiaResp | null>(null);
  const [error, setError] = useState('');
  const [abierta, setAbierta] = useState<string | null>(null);
  const alumno = usuario?.rol === 'alumno';

  useEffect(() => {
    get<GuiaResp>('/api/guia').then((r) => {
      setG(r);
      // open the unit where the student is working
      const actual = r.unidades.find((u) => u.ejercicios.some((e) => e.estado !== 'tests_ok' && e.estado !== 'bloqueado')) ?? r.unidades[0];
      setAbierta(actual?.slug ?? null);
    }).catch((e) => setError(e.message));
  }, []);

  if (error) return <p className="error">{error}</p>;
  if (!g) return <p className="muted">Cargando…</p>;
  const nombreTool = new Map(g.herramientas.map((t) => [t.slug, t]));

  return (
    <div className="guia">
      <h1>{g.titulo}</h1>
      <BotonesPaginas />
      {g.unidades.map((u) => {
        const hechos = u.ejercicios.filter((e) => e.estado === 'tests_ok').length;
        const open = abierta === u.slug;
        return (
          <section key={u.slug} className={'unidad' + (u.abierta ? '' : ' cerrada')}>
            <button className="unidad-head" onClick={() => setAbierta(open ? null : u.slug)} aria-expanded={open}>
              <span className="num">{u.numero}</span>
              <span className="tit">{u.titulo}</span>
              {!u.abierta && <span className="tag"><Icono n="candado" /> Bloqueada</span>}
              {u.abierta && u.abiertaAlumnos === false && <span className="tag" title="Como staff la podés abrir igual"><Icono n="candado" /> Cerrada para alumnos</span>}
              {alumno && u.ejercicios.length > 0 && <span className="prog">{hechos}/{u.ejercicios.length}</span>}
            </button>
            {open && (
              <div className="unidad-body">
                <p>{u.resumen}</p>
                {u.herramientas.length > 0 && (
                  <p className="tools">
                    Herramientas:{' '}
                    {u.herramientas.map((h) => (
                      <span key={h} className={'tool' + (nombreTool.get(h)?.habilitada ? ' on' : '')} title={nombreTool.get(h)?.descripcion}>
                        {nombreTool.get(h)?.habilitada ? '' : <><Icono n="candado" />{' '}</>}{nombreTool.get(h)?.nombre ?? h}
                      </span>
                    ))}
                  </p>
                )}
                {u.videos.length > 0 && <h3>Teoría</h3>}
                {u.videos.map((v) => <VideoCard key={v.youtube} v={v} />)}
                {u.ejercicios.length > 0 && <h3>Ejercicios {u.guia && <span className="muted">(Guía {u.guia})</span>}</h3>}
                <ol className="ejercicios">
                  {u.ejercicios.map((e, i) => {
                    const seccion = e.seccion && e.seccion !== u.ejercicios[i - 1]?.seccion ? <li className="seccion" key={'s' + e.slug}>{e.seccion}</li> : null;
                    const item = (
                      <li key={e.slug} className={'ej ' + e.estado}>
                        <span className="icono" title={ESTADO_TXT[e.estado]}><Icono n={ICONO[e.estado]} /></span>
                        {e.estado === 'bloqueado' ? <span className="titulo">{e.titulo}</span> : <Link to={`/ejercicio/${e.slug}`} className="titulo">{e.titulo}</Link>}
                        {e.borrador && <span className="tag gris" title="Todavía no tiene tests automáticos">borrador</span>}
                        {alumno && <span className={'estado ' + e.estado}>{ESTADO_TXT[e.estado]}</span>}
                        {e.revision && <span className={'flag ' + e.revision}>{REVISION_TXT[e.revision]}</span>}
                      </li>
                    );
                    const compartidos = (e.compartidos ?? []).map((c) => (
                      <li key={'c' + c.id} className="compartido-link">
                        <Link to={`/compartido/${c.id}`}>↳ Resolución compartida por {c.propio ? 'vos' : c.autor}</Link>
                        <span className="muted small"> · solo lectura · {fecha(c.creado)}</span>
                      </li>
                    ));
                    return [seccion, item, ...compartidos];
                  })}
                </ol>
                {u.actividades_papel.length > 0 && (
                  <>
                    <h3>Actividades en papel <span className="muted">(no bloquean el avance)</span></h3>
                    {u.actividades_papel.map((a, i) => (
                      <details key={i} className="papel">
                        <summary>{a.titulo}</summary>
                        <Markdown texto={a.enunciado} />
                      </details>
                    ))}
                  </>
                )}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
