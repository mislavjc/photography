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
  update: (from: Point, to: Point, factor?: number) => void,
  reset: () => void,
) {
  const pointers = new Map<number, Point>();
  let previous: ReturnType<typeof gesture>;
  let dragging = false;
  let origin: DOMRect;
  const local = (event: { clientX: number; clientY: number }) => ({
    x: event.clientX - origin.left,
    y: event.clientY - origin.top,
  });
  surface.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || pointers.size >= 2) return;
    if (!pointers.size) {
      origin = surface.getBoundingClientRect();
      dragging = false;
    }
    pointers.set(event.pointerId, local(event));
    previous = gesture(pointers);
    if (pointers.size === 2) {
      dragging = true;
      for (const id of pointers.keys()) surface.setPointerCapture(id);
    } else {
      (event.target as Element).setPointerCapture(event.pointerId);
    }
  });
  surface.addEventListener('pointermove', (event) => {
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
    update(
      previous,
      next,
      previous.distance && next.distance
        ? next.distance / previous.distance
        : 1,
    );
    previous = next;
  });
  function finish(event: PointerEvent) {
    if (!pointers.delete(event.pointerId)) return;
    previous = gesture(pointers);
    if (!previous) surface.classList.remove('dragging');
  }
  surface.addEventListener('pointerup', finish);
  surface.addEventListener('pointercancel', finish);
  surface.addEventListener('lostpointercapture', (event) => {
    if (!surface.hasPointerCapture(event.pointerId)) finish(event);
  });
  window.addEventListener('blur', () => {
    pointers.clear();
    previous = undefined;
    surface.classList.remove('dragging');
  });
  surface.addEventListener(
    'click',
    (event) => {
      if (dragging && event.detail !== 0) {
        event.preventDefault();
        event.stopPropagation();
      }
    },
    true,
  );
  let lastPan = -Infinity;
  surface.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      const line = event.deltaMode !== WheelEvent.DOM_DELTA_PIXEL;
      const notch =
        event.deltaX === 0 &&
        Number.isInteger(event.deltaY) &&
        Math.abs(event.deltaY) >= 48 &&
        event.timeStamp - lastPan > 160;
      if (event.ctrlKey || event.metaKey || line || notch) {
        origin = surface.getBoundingClientRect();
        const anchor = local(event);
        const delta = event.deltaY * (line ? 16 : 1);
        const speed = event.ctrlKey || event.metaKey ? 0.01 : 0.002;
        update(anchor, anchor, Math.exp(-delta * speed));
      } else {
        lastPan = event.timeStamp;
        update({ x: event.deltaX, y: event.deltaY }, { x: 0, y: 0 });
      }
    },
    { passive: false },
  );
  let scale = 1;
  for (const name of ['gesturestart', 'gesturechange', 'gestureend']) {
    surface.addEventListener(name, (event) => {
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
    });
  }
  document.addEventListener('keydown', (event) => {
    if (surface.inert || event.altKey || event.ctrlKey || event.metaKey) return;
    const center = { x: surface.clientWidth / 2, y: surface.clientHeight / 2 };
    switch (event.key) {
      case '0':
        lastPan = -Infinity;
        reset();
        break;
      case '+':
      case '=':
        update(center, center, 1.25);
        break;
      case '-':
        update(center, center, 0.8);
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
  });
}
