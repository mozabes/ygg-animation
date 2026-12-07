import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Anim } from '../components/Anim';
import { Code, Command } from '../components/Code';
import { Playground } from '../components/Playground';
import { Ruler } from '../components/Ruler';
import { STORYBOOK } from '../components/Layout';
import { bench, stats } from '../content/bench';
import { example } from '../content/examples';
import loader from '../../../samples/showcase/loader.yggab?url';
import orbits from '../../../samples/showcase/orbits.yggab?url';
import aurora from '../../../samples/showcase/aurora.yggab?url';
import skyline from '../../../samples/showcase/skyline.yggab?url';
import swarm from '../../../samples/showcase/swarm.yggab?url';

const REPO = 'https://github.com/mozabes/ygg-animation';

/** What can play or make these files today, and what is planned. */
const BINDINGS: [string, string, 'now' | 'next'][] = [
  ['JavaScript', 'createPlayer on any canvas, in any framework. ygg-animation', 'now'],
  ['React', 'PlayerProvider, YggCanvas, controls, overrides. ygg-animation/react', 'now'],
  ['Command line', 'ygga: check, build and convert from a terminal or an agent\'s tool loop', 'now'],
  ['Storybook', 'Every feature as a live story with controls', 'now'],
  ['Custom element', 'One tag for Svelte, Solid, Vue, Astro and plain HTML', 'next'],
  ['Rust', 'A native runtime reading the same files', 'next'],
];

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
    code: `import { PlayerProvider, YggCanvas, PlayerControls } from 'ygg-animation/react';

<PlayerProvider data={bytes} options={{ loop: true }}
  overrides={{ ball: { 'transform.opacity': opacity } }}>   {/* a slider, live */}
  <YggCanvas style={{ width: 400, height: 400 }} />
  <PlayerControls />
</PlayerProvider>`,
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
npx ygga lottie.json          # bring a Lottie file: about half the size
npx ygga --text lottie.json   # ...or as readable .ygga
npx ygga --bake anim.ygga     # run expressions ahead of time, ship no code`,
  },
};

function Tabs() {
  const names = Object.keys(SNIPPETS) as (keyof typeof SNIPPETS)[];
  const [tab, setTab] = useState<keyof typeof SNIPPETS>('Browser');
  return (
    <div>
      <div className="tabs" role="tablist">
        {names.map((n) => <button key={n} role="tab" aria-selected={tab === n} onClick={() => setTab(n)}>{n}</button>)}
      </div>
      <Code lang={SNIPPETS[tab].lang} code={SNIPPETS[tab].code} />
    </div>
  );
}

