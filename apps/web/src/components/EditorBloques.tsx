import * as Blockly from 'blockly/core';
import { useEffect, useRef } from 'react';
import { primitivasDe, registrarBloques, registrarPrimitivas, type Primitiva } from '../bloques/definiciones.ts';
import { BloqueIncompleto, generar } from '../bloques/generador.ts';
import { desempaquetar, empaquetar } from '../bloques/serial.ts';
import { armarToolbox } from '../bloques/toolbox.ts';

export interface CambioBloques {
  /** what gets saved and submitted: the code plus the blocks */
  texto: string;
  /** set when some block is incomplete; the code is then empty */
  error: { mensaje: string; bloque: string } | null;
  /** generated line → block id, to follow the step by step on the blocks */
  lineas: Map<number, string>;
  /** first report after loading: nothing changed, do not save */
  inicial?: boolean;
}

interface Props {
  /** saved text (code + blocks), or '' to start from `inicialXml` */
  valor: string;
  /** initial blocks of the activity (Gobstones Jr .gbk) */
  inicialXml?: string;
  api?: string;
  visibles?: string[];
  deshabilitados?: string[];
  onCambio?: (c: CambioBloques) => void;
  /** block to highlight (the step being shown, or the one with an error) */
  resaltado?: string | null;
  soloLectura?: boolean;
}

const tema = Blockly.Theme.defineTheme('gobstones', {
  name: 'gobstones',
  base: Blockly.Themes.Classic,
  fontStyle: { family: 'var(--font-body), system-ui, sans-serif', size: 11 },
  componentStyles: { workspaceBackgroundColour: '#fbfaf6', toolboxBackgroundColour: '#f3ece0', flyoutBackgroundColour: '#ebe2d2', flyoutOpacity: 0.95, scrollbarColour: '#c9bda8' },
});

function nuevoPrograma(ws: Blockly.WorkspaceSvg) {
  const p = ws.newBlock('Program');
  p.setDeletable(false);
  p.initSvg();
  p.render();
  p.moveBy(30, 30);
}

/** Calls to the procedures/functions defined on the canvas ("Mis procedimientos" / "Mis funciones"). */
function llamadas(ws: Blockly.WorkspaceSvg, conRetorno: boolean): Element[] {
  const xml: Element[] = [];
  for (const [nombre, params] of Blockly.Procedures.allProcedures(ws)[conRetorno ? 1 : 0] ?? []) {
    const b = Blockly.utils.xml.createElement('block');
    b.setAttribute('type', conRetorno ? 'procedures_callreturn' : 'procedures_callnoreturn');
    const m = Blockly.utils.xml.createElement('mutation');
    m.setAttribute('name', nombre);
    for (const p of params) {
      const a = Blockly.utils.xml.createElement('arg');
      a.setAttribute('name', p);
      m.appendChild(a);
    }
    b.appendChild(m);
    xml.push(b);
  }
  if (!xml.length) {
    const l = Blockly.utils.xml.createElement('label');
    l.setAttribute('text', conRetorno ? 'Todavía no definiste funciones' : 'Todavía no definiste procedimientos');
    xml.push(l);
  }
  return xml;
}

function primitivasXml(ps: Primitiva[], tipo: Primitiva['tipo']): Element[] {
  return ps
    .filter((p) => p.tipo === tipo)
    .map((p) => {
      const b = Blockly.utils.xml.createElement('block');
      b.setAttribute('type', p.nombre);
      return b;
    });
}

/** Assignment block plus a getter for every variable and parameter on the canvas. */
function asignacion(ws: Blockly.WorkspaceSvg): Element[] {
  const out: Element[] = [];
  const a = Blockly.utils.xml.createElement('block');
  a.setAttribute('type', 'Asignacion');
  out.push(a);
  const nombres = new Set<string>(ws.getVariableMap().getAllVariables().map((v) => v.getName()));
  for (const b of ws.getBlocksByType('Asignacion', false)) nombres.add(String(b.getFieldValue('varName')));
  for (const n of [...nombres].sort()) {
    const g = Blockly.utils.xml.createElement('block');
    g.setAttribute('type', 'variables_get');
    const f = Blockly.utils.xml.createElement('field');
    f.setAttribute('name', 'VAR');
    f.textContent = n;
    g.appendChild(f);
    out.push(g);
  }
  return out;
}

