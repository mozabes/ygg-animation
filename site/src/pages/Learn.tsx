import { useParams } from 'react-router-dom';
import { Container, Eyebrow, Heading, Link, PrevNext } from '@mozabes/ygg-ui';
import { Ruler } from '../components/Ruler';
import { lessonGroups, lessons } from '../content/lessons';
import { NotFound } from './NotFound';

export function LearnIndex() {
  return (
    <Container size="custom" style={{ paddingTop: 64 }}>
      <Eyebrow className="eyebrow">Learn</Eyebrow>
      <Heading level={1} style={{ maxWidth: 820 }}>Animation, from <em style={{ color: 'var(--hot)' }}>nothing</em>.</Heading>
      <p className="lede" style={{ maxWidth: 680, fontSize: '1.2rem', color: 'var(--ink-2)', margin: '24px 0 12px' }}>
        You don't need to know any motion design to use this. Each lesson explains one idea in plain words, then lets you play with a real, editable example: change the text, and it animates as you type.
      </p>
      <p style={{ maxWidth: 680, color: 'var(--ink-2)' }}>
        If you are an agent (or building one), the same lessons double as a precise tour of what the format can do; every lesson ends with the exact syntax. Read them in order or jump to what you need.
      </p>
      {lessonGroups.map((g) => (
        <section key={g}>
          <Ruler label={g} />
          <div className="lesson-list">
            {lessons.filter((l) => l.group === g).map((l) => (
              <Link key={l.slug} href={`/learn/${l.slug}`}>
                <span className="n mono">{String(lessons.indexOf(l) + 1).padStart(2, '0')}</span>
                <Heading level={3}>{l.title}</Heading>
                <p>{l.blurb}</p>
              </Link>
            ))}
          </div>
        </section>
      ))}
    </Container>
  );
}

export function Lesson() {
  const { slug } = useParams();
  const i = lessons.findIndex((l) => l.slug === slug);
  if (i < 0) return <NotFound />;
  const lesson = lessons[i];
  const prev = lessons[i - 1];
  const next = lessons[i + 1];
  return (
    <Container size="custom" className="learn">
      <nav className="side" aria-label="Lessons">
        {lessonGroups.map((g) => (
          <div key={g}>
            <Heading level={4}>{g}</Heading>
            {lessons.filter((l) => l.group === g).map((l) => (
              <Link key={l.slug} href={`/learn/${l.slug}`} className={l.slug === slug ? 'active' : ''} aria-current={l.slug === slug ? 'page' : undefined}>
                <span>{String(lessons.indexOf(l) + 1).padStart(2, '0')}</span>
                {l.title.replace(/ \(and.*\)/, '')}
              </Link>
            ))}
          </div>
        ))}
      </nav>
      <article className="prose">
        <Link href="/learn" className="back-link mono">← All lessons</Link>
        <Eyebrow className="eyebrow">Lesson {String(i + 1).padStart(2, '0')} · {lesson.group}</Eyebrow>
        <Heading level={1}>{lesson.title}</Heading>
        <div style={{ height: 22 }} />
        {lesson.body()}
        <PrevNext
          className="pager"
          previous={prev && { href: `/learn/${prev.slug}`, title: prev.title }}
          next={next ? { href: `/learn/${next.slug}`, title: next.title } : { href: '/agents', title: 'For agents' }}
        />
      </article>
    </Container>
  );
}
