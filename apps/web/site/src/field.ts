import { inertia, spring } from 'motion';
import type { Photo } from './archive';
import { home, move, type Camera, type Point } from './camera';
import { layout } from './collection';
import { gestures } from './gestures';
import { decoded } from './placeholder';

type Previews = readonly (HTMLImageElement | undefined)[];

type Print = {
  button: HTMLButtonElement;
  image: HTMLImageElement;
  width: number;
};

export function field(
  viewport: HTMLElement,
  photos: readonly Photo[],
  create: (photo: Photo, preview?: HTMLImageElement) => HTMLButtonElement,
  url: (photo: Photo, width: number) => string,
  signal: AbortSignal,
  suspended = false,
  initial = home,
  onMove?: () => void,
) {
  const layer = viewport.querySelector<HTMLElement>('#prints')!;
  const all = photos;
  const archive = layout(photos, viewport.clientWidth);
  let world = archive;
  let archiveCamera: Camera | undefined;
  const archivePrints = new Map<number, Print>();
  let previews: Previews = [];
  const mounted = new Map<number, Print>();
  const retained = new Map<number, Print>();
  const pending = new Set<number>();
  let active = 0;
  let camera: Camera = initial;
  let width = viewport.clientWidth;
  let height = viewport.clientHeight;
  let frame = 0;
  let region = '';
  let scaleTimer = 0;
  let resolution = targetWidth();
  let overscan = 0;
  let rasterScale = 1;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let tick: ((elapsed: number) => Camera) | undefined;
  let targetZoom: number | undefined;
  let zoomVelocity = 0;
  let started = 0;
  let checkOverlap: (() => void) | undefined;

  function targetWidth() {
    const size = world.side * camera.zoom * devicePixelRatio;
    return [160, 240, 320, 480, 640, 960].find((n) => n >= size) ?? 960;
  }
  function prioritize() {
    const { x, y, zoom } = camera;
    const centerX = (width / 2 - x) / zoom;
    const centerY = (height / 2 - y) / zoom;
    const distance = (index: number) => {
      const print = world.prints[index]!;
      return (
        ((print.x + print.w / 2 - centerX) / width) ** 2 +
        ((print.y + print.h / 2 - centerY) / height) ** 2
      );
    };
    const ordered = [...pending].sort((a, b) => distance(a) - distance(b));
    pending.clear();
    for (const index of ordered) pending.add(index);
    pump();
  }
  function pump() {
    if (signal.aborted || suspended || (archiveCamera && scaleTimer)) return;
    const requested = Math.min(resolution, targetWidth());
    const movingOverview = scaleTimer && camera.zoom <= 0.5;
    const limit = movingOverview ? 5 : requested <= 240 ? 18 : 6;
    while (active < limit && pending.size) {
      const index = pending.values().next().value!;
      pending.delete(index);
      const print = mounted.get(index);
      if (!print || print.width === requested) continue;
      const { image } = print;
      print.width = requested;
      active++;
      void decoded(url(photos[index]!, requested))
        .then((src) => {
          if (print.width === requested) image.src = src;
        })
        .catch(() => {
          if (print.width === requested) print.width = 0;
        })
        .finally(() => {
          active--;
          pump();
        });
    }
  }
  function mount(index: number, photo: Photo) {
    let print = retained.get(index);
    const position = !print || archiveCamera;
    if (print) retained.delete(index);
    else {
      const button = create(photo, previews[index]);
      const image = button.querySelector('img')!;
      print = { button, image, width: image.dataset.photo ? 160 : 0 };
    }
    if (position) {
      const { x, y, w, h } = world.prints[index]!;
      Object.assign(print.button.style, {
        left: `${x}px`,
        top: `${y}px`,
        width: `${w}px`,
        height: `${h}px`,
      });
    }
    mounted.set(index, print);
    layer.append(print.button);
    if (print.width !== resolution) pending.add(index);
  }

  function draw(now = performance.now()) {
    if (suspended) {
      frame = 0;
      return;
    }
    if (tick) {
      const before = camera;
      apply(tick(now - started));
      if (
        now > started &&
        !targetZoom &&
        camera.x === before.x &&
        camera.y === before.y
      )
        stop();
    }
    frame = tick ? requestAnimationFrame(draw) : 0;
    const { x, y, zoom } = camera;
    if (zoom < rasterScale * 0.65 || zoom > rasterScale * 1.6) {
      rasterScale = 2 ** Math.round(Math.log2(zoom));
      layer.style.zoom = String(rasterScale);
      layer.style.scale = String(1 / rasterScale);
    }
    layer.style.transform = `translate3d(${x + lastX}px,${y + lastY}px,0) scale(${zoom})`;
    const { columns, pitch } = world;
    const cell = pitch * zoom;
    const horizontal = world.columnWidth * zoom;
    const small = photos.length <= 64 && !archiveCamera;
    const x0 = small ? 0 : Math.max(0, Math.floor(-x / horizontal) - overscan);
    const x1 = small
      ? columns
      : Math.min(columns, Math.ceil((width - x) / horizontal) + overscan);
    const y0 = small ? 0 : Math.max(0, Math.floor(-y / cell) - overscan);
    const y1 = small
      ? Math.ceil(photos.length / columns)
      : Math.min(
          Math.ceil(photos.length / columns),
          Math.ceil((height - y) / cell) + overscan,
        );
    const key = `${overscan}:${x0}:${x1}:${y0}:${y1}`;
    if (region === key) return checkOverlap?.();
    region = key;
    const overview = rasterScale < 1;
    for (const [index, print] of mounted) {
      const col = index % columns,
        row = Math.floor(index / columns);
      if (col >= x0 && col < x1 && row >= y0 && row < y1) continue;
      mounted.delete(index);
      pending.delete(index);
      print.button.remove();
      if (print.width <= (overview ? 160 : 320)) retained.set(index, print);
    }
    let fresh = 0;
    for (let row = y0; row < y1; row++) {
      for (let col = x0; col < x1; col++) {
        const index = row * columns + col;
        const photo = photos[index];
        if (!photo || mounted.has(index)) continue;
        if (!overscan && !small) {
          const rect = world.prints[index]!;
          if (rect.x >= width || rect.y >= height) continue;
        }
        if (overview && !small && !retained.has(index) && ++fresh > 8) {
          const rect = world.prints[index]!;
          if (
            x + (rect.x + rect.w) * zoom < 0 ||
            y + (rect.y + rect.h) * zoom < 0 ||
            x + rect.x * zoom > width ||
            y + rect.y * zoom > height
          ) {
            region = '';
            continue;
          }
        }
        mount(index, photo);
      }
    }
    if (!region && !frame) frame = requestAnimationFrame(draw);
    const keep = overview ? 512 : 64;
    while (retained.size > keep) retained.delete(retained.keys().next().value!);
    checkOverlap?.();
    prioritize();
  }
  function trackOverlay(element: HTMLElement) {
    const resize = new ResizeObserver(() => {
      if (element.hidden) {
        checkOverlap = undefined;
        element.removeAttribute('data-overlap');
        return;
      }
      const {
        offsetTop: top,
        offsetLeft: left,
        offsetWidth,
        offsetHeight,
      } = element;
      const right = left + offsetWidth;
      const bottom = top + offsetHeight;
      checkOverlap = () => {
        const { x, y, zoom } = camera;
        for (const index of mounted.keys()) {
          const p = world.prints[index]!;
          if (
            y + p.y * zoom < bottom &&
            y + (p.y + p.h) * zoom > top &&
            x + p.x * zoom < right &&
            x + (p.x + p.w) * zoom > left
          ) {
            element.toggleAttribute('data-overlap', true);
            return;
          }
        }
        element.removeAttribute('data-overlap');
      };
      checkOverlap();
    });
    resize.observe(viewport);
    resize.observe(element);
    signal.addEventListener('abort', () => resize.disconnect());
  }
  function apply(next: Camera) {
    overscan = 1;
    const { zoom } = next;
    const marginX = Math.max(width / 2, width * (1 - zoom));
    const marginY = Math.max(height / 2, height * (1 - zoom));
    camera = {
      x: Math.max(
        width - marginX - world.width * zoom,
        Math.min(next.x, marginX),
      ),
      y: Math.max(
        Math.min(0, height - marginY - world.height * zoom),
        Math.min(next.y, marginY),
      ),
      zoom,
    };
    onMove?.();
    if (scaleTimer || zoom <= 0.5 || resolution !== targetWidth()) {
      clearTimeout(scaleTimer);
      scaleTimer = window.setTimeout(() => {
        scaleTimer = 0;
        resolution = targetWidth();
        for (const [index, print] of mounted) {
          if (print.width !== resolution) pending.add(index);
        }
        prioritize();
      }, 120);
    }
  }
  function schedule(next: Camera) {
    stop();
    apply(next);
    if (!frame) frame = requestAnimationFrame(draw);
  }
  function jump(next: Camera) {
    stop();
    apply(next);
    cancelAnimationFrame(frame);
    draw();
  }
  function filter(
    results?: readonly Photo[],
    images: Previews = [],
    wait = 220,
  ) {
    if (!results && !archiveCamera) return;
    retained.clear();
    if (!results) {
      for (const [index, print] of archivePrints) retained.set(index, print);
      archivePrints.clear();
    } else if (!archiveCamera) {
      for (const [index, print] of mounted) archivePrints.set(index, print);
    } else {
      for (const [index, print] of mounted) {
        const nextIndex = results.indexOf(photos[index]!);
        if (nextIndex >= 0 && !print.image.src.startsWith('data:'))
          retained.set(nextIndex, print);
      }
    }
    const next = results ? home : archiveCamera!;
    archiveCamera = results ? (archiveCamera ?? camera) : undefined;
    photos = results ?? all;
    previews = images;
    world = results ? layout(results, width, true) : archive;
    layer.style.width = `${world.width}px`;
    layer.style.height = `${world.height}px`;
    region = '';
    pending.clear();
    mounted.clear();
    layer.replaceChildren();
    clearTimeout(scaleTimer);
    scaleTimer = 0;
    stop();
    camera = next;
    resolution = targetWidth();
    overscan = results ? 0 : 1;
    if (results && wait) {
      scaleTimer = window.setTimeout(() => {
        scaleTimer = 0;
        pump();
      }, wait);
    }
    cancelAnimationFrame(frame);
    draw();
  }
  function stop() {
    const gliding = stopGlide();
    targetZoom = undefined;
    zoomVelocity = 0;
    tick = undefined;
    return gliding;
  }
  function animate(sample: (elapsed: number) => Camera) {
    started = performance.now();
    tick = sample;
    if (!frame) frame = requestAnimationFrame(draw);
  }
  function wheel(anchor: Point, factor: number) {
    const from = camera;
    const requested = (targetZoom ?? from.zoom) * factor;
    const to = move(from, anchor, anchor, requested / from.zoom);
    if (reduced.matches || to.zoom === from.zoom) return schedule(to);
    targetZoom = to.zoom;
    stopGlide();
    const start = Math.log(from.zoom);
    const zoom = spring({
      keyframes: [start, Math.log(to.zoom)],
      velocity: zoomVelocity,
      stiffness: 900,
      damping: 60,
      restDelta: 0.0002,
      restSpeed: 0.008,
    });
    animate((elapsed) => {
      const time = Math.max(0, elapsed) + 8;
      const previous = zoom.next(time - 1).value;
      const { value, done } = zoom.next(time);
      if (done) {
        stop();
        return to;
      }
      zoomVelocity = (value - previous) * 1000;
      return move(from, anchor, anchor, Math.exp(value - start));
    });
  }
  function stopGlide() {
    if (!viewport.classList.contains('coasting')) return false;
    viewport.classList.remove('coasting');
    return true;
  }
  function glide(velocity: Point) {
    const speed = Math.hypot(velocity.x, velocity.y);
    if (speed < 180 || reduced.matches) return;
    const from = camera;
    const release = Math.min(4400, speed);
    const seconds = Math.min(0.42, 0.11 + release / 6000);
    viewport.classList.add('coasting');
    const coast = inertia({
      keyframes: [0],
      velocity: release,
      power: seconds,
      timeConstant: seconds * 1000,
      restDelta: 0.5,
    });
    animate((elapsed) => {
      const { value, done } = coast.next(Math.max(0, elapsed));
      if (done) stop();
      return {
        x: from.x + (velocity.x * value) / speed,
        y: from.y + (velocity.y * value) / speed,
        zoom: from.zoom,
      };
    });
  }
  let lastX = 0,
    lastY = 0;
  viewport.addEventListener(
    'scroll',
    () => {
      const { scrollLeft, scrollTop } = viewport;
      schedule({
        ...camera,
        x: camera.x + lastX - scrollLeft,
        y: camera.y + lastY - scrollTop,
      });
      lastX = scrollLeft;
      lastY = scrollTop;
    },
    { signal },
  );
  gestures(
    viewport,
    {
      update: (from, to, factor) => schedule(move(camera, from, to, factor)),
      pan: (x, y) => jump({ ...camera, x: camera.x + x, y: camera.y + y }),
      glide,
      wheel,
      stop,
      reset: () => {
        viewport.scrollTo(0, 0);
        lastX = lastY = 0;
        jump(home);
      },
    },
    signal,
  );
  window.addEventListener(
    'resize',
    () => {
      width = viewport.clientWidth;
      height = viewport.clientHeight;
      schedule(camera);
    },
    { signal },
  );
  reduced.addEventListener('change', stop, { signal });
  signal.addEventListener('abort', () => {
    cancelAnimationFrame(frame);
    clearTimeout(scaleTimer);
  });
  layer.style.width = `${world.width}px`;
  layer.style.height = `${world.height}px`;
  if (initial !== home) apply(initial);
  draw();
  return {
    get camera() {
      return archiveCamera ?? camera;
    },
    get view() {
      return camera;
    },
    place: jump,
    filter,
    stop,
    trackOverlay,
    resume() {
      if (!suspended) return;
      suspended = false;
      draw();
    },
    bounds(photo: Photo) {
      const index = photos.indexOf(photo);
      if (index === -1) return;
      const print = mounted.get(index);
      if (print) return print.image.getBoundingClientRect();
      const { x, y, w, h } = world.prints[index]!;
      const view = viewport.getBoundingClientRect();
      return new DOMRect(
        view.left + camera.x + x * camera.zoom,
        view.top + camera.y + y * camera.zoom,
        w * camera.zoom,
        h * camera.zoom,
      );
    },
    button(photo: Photo) {
      return mounted.get(photos.indexOf(photo))?.button;
    },
    reveal(photo: Photo) {
      const index = photos.indexOf(photo);
      const { x, y, w, h } = world.prints[index]!;
      jump({
        x: width / 2 - (x + w / 2) * camera.zoom,
        y: height / 2 - (y + h / 2) * camera.zoom,
        zoom: camera.zoom,
      });
      if (suspended && !mounted.has(index)) mount(index, photo);
      return mounted.get(index)!.button;
    },
  };
}
