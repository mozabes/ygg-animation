import { Button, Container, FeatureCard, Grid, Heading, Hero, Link, SimpleTable, Stack, StatCard, Tabs, Text } from '@mozabes/ygg-ui';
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
  Rattle: {
    lang: 'ts' as const,
    code: `import { createPlayer, isSupported } from 'ygg-animation-rattle';

// the same API, drawn with WebGPU from wasm; createPlayer returns a promise
if (await isSupported()) {
  const player = await createPlayer(canvas, bytes, { loop: true });
  player.seek(45);
}`,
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
    <SimpleTable className="spaced">
        <thead><tr><th>{title}</th><th data-align="end" className="mono">First frame: lottie-web</th><th data-align="end" className="mono">First frame: ygg</th><th data-align="end" className="mono">Frame: lottie-web</th><th data-align="end" className="mono">Frame: ygg</th><th data-align="end" className="mono">Faster per frame</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.file}-${r.layers}`}>
              <td className="mono">{r.file}<Text as="div" size="small" tone="faint">{r.layers} layers</Text></td>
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
        <Hero
          className="hero"
          title={<>Animations for you and <em>your agent</em>.</>}
          lede="ygg-animation is a vector animation format with two forms: readable text that people and agents write, and a compact binary you ship. Every error names its path and the fix, so an agent can get it right. Small files in, beautiful animation out."
          actions={
            <>
              <Button variant="primary" size="large" href="/learn">Learn how animation works</Button>
              <Button size="large" href="/agents">For agents</Button>
              <Button size="large" href={STORYBOOK}>Storybook</Button>
              <Button size="large" href={REPO}>GitHub</Button>
            </>
          }
        >
          <Command>npm install ygg-animation</Command>
        </Hero>

        <Ruler label="Edit this. It plays." />
        <Playground code={example('bloom')} label="A flower that breathes: two rings of gradient petals turning against each other" rows={26} />
        <Text size="small" tone="faint" className="note">That is the whole file: three layers, two repeaters and a few keyframes. Try <code>"copies": 6</code> with <code>"rotation": 60</code>, or change a <code>colorStops</code> color.</Text>

        <Ruler label="Why" from={12} />
        <Grid minColumnWidth="17rem" gap="large">
          <FeatureCard headingLevel={2} label="01" title="Text you can hold in your head">A <code>.ygga</code> file is JSON with friendly values: <code>[100, 100]</code>, <code>"#e8452c"</code>, <code>"easeInOut"</code>. Small enough to write by hand, regular enough for an agent to write correctly, with errors that name the path and the fix.</FeatureCard>
          <FeatureCard headingLevel={2} label="02" title="Fast where it counts">Scenes full of moving shapes and morphing paths play up to {stats.maxFrame.toFixed(0)}× faster per frame than lottie-web. Still art is marked for caching before the file ships (<code>ygga --optimize</code>), so the player never guesses; expressions run compiled. Where it is level or behind is measured below too.</FeatureCard>
          <FeatureCard headingLevel={2} label="03" title="Checked, not hoped">Every feature has a sample, and every sample is compared pixel by pixel against a reference renderer, frame by frame, on every commit. Golden frames catch any drift. The text and binary forms round-trip every file without loss.</FeatureCard>
        </Grid>

        <Ruler label="Use it" from={24} />
        <Grid minColumnWidth="26rem" gap="xLarge">
          <Stack gap="medium" align="start">
            <Heading level={2} size="3xLarge" className="measure">Small files in, beautiful animation out.</Heading>
            <Text size="large" tone="muted" className="measure">
              Write it, check it, build it, play it. Reach into a running animation from code with property overrides: wire a slider to a layer's rotation in one line.
            </Text>
            <Text size="large" tone="muted" className="measure">
              Plays today in plain JavaScript, React, Vue, Svelte and Solid, and as a <code>&lt;ygg-animation&gt;</code> tag for Astro and plain HTML. The <code>ygga</code> command line checks, builds and converts. A Rust runtime reads the same files and draws them on the CPU and on the GPU, and a Rattle runtime plays them in the browser with WebGPU.
            </Text>
            <Link href="/learn/overrides">Try the sliders live →</Link>
          </Stack>
          <Snippets />
        </Grid>

        <Ruler label="Beyond flat art" from={30} />
        <Heading level={2} size="3xLarge" className="measure intro">One stack for your UI, your shaders and your art.</Heading>
        <Grid minColumnWidth="17rem" gap="large">
          <FeatureCard title="Your UI, inside">A <code>slot</code> layer is a place for real elements. Your React, Vue, Svelte or Solid components sit between the art, move with it, and stay clickable.</FeatureCard>
          <FeatureCard title="Your shaders too">A GPU slot is drawn by your own WebGPU code: one fragment shader, or a whole scene. It never reads or filters your UI.</FeatureCard>
          <FeatureCard title="One camera">Give layers depth and add a camera. Vector art, elements and GPU scenes share the same view. A 2D file starts no WebGL or WebGPU.</FeatureCard>
        </Grid>
        <Text className="note"><Link href="/learn/mixing">See all three in one animation →</Link></Text>

        <Ruler label="Examples" from={36} />
        <Grid minColumnWidth="13rem" gap="large">
          {[[loader, 'loader'], [orbits, 'orbits'], [aurora, 'aurora'], [skyline, 'skyline'], [swarm, 'swarm']].map(([src, name]) => {
            const row = bench.rows.find((r) => r.file === name)!;
            return (
              <Stack as="figure" key={name} gap="small" className="figure">
                <Anim src={src} controls={false} label={`${name}: ${row.what}`} />
                <Stack as="figcaption" gap="2xSmall">
                  <Text as="b" mono size="small" weight="semibold" tone="strong">{name} · {row.layers} layers</Text>
                  <Text as="span" size="small" tone="muted">{row.what}</Text>
                </Stack>
              </Stack>
            );
          })}
        </Grid>

        <Ruler label="Benchmarks" from={48} />
        <Grid minColumnWidth="17rem" gap="large">
          <StatCard label="Heavy scenes" value={<>up to {stats.maxFrame.toFixed(1)}×</>}>Per frame, on a thousand morphing paths. Thousands of moving shapes run about 1.4× faster.</StatCard>
          <StatCard label="File size" value={<>half the bytes</>}>Compressed, against the equivalent <code>.lottie</code>, across eleven real production files. Under half on the largest.</StatCard>
          <StatCard label="Not yet" value={<>about level</>}>Gradients and large fills are limited by pixels. On real After Effects exports that both players draw correctly, files are ready sooner and frames run about level. A scene of only a few layers can still start a few milliseconds later.</StatCard>
        </Grid>
        <Text size="large" tone="muted" className="measure intro">Compared with lottie-web's canvas renderer, the most widely used player, drawing the same pictures. Lower times are better; above 1× in the last column means ygg is faster per frame.</Text>
        <BenchTable title="Heavy scenes" rows={bench.heavy} />
        <BenchTable title="The examples above" rows={bench.rows} />
        <Text size="small" tone="faint" className="note">{bench.note}</Text>

        <Ruler label="Where it goes next" from={60} />
        <Grid minColumnWidth="17rem" gap="large">
          <FeatureCard title="Rust">A Rust runtime reads <code>.yggab</code>, evaluates any frame and draws it on the CPU or on the GPU with wgpu, checked against the same golden frames as the player. An experimental WebAssembly build draws in the browser with WebGPU. <Link href="https://github.com/mozabes/ygg-animation-rs">Source on GitHub</Link>.</FeatureCard>
          <FeatureCard title="Rattle">A second player for the web, written in Rattle, Anthropic's verified language, and compiled to WebAssembly. It plays everything in the format, draws with WebGPU, and is faster than the JavaScript player on most heavy scenes. The code that reads a file's bytes is proved never to read outside the file. <Link href="https://github.com/mozabes/ygg-animation-rattle">Source on GitHub</Link>.</FeatureCard>
          <FeatureCard title="Swift and Kotlin">Native runtimes for iOS and Android, reading the same <code>.yggab</code> files.</FeatureCard>
          <FeatureCard title="More ways in">An After Effects exporter, and helping agents design animations well, not only write valid ones.</FeatureCard>
        </Grid>
        <Text size="small" tone="faint" className="note"><Link href="/roadmap">The full roadmap</Link>: what exists, what's planned, what isn't supported yet.</Text>
      </Container>
    </>
  );
}
