import type { ReactNode } from 'react';

const TITLES = { agent: 'For agents', trap: 'Watch out', idea: 'Try this' } as const;

export function Callout({ kind = 'idea', title, children }: { kind?: keyof typeof TITLES; title?: string; children: ReactNode }) {
  return (
    <aside className={`callout ${kind === 'trap' ? 'trap' : ''}`}>
      <b>{title ?? TITLES[kind]}</b>
      {children}
    </aside>
  );
}
