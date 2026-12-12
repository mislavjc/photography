export function swipe(
  frame: HTMLElement,
  enabled: () => boolean,
  adjacent: (direction: number) => HTMLImageElement | undefined,
  commit: (direction: number, offset: number) => void,
  reduced: MediaQueryList,
  signal: AbortSignal,
) {
  let pointer: PointerEvent | undefined;
  let last: PointerEvent | undefined;
  let velocity = 0;
  let start = 0;
  let offset = 0;
  let width = 0;
  let side = 0;
  let preview: HTMLImageElement | undefined;
  let settling: Animation | undefined;
  const translate = (x: number) => `translateX(${x}px)`;
  const image = () => frame.querySelector('img')!;

  function clear() {
    settling?.cancel();
    settling = undefined;
    preview?.remove();
    preview = undefined;
    frame.classList.remove('sliding');
    side = 0;
  }

  function settle(
    hero: HTMLImageElement,
    other: HTMLImageElement,
    x: number,
    distance: number,
    timing: KeyframeAnimationOptions,
  ) {
    hero.style.transform = '';
    other.style.transform = '';
    other.setAttribute('aria-hidden', 'true');
    frame.append(other);
    preview = other;
    if (distance) frame.classList.add('sliding');
    const fade = !distance;
    const end = fade ? { opacity: 1 } : { transform: translate(0) };
    other.animate(
      fade
        ? [{ opacity: 1 }, { opacity: 0 }]
        : [
            { transform: translate(x + distance) },
            { transform: translate(distance) },
          ],
      { ...timing, fill: 'forwards' },
    );
    const motion = hero.animate(
      [fade ? { opacity: 0 } : { transform: translate(x) }, end],
      timing,
    );
    settling = motion;
    motion.onfinish = () => {
      if (motion === settling) clear();
    };
  }

  function change(
    hero: HTMLImageElement,
    old: HTMLImageElement,
    shift: number,
    timing: KeyframeAnimationOptions,
  ) {
    pointer = last = undefined;
    clear();
    old.getAnimations().forEach((motion) => motion.cancel());
    const distance = Math.sign(shift) * width;
    settle(hero, old, shift - distance, distance, timing);
  }

  frame.addEventListener(
    'pointerdown',
    (event) => {
      if (
        event.pointerType === 'mouse' ||
        !event.isPrimary ||
        !enabled() ||
        event.clientX < 16 ||
        event.clientX > innerWidth - 16
      )
        return;
      pointer = event;
      width = frame.clientWidth;
      velocity = 0;
      if (settling) {
        settling.pause();
        preview?.getAnimations().forEach((motion) => motion.pause());
      }
      frame.setPointerCapture(event.pointerId);
    },
    { signal },
  );

  frame.addEventListener(
    'pointermove',
    (event) => {
      if (!pointer || pointer.pointerId !== event.pointerId) return;
      const hero = image();
      const dx = event.clientX - pointer.clientX;
      if (!last) {
        const dy = event.clientY - pointer.clientY;
        if (Math.max(Math.abs(dx), Math.abs(dy)) < 9) return;
        if (Math.abs(dy) >= Math.abs(dx)) {
          release(event);
          return;
        }
        start = frame.classList.contains('sliding')
          ? new DOMMatrix(getComputedStyle(hero).transform).e
          : 0;
        last = pointer;
        clear();
        hero.getAnimations().forEach((motion) => motion.cancel());
        frame.classList.add('sliding');
      }
      const dt = Math.max(4, event.timeStamp - last.timeStamp);
      velocity = (event.clientX - last.clientX) / dt;
      last = event;
      offset = Math.max(-width, Math.min(width, start + dx));
      const direction = offset < 0 ? 1 : -1;
      if (direction !== side) {
        preview?.remove();
        preview = adjacent(direction);
        if (!preview) return;
        preview.setAttribute('aria-hidden', 'true');
        frame.append(preview);
        side = direction;
      }
      hero.style.transform = translate(offset);
      if (preview) preview.style.transform = translate(offset + side * width);
    },
    { signal },
  );

  function release(event: PointerEvent) {
    if (event.pointerId !== pointer?.pointerId) return;
    pointer = undefined;
    if (!last || !preview) {
      settling?.play();
      preview?.getAnimations().forEach((motion) => motion.play());
      return;
    }
    const speed = event.timeStamp - last.timeStamp < 90 ? velocity : 0;
    last = undefined;
    if (
      event.type === 'pointerup' &&
      Math.abs(offset) >= 16 &&
      (Math.abs(speed) > 0.55
        ? speed * side < 0
        : Math.abs(offset) > width * 0.25)
    ) {
      commit(side, offset);
      return;
    }
    image().style.transform = '';
    if (reduced.matches) clear();
    else
      settle(image(), preview, offset, side * width, {
        duration: 170,
        easing: 'cubic-bezier(.22,.64,.22,1)',
      });
  }
  for (const event of [
    'pointerup',
    'pointercancel',
    'lostpointercapture',
  ] as const)
    frame.addEventListener(event, release, { signal });
  function reset() {
    if (last) image().style.transform = '';
    pointer = last = undefined;
    clear();
  }
  signal.addEventListener('abort', clear);
  return { change, reset };
}
