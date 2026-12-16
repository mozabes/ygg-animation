import { useState } from 'react';
import { Button, Container, Heading, Link, SimpleTable, Tabs, Text } from '@mozabes/ygg-ui';
import { Anim } from '../components/Anim';
import { Code, Command } from '../components/Code';
import { Playground } from '../components/Playground';
import { Ruler } from '../components/Ruler';
import { STORYBOOK } from '../components/Layout';
import { bench, stats, type BenchRow } from '../content/bench';
import { example } from '../content/examples';
import loader from '../../../samples/showcase/loader.yggab?url';
import orbits from '../../../samples/showcase/orbits.yggab?url';
import aurora from '../../../samples/showcase/aurora.yggab?url';
import skyline from '../../../samples/showcase/skyline.yggab?url';
import swarm from '../../../samples/showcase/swarm.yggab?url';

const REPO = 'https://github.com/mozabes/ygg-animation';

const SNIPPETS = {
  Browser: {
    lang: 'ts' as const,
    code: `import { createPlayer } from 'ygg-animation';

const bytes = new Uint8Array(await (await fetch('/anim.yggab')).arrayBuffer());
const player = createPlayer(canvas, bytes, { loop: true });

player.seek(45);                 // jump to a frame
player.setSegment([30, 90]);     // play part of it
player.onComplete = () => console.log('done');`,
  },
  React: {
    lang: 'ts' as const,
    code: `import { YggAnimation } from 'ygg-animation/react';

<YggAnimation src="/anim.yggab" autoplay loop label="A bouncing ball"
  overrides={{ ball: { 'transform.opacity': opacity } }} />   {/* a slider, live */}`,
  },
  'From text': {
    lang: 'ts' as const,
    code: `import { parseYgga, createPlayerFromAnimation } from 'ygg-animation';

// text an agent wrote: throws YggaError with every problem and its path
const anim = parseYgga(await (await fetch('/anim.ygga')).text());
createPlayerFromAnimation(canvas, anim, { loop: true });`,
  },
  CLI: {
    lang: 'sh' as const,
    code: `npx ygga anim.ygga            # text    ->  anim.yggab
npx ygga --check anim.ygga    # every problem, with its path
npx ygga --preview anim.ygga  # six frames in one picture
npx ygga lottie.json          # bring a Lottie file
npx ygga --text lottie.json   # ...or as readable .ygga
npx ygga --bake anim.ygga     # run expressions ahead of time, ship no code`,
  },
};

function Snippets() {
  return (
    <Tabs
      label="Ways to use it"
      tabs={Object.entries(SNIPPETS).map(([name, { lang, code }]) => ({ value: name, label: name, content: <Code lang={lang} code={code} /> }))}
    />
  );
}

