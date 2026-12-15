import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { parseYgga } from 'ygg-animation';
import { Anim } from '../components/Anim';
import { Code } from '../components/Code';
import { Playground } from '../components/Playground';
import { Ruler } from '../components/Ruler';
import { catalog } from '../content/catalog';
import { example } from '../content/examples';
import { rules, tables, valueForms } from '../content/reference';

const BROKEN = `{
  "name": "broken",
  "width": 200, "height": 200, "outPoint": 60,
  "layers": [
    {
      "type": "shape", "name": "ball", "parent": "mover",
      "shapes": [
        { "type": "elipse", "size": [30, 30] },
        { "type": "fill", "color": "blue-ish" }
      ]
    }
  ]
}`;

const PROMPT = `You are making a vector animation. Read https://mozabes.github.io/ygg-animation/llms-full.txt first.
Write it as anim.ygga (JSON). Then run:
  npx ygga --check anim.ygga     # fix every reported problem
  npx ygga --preview anim.ygga   # look at anim.preview.png; fix what is wrong
  npx ygga anim.ygga             # builds anim.yggab`;

function Card({ name, title, shows }: { name: string; title: string; shows: string }) {
  const anim = useMemo(() => parseYgga(example(name)), [name]);
  return (
    <figure>
      <Anim anim={anim} controls={false} label={`${title}: ${shows}`} />
      <figcaption>
        <b>{title}</b>
        {shows}
        <details style={{ marginTop: 8 }}>
          <summary className="mono" style={{ cursor: 'pointer', fontSize: '0.78rem' }}>source</summary>
          <Code lang="json" code={example(name)} />
        </details>
      </figcaption>
    </figure>
  );
}

export function Agents() {
  return (
    <div className="container">
      <section className="hero">
        <p className="eyebrow"><i /> For agents</p>
        <h1>Made to be <em>written</em> by agents.</h1>
        <p className="lede">Lottie was designed to be exported by a motion designer's tool, not typed. <code>.ygga</code> is the opposite: a small, regular text format with errors that say what to fix, so an agent can write an animation, check it, and get it right in a couple of tries.</p>
        <div className="hero-actions">
          <Link className="btn btn-primary" to="/agents/reference">The .ygga reference</Link>
          <a className="btn" href={`${import.meta.env.BASE_URL}llms-full.txt`}>llms-full.txt</a>
          <Link className="btn" to="/learn">Learn the concepts</Link>
        </div>
      </section>

      <Ruler label="The loop" />
      <div className="grid-3 grid-4">
        <div className="card"><span className="num mono">01 WRITE</span><h3>Text, not tool output</h3><p>An animation is a JSON file with the schema's own camelCase names. Values read the way you would say them: <code>[100, 100]</code>, <code>"#e8452c"</code>, <code>"easeInOut"</code>.</p></div>
        <div className="card"><span className="num mono">02 CHECK</span><h3>Every problem at once</h3><p><code>npx ygga --check</code> lists all errors with a path and a "did you mean", so one pass fixes a draft.</p></div>
        <div className="card"><span className="num mono">03 LOOK</span><h3>See what it draws</h3><p><code>npx ygga --preview</code> puts six frames side by side in one PNG (<code>--preview=12</code> for more), so a file that checks but looks wrong gets caught. It uses an installed Chrome or Chromium.</p></div>
        <div className="card"><span className="num mono">04 SHIP</span><h3>Binary when done</h3><p><code>npx ygga anim.ygga</code> compiles to a compact <code>.yggab</code> that plays in the browser, with expressions, overrides and caching.</p></div>
      </div>

      <Ruler label="Errors an agent can act on" from={12} />
      <div style={{ maxWidth: 700, marginBottom: 20 }}>
        <p className="section-lede" style={{ marginBottom: 0 }}>This draft has three mistakes. The messages name the exact path, say what was expected, and suggest the fix. Correct them in the editor and the animation appears.</p>
      </div>
      <Playground code={BROKEN} label="A draft with mistakes" rows={14} />

      <Ruler label="Give your agent the docs" from={24} />
      <div className="two">
        <div>
          <p>Two plain-text files, rebuilt with every release:</p>
          <ul>
            <li><a href={`${import.meta.env.BASE_URL}llms.txt`}><code>/llms.txt</code></a>: a short index.</li>
            <li><a href={`${import.meta.env.BASE_URL}llms-full.txt`}><code>/llms-full.txt</code></a>: the rules, every field of every table, and all {catalog.length} tested examples. Roughly 33 KB of plain text.</li>
          </ul>
          <p>The field reference in it is generated from the same table the reader and writer use. It cannot disagree with the parser.</p>
        </div>
        <Code lang="text" caption="a starting prompt" code={PROMPT} />
      </div>

      <h3 style={{ marginTop: 32 }}>A packaged skill</h3>
      <p className="section-lede">The package ships <code>skills/ygga/SKILL.md</code>: the write, check, preview, build loop, the rules that are easy to get wrong, and where the full reference is. For Claude Code, copy the folder into your project:</p>
      <Code lang="sh" code={`mkdir -p .claude/skills
cp -r node_modules/ygg-animation/skills/ygga .claude/skills/`} />
      <p><a href="https://github.com/mozabes/ygg-animation/blob/main/skills/ygga/SKILL.md">Read the skill →</a></p>

      <Ruler label="Examples that are tested" from={36} />
      <p className="section-lede">Every example is validated and packed by the test suite on every change, and each plays here as written. Agents learn a format fastest by pattern-matching to something that works.</p>
      <div className="gallery" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))' }}>
        {catalog.map((c) => <Card key={c.name} {...c} />)}
      </div>

      <Ruler label="Why it suits agents" from={48} />
      <div className="grid-3">
        <div className="card"><h3>Small surface</h3><p>{tables().length} tables, six value forms, and a dozen rules. The whole reference fits in a prompt.</p></div>
        <div className="card"><h3>No hidden state</h3><p>Everything is in the file. No editor, no export dialog, no plugin to configure. Diffs are readable.</p></div>
        <div className="card"><h3>Proven complete</h3><p>Every sample, including real-world files, round-trips binary to text and back without loss. If the player can draw it, the text can say it.</p></div>
      </div>
      <p className="note" style={{ marginBottom: 0 }}>{rules.length} rules, {valueForms.length} forms: <Link to="/agents/reference">see the reference</Link>.</p>
    </div>
  );
}

