import { useMemo } from 'react';
import { Button, Container, Details, Eyebrow, FeatureCard, Grid, Heading, Hero, Link, Prose, SimpleTable, Stack, TableOfContents, Text } from '@mozabes/ygg-ui';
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

function Example({ name, title, shows }: { name: string; title: string; shows: string }) {
  const anim = useMemo(() => parseYgga(example(name)), [name]);
  return (
    <Stack as="figure" gap="small" className="figure">
      <Anim anim={anim} controls={false} label={`${title}: ${shows}`} />
      <Stack as="figcaption" gap="2xSmall">
        <Text as="b" mono size="small" weight="semibold" tone="strong">{title}</Text>
        <Text as="span" size="small" tone="muted">{shows}</Text>
        <Details summary="Source">
          <Code lang="json" code={example(name)} />
        </Details>
      </Stack>
    </Stack>
  );
}

export function Agents() {
  return (
    <Container size="custom">
      <Hero
        className="hero"
        eyebrow="For agents"
        title={<>Made to be <em>written</em> by agents.</>}
        lede={<>Lottie was designed to be exported by a motion designer's tool, not typed. <code>.ygga</code> is the opposite: a small, regular text format with errors that say what to fix, so an agent can write an animation, check it, and get it right in a couple of tries.</>}
        actions={
          <>
            <Button variant="primary" size="large" href="/agents/reference">The .ygga reference</Button>
            <Button size="large" href={`${import.meta.env.BASE_URL}llms-full.txt`}>llms-full.txt</Button>
            <Button size="large" href="/learn">Learn the concepts</Button>
          </>
        }
      />

      <Ruler label="The loop" />
      <Grid minColumnWidth="24rem" gap="large">
        <FeatureCard label="01 WRITE" title="Text, not tool output">An animation is a JSON file with the schema's own camelCase names. Values read the way you would say them: <code>[100, 100]</code>, <code>"#e8452c"</code>, <code>"easeInOut"</code>.</FeatureCard>
        <FeatureCard label="02 CHECK" title="Every problem at once"><code>npx ygga --check</code> lists all errors with a path and a "did you mean", so one pass fixes a draft.</FeatureCard>
        <FeatureCard label="03 LOOK" title="See what it draws"><code>npx ygga --preview</code> puts six frames side by side in one PNG (<code>--preview=12</code> for more), so a file that checks but looks wrong gets caught. It uses an installed Chrome or Chromium.</FeatureCard>
        <FeatureCard label="04 SHIP" title="Binary when done"><code>npx ygga anim.ygga</code> compiles to a compact <code>.yggab</code> that plays in the browser, with expressions, overrides and caching.</FeatureCard>
      </Grid>

      <Ruler label="Errors an agent can act on" from={12} />
      <Text size="large" tone="muted" className="measure intro">This draft has three mistakes. The messages name the exact path, say what was expected, and suggest the fix. Correct them in the editor and the animation appears.</Text>
      <Playground code={BROKEN} label="A draft with mistakes" rows={14} />

      <Ruler label="Give your agent the docs" from={24} />
      <Grid minColumnWidth="26rem" gap="xLarge">
        <Prose>
          <p>Two plain-text files, rebuilt with every release:</p>
          <ul>
            <li><Link href={`${import.meta.env.BASE_URL}llms.txt`}><code>/llms.txt</code></Link>: a short index.</li>
            <li><Link href={`${import.meta.env.BASE_URL}llms-full.txt`}><code>/llms-full.txt</code></Link>: the rules, every field of every table, and all {catalog.length} tested examples. Roughly 33 KB of plain text.</li>
          </ul>
          <p>The field reference in it is generated from the same table the reader and writer use. It cannot disagree with the parser.</p>
        </Prose>
        <Code lang="text" caption="a starting prompt" code={PROMPT} />
      </Grid>

      <Heading level={3} size="xLarge" className="subhead">A packaged skill</Heading>
      <Text size="large" tone="muted" className="measure intro">The package ships <code>skills/ygga/SKILL.md</code>: the write, check, preview, build loop, the rules that are easy to get wrong, and where the full reference is. For Claude Code, copy the folder into your project:</Text>
      <Code lang="sh" code={`mkdir -p .claude/skills
cp -r node_modules/ygg-animation/skills/ygga .claude/skills/`} />
      <Text><Link href="https://github.com/mozabes/ygg-animation/blob/main/skills/ygga/SKILL.md">Read the skill →</Link></Text>

      <Ruler label="Examples that are tested" from={36} />
      <Text size="large" tone="muted" className="measure intro">Every example is validated and packed by the test suite on every change, and each plays here as written. Agents learn a format fastest by pattern-matching to something that works.</Text>
      <Grid minColumnWidth="18rem" gap="xLarge">
        {catalog.map((c) => <Example key={c.name} {...c} />)}
      </Grid>

      <Ruler label="Why it suits agents" from={48} />
      <Grid minColumnWidth="17rem" gap="large">
        <FeatureCard title="Small surface">{tables().length} tables, six value forms, and a dozen rules. The whole reference fits in a prompt.</FeatureCard>
        <FeatureCard title="No hidden state">Everything is in the file. No editor, no export dialog, no plugin to configure. Diffs are readable.</FeatureCard>
        <FeatureCard title="Proven complete">Every sample, including real-world files, round-trips binary to text and back without loss. If the player can draw it, the text can say it.</FeatureCard>
      </Grid>
      <Text size="small" tone="faint" className="note">{rules.length} rules, {valueForms.length} forms: <Link href="/agents/reference">see the reference</Link>.</Text>
    </Container>
  );
}

export function Reference() {
  const all = tables();
  return (
    <Container size="custom" className="learn">
      <Grid aside="start" asideWidth="14.5rem" stickyAside gap="3xLarge">
      <TableOfContents
        className="side"
        items={[{ id: 'rules', label: 'Rules' }, { id: 'values', label: 'Value forms' }, { id: 'tables', label: 'Tables' }, ...all.map((t) => ({ id: `t-${t.id}`, label: t.title, level: 2 }))]}
      />
      <Prose className="article">
        <Link href="/agents" className="back-link">← For agents</Link>
        <Eyebrow>Reference</Eyebrow>
        <Heading level={1}>The .ygga format</Heading>
        <p className="lede">Generated from the spec the reader and writer use, so it is the real format. The same content, with examples, is in <Link href={`${import.meta.env.BASE_URL}llms-full.txt`}>llms-full.txt</Link>.</p>
        <Heading level={2} id="rules">Rules</Heading>
        <ul>{rules.map((r, i) => <li key={i} dangerouslySetInnerHTML={{ __html: inlineCode(r) }} />)}</ul>
        <Heading level={2} id="values">Value forms</Heading>
        <SimpleTable><tbody>{valueForms.map(([n, f]) => <tr key={n}><th>{n}</th><td dangerouslySetInnerHTML={{ __html: inlineCode(f) }} /></tr>)}</tbody></SimpleTable>
        <Heading level={2} id="tables">Tables</Heading>
        {all.map((t) => (
          <section key={t.id} id={`t-${t.id}`} className="entry">
            <Heading level={3} size="large" className="mono">{t.typeValue ? <>{t.title.split(' ')[0]} <Text as="span" size="inherit" tone="accent">"{t.typeValue}"</Text></> : t.title}</Heading>
            {t.summary && <p>{t.summary}</p>}
            {t.inlineTransform && <Text size="small" tone="faint" className="note">Transform fields (position, anchor, scale, rotation, opacity, skew) are written directly on it.</Text>}
            <SimpleTable>
              <thead><tr><th>Field</th><th>Value</th><th>Default</th></tr></thead>
              <tbody>
                {[...t.fields, ...t.extra].map((f) => (
                  <tr key={f.name}>
                    <td className="mono">{f.name}{f.required && <Text as="span" size="inherit" tone="accent" title="required"> *</Text>}</td>
                    <td className="mono">{f.type}</td>
                    <td className="mono">{f.default ?? ''}</td>
                  </tr>
                ))}
                {!t.fields.length && !t.extra.length && <tr><td colSpan={3} className="note">Only the inline transform fields.</td></tr>}
              </tbody>
            </SimpleTable>
          </section>
        ))}
      </Prose>
      </Grid>
    </Container>
  );
}

function inlineCode(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/`([^`]+)`/g, '<code>$1</code>');
}
