export function navigation(canvas: HTMLElement, signal: AbortSignal) {
  const title = document.querySelector<HTMLElement>('#title')!;
  const link = title.querySelector('a');
  let timer = 0;
  let near = false;
  let touch = false;
  function reveal() {
    clearTimeout(timer);
    title.classList.remove('quiet');
    timer = window.setTimeout(() => title.classList.add('quiet'), 2400);
  }
  window.addEventListener(
    'pointermove',
    (event) => {
      if (event.pointerType !== 'mouse' || event.buttons || canvas.inert)
        return;
      const inside = event.clientX <= 194 && event.clientY <= 64;
      if (inside && !near && !canvas.classList.contains('coasting')) reveal();
      near = inside;
    },
    { signal, passive: true },
  );
  window.addEventListener(
    'pointerdown',
    (event) => {
      touch = event.pointerType === 'touch';
    },
    { signal, passive: true },
  );
  document.addEventListener(
    'click',
    (event) => {
      if (!touch || canvas.inert) return;
      if (
        event.target === canvas ||
        event.target === canvas.firstElementChild ||
        event.target === document.body ||
        event.target === document.documentElement
      )
        reveal();
    },
    { signal },
  );
  document.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Home' || canvas.inert || !link) return;
      event.preventDefault();
      link.focus({ preventScroll: true });
    },
    { signal },
  );
  signal.addEventListener('abort', () => clearTimeout(timer));
  reveal();
  return { title, link, reveal };
}