export function EditorBloques({ valor, inicialXml, api, visibles, deshabilitados, onCambio, resaltado, soloLectura }: Props) {
  const div = useRef<HTMLDivElement>(null);
  const wsRef = useRef<Blockly.WorkspaceSvg | null>(null);
  const onCambioRef = useRef(onCambio);
  onCambioRef.current = onCambio;
  /** last text we produced: when `valor` comes back equal, there is nothing to reload */
  const propio = useRef<string | null>(null);

  // (re)create the workspace when the activity changes
  useEffect(() => {
    registrarBloques();
    const prims = primitivasDe(api);
    registrarPrimitivas(prims);
    const nombresPrims = new Set(prims.map((p) => p.nombre));
    const ws = Blockly.inject(div.current!, {
      toolbox: soloLectura ? undefined : (armarToolbox({ visibles, deshabilitados, primitivas: prims }) as Blockly.utils.toolbox.ToolboxDefinition),
      readOnly: soloLectura,
      theme: tema,
      renderer: 'geras',
      trashcan: !soloLectura,
      move: { scrollbars: true, drag: true, wheel: true },
      zoom: { controls: true, startScale: 0.85, maxScale: 2, minScale: 0.4, pinch: true },
      grid: { spacing: 22, length: 2, colour: '#e6dccb', snap: true },
      sounds: false,
      // served by the app, not from static.blockly.com
      media: '/blockly-media/',
    });
    wsRef.current = ws;
    ws.registerToolboxCategoryCallback('MIS_PROCEDIMIENTOS', (w) => llamadas(w, false));
    ws.registerToolboxCategoryCallback('MIS_FUNCIONES', (w) => llamadas(w, true));
    ws.registerToolboxCategoryCallback('PRIMITIVOS_PROC', () => primitivasXml(prims, 'procedimiento'));
    ws.registerToolboxCategoryCallback('PRIMITIVAS_FUNC', () => primitivasXml(prims, 'funcion'));
    ws.registerToolboxCategoryCallback('ASIGNACION', (w) => asignacion(w));

    const cargar = (texto: string) => {
      ws.clear();
      const { bloques } = desempaquetar(texto);
      try {
        if (bloques) Blockly.serialization.workspaces.load(bloques as object, ws);
        else if (inicialXml) Blockly.Xml.domToWorkspace(Blockly.utils.xml.textToDom(inicialXml), ws);
      } catch (e) {
        console.warn('No se pudieron cargar los bloques', e);
        ws.clear();
      }
      if (!ws.getBlocksByType('Program', false).length) nuevoPrograma(ws);
      // initial blocks may come locked from Gobstones Jr: the program block is never deleted, but can be edited
      for (const p of ws.getBlocksByType('Program', false)) {
        p.setDeletable(false);
        p.setMovable(true);
        p.setEditable(true);
      }
    };

    const emitir = () => {
      const json = Blockly.serialization.workspaces.save(ws);
      try {
        const g = generar(ws, nombresPrims);
        const texto = empaquetar(g.codigo, json);
        propio.current = texto;
        onCambioRef.current?.({ texto, error: null, lineas: g.lineas });
      } catch (e) {
        if (!(e instanceof BloqueIncompleto)) throw e;
        const texto = empaquetar('', json);
        propio.current = texto;
        onCambioRef.current?.({ texto, error: { mensaje: e.message, bloque: e.bloqueId }, lineas: new Map() });
      }
    };

    Blockly.Events.disable();
    cargar(valor);
    Blockly.Events.enable();
    emitirSinGuardar(ws, nombresPrims, propio, onCambioRef);

    let t = 0;
    ws.addChangeListener((ev) => {
      if (ev.isUiEvent || ev.type === Blockly.Events.FINISHED_LOADING) return;
      clearTimeout(t);
      t = window.setTimeout(emitir, 250);
    });
    const ro = new ResizeObserver(() => Blockly.svgResize(ws));
    ro.observe(div.current!);
    return () => {
      clearTimeout(t);
      ro.disconnect();
      ws.dispose();
      wsRef.current = null;
    };
  }, [api, inicialXml, JSON.stringify(visibles), JSON.stringify(deshabilitados), soloLectura]); // eslint-disable-line react-hooks/exhaustive-deps

  // a different saved text from outside (e.g. "use the server version"): reload
  useEffect(() => {
    const ws = wsRef.current;
    if (!ws || valor === propio.current) return;
    const { bloques } = desempaquetar(valor);
    // only the code changed (edited by hand in the "Código" tab): the blocks stay as they are
    if (propio.current !== null && JSON.stringify(bloques) === JSON.stringify(desempaquetar(propio.current).bloques)) {
      propio.current = valor;
      return;
    }
    Blockly.Events.disable();
    ws.clear();
    try {
      if (bloques) Blockly.serialization.workspaces.load(bloques as object, ws);
      else if (inicialXml) Blockly.Xml.domToWorkspace(Blockly.utils.xml.textToDom(inicialXml), ws);
    } catch {
      ws.clear();
    }
    if (!ws.getBlocksByType('Program', false).length) nuevoPrograma(ws);
    Blockly.Events.enable();
    propio.current = valor;
  }, [valor]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const ws = wsRef.current;
    if (!ws) return;
    ws.highlightBlock(resaltado ?? null);
  }, [resaltado]);

  return <div className="editor-bloques" ref={div} />;
}

/** Reports the loaded blocks once (code and line map) without marking them as changed. */
function emitirSinGuardar(ws: Blockly.WorkspaceSvg, prims: Set<string>, propio: { current: string | null }, cb: { current: Props['onCambio'] }) {
  const json = Blockly.serialization.workspaces.save(ws);
  try {
    const g = generar(ws, prims);
    propio.current = empaquetar(g.codigo, json);
    cb.current?.({ texto: propio.current, error: null, lineas: g.lineas, inicial: true });
  } catch (e) {
    if (!(e instanceof BloqueIncompleto)) throw e;
    propio.current = empaquetar('', json);
    cb.current?.({ texto: propio.current, error: { mensaje: e.message, bloque: e.bloqueId }, lineas: new Map(), inicial: true });
  }
}
