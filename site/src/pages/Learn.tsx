import { useParams } from 'react-router-dom';
import { Card, Container, Eyebrow, Grid, Heading, Hero, Link, PrevNext, SidebarItem, Stack, Text } from '@mozabes/ygg-ui';
import { Ruler } from '../components/Ruler';
import { lessonGroups, lessons } from '../content/lessons';
import { NotFound } from './NotFound';

export function LearnIndex() {
  return (
    <Container size="custom">
      <Hero
        className="hero"
        eyebrow="Learn"
        title={<>Animation, from <em>nothing</em>.</>}
        lede="You don't need to know any motion design to use this. Each lesson explains one idea in plain words, then lets you play with a real, editable example: change the text, and it animates as you type."
      >
        <Text tone="muted" className="measure">
          If you are an agent (or building one), the same lessons double as a precise tour of what the format can do; every lesson ends with the exact syntax. Read them in order or jump to what you need.
        </Text>
      </Hero>
      {lessonGroups.map((g) => (
        <section key={g}>
          <Ruler label={g} />
          <Grid minColumnWidth="18rem" gap="large">
            {lessons.filter((l) => l.group === g).map((l) => (
              <Card key={l.slug} href={`/learn/${l.slug}`} gap="xSmall" className="lesson">
                <Text mono size="xSmall" weight="semibold" tone="accent">{number(l)}</Text>
                <Heading level={3} size="large">{l.title}</Heading>
                <Text size="small" tone="muted">{l.blurb}</Text>
              </Card>
            ))}
          </Grid>
        </section>
      ))}
    </Container>
  );
}

const number = (l: (typeof lessons)[number]) => String(lessons.indexOf(l) + 1).padStart(2, '0');

export function Lesson() {
  const { slug } = useParams();
  const i = lessons.findIndex((l) => l.slug === slug);
  if (i < 0) return <NotFound />;
  const lesson = lessons[i];
  const prev = lessons[i - 1];
  const next = lessons[i + 1];
  return (
    <Container size="custom" className="learn">
      <Grid aside="start" asideWidth="14.5rem" stickyAside gap="3xLarge">
        <Stack as="nav" gap="large" className="side" aria-label="Lessons">
          {lessonGroups.map((g) => (
            <Stack key={g} gap="3xSmall">
              <Eyebrow marker={false} className="side-title">{g}</Eyebrow>
              {lessons.filter((l) => l.group === g).map((l) => (
                <SidebarItem key={l.slug} href={`/learn/${l.slug}`} prefix={<Text as="span" mono size="xSmall" tone="faint">{number(l)}</Text>} label={l.title.replace(/ \(and.*\)/, '')} />
              ))}
            </Stack>
          ))}
        </Stack>
        <article>
          <Link href="/learn" className="back-link">← All lessons</Link>
          <Stack gap="large" className="lesson-head">
            <Eyebrow>Lesson {number(lesson)} · {lesson.group}</Eyebrow>
            <Heading level={1} display size="4xLarge">{lesson.title}</Heading>
          </Stack>
          {lesson.body()}
          <PrevNext
            className="pager"
            previous={prev && { href: `/learn/${prev.slug}`, title: prev.title }}
            next={next ? { href: `/learn/${next.slug}`, title: next.title } : { href: '/agents', title: 'For agents' }}
          />
        </article>
      </Grid>
    </Container>
  );
}
