import { Container, Heading } from '@mozabes/ygg-ui';
import { Playground } from '../components/Playground';
import { examples } from '../content/examples';

/** Every example, for checking them by eye (not linked from the site). */
export function Sheet() {
  return (
    <Container size="custom" style={{ padding: '32px 28px' }}>
      {Object.entries(examples).map(([name, code]) => (
        <section key={name} id={name}>
          <Heading level={3} className="mono" style={{ fontSize: '1rem', margin: '24px 0 8px' }}>{name}</Heading>
          <Playground code={code} label={name} rows={6} />
        </section>
      ))}
    </Container>
  );
}
