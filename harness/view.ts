/**
 * Viewer (view.html): drop or open a .ygga, .yggab, .yggabz or Lottie .json and watch it play in the player.
 * Where the browser hands out a file handle (Chromium), the file is re-read whenever it changes on disk, so
 * re-running a build script refreshes the picture in place. Keyboard: space plays and pauses, arrows step.
 */
import { convertLottie, createPlayerFromAnimation, decode, parseYgga, YggaError } from '../src/index.ts';
import type { YggPlayer } from '../src/player/player.ts';
import type { AnimationT } from '../src/schema/ygg-animation.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const stage = $<HTMLCanvasElement>('stage');
const scrub = $<HTMLInputElement>('scrub');
const play = $<HTMLButtonElement>('play');
const loop = $<HTMLInputElement>('loop');
const speed = $<HTMLSelectElement>('speed');
const bg = $<HTMLSelectElement>('bg');
const msg = $('msg');

let player: YggPlayer | null = null;
let handle: FileSystemFileHandle | null = null;
let stamp = 0;
let dragging = false;

const say = (text: string, err = false) => {
  msg.textContent = text;
  msg.className = err ? 'err' : '';
};

/** Any of the formats, as an animation. */
async function load(name: string, bytes: Uint8Array): Promise<AnimationT> {
  const lower = name.toLowerCase();
  if (lower.endsWith('.yggab') || lower.endsWith('.yggabz')) return decode(bytes);
  const text = new TextDecoder().decode(bytes);
  if (lower.endsWith('.json')) return convertLottie(JSON.parse(text));
  return parseYgga(text);
}

async function show(file: File) {
  const keep = player ? { frame: player.currentFrame, playing: player.playing } : null;
  let anim: AnimationT;
  try {
    anim = await load(file.name, new Uint8Array(await file.arrayBuffer()));
  } catch (e) {
    say(e instanceof YggaError ? e.message : String((e as Error)?.message ?? e), true);
    return;
  }
  player?.destroy();
  const fit = () => {
    // As big as the window allows, at the file's aspect, drawn at the screen's density.
    const box = stage.parentElement!.getBoundingClientRect();
    const k = Math.min((box.width - 32) / anim.width, (box.height - 32) / anim.height);
    stage.style.width = `${Math.floor(anim.width * k)}px`;
    stage.style.height = `${Math.floor(anim.height * k)}px`;
  };
  stage.hidden = false;
  fit();
  window.onresize = () => {
    fit();
    player?.resize();
  };
  player = createPlayerFromAnimation(stage, anim, { loop: loop.checked, dpr: devicePixelRatio, autoplay: false });
  player.speed = Number(speed.value);
  player.onFrame = (f) => {
    if (!dragging) scrub.value = String(f);
    $('frame').textContent = `${f.toFixed(0)} / ${player!.outPoint - 1}`;
  };
  player.onComplete = () => (play.textContent = 'Play');
  scrub.min = String(player.inPoint);
  scrub.max = String(player.outPoint - 1);
  $('name').textContent = file.name;
  $('name').className = '';
  $('info').textContent = `${anim.width}×${anim.height} · ${anim.frameRate} fps · ${((player.outPoint - player.inPoint) / anim.frameRate).toFixed(2)} s · ${(file.size / 1024).toFixed(0)} KB`;
  document.body.classList.add('loaded');
  await player.ready;
  if (keep) {
    // A reload keeps your place.
    player.seek(Math.min(keep.frame, player.outPoint - 1));
    if (keep.playing) player.play();
  } else player.play();
  play.textContent = player.playing ? 'Pause' : 'Play';
  say(keep ? `reloaded ${new Date().toLocaleTimeString()}` : '');
}

async function openHandle(h: FileSystemFileHandle) {
  handle = h;
  const file = await h.getFile();
  stamp = file.lastModified;
  $('watch').textContent = 'watching the file for changes';
  await show(file);
}

// Re-read when the file changes on disk (only with a handle; a plain dropped File is a snapshot).
setInterval(async () => {
  if (!handle) return;
  try {
    const file = await handle.getFile();
    if (file.lastModified !== stamp) {
      stamp = file.lastModified;
      await show(file);
    }
  } catch {
    /* the file is being rewritten; try again next tick */
  }
}, 700);

const ACCEPT = { description: 'Animations', accept: { 'application/octet-stream': ['.ygga', '.yggab', '.yggabz', '.json'] } };
$('open').onclick = async () => {
  const picker = (window as unknown as { showOpenFilePicker?: (o: unknown) => Promise<FileSystemFileHandle[]> }).showOpenFilePicker;
  if (picker) {
    try {
      const [h] = await picker({ types: [ACCEPT] });
      await openHandle(h);
    } catch {
      /* cancelled */
    }
    return;
  }
  const input = Object.assign(document.createElement('input'), { type: 'file', accept: '.ygga,.yggab,.yggabz,.json' });
  input.onchange = () => input.files?.[0] && ((handle = null), ($('watch').textContent = ''), show(input.files[0]));
  input.click();
};

addEventListener('dragover', (e) => {
  e.preventDefault();
  document.body.classList.add('over');
});
addEventListener('dragleave', (e) => {
  if (!e.relatedTarget) document.body.classList.remove('over');
});
addEventListener('drop', async (e) => {
  e.preventDefault();
  document.body.classList.remove('over');
  const item = e.dataTransfer?.items[0];
  const getHandle = (item as unknown as { getAsFileSystemHandle?: () => Promise<FileSystemHandle | null> })?.getAsFileSystemHandle;
  const h = getHandle ? await getHandle.call(item) : null;
  if (h && h.kind === 'file') return openHandle(h as FileSystemFileHandle);
  const file = e.dataTransfer?.files[0];
  if (file) {
    handle = null;
    $('watch').textContent = '';
    await show(file);
  }
});

play.onclick = () => {
  if (!player) return;
  if (player.playing) player.pause();
  else {
    if (player.currentFrame >= player.outPoint - 1) player.seek(player.inPoint);
    player.play();
  }
  play.textContent = player.playing ? 'Pause' : 'Play';
};
scrub.oninput = () => {
  dragging = true;
  player?.pause();
  play.textContent = 'Play';
  player?.seek(Number(scrub.value));
};
scrub.onchange = () => (dragging = false);
loop.onchange = () => player && (player.loop = loop.checked);
speed.onchange = () => player && (player.speed = Number(speed.value));
bg.onchange = () => (stage.className = bg.value);
addEventListener('keydown', (e) => {
  if (!player || (e.target as HTMLElement).tagName === 'SELECT') return;
  if (e.key === ' ') {
    e.preventDefault();
    play.click();
  } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
    e.preventDefault();
    player.pause();
    play.textContent = 'Play';
    player.seek(Math.max(player.inPoint, Math.min(player.outPoint - 1, Math.round(player.currentFrame) + (e.key === 'ArrowRight' ? 1 : -1))));
  }
});