export function Reference() {
  const all = tables();
  return (
    <div className="container learn">
      <nav className="side" aria-label="Tables">
        <h4>Reference</h4>
        <a href="#rules">Rules</a>
        <a href="#values">Value forms</a>
        <h4>Tables</h4>
        {all.map((t) => <a key={t.id} href={`#t-${t.id}`}>{t.title}</a>)}
      </nav>
      <article className="prose">
        <Link to="/agents" className="back-link mono">← For agents</Link>
        <p className="eyebrow"><i /> Reference</p>
        <h1>The .ygga format</h1>
        <p className="lede">Generated from the spec the reader and writer use, so it is the real format. The same content, with examples, is in <a href={`${import.meta.env.BASE_URL}llms-full.txt`}>llms-full.txt</a>.</p>
        <h2 id="rules">Rules</h2>
        <ul>{rules.map((r, i) => <li key={i} dangerouslySetInnerHTML={{ __html: inlineCode(r) }} />)}</ul>
        <h2 id="values">Value forms</h2>
        <div className="table-wrap"><table><tbody>{valueForms.map(([n, f]) => <tr key={n}><th style={{ width: 120 }}>{n}</th><td dangerouslySetInnerHTML={{ __html: inlineCode(f) }} /></tr>)}</tbody></table></div>
        <h2>Tables</h2>
        {all.map((t) => (
          <section key={t.id} id={`t-${t.id}`} style={{ marginBottom: 36 }}>
            <h3 className="mono" style={{ fontSize: '1.15rem' }}>{t.typeValue ? <>{t.title.split(' ')[0]} <span style={{ color: 'var(--hot)' }}>"{t.typeValue}"</span></> : t.title}</h3>
            {t.summary && <p style={{ margin: '6px 0 10px' }}>{t.summary}</p>}
            {t.inlineTransform && <p className="note" style={{ marginTop: 0 }}>Transform fields (position, anchor, scale, rotation, opacity, skew) are written directly on it.</p>}
            <div className="table-wrap"><table>
              <thead><tr><th>Field</th><th>Value</th><th>Default</th></tr></thead>
              <tbody>
                {[...t.fields, ...t.extra].map((f) => (
                  <tr key={f.name}>
                    <td className="mono">{f.name}{f.required && <span style={{ color: 'var(--hot)' }} title="required"> *</span>}</td>
                    <td className="mono" style={{ fontSize: '0.8rem' }}>{f.type}</td>
                    <td className="mono">{f.default ?? ''}</td>
                  </tr>
                ))}
                {!t.fields.length && !t.extra.length && <tr><td colSpan={3} className="note">Only the inline transform fields.</td></tr>}
              </tbody>
            </table></div>
          </section>
        ))}
      </article>
    </div>
  );
}

function inlineCode(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/`([^`]+)`/g, '<code>$1</code>');
}
