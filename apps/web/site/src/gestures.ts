import type { Point } from './camera';

function gesture(pointers: Map<number, Point>) {
  const [a, b] = pointers.values();
  if (!a) return;
  if (!b) return { ...a, distance: 0 };
  return {
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
    distance: Math.hypot(b.x - a.x, b.y - a.y),
  };
}

export function gestures(
  surface: HTMLElement,
  {
    update,
    reset,
    wheel,
    glide,
    stop,
  }: {
    update: (from: Point, to: Point, factor?: number) => void;
    reset: () => void;
    wheel: (anchor: Point, factor: number) => void;
    glide: (velocity: Point) => void;
    stop: () => boolean;
  },
  signal: AbortSignal,
) {
  const pointers = new Map<number, Point>();
  let previous: ReturnType<typeof gesture>;
  let dragging = false;
  let grabbed = false;
  let pinching = false;
  let lastTime = 0;
  let velocity: Point = { x: 0, y: 0 };
  let origin = surface.getBoundingClientRect();
  window.addEventListener(
    'resize',
    () => {
      origin = surface.getBoundingClientRect();
    },
    { signal },
  );
  const local = (event: { clientX: number; clientY: number }) => ({
    x: event.clientX - origin.left,
    y: event.clientY - origin.top,
  });
  surface.addEventListener(
    'pointerdown',
    (event) => {
      if (event.button !== 0 || pointers.size >= 2) return;
      if (!pointers.size) {
        grabbed = stop();
        origin = surface.getBoundingClientRect();
        dragging = false;
        pinching = false;
        velocity = { x: 0, y: 0 };
        lastTime = event.timeStamp;
      }
      pointers.set(event.pointerId, local(event));
      previous = gesture(pointers);
      if (pointers.size === 2) {
        dragging = true;
        pinching = true;
        for (const id of pointers.keys()) surface.setPointerCapture(id);
      } else {
        (event.target as Element).setPointerCapture(event.pointerId);
      }
    },
    { signal },
  );
  surface.addEventListener(
    'pointermove',
    (event) => {
      if (!previous || !pointers.has(event.pointerId)) return;
      pointers.set(event.pointerId, local(event));
      const next = gesture(pointers)!;
      if (!dragging) {
        const distance = Math.hypot(next.x - previous.x, next.y - previous.y);
        if (distance < (event.pointerType === 'touch' ? 8 : 4)) return;
        dragging = true;
        surface.setPointerCapture(event.pointerId);
        surface.classList.add('dragging');
      }
      if (!pinching) {
        const dt = Math.max(4, event.timeStamp - lastTime);
        const weight = 1 - Math.exp(-dt / 32);
        velocity.x +=
          (((next.x - previous.x) * 1000) / dt - velocity.x) * weight;
        velocity.y +=
          (((next.y - previous.y) * 1000) / dt - velocity.y) * weight;
        lastTime = event.timeStamp;
      }
      update(
        previous,
        next,
        previous.distance && next.distance
          ? next.distance / previous.distance
          : 1,
      );
      previous = next;
    },
    { signal },
  );
  function finish(event: PointerEvent) {
    if (!pointers.delete(event.pointerId)) return;
    previous = gesture(pointers);
    if (previous) return;
    surface.classList.remove('dragging');
    if (event.type !== 'pointerup' || !dragging || pinching) return;
    const idle = event.timeStamp - lastTime;
    if (idle >= 90) return;
    const carry = Math.min(1, (90 - idle) / 65);
    glide({ x: velocity.x * carry, y: velocity.y * carry });
  }
  surface.addEventListener('pointerup', finish, { signal });
  surface.addEventListener('pointercancel', finish, { signal });
  surface.addEventListener(
    'lostpointercapture',
    (event) => {
      if (!surface.hasPointerCapture(event.pointerId)) finish(event);
    },
    { signal },
  );
  window.addEventListener(
    'blur',
    () => {
      stop();
      pointers.clear();
      previous = undefined;
      surface.classList.remove('dragging');
    },
    { signal },
  );
  surface.addEventListener(
    'click',
    (event) => {
      if ((dragging || grabbed) && event.detail !== 0) {
        event.preventDefault();
        event.stopPropagation();
      }
    },
    { capture: true, signal },
  );
  let lastPan = -Infinity;
  surface.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      const unit =
        event.deltaMode === WheelEvent.DOM_DELTA_LINE
          ? 16
          : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
            ? origin.height
            : 1;
      const pinch = event.ctrlKey || event.metaKey;
      const legacy = (event as WheelEvent & { wheelDeltaY?: number })
        .wheelDeltaY;
      const precise = legacy === -3 * event.deltaY;
      const amount = Math.abs(event.deltaY);
      const notch =
        event.deltaX === 0 &&
        !precise &&
        (amount === 100 ||
          amount === 120 ||
          (amount >= 48 &&
            legacy !== undefined &&
            Math.abs(legacy) % 120 === 0)) &&
        event.timeStamp - lastPan > 160;
      if (pinch || (unit !== 1 && event.deltaX === 0) || notch) {
        const anchor = local(event);
        const delta = event.deltaY * unit;
        if (pinch) update(anchor, anchor, Math.exp(-delta * 0.01));
        else wheel(anchor, Math.exp(-delta * 0.002));
      } else {
        lastPan = event.timeStamp;
        update(
          { x: event.deltaX * unit, y: event.deltaY * unit },
          { x: 0, y: 0 },
        );
      }
    },
    { passive: false, signal },
  );
  let scale = 1;
  for (const name of ['gesturestart', 'gesturechange', 'gestureend']) {
    surface.addEventListener(
      name,
      (event) => {
        event.preventDefault();
        if (pointers.size || name === 'gestureend') return;
        const pinch = event as MouseEvent & { scale: number };
        if (name === 'gesturestart') {
          origin = surface.getBoundingClientRect();
          scale = pinch.scale;
          return;
        }
        const anchor = local(pinch);
        update(anchor, anchor, pinch.scale / scale);
        scale = pinch.scale;
      },
      { signal },
    );
  }
  document.addEventListener(
    'keydown',
    (event) => {
      if (surface.inert || event.altKey || event.ctrlKey || event.metaKey)
        return;
      const center = {
        x: surface.clientWidth / 2,
        y: surface.clientHeight / 2,
      };
      switch (event.key) {
        case '0':
          lastPan = -Infinity;
          reset();
          break;
        case '+':
        case '=':
          wheel(center, 1.25);
          break;
        case '-':
          wheel(center, 0.8);
          break;
        case 'ArrowUp':
          update({ x: 0, y: 0 }, { x: 0, y: 100 });
          break;
        case 'ArrowDown':
          update({ x: 0, y: 0 }, { x: 0, y: -100 });
          break;
        case 'ArrowLeft':
          update({ x: 0, y: 0 }, { x: 100, y: 0 });
          break;
        case 'ArrowRight':
          update({ x: 0, y: 0 }, { x: -100, y: 0 });
          break;
        default:
          return;
      }
      event.preventDefault();
    },
    { signal },
  );
}
