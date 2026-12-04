/** Title in terminal style: green monospace, a ">" prompt and a blinking "_" cursor. */
export function TituloTerminal({ texto, como: Tag = 'span', className = '' }: { texto: string; como?: 'span' | 'h1'; className?: string }) {
  return (
    <Tag className={'terminal ' + className}>
      <span className="prompt" aria-hidden="true">&gt;</span> {texto}
      <span className="cursor" aria-hidden="true">_</span>
    </Tag>
  );
}
