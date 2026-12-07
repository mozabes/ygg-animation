import { describe, it, expect } from 'vitest';
import { drawnMasks, shapesOf } from '../layers.js';
import * as S from '../schema/ygg-animation.js';
import { readdirSync, readFileSync } from 'node:fs';
import { packAnimation } from '../convert/lottie-converter.js';
import { deserialize } from '../player/player.js';
import { parseYgga, stringifyYgga, checkYgga, YggaError } from '../ygga/index.js';

/** The tree as plain data, without the things that carry no meaning (absent fields, empty transforms). */
function clean(tree: unknown): unknown {
  const walk = (v: any): any => {
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') {
      const out: any = {};
      for (const [k, x] of Object.entries(v)) {
        if (x === null || x === undefined || x === false || (typeof x === 'number' && k.endsWith('Type') && x === 0)) continue;
        const w = walk(x);
        if (k === 'transform' && w && typeof w === 'object' && !Object.keys(w).length) continue;
        out[k] = w;
      }
      return out;
    }
    return v;
  };
  return walk(JSON.parse(JSON.stringify(tree, (_k, v) => (v instanceof Uint8Array ? Array.from(v) : v))));
}

const dirs = ['samples', 'samples/real'];
const files = dirs.flatMap((d) => readdirSync(d).filter((f) => f.endsWith('.yggab')).map((f) => `${d}/${f}`));

describe('.ygga round trip', () => {
  for (const file of files) {
    it(file, () => {
      const original = deserialize(new Uint8Array(readFileSync(file)));
      const text = stringifyYgga(original);
      const back = parseYgga(text);
      const again = deserialize(packAnimation(back));
      expect(clean(again)).toEqual(clean(original));
      // And writing it again gives the same text.
      expect(stringifyYgga(again)).toBe(text);
    });
  }
});

describe('.ygga reader', () => {
  const small = {
    name: 'ball', width: 200, height: 200, frameRate: 30, outPoint: 60,
    layers: [
      { type: 'null', name: 'mover', position: [100, 100] },
      {
        type: 'shape', name: 'ball', parent: 'mover', outPoint: 60,
        rotation: { keys: [{ t: 0, v: 0, ease: 'easeInOut' }, { t: 59, v: 360 }] },
        shapes: [{ type: 'ellipse', size: [16, 16] }, { type: 'fill', color: '#3373f2' }],
      },
    ],
  };

  it('reads the friendly form, resolves parent names and fills indices', () => {
    const a = parseYgga(small);
    expect(a.layers.map((l) => l.index)).toEqual([1, 2]);
    expect(a.layers[1].parentIndex).toBe(1);
    const fill: any = shapesOf(a.layers[1])[1].item;
    expect(fill.color.r).toBeCloseTo(0x33 / 255);
    expect(() => packAnimation(a)).not.toThrow();
  });

  it('reports every problem with a path and a suggestion', () => {
    const bad = {
      name: 'x', width: 'wide', layers: [
        { type: 'shape', nme: 'oops', shapes: [{ type: 'elipse' }, { type: 'fill', color: 'blue-ish' }, { type: 'rect', size: [1] }] },
        { type: 'shape', parent: 'nobody' },
      ],
    };
    let err: YggaError | undefined;
    try { parseYgga(bad); } catch (e) { err = e as YggaError; }
    expect(err).toBeInstanceOf(YggaError);
    const byPath = Object.fromEntries(err!.issues.map((i) => [i.path, i.message]));
    expect(byPath['width']).toMatch(/expected a number/);
    expect(byPath['layers[0].nme']).toMatch(/did you mean "name"/);
    expect(byPath['layers[0].shapes[0].type']).toMatch(/did you mean "ellipse"/);
    expect(byPath['layers[0].shapes[1].color']).toMatch(/expected a color/);
    expect(byPath['layers[0].shapes[2].size']).toMatch(/\[x, y\]/);
    expect(byPath['layers[1].parent']).toMatch(/has parent "nobody", but no layer has that name/);
  });

  it('rejects text that is not JSON, without throwing a raw SyntaxError', () => {
    expect(checkYgga('{ nope')[0].message).toMatch(/not valid JSON/);
  });

  it('the README example is valid', () => {
    const md = readFileSync('README.md', 'utf8');
    const block = /## The \.ygga format[\s\S]*?```json\n([\s\S]*?)```/.exec(md)![1];
    const anim = parseYgga(block);
    expect(anim.layers).toHaveLength(2);
    expect(() => packAnimation(anim)).not.toThrow();
  });
});

