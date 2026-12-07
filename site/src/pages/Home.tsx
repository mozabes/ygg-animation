import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Anim } from '../components/Anim';
import { Code, Command } from '../components/Code';
import { Playground } from '../components/Playground';
import { Ruler } from '../components/Ruler';
import { STORYBOOK } from '../components/Layout';
import { bench, stats } from '../content/bench';
import { example } from '../content/examples';
import starfish from '../../../samples/real/starfish.yggab?url';
import lights from '../../../samples/real/lights.yggab?url';
import ripple from '../../../samples/real/ripple.yggab?url';
import dalek from '../../../samples/real/dalek.yggab?url';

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
npx ygga lottie.json          # Lottie  ->  lottie.yggab  (about half the size)
npx ygga --text lottie.json   # Lottie  ->  readable lottie.ygga
npx ygga --bake lottie.json   # run expressions ahead of time, ship no code`,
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
          <p className="eyebrow"><i /> Open source · Canvas 2D · TypeScript</p>
          <h1>Animation you can <em>write</em>, <em>read</em> and ship.</h1>
          <p className="lede">
            ygg-animation is a vector animation format written as plain text, a player that keeps pace with lottie-web, and a converter for the Lottie files you already have.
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
          <div className="card"><span className="num mono">02</span><h3>Fast where it counts</h3><p>Frame times on par with lottie-web, and up to {Math.round(stats.maxFrame)}× faster on heavy scenes. Files load a median {stats.loadMedian.toFixed(1)}× faster. Static layers are cached with a measured cost model; expressions run compiled.</p></div>
          <div className="card"><span className="num mono">03</span><h3>Checked, not hoped</h3><p>Every sample is compared against lottie-web frame by frame, pixel by pixel. Where lottie-web is itself wrong, we say so, and follow After Effects. Real production files round-trip through the text format without loss.</p></div>
        </div>

        <Ruler label="Three ways in" from={24} />
        <div className="two">
          <div>
            <h2 className="section-title">Write it. Convert it. Control it.</h2>
            <p className="section-lede" style={{ marginBottom: 16 }}>
              Start from text, or bring Lottie JSON you already have. Play on a canvas in any page, or drop in the React bindings. Reach into a running animation from code with property overrides: wire a slider to a layer's rotation in one line.
            </p>
            <p><Link to="/learn/overrides">Try the sliders live →</Link></p>
          </div>
          <Tabs />
        </div>

        <Ruler label="Real files, played live" from={36} />
        <p className="section-lede">Four of the After Effects exports in <a href="https://github.com/airbnb/lottie-web/tree/master/test/animations">lottie-web's test animations</a> (MIT), converted with <code>ygga</code> and played here by this library. Starfish, lights and ripple run their After Effects expressions live.</p>
        <div className="gallery">
          {[[starfish, 'starfish', 'Expressions, live'], [lights, 'lights', 'Path-driven expressions'], [ripple, 'ripple', 'Trim paths + expressions'], [dalek, 'dalek', 'Masks, mattes, many layers']].map(([src, name, note]) => (
            <figure key={name}>
              <Anim src={src} controls={false} label={`${name}: ${note}`} />
              <figcaption><b>{name}</b>{note}</figcaption>
            </figure>
          ))}
        </div>

        <Ruler label="The numbers" from={48} />
        <div className="grid-3" style={{ marginBottom: 28 }}>
          <div className="card"><span className="num mono">LOAD</span><h3 style={{ fontSize: '2.4rem' }}>{stats.loadMedian.toFixed(1)}× faster</h3><p>Median time to get a file ready to play, against lottie-web.</p></div>
          <div className="card"><span className="num mono">PER FRAME</span><h3 style={{ fontSize: '2.4rem' }}>{stats.frameMedian.toFixed(2)}× median</h3><p>Render time per frame, same pictures, lottie-web divided by ygg-animation.</p></div>
          <div className="card"><span className="num mono">HEAVY SCENES</span><h3 style={{ fontSize: '2.4rem' }}>up to {stats.maxFrame.toFixed(1)}×</h3><p>Large, layered files are where layer caching pays off most.</p></div>
        </div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>File</th><th className="num">Load: lottie-web</th><th className="num">Load: ygg</th><th className="num">Frame: lottie-web</th><th className="num">Frame: ygg</th><th className="num">Frame: lw ÷ ygg</th></tr></thead>
            <tbody>
              {bench.rows.map((r) => (
                <tr key={r.file}>
                  <td className="mono">{r.file}{r.note && <span className="note" style={{ display: 'block', margin: 0 }}>{r.note}</span>}</td>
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
          <div className="card"><h3>More authoring</h3><p>An After Effects exporter and a skill that teaches agents to make animations.</p></div>
        </div>
        <p className="note" style={{ marginBottom: 0 }}><Link to="/roadmap">The full roadmap</Link>: what exists, what's planned, what isn't supported yet.</p>
      </div>
    </>
  );
}
