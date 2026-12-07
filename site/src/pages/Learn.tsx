import { Link, useParams } from 'react-router-dom';
import { Ruler } from '../components/Ruler';
import { lessonGroups, lessons } from '../content/lessons';
import { NotFound } from './NotFound';

export function LearnIndex() {
  return (
    <div className="container" style={{ paddingTop: 64 }}>
      <p className="eyebrow"><i /> Learn</p>
      <h1 style={{ maxWidth: 820 }}>Animation, from <em style={{ color: 'var(--hot)' }}>nothing</em>.</h1>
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
              <Link key={l.slug} to={`/learn/${l.slug}`}>
                <span className="n mono">{String(lessons.indexOf(l) + 1).padStart(2, '0')}</span>
                <h3>{l.title}</h3>
                <p>{l.blurb}</p>
              </Link>
            ))}
          </div>
        </section>
      ))}
    </div>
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
    <div className="container learn">
      <nav className="side" aria-label="Lessons">
        {lessonGroups.map((g) => (
          <div key={g}>
            <h4>{g}</h4>
            {lessons.filter((l) => l.group === g).map((l) => (
              <Link key={l.slug} to={`/learn/${l.slug}`} className={l.slug === slug ? 'active' : ''} aria-current={l.slug === slug ? 'page' : undefined}>
                <span>{String(lessons.indexOf(l) + 1).padStart(2, '0')}</span>
                {l.title.replace(/ \(and.*\)/, '')}
              </Link>
            ))}
          </div>
        ))}
      </nav>
      <article className="prose">
        <Link to="/learn" className="back-link mono">← All lessons</Link>
        <p className="eyebrow"><i /> Lesson {String(i + 1).padStart(2, '0')} · {lesson.group}</p>
        <h1>{lesson.title}</h1>
        <div style={{ height: 22 }} />
        {lesson.body()}
        <div className="pager">
          {prev ? <Link to={`/learn/${prev.slug}`}><small>Previous</small>{prev.title}</Link> : <span />}
          {next ? <Link to={`/learn/${next.slug}`} style={{ textAlign: 'right' }}><small>Next</small>{next.title}</Link> : <Link to="/agents" style={{ textAlign: 'right' }}><small>Next</small>For agents</Link>}
        </div>
      </article>
    </div>
  );
}
