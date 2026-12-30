// Renders parsed Markdown as Preact elements (text is always escaped by Preact; links are http(s) only).
import { useRef, useState } from 'preact/hooks';
import type { ChatSource } from './chat';
import { parseMarkdown, type Inline } from './markdown-parse';

function CodeBlock({ code, lang }: { code: string; lang: string }) {
  const [result, setResult] = useState<'copied' | 'failed' | null>(null);
  const block = useRef<HTMLElement>(null);

  // navigator.clipboard is undefined when the API is unavailable, so the call itself belongs in the try.
  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(code);
      setResult('copied');
      setTimeout(() => setResult((r) => (r === 'copied' ? null : r)), 1200);
    } catch {
      setResult('failed');
    }
  };

  /** Select this block only, so the reader can press Ctrl+C or Cmd+C. */
  const select = (): void => {
    if (block.current) getSelection()?.selectAllChildren(block.current);
  };

  return (
    <div class="code">
      <button class="copy" aria-label="Copy code" onClick={() => void copy()}>
        {result === 'copied' ? 'Copied' : 'Copy'}
      </button>
      <pre data-lang={lang}><code ref={block}>{code}</code></pre>
      {result === 'failed' && (
        <p class="copy-failed small" role="status">
          Couldn't copy. <button class="ghost small" data-kitty="select-code" onClick={select}>Select the code</button>, then press Ctrl+C (Cmd+C on a Mac).
        </p>
      )}
    </div>
  );
}

function Inlines({ nodes, sources }: { nodes: Inline[]; sources: ChatSource[] }) {
  return (
    <>
      {nodes.map((n, i) => {
        switch (n.t) {
          case 'text': return n.v;
          case 'code': return <code key={i}>{n.v}</code>;
          case 'bold': return <strong key={i}><Inlines nodes={n.v} sources={sources} /></strong>;
          case 'link': return <a key={i} href={n.href} target="_blank" rel="noopener noreferrer">{n.v}</a>;
          case 'cite': {
            const s = sources.find((x) => x.n === n.n);
            return s ? <a key={i} class="cite" href={s.sourceUrl} target="_blank" rel="noopener noreferrer" title={s.title}>[{n.n}]</a> : `[${n.n}]`;
          }
        }
      })}
    </>
  );
}

export function Markdown({ text, sources }: { text: string; sources: ChatSource[] }) {
  return (
    <div class="md">
      {parseMarkdown(text).map((b, i) => {
        if (b.t === 'code') return <CodeBlock key={i} code={b.v} lang={b.lang} />;
        if (b.t === 'heading') return <h4 key={i}><Inlines nodes={b.v} sources={sources} /></h4>;
        if (b.t === 'list') {
          const items = b.items.map((it, j) => <li key={j}><Inlines nodes={it} sources={sources} /></li>);
          return b.ordered ? <ol key={i}>{items}</ol> : <ul key={i}>{items}</ul>;
        }
        return <p key={i}><Inlines nodes={b.v} sources={sources} /></p>;
      })}
    </div>
  );
}
