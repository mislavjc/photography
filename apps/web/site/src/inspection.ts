import { spring } from 'motion';
import { move, type Camera, type Point } from './camera';
import { gesture } from './gestures';
import { decoded } from './placeholder';

export function inspection(
  frame: HTMLElement,
  detail: HTMLElement,
  controls: HTMLElement[],
  source: () => string | undefined,
  stopSwipe: () => void,
  reduced: MediaQueryList,
  signal: AbortSignal,
) {
  let photo: HTMLImageElement | undefined;
  let bounds: DOMRect;
  let width: number;
  let height: number;
  let view: Camera;
  let target: Camera | undefined;
  let animation = 0;
  const pointers = new Map<number, Point>();
  let down: PointerEvent | undefined;
  let tap: PointerEvent | undefined;
  let previous: ReturnType<typeof gesture>;

  function stop() {
    cancelAnimationFrame(animation);
    target = undefined;
  }

  function reset() {
    stop();
    pointers.clear();
    down = tap = previous = undefined;
    if (!photo) return;
    photo.style.transform = '';
    photo = undefined;
    detail.classList.remove('inspecting', 'fitting');
    frame.classList.remove('dragging');
    frame.setAttribute('aria-label', 'Zoom in on photo');
    frame.setAttribute('aria-keyshortcuts', '+ =');
    for (const control of controls) control.inert = false;
  }

  function begin(keyboard = false) {
    if (photo) return true;
    const url = source();
    if (!url) return false;
    const image = frame.querySelector('img')!;
    const rendered = keyboard ? undefined : image.getBoundingClientRect();
    stopSwipe();
    for (const motion of image.getAnimations()) motion.cancel();
    photo = image;
    bounds = image.getBoundingClientRect();
    width = detail.clientWidth;
    height = detail.clientHeight;
    view = { x: bounds.x, y: bounds.y, zoom: 1 };
    if (rendered)
      paint({
        x: rendered.x,
        y: rendered.y,
        zoom: rendered.width / bounds.width,
      });
    detail.classList.add('inspecting');
    frame.setAttribute('aria-label', 'Fit photo');
    frame.setAttribute('aria-keyshortcuts', 'Escape 0');
    frame.focus({ preventScroll: true });
    for (const control of controls) control.inert = true;
    if (image.src !== url)
      void decoded(url, 'high')
        .then((src) => {
          if (photo === image) image.src = src;
        })
        .catch(() => {});
    return true;
  }

  function constrain({ x, y, zoom }: Camera): Camera {
    if (zoom <= 1) return { x: bounds.x, y: bounds.y, zoom: 1 };
    const limit = (value: number, space: number) =>
      Math.max(Math.min(0, space), Math.min(value, Math.max(0, space)));
    return {
      x: limit(x, width - bounds.width * zoom),
      y: limit(y, height - bounds.height * zoom),
      zoom,
    };
  }

  function paint(next: Camera) {
    view = next;
    photo!.style.transform = `translate3d(${view.x - bounds.x}px,${view.y - bounds.y}px,0) scale(${view.zoom})`;
  }

  function change(next: Camera, smooth = true) {
    const end = constrain(next);
    const fitting = end.zoom === 1;
    if (fitting && target?.zoom === 1 && !reduced.matches) return;
    stop();
    detail.classList.toggle('fitting', fitting);
    if (reduced.matches || (fitting ? view.zoom === 1 : !smooth)) {
      paint(end);
      if (fitting && !pointers.size) reset();
      return;
    }
    target = end;
    const from = view;
    const motion = spring({
      keyframes: [0, 1],
      bounce: 0,
      ...(fitting
        ? { visualDuration: 0.18, restDelta: 0.00005, restSpeed: 0.003 }
        : { duration: 320 }),
    });
    const start = performance.now();
    const tick = (now: number) => {
      const { value, done } = motion.next(Math.max(0, now - start));
      if (done) {
        paint(end);
        target = undefined;
        if (fitting && !pointers.size) reset();
        return;
      }
      const progress = fitting
        ? (from.zoom - from.zoom ** (1 - value)) / (from.zoom - 1)
        : value;
      paint({
        x: from.x + (end.x - from.x) * progress,
        y: from.y + (end.y - from.y) * progress,
        zoom: from.zoom + (end.zoom - from.zoom) * progress,
      });
      animation = requestAnimationFrame(tick);
    };
    animation = requestAnimationFrame(tick);
  }

  function fit() {
    change({ ...view, zoom: 1 });
  }

  function magnify(from: Point, factor: number, smooth = true, to = from) {
    if (target?.zoom === 1 && factor <= 1) return;
    const start = smooth && target && target.zoom > 1 ? target : view;
    change(move(start, from, to, factor / Math.min(1, start.zoom), 16), smooth);
  }

  function toggle(point?: Point) {
    if (photo) return fit();
    if (!begin(!point)) return;
    const anchor = point ?? {
      x: bounds.x + bounds.width / 2,
      y: bounds.y + bounds.height / 2,
    };
    const cover = Math.max(width / bounds.width, height / bounds.height);
    magnify(anchor, Math.max(4, cover * 1.4), !!point);
  }

  const point = (event: MouseEvent) => ({ x: event.clientX, y: event.clientY });
  const distance = (a: MouseEvent, b: MouseEvent) =>
    Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);

  frame.addEventListener(
    'click',
    (event) => {
      if (!event.detail) toggle();
    },
    { signal },
  );
  frame.addEventListener(
    'pointerdown',
    (event) => {
      if (event.button !== 0 || pointers.size >= 2 || !source()) return;
      if (
        !photo &&
        !pointers.size &&
        !(event.target instanceof HTMLImageElement)
      )
        return;
      if (photo) stop();
      pointers.set(event.pointerId, point(event));
      previous = gesture(pointers);
      frame.setPointerCapture(event.pointerId);
      if (pointers.size === 1) down = event;
      else {
        down = tap = undefined;
        begin();
      }
    },
    { signal },
  );
  frame.addEventListener(
    'pointermove',
    (event) => {
      if (!previous || !pointers.has(event.pointerId)) return;
      pointers.set(event.pointerId, point(event));
      const next = gesture(pointers)!;
      if (down) {
        if (distance(event, down) < (event.pointerType === 'touch' ? 8 : 4))
          return;
        down = tap = undefined;
      }
      if (photo) {
        frame.classList.add('dragging');
        magnify(
          previous,
          previous.distance ? next.distance / previous.distance : 1,
          false,
          next,
        );
      }
      previous = next;
    },
    { signal },
  );
  function release(event: PointerEvent) {
    if (!pointers.delete(event.pointerId)) return;
    previous = gesture(pointers);
    if (pointers.size) return;
    frame.classList.remove('dragging');
    const start = down;
    down = undefined;
    if (photo && view.zoom <= 1) return reset();
    if (event.type !== 'pointerup' || !start || distance(start, event) > 8)
      return;
    if (photo || event.pointerType !== 'touch') return toggle(point(event));
    if (event.timeStamp - start.timeStamp > 350) return;
    if (
      tap &&
      event.timeStamp - tap.timeStamp < 320 &&
      distance(event, tap) < 30
    ) {
      tap = undefined;
      toggle(point(event));
    } else tap = event;
  }
  for (const name of [
    'pointerup',
    'pointercancel',
    'lostpointercapture',
  ] as const)
    frame.addEventListener(name, release, { signal });

  frame.addEventListener(
    'touchmove',
    (event) => {
      if (event.touches.length > 1 && event.cancelable) event.preventDefault();
    },
    { passive: false, signal },
  );

  frame.addEventListener(
    'wheel',
    (event) => {
      if (
        !photo &&
        (!(event.target instanceof HTMLImageElement) || event.deltaY >= 0)
      )
        return;
      if (!event.deltaY || !begin()) return;
      event.preventDefault();
      const anchor = point(event);
      const unit =
        event.deltaMode === 1
          ? 16
          : event.deltaMode === 2
            ? detail.clientHeight
            : 1;
      const factor = Math.exp(
        -event.deltaY * unit * (event.ctrlKey ? 0.01 : 0.0025),
      );
      const smooth = !event.ctrlKey && Math.abs(event.deltaY * unit) >= 48;
      magnify(anchor, factor, smooth);
    },
    { passive: false, signal },
  );

  let scale = 1;
  for (const name of ['gesturestart', 'gesturechange'] as const) {
    frame.addEventListener(
      name,
      (event) => {
        if (
          pointers.size ||
          (!photo && !(event.target instanceof HTMLImageElement))
        )
          return;
        event.preventDefault();
        const pinch = event as MouseEvent & { scale: number };
        if (name === 'gesturestart') scale = pinch.scale;
        else if ((photo || pinch.scale > scale) && begin()) {
          const anchor = point(pinch);
          magnify(anchor, pinch.scale / scale, false);
          scale = pinch.scale;
        }
      },
      { signal },
    );
  }

  function key(event: KeyboardEvent) {
    if (event.metaKey || event.ctrlKey || event.altKey) return false;
    const key = event.key;
    const plus = key === '+' || key === '=';
    if (!photo && !plus) return false;
    if (plus || key === '-') {
      if (!begin(true)) return false;
      const center = { x: detail.clientWidth / 2, y: detail.clientHeight / 2 };
      magnify(center, plus ? 1.5 : 1 / 1.5, false);
    } else if (key === 'Escape' || key === '0') fit();
    else if (key.startsWith('Arrow')) {
      const dx = key === 'ArrowLeft' ? 80 : key === 'ArrowRight' ? -80 : 0;
      const dy = key === 'ArrowUp' ? 80 : key === 'ArrowDown' ? -80 : 0;
      change({ ...view, x: view.x + dx, y: view.y + dy }, false);
    } else return false;
    event.preventDefault();
    return true;
  }

  function resize() {
    if (!photo) return;
    const x = (width / 2 - view.x) / bounds.width;
    const y = (height / 2 - view.y) / bounds.height;
    photo.style.transform = '';
    bounds = photo.getBoundingClientRect();
    width = detail.clientWidth;
    height = detail.clientHeight;
    change(
      {
        x: width / 2 - x * bounds.width,
        y: height / 2 - y * bounds.height,
        zoom: view.zoom,
      },
      false,
    );
  }

  reduced.addEventListener(
    'change',
    () => {
      if (target && reduced.matches) change(target, false);
    },
    { signal },
  );
  signal.addEventListener('abort', reset);
  return {
    reset,
    resize,
    key,
    get active() {
      return !!photo;
    },
  };
}
