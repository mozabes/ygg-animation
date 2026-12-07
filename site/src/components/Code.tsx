import { useState } from 'react';

type Lang = 'json' | 'ts' | 'sh' | 'text';

function esc(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** A very small highlighter: enough to tell keys, strings, numbers and comments apart. */
export function highlight(code: string, lang: Lang): string {
  const e = esc(code);
  if (lang === 'json')
    return e.replace(/("(?:\\.|[^"\\])*")(\s*:)?|(-?\b\d+(?:\.\d+)?(?:e[+-]?\d+)?\b)|\b(true|false|null)\b/g, (_m, str, colon, n, kw) =>
      str ? (colon ? `<span class="t-key">${str}</span>${colon}` : `<span class="t-str">${str}</span>`) : n ? `<span class="t-num">${n}</span>` : `<span class="t-kw">${kw}</span>`,
    );
  if (lang === 'ts')
    return e
      .replace(/(\/\/.*$)/gm, '<span class="t-com">$1</span>')
      .replace(/('(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)/g, '<span class="t-str">$1</span>')
      .replace(/\b(import|from|const|let|await|new|export|function|return|async|true|false)\b/g, '<span class="t-kw">$1</span>');
  if (lang === 'sh') return e.replace(/(#.*$)/gm, '<span class="t-com">$1</span>').replace(/^(\$ )/gm, '<span class="t-com">$1</span>');
  return e;
}

export function Code({ code, lang = 'text', caption }: { code: string; lang?: Lang; caption?: string }) {
  const [copied, setCopied] = useState(false);
  const text = code.replace(/\n$/, '');
  return (
    <figure className="code">
      {caption && <figcaption className="mono">{caption}</figcaption>}
      <button
        type="button"
        className="copy mono"
        onClick={() => {
          navigator.clipboard?.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1400);
        }}
      >
        {copied ? 'copied' : 'copy'}
      </button>
      <pre>
        <code dangerouslySetInnerHTML={{ __html: highlight(text, lang) }} />
      </pre>
    </figure>
  );
}

/** One line to copy, like an install command. */
export function Command({ children }: { children: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="command mono"
      onClick={() => {
        navigator.clipboard?.writeText(children);
        setCopied(true);
        setTimeout(() => setCopied(false), 1400);
      }}
      aria-label={`Copy: ${children}`}
    >
      <span className="prompt">$</span> {children}
      <span className="command-copy">{copied ? 'copied' : 'copy'}</span>
    </button>
  );
}
