import type { ReactNode } from 'react';
import { Callout as YggCallout } from '@mozabes/ygg-ui';

const TITLES = { agent: 'For agents', trap: 'Watch out', idea: 'Try this' } as const;

export function Callout({ kind = 'idea', title, children }: { kind?: keyof typeof TITLES; title?: string; children: ReactNode }) {
  return (
    <YggCallout role="note" className="callout" variant={kind === 'trap' ? 'danger' : 'primary'} title={title ?? TITLES[kind]}>
      {children}
    </YggCallout>
  );
}
