import { spatialMove } from '@ui-sdk/core';
import * as Effect from 'effect/Effect';
import type { Photo } from './archive';
import { neighbours } from './collection';
import { field } from './field';
import { navigation } from './navigation';
import { decoded, placeholder } from './placeholder';
import { arcAngle, scales, settings } from './scales';

export interface Media {
  image: (photo: Photo, width: number) => string;
  map: (
    photo: Photo & { lat: number; lon: number },
  ) => Effect.Effect<HTMLCanvasElement | HTMLImageElement, unknown>;
}

function describe(photo: Photo) {
  return [photo.place, photo.date.slice(0, 16).replace('T', ' ')]
    .filter(Boolean)
    .join(' · ');
}

function fit(image: HTMLImageElement, photo: Photo) {
  const { width, height } = image.parentElement!.getBoundingClientRect();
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
  const detail = document.querySelector<HTMLElement>('#detail')!;
  const about = document.querySelector<HTMLElement>('#about');
  const archive = document.querySelector<HTMLElement>('#archive');
  const frame = document.querySelector<HTMLElement>('#frame')!;
  const map = document.querySelector<HTMLElement>('#map')!;
  const related = document.querySelector<HTMLElement>('#related')!;
  const engraving = document.querySelector<HTMLElement>('#scales')!;
  const back = document.querySelector<HTMLButtonElement>('#back')!;
  const phone = matchMedia('(max-width: 800px), (max-height: 570px)');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');

  const controller = new AbortController();
  const { signal } = controller;
  const { title, link, reveal } = navigation(canvas, signal);
  let origin: HTMLButtonElement;
  let current: Photo | undefined;
  let cancelTerrain: (() => void) | undefined;
  let returning: (() => void) | undefined;
  const controls = [map, engraving, related];
  function print(photo: Photo, isRelated: boolean) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.id = photo.id;
    button.style.setProperty('--ratio', `${photo.w}/${photo.h}`);
    const image = new Image();
    image.alt = describe(photo);
    image.draggable = false;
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
    button.onclick = () => {
      if (returning) return;
      if (routes) {
        const path = `/photo/${photo.id}`;
        if (current) history.replaceState(history.state, '', path);
        else history.pushState({ fromCanvas: true }, '', path);
      }
      open(photo, button, !reduced.matches);
    };
    return button;
  }
  const surface = field(
    canvas,
    photos,
    (photo) => print(photo, false),
    media.image,
    signal,
  );
  function instruments(photo: Photo, turn?: KeyframeAnimationOptions) {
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
    related.replaceChildren(
      ...neighbours(photos, photo).map((p) => print(p, true)),
    );
    cancelTerrain?.();
    map.replaceChildren();
    map.removeAttribute('title');
    map.removeAttribute('aria-label');
    map.style.backgroundImage = '';
    map.hidden = photo.lat === null || photo.lon === null;
    if (photo.lat !== null && photo.lon !== null) {
      map.style.backgroundImage = `url("${placeholder(photo.terrainHash)}")`;
      const label = `${photo.lat.toFixed(4)}, ${photo.lon.toFixed(4)}`;
      map.title = `Camera location: ${label} · Elevation: AWS Terrain Tiles`;
      map.setAttribute('aria-label', map.title);
      map.setAttribute('role', 'img');
      cancelTerrain = Effect.runCallback(
        media.map({ ...photo, lat: photo.lat, lon: photo.lon }).pipe(
          Effect.match({
            onFailure: () => {
              if (current === photo && !photo.terrainHash)
                map.textContent = label;
            },
            onSuccess: (terrain) => {
              if (current === photo) map.replaceChildren(terrain);
            },
          }),
        ),
      );
    }
  }
  function open(photo: Photo, source: HTMLButtonElement, animate: boolean) {
    surface.stop();
    returning?.();
    const switching = current !== undefined;
    const thumbnail = source.querySelector('img')!;
    const from = thumbnail.getBoundingClientRect();
    if (!switching) {
      if (routes) document.title = 'Photograph — Mislav Jovanic';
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
    hero.src = thumbnail.currentSrc || placeholder(photo.thumbhash);
    hero.alt = describe(photo);
    frame.replaceChildren(hero);
    const duration = switching ? 300 : 400;
    const timing = { duration, easing: 'cubic-bezier(.22,.64,.22,1)' };
    if (switching)
      engraving.getAnimations().forEach((animation) => animation.cancel());
    instruments(photo, switching && animate ? timing : undefined);
    fit(hero, photo);
    back.focus({ preventScroll: true });
    if (animate) {
      if (!switching)
        canvas.animate(
          { opacity: [1, 0] },
          { duration: 210, easing: 'ease-out' },
        );
      hero.animate(
        [
          { transform: delta(from, hero.getBoundingClientRect()) },
          { transform: 'translate(0px, 0px) scale(1)' },
        ],
        timing,
      );
      for (const element of switching ? [related] : [engraving, related]) {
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
    void decoded(media.image(photo, 1920))
      .then((src) => {
        if (current === photo) hero.src = src;
      })
      .catch(() => {
        if (!hero.naturalWidth) hero.alt = `Unable to load ${describe(photo)}`;
      });
  }
  function close(animate: boolean) {
    if (!current || returning) return;
    cancelTerrain?.();
    const hero = frame.querySelector('img')!;
    const target = surface.button(current);
    const finish = () => {
      current = undefined;
      returning = undefined;
      detail.hidden = true;
      frame.replaceChildren();
      title.hidden = false;
      if (routes) document.title = 'All photos — Mislav Jovanic';
      reveal();
      canvas.inert = false;
      canvas.style.opacity = '';
      origin.style.visibility = '';
      if (target) target.style.visibility = '';
      origin.focus({ preventScroll: true });
    };
    if (!animate || reduced.matches) {
      finish();
      return;
    }
    const start = hero.getBoundingClientRect();
    const end = surface.bounds(current);
    const backdrop = getComputedStyle(canvas).opacity;
    const opacities = controls.map(
      (element) => getComputedStyle(element).opacity,
    );
    for (const element of [hero, canvas, ...controls]) {
      element.getAnimations().forEach((animation) => animation.cancel());
    }
    origin.style.visibility = '';
    if (target) target.style.visibility = 'hidden';
    const duration = 340;
    const backdropFlight = canvas.animate(
      { opacity: [backdrop, '1'] },
      { duration, easing: 'ease-out', fill: 'both' },
    );
    const fades = controls.map((element, i) =>
      element.animate(
        { opacity: [opacities[i]!, '0'] },
        { duration: 120, fill: 'both' },
      ),
    );
    const base = hero.getBoundingClientRect();
    const flight = hero.animate(
      [{ transform: delta(start, base) }, { transform: delta(end, base) }],
      { duration, easing: 'cubic-bezier(.28,.12,.18,1)', fill: 'both' },
    );
    returning = () => {
      flight.onfinish = null;
      flight.cancel();
      backdropFlight.cancel();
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
      else history.replaceState(null, '', '/');
    }
    close(animate);
  }
  back.onclick = () => goBack(true);
  const moveRelated = spatialMove();
  document.addEventListener(
    'keydown',
    (event) => {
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
        fit(frame.querySelector('img')!, current);
      }
    },
    { signal },
  );
  function resetScales() {
    if (current && !returning)
      engraving.innerHTML = scales(current, phone.matches);
  }
  phone.addEventListener('change', resetScales, { signal });
  reduced.addEventListener('change', resetScales, { signal });
  function showAbout(visible: boolean) {
    if (!about || !archive) return;
    surface.stop();
    archive.inert = visible;
    canvas.inert = visible;
    about.hidden = !visible;
    document.title = `${visible ? 'About' : 'All photos'} — Mislav Jovanic`;
    if (visible) about.scrollTop = 0;
    else reveal();
  }
  if (routes) {
    history.scrollRestoration = 'manual';
    link?.addEventListener(
      'click',
      (event) => {
        if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey)
          return;
        event.preventDefault();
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
    const route = () => {
      if (location.pathname === '/about') {
        showAbout(true);
        return;
      }
      if (about && !about.hidden) showAbout(false);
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
      const button = history.state?.fromCanvas
        ? (surface.button(selected) ?? print(selected, false))
        : surface.reveal(selected);
      history.replaceState(history.state, '', `/photo/${selected.id}`);
      open(selected, button, false);
    };
    window.addEventListener('popstate', route, { signal });
    route();
  }
  return () => {
    controller.abort();
    cancelTerrain?.();
    returning?.();
    back.onclick = null;
    canvas.querySelector('#prints')!.replaceChildren();
  };
}
