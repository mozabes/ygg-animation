import { Button, Container, Hero } from '@mozabes/ygg-ui';

export function NotFound() {
  return (
    <Container size="custom">
      <Hero
        className="hero"
        eyebrow="404"
        title="No such frame."
        lede="That page isn't here."
        actions={
          <>
            <Button variant="primary" size="large" href="/">Back to the start</Button>
            <Button size="large" href="/learn">Learn</Button>
          </>
        }
      />
    </Container>
  );
}
