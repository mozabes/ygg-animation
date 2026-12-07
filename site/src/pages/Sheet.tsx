import { Playground } from '../components/Playground';
import { examples } from '../content/examples';

/** Every example, for checking them by eye (not linked from the site). */
export function Sheet() {
  return (
    <div className="container" style={{ padding: '32px 28px' }}>
      {Object.entries(examples).map(([name, code]) => (
        <section key={name} id={name}>
          <h3 className="mono" style={{ fontSize: '1rem', margin: '24px 0 8px' }}>{name}</h3>
          <Playground code={code} label={name} rows={6} />
        </section>
      ))}
    </div>
  );
}
