/**
 * Semantic checks on a parsed animation: the problems that parse fine but draw wrongly (or not at
 * all). `parseYgga` reports unknown names and bad values; this reports broken references, cycles
 * and keyframes that cannot be evaluated. Paths follow the object shape, like `layers[2].parentIndex`.
 */
import * as S from '../schema/ygg-animation.js';
import { audioOf, cameraOf, hostsSlots, imageOf, precompOf, slotKey, slotOf, textOf } from '../layers.js';
import type { YggaIssue } from './ygga.js';

export function validateAnimation(anim: S.AnimationT): YggaIssue[] {
  const issues: YggaIssue[] = [];
  const err = (path: string, message: string) => issues.push({ path, message });
  const warn = (path: string, message: string) => issues.push({ path, message, severity: 'warning' });

  if (anim.inPoint > anim.outPoint) err('inPoint', `inPoint ${anim.inPoint} is after outPoint ${anim.outPoint}`);

  const precompIds = new Map<string, S.PrecompT>();
  anim.precomps.forEach((p, i) => {
    const id = String(p.id ?? '');
    if (precompIds.has(id)) err(`precomps[${i}].id`, `duplicate precomp id "${id}"`);
    precompIds.set(id, p);
  });

  const comps: { path: string; layers: S.LayerT[] }[] = [{ path: 'layers', layers: anim.layers }];
  anim.precomps.forEach((p, i) => comps.push({ path: `precomps[${i}].layers`, layers: p.layers }));

  const refs = new Map<string, string[]>(); // precomp id -> precomp ids it uses
  for (const comp of comps) {
    const owner = comp.path.startsWith('precomps') ? String(anim.precomps[Number(/\[(\d+)\]/.exec(comp.path)![1])].id ?? '') : '';
    const byIndex = new Map<number, S.LayerT>();
    comp.layers.forEach((l, i) => {
      if (byIndex.has(l.index)) err(`${comp.path}[${i}].index`, `index ${l.index} is used by two layers in this composition`);
      byIndex.set(l.index, l);
    });
    comp.layers.forEach((l, i) => {
      const at = `${comp.path}[${i}]`;
      const who = l.name ? `layer "${l.name}"` : `layer ${i}`;
      if (l.inPoint > l.outPoint) err(`${at}.inPoint`, `${who}: inPoint ${l.inPoint} is after outPoint ${l.outPoint}`);
      if (l.cache && (l.isMatteSource || l.matteType !== S.MatteType.None || l.threeD)) {
        warn(`${at}.cache`, `${who}: the player never caches a matted, matte or 3D layer, so this mark is ignored`);
      }

      if (l.parentIndex !== -1) {
        if (!byIndex.has(l.parentIndex)) err(`${at}.parentIndex`, `${who}: no layer with index ${l.parentIndex} in this composition`);
        else {
          const seen = new Set<number>([l.index]);
          for (let p = byIndex.get(l.parentIndex); p; p = p.parentIndex === -1 ? undefined : byIndex.get(p.parentIndex)) {
            if (seen.has(p.index)) {
              err(`${at}.parentIndex`, `${who}: parenting loops back on itself (layer index ${p.index})`);
              break;
            }
            seen.add(p.index);
          }
        }
      }

      if (l.matteType !== S.MatteType.None) {
        const src = l.matteParent !== -1 ? byIndex.get(l.matteParent) : (byIndex.get(l.index - 1) ?? comp.layers[i - 1]);
        if (!src) {
          err(`${at}.matteType`, l.matteParent !== -1 ? `${who}: no layer with index ${l.matteParent} to use as a matte` : `${who}: has a matte but no layer above it to use as the source`);
        } else if (!src.isMatteSource) {
          warn(`${at}.matteType`, `${who}: its matte source ${src.name ? `"${src.name}"` : `layer ${comp.layers.indexOf(src)}`} does not set "isMatteSource": true, so it is drawn on its own as well`);
        }
      }

      const pl = precompOf(l);
      if (pl) {
        const target = anim.precomps[pl.precomp];
        if (!target) err(`${at}.refId`, `${who}: no precomp at index ${pl.precomp}${precompIds.size ? `; precomps are: ${[...precompIds.keys()].join(', ')}` : ' (the file has no precomps)'}`);
        else refs.set(owner, [...(refs.get(owner) ?? []), String(target.id ?? '')]);
      }
      const text = textOf(l);
      if (text?.path && !l.masks[text.path.mask]) {
        err(`${at}.path.mask`, `${who}: the text follows mask ${text.path.mask}, but the layer has ${l.masks.length ? `masks 0 to ${l.masks.length - 1}` : 'no masks'}`);
      }
      text?.documents.forEach((d, j) => {
        for (const key of ['boxSize', 'boxPosition'] as const) {
          if (d[key].length && d[key].length !== 2) err(`${at}.documents[${j}].${key}`, `${who}: ${key} is two numbers, [x, y]`);
        }
      });
      const matte = l.matteType === S.MatteType.None ? undefined : l.matteParent !== -1 ? byIndex.get(l.matteParent) : (byIndex.get(l.index - 1) ?? comp.layers[i - 1]);
      if (matte && hostsSlots(anim, matte)) err(`${at}.matteType`, `${who}: ${slotOf(matte) ? 'a slot' : 'a precomp with a slot inside'} cannot be a matte source`);
      const slot = slotOf(l);
      if (!slot && hostsSlots(anim, l)) {
        // The app's content cannot be cut by a mask or matte.
        if (l.masks.length) err(`${at}.masks`, `${who}: a precomp with a slot inside cannot have masks`);
        if (l.matteType !== S.MatteType.None) err(`${at}.matteType`, `${who}: a precomp with a slot inside cannot have a matte`);
        if (l.isMatteSource) err(`${at}.isMatteSource`, `${who}: a precomp with a slot inside cannot be a matte source`);
      }
      if (slot) {
        const key = slotKey(l);
        if (!key) err(`${at}.id`, `${who}: a slot needs an "id" or "name" for the app to fill it by`);
        else if (comp.layers.some((o, j) => j < i && slotOf(o) && slotKey(o) === key)) err(`${at}.id`, `${who}: two slots are called "${key}"`);
        if (!(slot.width > 0 && slot.height > 0)) err(`${at}.width`, `${who}: a slot needs a width and a height above 0`);
        if (l.masks.length) err(`${at}.masks`, `${who}: a slot cannot have masks`);
        if (l.matteType !== S.MatteType.None) err(`${at}.matteType`, `${who}: a slot cannot have a matte`);
        if (l.isMatteSource) err(`${at}.isMatteSource`, `${who}: a slot cannot be a matte source`);
        if (l.blendMode !== S.BlendMode.Normal) err(`${at}.blendMode`, `${who}: a slot cannot have a blend mode`);
      } else if (l.blendMode !== S.BlendMode.Normal && !hostsSlots(anim, l) && comp.layers.slice(i + 1).some((o) => hostsSlots(anim, o))) {
        warn(`${at}.blendMode`, `${who}: it is above a slot, so it only blends with the layers drawn since that slot`);
      }
      const camera = cameraOf(l);
      if (camera) {
        const t = l.transform;
        if (l.parentIndex === -1 && (!t || t.positionZType === S.ScalarValue.NONE || (t.positionZType === S.ScalarValue.StaticScalar && (t.positionZ as S.StaticScalarT).value === 0))) {
          warn(`${at}.positionZ`, `${who}: a camera at positionZ 0 sits in the plane of the layers; put it in front with a negative positionZ (-zoom shows z 0 at its own size)`);
        }
        if (!comp.layers.some((o) => o.threeD)) warn(`${at}`, `${who}: no layer in this composition sets "threeD": true, so the camera changes nothing`);
      } else if (!l.threeD && l.transform && DEPTH_FIELDS.some((k) => l.transform![`${k}Type`] !== S.ScalarValue.NONE)) {
        warn(`${at}.threeD`, `${who}: it has ${DEPTH_FIELDS.filter((k) => l.transform![`${k}Type`] !== S.ScalarValue.NONE).join(', ')} but is not "threeD": true, so they are ignored (unless a 3D child uses them)`);
      }
      // The app's content cannot be flattened into a picture, which is what a precomp with a camera is.
      if (comp.path.startsWith('precomps') && hostsSlots(anim, l) && comp.layers.some((o) => cameraOf(o))) {
        err(`${at}`, `${who}: a precomp with a camera cannot have a slot inside`);
      }
      const sound = audioOf(l);
      if (sound && !anim.audio[sound.audio]) err(`${at}.refId`, `${who}: no audio at index ${sound.audio}`);
      const il = imageOf(l);
      if (il && !anim.images[il.image]) err(`${at}.refId`, `${who}: no image at index ${il.image}`);
    });
  }

  // Precomps that contain themselves (directly or through others) never finish drawing.
  const state = new Map<string, 1 | 2>();
  const visit = (id: string, trail: string[]): boolean => {
    if (state.get(id) === 2) return false;
    if (state.get(id) === 1) {
      err('precomps', `precomps contain each other: ${[...trail.slice(trail.indexOf(id)), id].join(' -> ')}`);
      return true;
    }
    state.set(id, 1);
    for (const next of refs.get(id) ?? []) if (visit(next, [...trail, id])) return true;
    state.set(id, 2);
    return false;
  };
  for (const id of precompIds.keys()) if (visit(id, [])) break;

  walkKeyframes(anim, '', err, warn);
  return issues;
}

