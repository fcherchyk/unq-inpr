import { useMemo } from 'react';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const KEYWORDS = new Set(['program', 'procedure', 'function', 'return', 'repeat', 'while', 'if', 'elseif', 'else', 'not', 'div', 'mod', 'type', 'is', 'record', 'variant', 'case', 'field', 'switch', 'to', 'let', 'foreach', 'in']);
const CONSTS = new Set(['True', 'False', 'Azul', 'Negro', 'Rojo', 'Verde', 'Norte', 'Este', 'Sur', 'Oeste']);
const PRIMS = new Set(['Poner', 'Sacar', 'Mover', 'IrAlBorde', 'VaciarTablero', 'BOOM', 'nroBolitas', 'hayBolitas', 'puedeMover', 'siguiente', 'previo', 'opuesto', 'minColor', 'maxColor', 'minDir', 'maxDir', 'minBool', 'maxBool']);
const CONTRACT = /^(\s*)(PROP[ÓO]SITOS?|PRECONDICI[ÓO]N(ES)?|PAR[ÁA]METROS?|TIPO|OBSERVACI[ÓO]N(ES)?)(:?)/i;

const TOKEN =
  /(\/\*[\s\S]*?(?:\*\/|$)|\{-[\s\S]*?(?:-\}|$)|\/\/[^\n]*|--[^\n]*|#[^\n]*)|("[^"\n]*"?)|(\d+)|([A-Za-zÁÉÍÓÚÑáéíóúñ_][\wÁÉÍÓÚÑáéíóúñ]*)|(:=|==|\/=|<=|>=|&&|\|\||[+\-*^<>])|([(){}\[\],;.])/g;

/** Gobstones syntax highlighting to HTML (escaped), for read-only code in the content. */
export function resaltarGobstones(code: string): string {
  let out = '';
  let last = 0;
  for (const m of code.matchAll(TOKEN)) {
    out += esc(code.slice(last, m.index));
    last = m.index! + m[0].length;
    const [t, com, str, num, id, op, punct] = m;
    if (com) {
      // contract section names stand out inside comments
      out += `<span class="tk-com">${com.split('\n').map((l) => esc(l).replace(CONTRACT, '$1<span class="tk-contrato">$2$4</span>')).join('\n')}</span>`;
    } else if (str) out += `<span class="tk-str">${esc(str)}</span>`;
    else if (num) out += `<span class="tk-num">${num}</span>`;
    else if (id) {
      const next = code.slice(last).match(/^\s*\(/);
      const cls = KEYWORDS.has(id) ? 'tk-kw' : CONSTS.has(id) ? 'tk-const' : PRIMS.has(id) ? 'tk-prim' : next ? (/^[A-ZÁÉÍÓÚÑ]/.test(id) ? 'tk-proc' : 'tk-fn') : /^[A-ZÁÉÍÓÚÑ]/.test(id) ? 'tk-proc' : 'tk-var';
      out += `<span class="${cls}">${esc(id)}</span>`;
    } else if (op) out += `<span class="tk-op">${esc(op)}</span>`;
    else if (punct) out += `<span class="tk-punct">${esc(punct)}</span>`;
    else out += esc(t);
  }
  return out + esc(code.slice(last));
}

/** Code block in an IDE-like dark theme. */
export function Codigo({ codigo, titulo }: { codigo: string; titulo?: string }) {
  const html = useMemo(() => resaltarGobstones(codigo.replace(/\s+$/, '')), [codigo]);
  return (
    <div className="ide">
      <div className="ide-bar">
        <span className="dot r" /><span className="dot y" /><span className="dot g" />
        <span className="ide-tit">{titulo ?? 'Gobstones'}</span>
      </div>
      <pre><code dangerouslySetInnerHTML={{ __html: html }} /></pre>
    </div>
  );
}

export function bloqueHtml(codigo: string): string {
  return `<div class="ide"><div class="ide-bar"><span class="dot r"></span><span class="dot y"></span><span class="dot g"></span><span class="ide-tit">Gobstones</span></div><pre><code>${resaltarGobstones(codigo.replace(/\s+$/, ''))}</code></pre></div>`;
}
