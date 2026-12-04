#!/usr/bin/env python3
"""Extrae ejercicios de una guía .docx (formato de las prácticas de Introducción a la Programación).

Uso: python3 -I scripts/extraer_guia.py guias/P3.docx content/borradores/

Genera <salida>/<Pn>.json con secciones y ejercicios (título, enunciado en Markdown, imágenes, si es EN PAPEL)
y copia las imágenes a <salida>/media/<Pn>/. Heading3 = sección, Heading4 = ejercicio.
"""
import html
import json
import os
import re
import sys
import zipfile

MONO = re.compile(r'w:ascii="(Courier|Consolas|Roboto Mono|Source Code|Fira|Ubuntu Mono|Inconsolata|Menlo|Monaco)', re.I)


def is_code(p):
    """A paragraph is code when most of its text is in a monospace font (not just a name inside a sentence)."""
    total = mono = 0
    for r in re.findall(r'<w:r[ >].*?</w:r>', p, re.S):
        t = ''.join(re.findall(r'<w:t(?:\s[^>]*)?>(.*?)</w:t>', r, re.S))
        total += len(t)
        if MONO.search(r):
            mono += len(t)
    return total > 0 and mono / total >= 0.8


def runs_text(p):
    out = []
    for tok in re.finditer(r'<w:t(?:\s[^>]*)?>(.*?)</w:t>|<w:tab/>|<w:br/>|<w:drawing>.*?r:embed="([^"]+)".*?</w:drawing>', p, re.S):
        if tok.group(0).startswith('<w:tab'):
            out.append('  ')
        elif tok.group(0).startswith('<w:br'):
            out.append('\n')
        elif tok.group(2):
            out.append('\x00IMG:' + tok.group(2) + '\x00')
        else:
            out.append(html.unescape(tok.group(1)))
    return ''.join(out)


def main(src, outdir):
    unit = re.match(r'(P\d+)', os.path.basename(src)).group(1)
    z = zipfile.ZipFile(src)
    xml = z.read('word/document.xml').decode('utf8')
    rels = z.read('word/_rels/document.xml.rels').decode('utf8')
    relmap = dict(re.findall(r'Id="([^"]+)"[^>]*Target="([^"]+)"', rels))
    media_dir = os.path.join(outdir, 'media', unit)
    os.makedirs(media_dir, exist_ok=True)

    title = ''
    sections = []
    current_section = None
    current = None
    item_counters = {}

    def flush_text(ex, text):
        if text.strip() or '\x00IMG' in text:
            ex['parrafos'].append(text)

    for p in re.findall(r'<w:p[ >].*?</w:p>', xml, re.S):
        st = re.search(r'<w:pStyle w:val="([^"]+)"', p)
        style = st.group(1) if st else ''
        num = re.search(r'<w:numPr>.*?<w:ilvl w:val="(\d)"/>.*?<w:numId w:val="(\d+)"', p, re.S)
        text = runs_text(p)
        # images -> markdown
        imgs = []

        def repl(m):
            target = relmap.get(m.group(1), '')
            if not target:
                return ''
            name = os.path.basename(target)
            with open(os.path.join(media_dir, name), 'wb') as f:
                f.write(z.read('word/' + target))
            imgs.append(name)
            return f'![](media/{unit}/{name})'

        text = re.sub(r'\x00IMG:([^\x00]+)\x00', repl, text)
        if style == 'Heading2' and not title:
            title = text.strip()
            continue
        if style == 'Heading3':
            current_section = {'titulo': text.strip().rstrip(':'), 'ejercicios': []}
            sections.append(current_section)
            current = None
            continue
        if style == 'Heading4':
            if current_section is None:
                current_section = {'titulo': '', 'ejercicios': []}
                sections.append(current_section)
            current = {'titulo': text.strip(), 'parrafos': [], 'imagenes': []}
            current_section['ejercicios'].append(current)
            item_counters.clear()
            continue
        if current is None:
            continue
        current['imagenes'] += imgs
        mono = is_code(p) or bool(re.match(r'\s*(program|procedure|function)\b', text))
        if num and not mono and text.strip():
            lvl = int(num.group(1))
            key = (num.group(2), lvl)
            item_counters[key] = item_counters.get(key, 0) + 1
            n = item_counters[key]
            bullet = f'{chr(96 + n)}. ' if lvl >= 1 else f'{n}. '
            text = '    ' * max(0, lvl - 1) + bullet + text.strip()
        elif mono:
            text = '\x01' + text
        flush_text(current, text)

    # join consecutive code paragraphs into fenced blocks
    for sec in sections:
        for ex in sec['ejercicios']:
            md, code = [], []
            for par in ex['parrafos'] + ['']:
                if par.startswith('\x01'):
                    code.append(par[1:])
                    continue
                if code:
                    md.append('```gobstones\n' + '\n'.join(code).rstrip() + '\n```')
                    code = []
                if par.strip():
                    md.append(par.strip())
            ex['enunciado'] = '\n\n'.join(md)
            ex['en_papel'] = 'EN PAPEL' in ex['enunciado'][:40]
            if ex['en_papel']:
                ex['enunciado'] = ex['enunciado'].replace('EN PAPEL', '', 1).strip()
            del ex['parrafos']

    out = {'unidad': unit, 'titulo': title, 'secciones': sections}
    with open(os.path.join(outdir, unit + '.json'), 'w') as f:
        json.dump(out, f, ensure_ascii=False, indent=2)
    n = sum(len(s['ejercicios']) for s in sections)
    print(f'{unit}: {title} — {len(sections)} secciones, {n} ejercicios')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
