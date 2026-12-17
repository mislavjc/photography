import { spatialMove } from '@ui-sdk/core';
import type * as Micro from 'effect/Micro';
import type { Photo } from './archive';
import { savedCamera } from './camera';
import { neighbours } from './collection';
import { field } from './field';
import { inspection } from './inspection';
import { minimap } from './minimap';
import { navigation } from './navigation';
import { decoded, placeholder } from './placeholder';
import { arcAngle, scales, settings } from './scales';
import { search } from './search';
import { similarity } from './similar';
import { swipe } from './swipe';

const travel = 'cubic-bezier(.28,.12,.18,1)';
const fade = 'cubic-bezier(.215,.61,.355,1)';

function keyboardClick(event: MouseEvent) {
  return event.isTrusted && !event.detail;
}

export interface Media {
  image: (photo: Photo, width: number) => string;
  map: (
    photo: Photo & { lat: number; lon: number },
  ) => Micro.Micro<HTMLCanvasElement | HTMLImageElement, unknown>;
}

function describe(photo: Photo) {
  return [photo.place, photo.date.slice(0, 16).replace('T', ' ')]
    .filter(Boolean)
    .join(' · ');
}

function fit(
  image: HTMLImageElement,
  photo: Photo,
  frame = image.parentElement!,
) {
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

function marks(row: SVGGElement) {
  return new Map(
    Array.from(row.querySelectorAll<SVGElement>('[data-stop]'), (mark) => [
      `${mark.dataset.stop}:${mark.textContent}`,
      mark,
    ]),
  );
}

function hiddenStop(mark: SVGElement, row: SVGGElement, limit: number) {
  const angle =
    (Number(mark.dataset.stop) - Number(row.dataset.center)) *
    Number(row.dataset.step);
  return {
    transform: `rotate(${Math.max(-limit, Math.min(limit, angle))}rad)`,
    opacity: '0',
  };
}

function turnScales(
  svg: SVGSVGElement,
  photo: Photo,
  small: boolean,
  timing: KeyframeAnimationOptions,
) {
  const next = document.createElement('template');
  next.innerHTML = scales(photo, small);
  const limit = arcAngle(small);
  for (const row of svg.querySelectorAll<SVGGElement>('[data-unit]')) {
    const target = next.content.querySelector<SVGGElement>(
      `[data-unit="${row.dataset.unit}"]`,
    );
    if (!target) {
      row.remove();
      continue;
    }
    target.remove();
    if (row.dataset.value === target.dataset.value) continue;
    const running = row.getAnimations({ subtree: true });
    const before = marks(row);
    const after = marks(target);
    const moves = [];
    for (const key of new Set([...before.keys(), ...after.keys()])) {
      const old = before.get(key);
      const dest = after.get(key);
      const mark = old ?? dest!;
      const style = old && (running.length ? getComputedStyle(old) : old.style);
      const from = style
        ? { transform: style.transform, opacity: style.opacity || '1' }
        : hiddenStop(mark, row, limit);
      const to = dest
        ? { transform: dest.style.transform, opacity: '1' }
        : hiddenStop(mark, target, limit);
      const frames =
        mark instanceof SVGTextElement && (!old || !dest)
          ? [from, { opacity: '0', offset: 0.45 }, to]
          : [from, to];
      moves.push({ mark, frames, to });
    }
    running.forEach((animation) => animation.cancel());
    Object.assign(row.dataset, target.dataset);
    const ring = row.querySelector('g')!;
    for (const { mark, frames, to } of moves) {
      if (!mark.isConnected) ring.append(mark);
      Object.assign(mark.style, to);
      const move = mark.animate(frames, timing);
      if (to.opacity === '0') {
        move.onfinish = () => {
          if (mark.style.opacity === '0' && !mark.getAnimations().length)
            mark.remove();
        };
      }
    }
  }
  svg.append(...next.content.querySelectorAll('[data-unit]'));
}

export function gallery(
  photos: readonly Photo[],
  media: Media,
  routes = false,
) {
  const canvas = document.querySelector<HTMLElement>('#canvas')!;
  const detail = document.querySelector<HTMLElement>('#detail, #cover')!;
  const about = document.querySelector<HTMLElement>('#about');
  const archive = document.querySelector<HTMLElement>('#archive');
  const cover = document.querySelector<HTMLImageElement>('#cover img');
  detail.id = 'detail';
  if (cover && !photos.some((photo) => photo.id === cover.dataset.photo)) {
    detail.hidden = true;
    cover.remove();
  }
  const starting = new Map(
    Array.from(
      document.querySelectorAll<HTMLImageElement>('.first-print img'),
      (image) => [image.dataset.photo, image],
    ),
  );
  const frame = document.querySelector<HTMLElement>('#frame')!;
  const map = document.querySelector<HTMLElement>('#map')!;
  const related = document.querySelector<HTMLElement>('#related')!;
  const similar = document.querySelector<HTMLButtonElement>('#similar')!;
  const neighbourhood = similarity(
    photos,
    new URL('../data/similar.json', import.meta.url).href,
  );
  const engraving = document.querySelector<HTMLElement>('#scales')!;
  const phone = matchMedia('(max-width: 800px), (max-height: 570px)');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');

  const controller = new AbortController();
  const { signal } = controller;
  const { back, link, reveal } = navigation(canvas, signal);
  let origin: HTMLButtonElement;
  let originId: string;
  let current: Photo | undefined;
  const relief = minimap(map, media.map, reduced);
  let returning: (() => void) | undefined;
  let sequence: Photo[] = [];
  const controls = [map, engraving, related];
  let saveTimer = 0;
  function remember() {
    clearTimeout(saveTimer);
    saveTimer = 0;
    window.removeEventListener('beforeunload', remember);
    if (location.pathname === '/')
      history.replaceState({ ...history.state, camera: surface.camera }, '');
  }
  function moved() {
    if (location.pathname !== '/' || canvas.inert) return;
    if (!saveTimer)
      window.addEventListener('beforeunload', remember, { signal });
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(remember, 150);
  }
  signal.addEventListener('abort', () => clearTimeout(saveTimer));
  function sharpen(image: HTMLImageElement, photo: Photo) {
    const ratio = devicePixelRatio * (window.visualViewport?.scale ?? 1);
    if (image.naturalWidth >= Math.min(1920, Math.ceil(image.width * ratio)))
      return;
    void decoded(media.image(photo, 1920), 'high')
      .then((src) => {
        if (current === photo && image.src !== media.image(photo, 2560))
          image.src = src;
      })
      .catch(() => {
        if (!image.naturalWidth)
          image.alt = `Unable to load ${describe(photo)}`;
      });
  }
  function select(
    photo: Photo,
    button: HTMLButtonElement,
    shift = 0,
    animate = !reduced.matches,
  ) {
    if (returning) return;
    if (routes) {
      const path = `/photo/${photo.id}`;
      if (current) history.replaceState(history.state, '', path);
      else {
        remember();
        history.pushState(
          { fromCanvas: true, camera: surface.camera, origin: photo.id },
          '',
          path,
        );
      }
    }
    open(photo, button, animate, shift);
  }
  function print(photo: Photo, isRelated: boolean, result?: HTMLImageElement) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.id = photo.id;
    button.style.setProperty('--ratio', `${photo.w}/${photo.h}`);
    const preview = starting.get(photo.id);
    starting.delete(photo.id);
    const image = result ?? (preview?.naturalWidth ? preview : new Image());
    if (result)
      image.onerror = () => {
        image.onerror = null;
        image.src = placeholder(photo.thumbhash);
      };
    image.alt = describe(photo);
    image.draggable = false;
    if (!image.src || (image.complete && !image.naturalWidth))
      image.src = placeholder(photo.thumbhash);
    if (isRelated) {
      void decoded(media.image(photo, 480))
        .then((src) => {
          image.src = src;
        })
        .catch(() => {});
    } else {
      button.className = 'print';
    }
    button.append(image);
    button.onclick = (event) =>
      select(photo, button, 0, !keyboardClick(event) && !reduced.matches);
    return button;
  }
  const surface = field(
    canvas,
    photos,
    (photo, preview) => print(photo, false, preview),
    media.image,
    signal,
    !!cover?.isConnected,
    routes ? savedCamera(history.state?.camera) : undefined,
    routes ? moved : undefined,
  );
  const finder = search(photos, surface, canvas, reveal, signal, {
    image: media.image,
    describe,
    finishReturn: () => returning?.(),
    open(photo, event) {
      const button = surface.button(photo);
      if (button)
        select(photo, button, 0, !keyboardClick(event) && !reduced.matches);
      else select(photo, print(photo, false), 0, false);
    },
  });
  function offerSimilar(photo: Photo) {
    similar.hidden = !neighbourhood.find(photo);
    if (similar.hidden)
      void neighbourhood.load().then(() => {
        if (current === photo && !returning)
          similar.hidden = !neighbourhood.find(photo);
      });
  }
  similar.addEventListener(
    'click',
    (event) => {
      const photo = current;
      const matches = photo && !returning && neighbourhood.find(photo);
      if (!finder || !photo || !matches || zoom.active) return;
      finder.similar(photo, [photo, ...matches]);
      origin.style.visibility = '';
      const button = surface.button(photo);
      if (button) {
        origin = button;
        originId = photo.id;
      }
      goBack(!keyboardClick(event));
    },
    { signal },
  );
  function shortcuts(photo: Photo) {
    const others = neighbours(photos, photo).slice(0, phone.matches ? 3 : 4);
    sequence = phone.matches ? [photo, ...others] : [];
    related.replaceChildren(...others.map((p) => print(p, true)));
  }
  function neighbour(direction: number) {
    if (!current || returning || sequence.length < 2) return;
    const index = sequence.indexOf(current);
    const photo =
      sequence[(index + direction + sequence.length) % sequence.length]!;
    const button = related.querySelector<HTMLButtonElement>(
      `[data-id="${photo.id}"]`,
    );
    if (button) return { photo, button };
  }
  const zoom = inspection(
    frame,
    detail,
    [back.parentElement!, ...controls],
    () => (current && !returning ? media.image(current, 2560) : undefined),
    () => slides.reset(),
    reduced,
    signal,
  );
  const slides = swipe(
    frame,
    () => !zoom.active && !!current && !returning && sequence.length >= 2,
    (direction) => {
      const next = neighbour(direction);
      if (!next) return;
      const image = next.button
        .querySelector('img')!
        .cloneNode() as HTMLImageElement;
      fit(image, next.photo, frame);
      return image;
    },
    (direction, shift) => {
      const next = neighbour(direction);
      if (next) select(next.photo, next.button, shift);
    },
    reduced,
    signal,
  );
  let tap: Touch | undefined;
  related.addEventListener(
    'touchstart',
    (event) => {
      tap =
        phone.matches && event.touches.length === 1
          ? event.touches[0]
          : undefined;
    },
    { signal, passive: true },
  );
  related.addEventListener(
    'touchend',
    (event) => {
      const start = tap;
      tap = undefined;
      const end = event.changedTouches[0];
      if (
        !start ||
        !end ||
        !event.cancelable ||
        start.identifier !== end.identifier ||
        Math.hypot(end.clientX - start.clientX, end.clientY - start.clientY) > 8
      )
        return;
      const button = (event.target as Element).closest('button');
      if (
        !button ||
        !button.contains(document.elementFromPoint(end.clientX, end.clientY))
      )
        return;
      event.preventDefault();
      button.click();
    },
    { signal, passive: false },
  );
  function instruments(photo: Photo, turn?: KeyframeAnimationOptions) {
    const start =
      turn && phone.matches
        ? engraving.getBoundingClientRect().left
        : undefined;
    if (turn)
      turnScales(engraving.querySelector('svg')!, photo, phone.matches, turn);
    else engraving.innerHTML = scales(photo, phone.matches);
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
    relief.update(photo, turn);
    if (start !== undefined) {
      const delta = start - engraving.getBoundingClientRect().left;
      if (delta) engraving.animate({ translate: [`${delta}px`, '0px'] }, turn);
    }
  }
  function open(
    photo: Photo,
    source: HTMLButtonElement,
    animate: boolean,
    shift = 0,
    keyboard = true,
  ) {
    surface.stop();
    zoom.reset();
    returning?.();
    const previous = current;
    const switching = previous !== undefined;
    const mobile = switching && phone.matches;
    const fromRail = mobile && related.contains(source);
    const old = frame.querySelector('img');
    const thumbnail = source.querySelector('img')!;
    const from = thumbnail.getBoundingClientRect();
    const opacity = source.style.opacity || '1';
    if (!switching) {
      if (routes) document.title = 'Photograph — Mislav Jovanic';
      origin = source;
      originId = history.state?.origin ?? photo.id;
      canvas.inert = true;
      finder?.show('photo');
      source.style.visibility = 'hidden';
      canvas.style.opacity = '0';
      reveal('photo');
      detail.hidden = false;
    }
    if (fromRail && sequence.includes(photo)) {
      const replacement = print(previous, true);
      if (old?.naturalWidth) replacement.querySelector('img')!.src = old.src;
      source.replaceWith(replacement);
    } else shortcuts(photo);
    current = photo;
    offerSimilar(photo);
    if (!mobile) detail.scrollTop = 0;
    const hero =
      cover?.isConnected && cover.dataset.photo === photo.id && !switching
        ? cover
        : new Image();
    if (hero !== cover)
      hero.src = thumbnail.currentSrc || placeholder(photo.thumbhash);
    else {
      hero.onerror = () => {
        hero.onerror = null;
        hero.src = placeholder(photo.thumbhash);
      };
      if (hero.complete && !hero.naturalWidth)
        hero.src = placeholder(photo.thumbhash);
    }
    hero.alt = describe(photo);
    frame.setAttribute('aria-description', hero.alt);
    if (hero !== cover) frame.replaceChildren(hero);
    fit(hero, photo);
    if (fromRail && !shift && hero.getBoundingClientRect().bottom <= 0) {
      detail.scrollTop = 0;
      animate = false;
    }
    if (!mobile || !animate) slides.reset();
    const duration = mobile ? (shift ? 200 : 180) : switching ? 300 : 340;
    const timing = { duration, easing: travel };
    if (switching)
      engraving.getAnimations().forEach((animation) => animation.cancel());
    instruments(photo, switching && animate ? timing : undefined);
    const focus: FocusOptions & { focusVisible?: false } = keyboard
      ? { preventScroll: true }
      : { preventScroll: true, focusVisible: false };
    back.focus(focus);
    if (animate && mobile && old) {
      slides.change(hero, old, shift, timing);
    } else if (animate) {
      if (!switching)
        canvas.animate({ opacity: [1, 0, 0], offset: [0, 0.82, 1] }, timing);
      hero.animate(
        [
          { transform: delta(from, hero.getBoundingClientRect()), opacity },
          { opacity: 1, offset: 0.08 },
          { transform: 'translate(0px, 0px) scale(1)', opacity: 1 },
        ],
        timing,
      );
      for (const element of switching ? [related] : [...controls, similar]) {
        element.animate(
          [
            { opacity: 0, transform: 'translateY(5px)' },
            { opacity: 1, transform: 'none' },
          ],
          {
            duration: 170,
            delay: duration - 170,
            fill: 'backwards',
            easing: fade,
          },
        );
      }
    }
    sharpen(hero, photo);
  }
  function close(animate: boolean) {
    if (!current || returning) return;
    const hero = frame.querySelector('img')!;
    const start = hero.getBoundingClientRect();
    const opacity = getComputedStyle(hero).opacity;
    zoom.reset();
    surface.resume();
    if (!origin.isConnected) {
      const source = photos.find((photo) => photo.id === originId);
      if (source) origin = surface.button(source) ?? origin;
    }
    similar.inert = true;
    reveal('returning');
    const panel = finder?.show('returning');
    slides.reset();
    relief.stop();
    const target = surface.button(current);
    const finish = () => {
      current = undefined;
      returning = undefined;
      detail.hidden = true;
      similar.hidden = true;
      similar.inert = false;
      frame.replaceChildren();
      if (routes) document.title = 'All photos — Mislav Jovanic';
      reveal();
      canvas.inert = false;
      finder?.show('home');
      canvas.style.opacity = '';
      origin.style.visibility = '';
      if (target) target.style.visibility = '';
      (origin.isConnected ? origin : canvas).focus({ preventScroll: true });
    };
    const end = surface.bounds(current);
    const backdrop = getComputedStyle(canvas).opacity;
    const departing = [...controls, similar];
    const opacities = departing.map(
      (element) => getComputedStyle(element).opacity,
    );
    for (const element of [hero, canvas, ...departing]) {
      element.getAnimations().forEach((animation) => animation.cancel());
    }
    if (!animate || reduced.matches) {
      finish();
      return;
    }
    origin.style.visibility = '';
    if (target) target.style.visibility = 'hidden';
    const timing = {
      duration: end ? 260 : 170,
      easing: travel,
      fill: 'both',
    } as const;
    const backdropFlight = canvas.animate(
      { opacity: [backdrop, backdrop, '1'] },
      timing,
    );
    const panelFlight = panel?.animate({ opacity: [0, 0, 1] }, timing);
    const fades = departing.map((element, i) =>
      element.animate({ opacity: [opacities[i]!, '0', '0'] }, timing),
    );
    const base = hero.getBoundingClientRect();
    const flight = hero.animate(
      end
        ? [
            { transform: delta(start, base), opacity },
            { transform: delta(end, base), opacity: 1 },
          ]
        : {
            transform: [delta(start, base), delta(start, base)],
            opacity: [opacity, '0', '0'],
          },
      timing,
    );
    returning = () => {
      flight.onfinish = null;
      flight.cancel();
      backdropFlight.cancel();
      panelFlight?.cancel();
      fades.forEach((animation) => animation.cancel());
      finish();
    };
    flight.onfinish = returning;
  }
  function goBack(animate: boolean) {
    if (about && !about.hidden) {
      if (history.state?.fromAbout) history.back();
      else {
        history.replaceState(null, '', '/');
        showAbout(false);
      }
      return;
    }
    if (returning || !current) return;
    if (routes) {
      if (history.state?.fromCanvas) history.back();
      else history.replaceState({ camera: surface.camera }, '', '/');
    }
    close(animate);
  }
  back.onclick = (event) => goBack(!keyboardClick(event));
  const moveRelated = spatialMove();
  document.addEventListener(
    'keydown',
    (event) => {
      if (current && !returning && zoom.key(event)) return;
      if (event.key === 'Escape') goBack(true);
      if (
        !current ||
        returning ||
        event.defaultPrevented ||
        event.altKey ||
        event.metaKey ||
        event.ctrlKey
      )
        return;
      const horizontal =
        event.key === 'ArrowLeft' || event.key === 'ArrowRight';
      const vertical = event.key === 'ArrowUp' || event.key === 'ArrowDown';
      if (
        event.target instanceof HTMLButtonElement &&
        related.contains(event.target) &&
        (event.key === 'Home' ||
          event.key === 'End' ||
          (phone.matches ? horizontal : vertical))
      ) {
        event.preventDefault();
        const items = Array.from(related.querySelectorAll('button'))
          .filter((el) => el.getClientRects().length)
          .map((el) => ({ el, key: el.dataset.id!, props: el.dataset }));
        const from = items.find(({ el }) => el === event.target);
        if (!from) return;
        const key = moveRelated(event, {
          from,
          items,
          rtl: getComputedStyle(related).direction === 'rtl',
        });
        items.find((item) => item.key === key)?.el.focus();
        return;
      }
      if (!horizontal) return;
      event.preventDefault();
      const index =
        photos.indexOf(current) + (event.key === 'ArrowLeft' ? -1 : 1);
      const next = photos[index];
      if (!next) return;
      if (routes) history.replaceState(history.state, '', `/photo/${next.id}`);
      open(next, surface.button(next) ?? print(next, false), false);
    },
    { signal },
  );
  window.addEventListener(
    'resize',
    () => {
      if (current && !returning) {
        const image = frame.querySelector('img')!;
        fit(image, current);
        zoom.resize();
        sharpen(image, current);
      }
    },
    { signal },
  );
  window.visualViewport?.addEventListener(
    'resize',
    () => {
      if (current && !returning && cover?.isConnected) sharpen(cover, current);
    },
    { signal },
  );
  phone.addEventListener(
    'change',
    () => {
      if (current && !returning) {
        slides.reset();
        shortcuts(current);
        engraving.innerHTML = scales(current, phone.matches);
      }
    },
    { signal },
  );
  reduced.addEventListener(
    'change',
    () => {
      if (reduced.matches && current) {
        returning?.();
        canvas.getAnimations().forEach((motion) => motion.finish());
        similar.getAnimations().forEach((motion) => motion.finish());
        detail
          .getAnimations({ subtree: true })
          .forEach((motion) => motion.finish());
      }
    },
    { signal },
  );
  function showAbout(visible: boolean) {
    if (!about || !archive) return;
    surface.stop();
    archive.inert = visible;
    canvas.inert = visible;
    about.hidden = !visible;
    document.title = `${visible ? 'About' : 'All photos'} — Mislav Jovanic`;
    if (visible) {
      about.scrollTop = 0;
      for (const preview of about.querySelectorAll<HTMLElement>(
        '[data-hash]',
      )) {
        preview.style.backgroundImage = `url("${placeholder(preview.dataset.hash)}")`;
        delete preview.dataset.hash;
      }
    } else reveal();
  }
  if (routes) {
    history.scrollRestoration = 'manual';
    link?.addEventListener(
      'click',
      (event) => {
        if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey)
          return;
        event.preventDefault();
        remember();
        history.pushState({ fromAbout: true }, '', '/about');
        showAbout(true);
        about?.querySelector('a')?.focus({ preventScroll: true });
      },
      { signal },
    );
    about?.querySelector('a')?.addEventListener(
      'click',
      (event) => {
        if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey)
          return;
        event.preventDefault();
        goBack(false);
      },
      { signal },
    );
    let loaded = false;
    const route = () => {
      if (location.pathname === '/about') {
        showAbout(true);
        return;
      }
      if (about && !about.hidden) showAbout(false);
      const id = location.pathname
        .match(/^\/(?:photo\/)?([a-f\d-]+)(?:\.jpg)?\/?$/i)?.[1]
        ?.toLowerCase();
      const selected =
        location.pathname === '/random'
          ? photos[Math.floor(Math.random() * photos.length)]
          : photos.find((photo) => photo.id === id);
      if (!selected) {
        close(true);
        if (location.pathname !== '/') history.replaceState(null, '', '/');
        return;
      }
      const button = history.state?.fromCanvas
        ? (surface.button(selected) ?? print(selected, false))
        : surface.reveal(selected);
      history.replaceState(history.state, '', `/photo/${selected.id}`);
      open(selected, button, false, 0, loaded);
    };
    window.addEventListener('popstate', route, { signal });
    route();
    loaded = true;
  }
  return () => {
    controller.abort();
    relief.stop();
    returning?.();
    back.onclick = null;
    canvas.querySelector('#prints')!.replaceChildren();
  };
}
