import { Effect } from 'effect';
import type { Photo } from './archive';
import { layout, neighbours } from './collection';
import { scales, settings } from './scales';

export interface Media {
  image: (photo: Photo, full: boolean) => string;
  map: (
    photo: Photo & { lat: number; lon: number },
  ) => Effect.Effect<HTMLCanvasElement | HTMLImageElement, unknown>;
}

const canvas = document.querySelector<HTMLElement>('#canvas')!;
const prints = document.querySelector<HTMLElement>('#prints')!;
const detail = document.querySelector<HTMLElement>('#detail')!;
const title = document.querySelector<HTMLElement>('#title')!;
const frame = document.querySelector<HTMLElement>('#frame')!;
const map = document.querySelector<HTMLElement>('#map')!;
const related = document.querySelector<HTMLElement>('#related')!;
const engraving = document.querySelector<HTMLElement>('#scales')!;
const back = document.querySelector<HTMLButtonElement>('#back')!;
const phone = matchMedia('(max-width: 800px), (max-height: 570px)');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');

function describe(photo: Photo) {
  return [photo.place, photo.date.slice(0, 16).replace('T', ' ')]
    .filter(Boolean)
    .join(' · ');
}

function dragToPan() {
  let drag: { x: number; y: number; left: number; top: number } | undefined;
  canvas.addEventListener('pointerdown', (event) => {
    if (event.pointerType !== 'mouse' || event.button !== 0) return;
    drag = {
      x: event.clientX,
      y: event.clientY,
      left: canvas.scrollLeft,
      top: canvas.scrollTop,
    };
  });
  canvas.addEventListener('pointermove', (event) => {
    if (!drag || event.pointerType !== 'mouse') return;
    if (!event.buttons) {
      end();
      return;
    }
    const dx = drag.x - event.clientX;
    const dy = drag.y - event.clientY;
    if (Math.hypot(dx, dy) < 4 && !canvas.hasPointerCapture(event.pointerId))
      return;
    canvas.setPointerCapture(event.pointerId);
    canvas.classList.add('dragging');
    canvas.scrollTo(drag.left + dx, drag.top + dy);
  });
  function end() {
    drag = undefined;
    canvas.classList.remove('dragging');
  }
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
  window.addEventListener('blur', end);
}

function fit(image: HTMLImageElement, photo: Photo) {
  const { width, height } = frame.getBoundingClientRect();
  const scale = Math.min(width / photo.w, height / photo.h);
  image.style.width = `${photo.w * scale}px`;
  image.style.height = `${photo.h * scale}px`;
  image.style.left = `${(width - photo.w * scale) / 2}px`;
  image.style.top = `${(height - photo.h * scale) / 2}px`;
}

function delta(from: DOMRect, to: DOMRect) {
  return `translate(${from.x - to.x}px, ${from.y - to.y}px) scale(${from.width / to.width}, ${from.height / to.height})`;
}

