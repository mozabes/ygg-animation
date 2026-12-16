import { Code as YggCode, CopyButton, Text } from '@mozabes/ygg-ui';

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
    <div className="command">
      <Text as="span" mono size="small" tone="inherit">
        <span className="prompt">$</span> {children}
      </Text>
      <CopyButton value={children} variant="text" aria-label={`Copy: ${children}`} />
    </div>
  );
}
