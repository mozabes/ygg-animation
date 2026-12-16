import { Container, Heading } from '@mozabes/ygg-ui';
import { Playground } from '../components/Playground';
import { examples } from '../content/examples';

/** Every example, for checking them by eye (not linked from the site). */
export function ExampleSheet() {
  return (
    <Container size="custom" className="learn">
      {Object.entries(examples).map(([name, code]) => (
        <section key={name} id={name}>
          <Heading level={3} size="medium" className="mono subhead">{name}</Heading>
          <Playground code={code} label={name} rows={6} />
        </section>
      ))}
    </Container>
  );
}
