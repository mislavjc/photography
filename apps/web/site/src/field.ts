import type { Photo } from './archive';
import { home, move, type Camera } from './camera';
import { layout } from './collection';
import { gestures } from './gestures';

type Print = {
  button: HTMLButtonElement;
  image: HTMLImageElement;
  width: number;
};

export function field(
  viewport: HTMLElement,
  photos: readonly Photo[],
  create: (photo: Photo) => HTMLButtonElement,
  url: (photo: Photo, width: number) => string,
) {
  const layer = viewport.querySelector<HTMLElement>('#prints')!;
  const world = layout(photos, viewport.clientWidth);
  const { columns, pitch, side } = world;
  const mounted = new Map<number, Print>();
  const retained = new Map<number, Print>();
  const pending = new Set<number>();
  let active = 0;
  let camera: Camera = home;
  let width = viewport.clientWidth;
  let height = viewport.clientHeight;
  let frame = 0;
  let region = '';
  let scaleTimer = 0;
  let resolution = targetWidth();
  let rasterScale = 1;

  function targetWidth() {
    const size = side * camera.zoom * devicePixelRatio;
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
    const requested = Math.min(resolution, targetWidth());
    const limit = requested <= 240 ? 18 : 6;
    while (active < limit && pending.size) {
      const index = pending.values().next().value!;
      pending.delete(index);
      const print = mounted.get(index);
      if (!print || print.width === requested) continue;
      const { image } = print;
      print.width = requested;
      image.src = url(photos[index]!, requested);
      active++;
      void image
        .decode()
        .catch(() => {
          if (print.width === requested) print.width = 0;
        })
        .finally(() => {
          active--;
          pump();
        });
    }
  }
  function mount(index: number) {
    const photo = photos[index];
    if (!photo || mounted.has(index)) return;
    let print = retained.get(index);
    if (print) retained.delete(index);
    else {
      const button = create(photo);
      const { x, y, w, h } = world.prints[index]!;
      Object.assign(button.style, {
        left: `${x}px`,
        top: `${y}px`,
        width: `${w}px`,
        height: `${h}px`,
      });
      print = { button, image: button.querySelector('img')!, width: 0 };
    }
    mounted.set(index, print);
    layer.append(print.button);
    if (print.width !== resolution) pending.add(index);
  }

  function draw() {
    frame = 0;
    const { x, y, zoom } = camera;
    if (zoom < rasterScale * 0.65 || zoom > rasterScale * 1.6) {
      rasterScale = 2 ** Math.round(Math.log2(zoom));
      layer.style.zoom = String(rasterScale);
      layer.style.scale = String(1 / rasterScale);
    }
    layer.style.transform = `translate3d(${x + lastX}px,${y + lastY}px,0) scale(${zoom})`;
    const cell = pitch * zoom;
    const small = photos.length <= 64;
    const x0 = small ? 0 : Math.max(0, Math.floor(-x / cell) - 1);
    const x1 = small
      ? columns
      : Math.min(columns, Math.ceil((width - x) / cell) + 1);
    const y0 = small ? 0 : Math.max(0, Math.floor(-y / cell) - 1);
    const y1 = small
      ? Math.ceil(photos.length / columns)
      : Math.min(
          Math.ceil(photos.length / columns),
          Math.ceil((height - y) / cell) + 1,
        );
    const key = `${x0}:${x1}:${y0}:${y1}`;
    if (region === key) return;
    region = key;
    for (const [index, print] of mounted) {
      const col = index % columns,
        row = Math.floor(index / columns);
      if (col >= x0 && col < x1 && row >= y0 && row < y1) continue;
      mounted.delete(index);
      pending.delete(index);
      print.button.remove();
      if (print.width <= 320) retained.set(index, print);
    }
    while (retained.size > 64) retained.delete(retained.keys().next().value!);
    for (let row = y0; row < y1; row++) {
      for (let col = x0; col < x1; col++) mount(row * columns + col);
    }
    prioritize();
  }
  function schedule(next: Camera) {
    const { zoom } = next;
    const marginX = Math.max(width / 2, width * (1 - zoom));
    const marginY = Math.max(height / 2, height * (1 - zoom));
    camera = {
      x: Math.max(
        width - marginX - world.width * zoom,
        Math.min(next.x, marginX),
      ),
      y: Math.max(
        height - marginY - world.height * zoom,
        Math.min(next.y, marginY),
      ),
      zoom,
    };
    if (!frame) frame = requestAnimationFrame(draw);
    if (scaleTimer || resolution !== targetWidth()) {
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
  let lastX = 0,
    lastY = 0;
  viewport.addEventListener('scroll', () => {
    const { scrollLeft, scrollTop } = viewport;
    schedule({
      ...camera,
      x: camera.x + lastX - scrollLeft,
      y: camera.y + lastY - scrollTop,
    });
    lastX = scrollLeft;
    lastY = scrollTop;
  });
  gestures(
    viewport,
    (from, to, factor) => schedule(move(camera, from, to, factor)),
    () => {
      viewport.scrollTo(0, 0);
      lastX = lastY = 0;
      schedule(home);
    },
  );
  window.addEventListener('resize', () => {
    width = viewport.clientWidth;
    height = viewport.clientHeight;
    schedule(camera);
  });
  layer.style.width = `${world.width}px`;
  layer.style.height = `${world.height}px`;
  draw();
  return {
    button(photo: Photo) {
      return mounted.get(photos.indexOf(photo))?.button;
    },
    reveal(photo: Photo) {
      const index = photos.indexOf(photo);
      const { x, y, w, h } = world.prints[index]!;
      camera = {
        x: width / 2 - (x + w / 2) * camera.zoom,
        y: height / 2 - (y + h / 2) * camera.zoom,
        zoom: camera.zoom,
      };
      cancelAnimationFrame(frame);
      draw();
      return mounted.get(index)!.button;
    },
  };
}