const DEPTH_FIELDS = ['positionZ', 'rotationX', 'rotationY', 'orientationX', 'orientationY'] as const;

type Err = (path: string, message: string) => void;

function walkKeyframes(node: unknown, path: string, err: Err, warn: Err) {
  if (Array.isArray(node)) {
    if (node.length && typeof node[0] === 'number') return; // vertices, image bytes
    node.forEach((n, i) => walkKeyframes(n, `${path}[${i}]`, err, warn));
    return;
  }
  if (!node || typeof node !== 'object' || ArrayBuffer.isView(node)) return;
  const o = node as Record<string, unknown>;
  if (Array.isArray(o.keyframes)) checkKeys(o.keyframes as any[], `${path}.keyframes`, err, warn);
  for (const [k, v] of Object.entries(o)) if (v && typeof v === 'object') walkKeyframes(v, path ? `${path}.${k}` : k, err, warn);
}

function checkKeys(keys: any[], path: string, err: Err, warn: Err) {
  if (keys.length === 0) {
    err(path, 'an animated value needs at least one keyframe');
    return;
  }
  for (let i = 1; i < keys.length; i++) {
    if (!(keys[i].time > keys[i - 1].time)) {
      err(`${path}[${i}].time`, `keyframe times must increase: ${keys[i].time} comes after ${keys[i - 1].time}`);
      break;
    }
  }
  // Morphing a path needs the same number of points in each keyframe.
  if (Array.isArray(keys[0]?.vertices)) {
    const n = keys[0].vertices.length;
    const bad = keys.findIndex((k) => !k.hold && k.vertices.length !== n);
    if (bad > 0) warn(`${path}[${bad}]`, `path keyframes should have the same number of points (the extra points are ignored when morphing): ${n / 6} in the first, ${keys[bad].vertices.length / 6} here`);
  }
}