describe('semantic validation', () => {
  const base = { width: 100, height: 100, outPoint: 30 };
  const layer = (o: object) => ({ type: 'null', ...o });
  const msgs = (x: object) => { try { parseYgga({ ...base, ...x }); return []; } catch (e) { return (e as YggaError).issues.map((i) => i.message); } };

  it('catches a missing parent and parenting loops', () => {
    expect(msgs({ layers: [layer({ name: 'a', parent: 7 })] }).join()).toMatch(/no layer with index/);
    expect(msgs({ layers: [layer({ name: 'a', parent: 'b' }), layer({ name: 'b', parent: 'a' })] }).join()).toMatch(/loops back/);
  });

  it('catches a precomp that does not exist or contains itself', () => {
    expect(msgs({ layers: [layer({ type: 'precomp', refId: 'nope' })] }).join()).toMatch(/no precomp with id "nope"/);
    const loop = { precomps: [{ id: 'a', layers: [layer({ type: 'precomp', refId: 'a' })] }], layers: [layer({ type: 'precomp', refId: 'a' })] };
    expect(msgs(loop).join()).toMatch(/contain each other: a -> a/);
  });

  it('catches keyframes out of order and empty', () => {
    const k = (keys: object[]) => ({ layers: [layer({ opacity: { keys } })] });
    expect(msgs(k([{ t: 10, v: 0 }, { t: 5, v: 1 }])).join()).toMatch(/times must increase/);
    expect(msgs(k([])).join()).toMatch(/non-empty list of keyframes/);
  });

  it('warns, without failing, about a matte source that is also drawn', () => {
    const doc = { ...base, layers: [layer({ name: 'src' }), layer({ name: 'tgt', matteType: 'alpha' })] };
    expect(() => parseYgga(doc)).not.toThrow();
    expect(checkYgga(doc).map((i) => i.severity)).toEqual(['warning']);
  });
});

describe('hidden shapes', () => {
  it('survive .ygga and are not drawn', () => {
    const doc = { width: 10, height: 10, outPoint: 10, layers: [{ type: 'shape', shapes: [{ type: 'rect', size: [4, 4], hidden: true }, { type: 'fill', color: '#fff' }] }] };
    const a = parseYgga(doc);
    expect(shapesOf(a.layers[0])[0].hidden).toBe(true);
    expect(stringifyYgga(a)).toContain('"hidden": true');
    expect(shapesOf(parseYgga(stringifyYgga(a)).layers[0])[0].hidden).toBe(true);
  });
});

describe('layer types and asset indices', () => {
  const base = { width: 20, height: 20, outPoint: 10 };
  const issues = (doc: object) => { try { parseYgga({ ...base, ...doc }); return []; } catch (e) { return (e as YggaError).issues; } };

  it('reads a precomp layer\'s refId as an index and writes the id back', () => {
    const doc = { precomps: [{ id: 'a', layers: [{ type: 'null' }] }, { id: 'b', layers: [{ type: 'null' }] }], layers: [{ type: 'precomp', refId: 'b', clipWidth: 5, clipHeight: 5 }] };
    const a = parseYgga({ ...base, ...doc });
    expect((a.layers[0].content as S.PrecompLayerT).precomp).toBe(1);
    expect(stringifyYgga(a)).toContain('"refId": "b"');
  });

  it('suggests an id for an unknown refId, and wants one', () => {
    const doc = { precomps: [{ id: 'comp1', layers: [{ type: 'null' }] }], layers: [{ type: 'precomp', refId: 'comp2' }, { type: 'image' }] };
    const msgs = issues(doc).map((i) => `${i.path}: ${i.message}`);
    expect(msgs.join('\n')).toMatch(/layers\[0\]\.refId: no precomp with id "comp2"; did you mean "comp1"/);
    expect(msgs.join('\n')).toMatch(/layers\[1\]\.refId: missing/);
  });

  it('reports a field from another layer type once', () => {
    const found = issues({ layers: [{ type: 'null', shapes: [] }] }).filter((i) => i.path === 'layers[0].shapes');
    expect(found).toHaveLength(1);
  });

  it('keeps masks set to none, marked, and still reads them', () => {
    const a = parseYgga({ ...base, layers: [{ type: 'null', masks: [{ path: { closed: true, points: [[0, 0], [4, 0], [4, 4]] }, mode: 'none' }] }] });
    expect(a.layers[0].masks[0].mode).toBe(S.MaskMode.None);
    expect(drawnMasks(a.layers[0])).toEqual([]);
  });
});
