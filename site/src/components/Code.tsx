import { Code as YggCode } from '@mozabes/ygg-ui';

type Lang = 'json' | 'ts' | 'sh' | 'text';

export function Code({ code, lang = 'text', caption }: { code: string; lang?: Lang; caption?: string }) {
  return (
    <YggCode block copyable language={caption ?? lang} plain={!!caption} className="code">
      {code.replace(/\n$/, '')}
    </YggCode>
  );
}

/** One line to copy, like an install command. */
export function Command({ children }: { children: string }) {
  return (
    <YggCode block copyable language="sh" className="command">
      {children}
    </YggCode>
  );
}