export function Home() {
  return (
    <>
      <div className="container">
        <section className="hero">
          <h1>Animation you can <em>write</em>, <em>read</em> and ship.</h1>
          <p className="lede">
            ygg-animation is a vector animation format that is plain text. You can write it by hand and an agent can write it correctly, because every error names its path and the fix. Check it, play it on a canvas in any page, and ship it as a compact binary.
          </p>
          <Command>npm install ygg-animation</Command>
          <div className="hero-actions">
            <Link className="btn btn-primary" to="/learn">Learn how animation works</Link>
            <Link className="btn" to="/agents">For agents</Link>
            <a className="btn" href={STORYBOOK}>Storybook</a>
            <a className="btn" href={REPO}>GitHub</a>
          </div>
        </section>

        <Ruler label="Edit this. It plays." />
        <Playground code={example('repeater')} label="A red flower made of twelve rotated petals" rows={16} />
        <p className="note">That is the whole file: a layer, a petal, a repeater. Try <code>"copies": 6</code> and <code>"rotation": 60</code>.</p>

        <Ruler label="Why" from={12} />
        <div className="grid-3">
          <div className="card"><span className="num mono">01</span><h3>Text you can hold in your head</h3><p>A <code>.ygga</code> file is JSON with friendly values: <code>[100, 100]</code>, <code>"#e8452c"</code>, <code>"easeInOut"</code>. Small enough to write by hand, regular enough for an agent to write correctly, with errors that name the path and the fix.</p></div>
          <div className="card"><span className="num mono">02</span><h3>Fast where it counts</h3><p>Light scenes cost next to nothing, and heavy ones play up to {stats.maxFrame.toFixed(0)}× faster per frame. Files load a median {stats.loadMedian.toFixed(1)}× faster. Static layers are cached by a fixed cost model; expressions run compiled. Measured below.</p></div>
          <div className="card"><span className="num mono">03</span><h3>Checked, not hoped</h3><p>Every feature has a sample, and every sample is compared pixel by pixel against a reference renderer, frame by frame, on every commit. Golden frames catch any drift. The text and binary forms round-trip every file without loss.</p></div>
        </div>

        <Ruler label="Use it" from={24} />
        <div className="two">
          <div>
            <h2 className="section-title">Text in, canvas out.</h2>
            <p className="section-lede" style={{ marginBottom: 16 }}>
              Write a file, check it, play it. Reach into a running animation from code with property overrides: wire a slider to a layer's rotation in one line.
            </p>
            <div className="table-wrap" style={{ marginBottom: 16 }}><table><tbody>
              {BINDINGS.map(([name, what, badge]) => (
                <tr key={name}>
                  <td style={{ fontWeight: 600, width: 150 }}>{name}</td>
                  <td>{what}</td>
                  <td style={{ width: 90 }}><span className={`badge ${badge === 'now' ? 'live' : 'soon'}`}>{badge === 'now' ? 'available' : 'planned'}</span></td>
                </tr>
              ))}
            </tbody></table></div>
            <p><Link to="/learn/overrides">Try the sliders live →</Link></p>
          </div>
          <Tabs />
        </div>

        <Ruler label="Played live" from={36} />
        <p className="section-lede">Five scenes made for this site, from a four-layer loader to a swarm of 360 moving shapes, played here by the library. The benchmark below says what each one costs.</p>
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

        <Ruler label="The numbers" from={48} />
        <div className="grid-3" style={{ marginBottom: 28 }}>
          <div className="card"><span className="num mono">LOAD</span><h3 style={{ fontSize: '2.4rem' }}>{stats.loadMedian.toFixed(1)}× faster</h3><p>Median time to get a file ready to play, up to {stats.maxLoad.toFixed(1)}× on the lightest.</p></div>
          <div className="card"><span className="num mono">LIGHT SCENES</span><h3 style={{ fontSize: '2.4rem' }}>on par</h3><p>A loader or a few dozen layers costs a fraction of a millisecond a frame in any player.</p></div>
          <div className="card"><span className="num mono">HEAVY SCENES</span><h3 style={{ fontSize: '2.4rem' }}>up to {stats.maxFrame.toFixed(1)}×</h3><p>Hundreds of moving shapes is where the frame budget goes, and where this player pulls ahead.</p></div>
        </div>
        <p className="section-lede" style={{ marginBottom: 16 }}>Compared with lottie-web's canvas renderer, the most widely used player, drawing the same pictures. Lower is better; the last column is how many times faster per frame.</p>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Scene</th><th className="num">Load: lottie-web</th><th className="num">Load: ygg</th><th className="num">Frame: lottie-web</th><th className="num">Frame: ygg</th><th className="num">Faster per frame</th></tr></thead>
            <tbody>
              {bench.rows.map((r) => (
                <tr key={r.file}>
                  <td className="mono">{r.file}<span className="note" style={{ display: 'block', margin: 0 }}>{r.layers} layers</span></td>
                  <td className="num">{r.loadLw.toFixed(1)} ms</td>
                  <td className="num">{r.loadYgga.toFixed(1)} ms</td>
                  <td className="num">{r.frameLw.toFixed(2)} ms</td>
                  <td className="num">{r.frameYgga.toFixed(2)} ms</td>
                  <td className="num">{(r.frameLw / r.frameYgga).toFixed(2)}×</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="note">{bench.note}</p>

        <Ruler label="Where it goes next" from={60} />
        <div className="grid-3">
          <div className="card"><h3>Rust</h3><p>The schema and shaders are written to port 1:1. A Rust runtime is next.</p></div>
          <div className="card"><h3>Swift and Kotlin</h3><p>Native runtimes for iOS and Android, reading the same <code>.yggab</code> files.</p></div>
          <div className="card"><h3>More ways in</h3><p>A custom element for Svelte, Solid, Vue and Astro, an After Effects exporter, and a skill that teaches agents to make animations.</p></div>
        </div>
        <p className="note" style={{ marginBottom: 0 }}><Link to="/roadmap">The full roadmap</Link>: what exists, what's planned, what isn't supported yet.</p>
      </div>
    </>
  );
}
