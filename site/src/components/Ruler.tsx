// ygg-allow-file: a drawing.
/** A timeline ruler as a section divider: frame ticks, with a label sitting on the playhead. */
export function Ruler({ label, from = 0, step = 12 }: { label?: string; from?: number; step?: number }) {
  const ticks = Array.from({ length: 49 }, (_, i) => i);
  return (
    <div className="ruler" aria-hidden={label ? undefined : true} role={label ? 'separator' : undefined}>
      <div className="ruler-ticks">
        {ticks.map((i) => (
          <span key={i} className={i % 4 === 0 ? 'major' : ''}>
            {i % 4 === 0 && <em className="mono">{from + (i / 4) * step}</em>}
          </span>
        ))}
      </div>
      {label && (
        <div className="ruler-head mono">
          <i /> {label}
        </div>
      )}
    </div>
  );
}
