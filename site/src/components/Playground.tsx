import { useEffect, useMemo, useRef, useState } from 'react';
import { parseYgga, YggaError, type YggaIssue } from 'ygg-animation';
import { Button, Text, Textarea } from '@mozabes/ygg-ui';
import { Anim } from './Anim';

/** An editable .ygga document next to the animation it describes. Errors show with their paths. */
export function Playground({ code, label, rows }: { code: string; label: string; rows?: number }) {
  const [text, setText] = useState(code.trim());
  const [issues, setIssues] = useState<YggaIssue[]>([]);
  const [anim, setAnim] = useState(() => tryParse(code.trim()).anim);
  const timer = useRef<number>(undefined);

  useEffect(() => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      const r = tryParse(text);
      setIssues(r.issues);
      if (r.anim) setAnim(r.anim);
    }, 250);
    return () => window.clearTimeout(timer.current);
  }, [text]);

  const lines = useMemo(() => text.split('\n').length, [text]);
  const edited = text !== code.trim();

  return (
    <div className="playground">
      <div className="pg-editor">
        <div className="pg-bar mono">
          <span>anim.ygga</span>
          {edited && (
            <Button variant="text" size="small" onClick={() => setText(code.trim())}>Reset</Button>
          )}
        </div>
        <Textarea
          resize="vertical"
          value={text}
          onChange={(e) => setText(e.target.value)}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          aria-label={`Editable .ygga source for ${label}`}
          rows={rows ?? Math.min(26, Math.max(8, lines + 1))}
        />
        {issues.length > 0 && (
          <ul className="pg-issues mono" role="alert">
            {issues.slice(0, 6).map((i, k) => (
              <li key={k}>
                <b>{i.path || '(root)'}</b> {i.message}
              </li>
            ))}
            {issues.length > 6 && <li>…and {issues.length - 6} more</li>}
          </ul>
        )}
      </div>
      <div className="pg-stage">
        <Anim anim={anim} label={label} />
        <Text mono size="xSmall" tone="faint" className="pg-hint">{issues.length ? 'showing the last valid version' : 'edit the text; it plays as you type'}</Text>
      </div>
    </div>
  );
}

function tryParse(text: string): { anim: ReturnType<typeof parseYgga> | null; issues: YggaIssue[] } {
  try {
    return { anim: parseYgga(text), issues: [] };
  } catch (e) {
    return { anim: null, issues: e instanceof YggaError ? e.issues : [{ path: '', message: String(e) }] };
  }
}
