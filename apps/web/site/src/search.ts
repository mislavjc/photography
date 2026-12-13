import type { Photo } from './archive';
import type { field } from './field';

type Matches = { ids: string[]; previews: string[] };

export function search(
  photos: readonly Photo[],
  surface: ReturnType<typeof field>,
  canvas: HTMLElement,
  reveal: () => void,
  signal: AbortSignal,
) {
  const panel = document.querySelector<HTMLElement>('#search');
  if (!panel) return;
  surface.trackOverlay(panel);
  const title = document.querySelector<HTMLElement>('#title')!;
  const find = title.querySelector<HTMLButtonElement>('#find')!;
  const back = title.querySelector<HTMLButtonElement>('#back')!;
  const heading = title.querySelector('h1 span')!;
  const input = panel.querySelector('input')!;
  const clear = panel.querySelector('button')!;
  const status = panel.querySelector<HTMLElement>('[role=status]')!;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const byId = new Map(photos.map((photo) => [photo.id, photo]));
  let request: { query: string; controller: AbortController } | undefined;
  let warming: Promise<boolean> | undefined;
  let active = false;
  let displayed = '';
  let summary = '';
  let timer = 0;
  let expiry = 0;
  let transition: Animation | undefined;

  function announce(message: string) {
    if (status.textContent !== message) status.textContent = message;
  }

  function cancel() {
    request?.controller.abort();
    request = undefined;
    clearTimeout(timer);
    clearTimeout(expiry);
  }

  function send(
    intent: { query: string } | { warm: true },
    signal: AbortSignal,
    retry = false,
  ) {
    return fetch('/api/search', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(retry && { Prefer: 'wait=2' }),
      },
      body: JSON.stringify(intent),
      signal,
    });
  }

  async function update() {
    const query = input.value.trim();
    if (request?.query === query) return;
    cancel();
    const action = query ? 'Clear' : 'Cancel';
    if (clear.textContent !== action) clear.textContent = action;
    if (!query) {
      displayed = '';
      summary = '';
      announce('');
      surface.filter();
      return;
    }
    if (query === displayed) {
      announce(summary);
      return;
    }
    const controller = new AbortController();
    request = { query, controller };
    if (
      status.textContent !== 'Starting search…' &&
      status.textContent !== 'Still starting…'
    ) {
      announce(summary);
      timer = window.setTimeout(
        () => announce('Searching…'),
        summary ? 900 : 240,
      );
    }
    try {
      const deadline = performance.now() + 50_000;
      let response = await send({ query }, controller.signal);
      if (controller.signal.aborted) return;
      if (response.status === 202) {
        clearTimeout(timer);
        announce('Starting search…');
        timer = window.setTimeout(() => announce('Still starting…'), 8_000);
        expiry = window.setTimeout(() => {
          cancel();
          announce('Search unavailable');
        }, deadline - performance.now());
      }
      let retries = 0;
      while (response.status === 202) {
        if (warming && (await warming)) {
          if (controller.signal.aborted) return;
          warming = undefined;
        } else {
          const delay = retries++ < 4 ? 300 : 700;
          await new Promise((resolve) => setTimeout(resolve, delay));
        }
        if (controller.signal.aborted) return;
        if (performance.now() >= deadline) throw new Error();
        response = await send({ query }, controller.signal, true);
        if (controller.signal.aborted) return;
      }
      if (response.status === 429) {
        const reason = await response.json().catch(() => null);
        if (!controller.signal.aborted)
          announce(
            reason?.limit === 'daily'
              ? 'Daily limit · resets 00:00 UTC'
              : 'Try again later',
          );
        return;
      }
      if (!response.ok) throw new Error();
      const { ids, previews }: Matches = await response.json();
      const results = ids.map((id) => {
        const photo = byId.get(id);
        if (!photo) throw new Error();
        return photo;
      });
      const images = await Promise.all(
        previews.map(async (src) => {
          const image = new Image();
          image.src = `data:image/webp;base64,${src}`;
          try {
            await image.decode();
            return image;
          } catch {
            return undefined;
          }
        }),
      );
      if (controller.signal.aborted) return;
      surface.filter(results, images);
      displayed = query;
      summary = results.length
        ? `${results.length} ${results.length === 1 ? 'photo' : 'photos'}`
        : 'No close matches';
      announce(summary);
    } catch {
      if (!controller.signal.aborted) announce('Search unavailable');
    } finally {
      if (request?.controller === controller) {
        clearTimeout(timer);
        clearTimeout(expiry);
        request = undefined;
      }
    }
  }

  const open = (event?: MouseEvent) => {
    if (canvas.inert) return;
    transition?.cancel();
    if (!active && panel.dataset.prewarm === '1')
      warming = send(
        { warm: true },
        AbortSignal.any?.([signal, AbortSignal.timeout(3_000)]) ?? signal,
      ).then(
        (response) => response.status === 204,
        () => false,
      );
    active = true;
    surface.stop();
    title.hidden = true;
    panel.hidden = false;
    input.focus({ preventScroll: true });
    input.select();
    if (event?.detail && !reduced.matches)
      transition = panel.animate(
        [
          { opacity: 0, transform: 'translateY(-3px)' },
          { opacity: 1, transform: 'none' },
        ],
        { duration: 150, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
      );
  };

  const close = (event?: MouseEvent) => {
    transition?.cancel();
    cancel();
    active = false;
    displayed = input.value = '';
    summary = status.textContent = '';
    clear.textContent = 'Cancel';
    panel.hidden = true;
    if (!event) title.classList.add('quiet');
    title.hidden = false;
    heading.textContent = 'All photos';
    back.setAttribute('aria-label', '← All photos');
    surface.filter();
    if (!event) {
      canvas.focus({ preventScroll: true });
      return;
    }
    reveal();
    if (!event.detail) find.focus({ preventScroll: true });
    else if (!reduced.matches)
      transition = title.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: 110,
        easing: 'ease-out',
      });
  };

  const { userAgentData } = navigator as Navigator & {
    userAgentData?: { platform: string };
  };
  const platform =
    userAgentData?.platform || navigator.platform || navigator.userAgent;
  const hint = find.querySelector('span')!;
  hint.querySelector('kbd')!.textContent = /Mac|iPad|iPhone/i.test(platform)
    ? '⌘'
    : 'Ctrl';
  hint.hidden = false;
  find.addEventListener('click', open, { signal });
  clear.addEventListener('click', close, { signal });
  input.addEventListener(
    'input',
    (event) => {
      if ((event as InputEvent).isComposing) cancel();
      else void update();
    },
    { signal },
  );
  input.addEventListener('compositionend', update, { signal });
  input.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Enter' && !event.isComposing) input.blur();
      if (event.key !== 'Escape' || event.isComposing) event.stopPropagation();
    },
    { signal },
  );
  document.addEventListener(
    'keydown',
    (event) => {
      if (canvas.inert || event.isComposing || event.altKey) return;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        open();
      } else if (active && event.key === 'Escape') {
        event.preventDefault();
        close();
      }
    },
    { signal, capture: true },
  );
  signal.addEventListener('abort', cancel);

  return {
    show(view: 'home' | 'photo' | 'returning') {
      if (!active) return;
      panel.hidden = view !== 'home';
      title.hidden = view !== 'photo';
      if (view !== 'photo') return;
      const label = displayed ? 'Results' : 'All photos';
      heading.textContent = label;
      back.setAttribute('aria-label', `← ${label}`);
      cancel();
      input.value = displayed;
      announce(summary);
      clear.textContent = displayed ? 'Clear' : 'Cancel';
    },
  };
}