function BenchTable({ title, rows }: { title: string; rows: BenchRow[] }) {
  return (
    <SimpleTable style={{ marginBottom: 16 }}>
        <thead><tr><th>{title}</th><th data-align="end" className="mono">First frame: lottie-web</th><th data-align="end" className="mono">First frame: ygg</th><th data-align="end" className="mono">Frame: lottie-web</th><th data-align="end" className="mono">Frame: ygg</th><th data-align="end" className="mono">Faster per frame</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.file}-${r.layers}`}>
              <td className="mono">{r.file}<span className="note" style={{ display: 'block', margin: 0 }}>{r.layers} layers</span></td>
              <td data-align="end" className="mono">{r.loadLw.toFixed(1)} ms</td>
              <td data-align="end" className="mono">{r.loadYgga.toFixed(1)} ms</td>
              <td data-align="end" className="mono">{r.frameLw.toFixed(2)} ms</td>
              <td data-align="end" className="mono">{r.frameYgga.toFixed(2)} ms</td>
              <td data-align="end" className="mono">{(r.frameLw / r.frameYgga).toFixed(2)}×</td>
            </tr>
          ))}
        </tbody>
      </SimpleTable>
  );
}

export function Home() {
  return (
    <>
      <Container size="custom">
        <section className="hero">
          <Heading level={1}>Animations for you and <em>your agent</em>.</Heading>
          <p className="lede">
            ygg-animation is a vector animation format with two forms: readable text that people and agents write, and a compact binary you ship. Every error names its path and the fix, so an agent can get it right. Small files in, beautiful animation out.
          </p>
          <Command>npm install ygg-animation</Command>
          <div className="hero-actions">
            <Button variant="primary" size="large" href="/learn">Learn how animation works</Button>
            <Button size="large" href="/agents">For agents</Button>
            <Button size="large" href={STORYBOOK}>Storybook</Button>
            <Button size="large" href={REPO}>GitHub</Button>
          </div>
        </section>

        <Ruler label="Edit this. It plays." />
        <Playground code={example('bloom')} label="A flower that breathes: two rings of gradient petals turning against each other" rows={26} />
        <Text size="small" tone="faint" className="note">That is the whole file: three layers, two repeaters and a few keyframes. Try <code>"copies": 6</code> with <code>"rotation": 60</code>, or change a <code>colorStops</code> color.</Text>

        <Ruler label="Why" from={12} />
        <div className="grid-3">
          <div className="card"><span className="num mono">01</span><Heading level={3}>Text you can hold in your head</Heading><p>A <code>.ygga</code> file is JSON with friendly values: <code>[100, 100]</code>, <code>"#e8452c"</code>, <code>"easeInOut"</code>. Small enough to write by hand, regular enough for an agent to write correctly, with errors that name the path and the fix.</p></div>
          <div className="card"><span className="num mono">02</span><Heading level={3}>Fast where it counts</Heading><p>Scenes full of moving shapes and morphing paths play up to {stats.maxFrame.toFixed(0)}× faster per frame than lottie-web. Still art is marked for caching before the file ships (<code>ygga --optimize</code>), so the player never guesses; expressions run compiled. Where it is level or behind is measured below too.</p></div>
          <div className="card"><span className="num mono">03</span><Heading level={3}>Checked, not hoped</Heading><p>Every feature has a sample, and every sample is compared pixel by pixel against a reference renderer, frame by frame, on every commit. Golden frames catch any drift. The text and binary forms round-trip every file without loss.</p></div>
        </div>

        <Ruler label="Use it" from={24} />
        <div className="two">
          <div>
            <Heading level={2} className="section-title">Small files in, beautiful animation out.</Heading>
            <p className="section-lede" style={{ marginBottom: 16 }}>
              Write it, check it, build it, play it. Reach into a running animation from code with property overrides: wire a slider to a layer's rotation in one line.
            </p>
            <p className="section-lede" style={{ marginBottom: 16 }}>
              Plays today in plain JavaScript, React, Vue, Svelte and Solid, and as a <code>&lt;ygg-animation&gt;</code> tag for Astro and plain HTML. The <code>ygga</code> command line checks, builds and converts. A Rust runtime reads the same files and draws them on the CPU and on the GPU.
            </p>
            <p><Link href="/learn/overrides">Try the sliders live →</Link></p>
          </div>
          <Snippets />
        </div>

        <Ruler label="Beyond flat art" from={30} />
        <Heading level={2} className="section-title">One stack for your UI, your shaders and your art.</Heading>
        <div className="grid-3" style={{ marginBottom: 16 }}>
          <div className="card"><Heading level={3}>Your UI, inside</Heading><p>A <code>slot</code> layer is a place for real elements. Your React, Vue, Svelte or Solid components sit between the art, move with it, and stay clickable.</p></div>
          <div className="card"><Heading level={3}>Your shaders too</Heading><p>A GPU slot is drawn by your own WebGPU code: one fragment shader, or a whole scene. It never reads or filters your UI.</p></div>
          <div className="card"><Heading level={3}>One camera</Heading><p>Give layers depth and add a camera. Vector art, elements and GPU scenes share the same view. A 2D file starts no WebGL or WebGPU.</p></div>
        </div>
        <p style={{ marginBottom: 0 }}><Link href="/learn/mixing">See all three in one animation →</Link></p>

        <Ruler label="Examples" from={36} />
        <div className="gallery">
          {[[loader, 'loader'], [orbits, 'orbits'], [aurora, 'aurora'], [skyline, 'skyline'], [swarm, 'swarm']].map(([src, name]) => {
            const row = bench.rows.find((r) => r.file === name)!;
            return (
              <figure key={name}>
                <Anim src={src} controls={false} label={`${name}: ${row.what}`} />
                <figcaption><b>{name} · {row.layers} layers</b>{row.what}</figcaption>
              </figure>
            );
          })}
        </div>

        <Ruler label="Benchmarks" from={48} />
        <div className="grid-3" style={{ marginBottom: 28 }}>
          <div className="card"><span className="num mono">HEAVY SCENES</span><Heading level={3} style={{ fontSize: '2.4rem' }}>up to {stats.maxFrame.toFixed(1)}×</Heading><p>Per frame, on a thousand morphing paths. Thousands of moving shapes run about 1.4× faster.</p></div>
          <div className="card"><span className="num mono">FILE SIZE</span><Heading level={3} style={{ fontSize: '2.4rem' }}>half the bytes</Heading><p>Compressed, against the equivalent <code>.lottie</code>, across eleven real production files. Under half on the largest.</p></div>
          <div className="card"><span className="num mono">NOT YET</span><Heading level={3} style={{ fontSize: '2.4rem' }}>about level</Heading><p>Gradients and large fills are limited by pixels. On real After Effects exports that both players draw correctly, files are ready sooner and frames run about level. A scene of only a few layers can still start a few milliseconds later.</p></div>
        </div>
        <p className="section-lede" style={{ marginBottom: 16 }}>Compared with lottie-web's canvas renderer, the most widely used player, drawing the same pictures. Lower times are better; above 1× in the last column means ygg is faster per frame.</p>
        <BenchTable title="Heavy scenes" rows={bench.heavy} />
        <BenchTable title="The examples above" rows={bench.rows} />
        <Text size="small" tone="faint" className="note">{bench.note}</Text>

        <Ruler label="Where it goes next" from={60} />
        <div className="grid-3">
          <div className="card"><Heading level={3}>Rust</Heading><p>A Rust runtime reads <code>.yggab</code>, evaluates any frame and draws it on the CPU or on the GPU with wgpu, checked against the same golden frames as the player. An experimental WebAssembly build draws in the browser with WebGPU. <a href="https://github.com/mozabes/ygg-animation-rs">Source on GitHub</a>.</p></div>
          <div className="card"><Heading level={3}>Swift and Kotlin</Heading><p>Native runtimes for iOS and Android, reading the same <code>.yggab</code> files.</p></div>
          <div className="card"><Heading level={3}>More ways in</Heading><p>An After Effects exporter, and helping agents design animations well, not only write valid ones.</p></div>
        </div>
        <Text size="small" tone="faint" className="note" style={{ marginBottom: 0 }}><Link href="/roadmap">The full roadmap</Link>: what exists, what's planned, what isn't supported yet.</Text>
      </Container>
    </>
  );
}
