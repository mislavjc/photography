import type { Photo } from './archive';
import type { field } from './field';

type Matches = { ids: string[]; previews: string[] };

export function search(
  photos: readonly Photo[],
  surface: ReturnType<typeof field>,
  canvas: HTMLElement,
  signal: AbortSignal,
) {
  const panel = document.querySelector<HTMLElement>('#search');
  if (!panel) return;
  const title = document.querySelector<HTMLElement>('#title')!;
  const find = title.querySelector<HTMLButtonElement>('#find')!;
  const back = title.querySelector<HTMLButtonElement>('#back')!;
  const heading = title.querySelector('h1 span')!;
  const input = panel.querySelector('input')!;
  const clear = panel.querySelector('button')!;
  const status = panel.querySelector<HTMLElement>('[role=status]')!;
  const byId = new Map(photos.map((photo) => [photo.id, photo]));
  let request: AbortController | undefined;
  let active = false;
  let displayed = '';
  let summary = '';
  let timer = 0;

  function cancel() {
    request?.abort();
    request = undefined;
    clearTimeout(timer);
  }

  async function update() {
    cancel();
    const query = input.value.trim();
    clear.textContent = query ? 'Clear' : 'Cancel';
    status.textContent = summary;
    if (!query) {
      displayed = '';
      summary = status.textContent = '';
      surface.filter();
      return;
    }
    if (query === displayed) return;
    const controller = new AbortController();
    request = controller;
    timer = window.setTimeout(() => {
      status.textContent = 'Searching…';
    }, 180);
    try {
      const response = await fetch('/api/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query }),
        signal: controller.signal,
      });
      if (!response.ok) throw new Error();
      const { ids, previews }: Matches = await response.json();
      const results = ids.map((id) => {
        const photo = byId.get(id);
        if (!photo) throw new Error();
        return photo;
      });
      const images = previews.map((src) => {
        const image = new Image();
        image.src = `data:image/webp;base64,${src}`;
        return image;
      });
      await Promise.all(images.map((image) => image.decode()));
      if (controller.signal.aborted) return;
      surface.filter(results, images);
      displayed = query;
      summary = results.length
        ? `${results.length} closest`
        : 'No close matches';
      status.textContent = summary;
    } catch {
      if (!controller.signal.aborted) status.textContent = 'Search unavailable';
    } finally {
      if (request === controller) {
        clearTimeout(timer);
        request = undefined;
      }
    }
  }

  const open = () => {
    if (canvas.inert) return;
    active = true;
    surface.stop();
    title.hidden = true;
    panel.hidden = false;
    input.focus({ preventScroll: true });
    input.select();
  };

  const close = () => {
    cancel();
    active = false;
    displayed = input.value = '';
    summary = status.textContent = '';
    clear.textContent = 'Cancel';
    panel.hidden = true;
    title.hidden = false;
    heading.textContent = 'All photos';
    back.setAttribute('aria-label', '← All photos');
    surface.filter();
    find.focus({ preventScroll: true });
  };

  find.querySelector('span')!.textContent = /Mac/.test(navigator.platform)
    ? '⌘ K'
    : 'Ctrl K';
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
      status.textContent = summary;
      clear.textContent = displayed ? 'Clear' : 'Cancel';
    },
  };
}
