import { Marked } from 'marked';
import { useMemo } from 'react';
import { bloqueHtml, resaltarGobstones } from './Codigo.tsx';

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

// Content is authored by staff, but raw HTML is never rendered: it is shown escaped.
const md = new Marked({
  breaks: false,
  renderer: {
    html({ text }) {
      return escape(text);
    },
    code({ text }) {
      return bloqueHtml(text);
    },
    codespan({ text }) {
      return `<code class="ide-inline">${resaltarGobstones(text)}</code>`;
    },
    image({ href, text }) {
      const src = /^(https?:)?\/\//.test(href) ? href : '/' + href.replace(/^\.?\//, '');
      return `<img src="${escape(src)}" alt="${escape(text)}" loading="lazy">`;
    },
  },
});

export function Markdown({ texto, className }: { texto: string; className?: string }) {
  const html = useMemo(() => md.parse(texto) as string, [texto]);
  return <div className={'md ' + (className ?? '')} dangerouslySetInnerHTML={{ __html: html }} />;
}
