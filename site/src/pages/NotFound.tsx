import { Container, Eyebrow, Heading, Link } from '@mozabes/ygg-ui';
export function NotFound() {
  return (
    <Container size="custom" style={{ padding: '96px 28px' }}>
      <Eyebrow className="eyebrow">404</Eyebrow>
      <Heading level={1}>No such frame.</Heading>
      <p className="lede" style={{ marginTop: 20 }}>That page isn't here. <Link href="/">Back to the start</Link>, or try <Link href="/learn">Learn</Link>.</p>
    </Container>
  );
}
