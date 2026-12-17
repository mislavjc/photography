export function navigation(canvas: HTMLElement, signal: AbortSignal) {
  const title = document.querySelector<HTMLElement>('#title')!;
  const back = title.querySelector<HTMLButtonElement>('#back')!;
  const heading = title.querySelector('h1')!;
  const link = title.querySelector('a')!;
  const edge = title.querySelector('#find') ? 260 : 194;
  let timer = 0;
  let near = false;
  let touch = false;
  function reveal(view: 'home' | 'photo' | 'returning' = 'home') {
    clearTimeout(timer);
    title.classList.remove('quiet');
    back.inert = view !== 'photo';
    heading.inert = view === 'photo';
    link.inert = view !== 'home';
    if (view === 'home' && !signal.aborted)
      timer = window.setTimeout(() => title.classList.add('quiet'), 2400);
  }
  window.addEventListener(
    'pointermove',
    (event) => {
      if (event.pointerType !== 'mouse' || event.buttons || canvas.inert)
        return;
      const inside = event.clientX <= edge && event.clientY <= 64;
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
        event.target === canvas.querySelector('#prints') ||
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
      if (event.key !== 'Home' || canvas.inert) return;
      event.preventDefault();
      link.focus({ preventScroll: true });
    },
    { signal },
  );
  signal.addEventListener('abort', () => clearTimeout(timer));
  reveal();
  return { back, link, reveal };
}