export function gallery(
  photos: readonly Photo[],
  media: Media,
  routes = false,
) {
  let origin: HTMLButtonElement;
  let current: Photo | undefined;
  let cancelTerrain: (() => void) | undefined;
  let returning: (() => void) | undefined;
  const controls = [map, engraving, related];
  const buttons = new Map<string, HTMLButtonElement>();
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const image = entry.target as HTMLImageElement;
        image.src = image.dataset.src!;
        observer.unobserve(image);
      }
    },
    { root: canvas, rootMargin: '220px' },
  );
  function print(photo: Photo, isRelated: boolean) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.id = photo.id;
    button.style.setProperty('--ratio', `${photo.w}/${photo.h}`);
    const image = new Image();
    image.alt = describe(photo);
    image.draggable = false;
    if (isRelated) image.src = media.image(photo, false);
    else {
      button.className = 'print';
      image.dataset.src = media.image(photo, false);
      observer.observe(image);
    }
    button.append(image);
    button.onclick = (event) => {
      if (returning) return;
      if (routes) {
        const path = `/photo/${photo.id}`;
        if (current) history.replaceState(history.state, '', path);
        else history.pushState({ fromCanvas: true }, '', path);
      }
      open(photo, button, event.detail > 0 && !reduced.matches);
    };
    return button;
  }
  function arrange() {
    const field = layout(photos, canvas.clientWidth);
    prints.style.width = `${field.width}px`;
    prints.style.height = `${field.height}px`;
    photos.forEach((photo, i) => {
      const { x, y, w, h } = field.prints[i]!;
      const button = buttons.get(photo.id)!;
      Object.assign(button.style, {
        left: `${x}px`,
        top: `${y}px`,
        width: `${w}px`,
        height: `${h}px`,
      });
    });
  }
  for (const photo of photos) {
    const button = print(photo, false);
    buttons.set(photo.id, button);
    prints.append(button);
  }
  arrange();
  dragToPan();
  function instruments(photo: Photo) {
    engraving.innerHTML = scales(photo, phone.matches);
    engraving.setAttribute('role', 'img');
    engraving.setAttribute(
      'aria-label',
      settings(photo)
        .filter(([, value]) => value)
        .map(([unit, value]) =>
          unit === 's' ? `${photo.shutter} seconds` : `${unit} ${value}`,
        )
        .join(', '),
    );
    related.replaceChildren(
      ...neighbours(photos, photo).map((p) => print(p, true)),
    );
    cancelTerrain?.();
    map.replaceChildren();
    map.hidden = photo.lat === null || photo.lon === null;
    if (photo.lat !== null && photo.lon !== null) {
      const label = `${photo.lat.toFixed(4)}, ${photo.lon.toFixed(4)}`;
      map.title = `Camera location: ${label} · Elevation: AWS Terrain Tiles`;
      map.setAttribute('aria-label', map.title);
      map.setAttribute('role', 'img');
      cancelTerrain = Effect.runCallback(
        media.map({ ...photo, lat: photo.lat, lon: photo.lon }).pipe(
          Effect.match({
            onFailure: () => {
              map.textContent = label;
            },
            onSuccess: (terrain) => {
              map.replaceChildren(terrain);
            },
          }),
        ),
      );
    }
  }
  function open(photo: Photo, source: HTMLButtonElement, animate: boolean) {
    returning?.();
    const switching = current !== undefined;
    const thumbnail = source.querySelector('img')!;
    const from = thumbnail.getBoundingClientRect();
    if (!switching) {
      origin = source;
      canvas.inert = true;
      source.style.visibility = 'hidden';
      canvas.style.opacity = '0';
      title.hidden = true;
      detail.hidden = false;
    }
    current = photo;
    detail.scrollTop = 0;
    frame.style.setProperty('--ratio', `${photo.w}/${photo.h}`);
    const hero = new Image();
    hero.src = thumbnail.currentSrc || media.image(photo, false);
    hero.alt = describe(photo);
    frame.replaceChildren(hero);
    instruments(photo);
    fit(hero, photo);
    back.focus({ preventScroll: true });
    const duration = switching ? 300 : 380;
    if (animate) {
      if (!switching)
        canvas.animate(
          { opacity: [1, 0] },
          { duration: 210, easing: 'ease-out' },
        );
      hero.animate(
        [
          { transform: delta(from, hero.getBoundingClientRect()) },
          { transform: 'none' },
        ],
        { duration, easing: 'cubic-bezier(.25,.08,.16,1)' },
      );
      for (const element of controls) {
        element.animate(
          [
            { opacity: 0, transform: 'translateY(5px)' },
            { opacity: 1, transform: 'none' },
          ],
          {
            duration: 170,
            delay: duration - 170,
            fill: 'backwards',
            easing: 'ease-out',
          },
        );
      }
    }
    const full = new Image();
    full.src = media.image(photo, true);
    void full
      .decode()
      .then(() => {
        hero.src = full.src;
      })
      .catch(() => {
        if (!hero.naturalWidth) hero.alt = `Unable to load ${describe(photo)}`;
      });
  }
  function close(animate: boolean) {
    if (!current || returning) return;
    cancelTerrain?.();
    const hero = frame.querySelector('img')!;
    const target = buttons.get(current.id)!;
    const rect = target.getBoundingClientRect();
    const visible =
      rect.left >= 0 &&
      rect.right <= innerWidth &&
      rect.top >= canvas.offsetTop &&
      rect.bottom <= innerHeight;
    const offCanvas = !visible && target !== origin;
    const destination = offCanvas ? origin : target;
    const finish = () => {
      current = undefined;
      returning = undefined;
      detail.hidden = true;
      frame.replaceChildren();
      title.hidden = false;
      canvas.inert = false;
      canvas.style.opacity = '';
      origin.style.visibility = '';
      destination.style.visibility = '';
      origin.focus({ preventScroll: true });
    };
    if (!animate || reduced.matches) {
      finish();
      return;
    }
    const start = hero.getBoundingClientRect();
    const end = destination.getBoundingClientRect();
    for (const element of [hero, canvas, ...controls]) {
      element.getAnimations().forEach((animation) => animation.cancel());
    }
    origin.style.visibility = '';
    if (!offCanvas) destination.style.visibility = 'hidden';
    const options = { duration: 300, easing: 'cubic-bezier(.3,0,.18,1)' };
    canvas.animate({ opacity: [0, 1] }, options);
    const fades = controls.map((element) =>
      element.animate({ opacity: [1, 0] }, { duration: 120, fill: 'forwards' }),
    );
    const base = hero.getBoundingClientRect();
    const flight = hero.animate(
      offCanvas
        ? [{ opacity: 1 }, { opacity: 0 }]
        : [{ transform: delta(start, base) }, { transform: delta(end, base) }],
      options,
    );
    returning = () => {
      flight.onfinish = null;
      flight.cancel();
      fades.forEach((animation) => animation.cancel());
      finish();
    };
    flight.onfinish = returning;
  }
  function goBack(animate: boolean) {
    if (returning || !current) return;
    if (routes) {
      if (history.state?.fromCanvas) history.back();
      else history.replaceState(null, '', '/');
    }
    close(animate);
  }
  back.onclick = (event) => goBack(event.detail > 0);
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') goBack(false);
    if (
      !current ||
      returning ||
      !['ArrowLeft', 'ArrowRight'].includes(event.key)
    )
      return;
    event.preventDefault();
    const index =
      photos.indexOf(current) + (event.key === 'ArrowLeft' ? -1 : 1);
    const next = photos[index];
    if (!next) return;
    if (routes) history.replaceState(history.state, '', `/photo/${next.id}`);
    open(next, buttons.get(next.id)!, false);
  });
  window.addEventListener('resize', () => {
    arrange();
    if (current && !returning) {
      fit(frame.querySelector('img')!, current);
      engraving.innerHTML = scales(current, phone.matches);
    }
  });
  if (routes) {
    history.scrollRestoration = 'manual';
    const route = () => {
      const id = location.pathname.match(
        /^\/(?:photo\/)?([a-f\d-]+)(?:\.jpg)?\/?$/i,
      )?.[1];
      const selected =
        location.pathname === '/random'
          ? photos[Math.floor(Math.random() * photos.length)]
          : photos.find((photo) => photo.id === id);
      if (!selected) {
        close(true);
        if (location.pathname !== '/') history.replaceState(null, '', '/');
        return;
      }
      const button = buttons.get(selected.id)!;
      if (!history.state?.fromCanvas)
        button.scrollIntoView({ block: 'center', inline: 'center' });
      history.replaceState(history.state, '', `/photo/${selected.id}`);
      open(selected, button, false);
    };
    window.addEventListener('popstate', route);
    route();
  }
}
