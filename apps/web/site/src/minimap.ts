import * as Micro from 'effect/Micro';
import type { Photo } from './archive';
import type { Media } from './gallery';
import { placeholder } from './placeholder';
import { project } from './project';
import { height, width } from './terrain';

type Center = ReturnType<typeof project>;

function displacement(from: Center, to: Center) {
  const world = 4096 * 256;
  const raw = from.x - to.x;
  const dx = raw - Math.round(raw / world) * world;
  const dy = from.y - to.y;
  if (Math.abs(dx) > width / 3 || Math.abs(dy) > height / 3) return;
  return `translate(${(100 * dx) / width}%, ${(100 * dy) / height}%)`;
}

export function minimap(
  map: HTMLElement,
  render: Media['map'],
  reduced: MediaQueryList,
) {
  let center: Center | undefined;
  let cancel: (() => void) | undefined;
  let visibility: Animation | undefined;
  const layers = new Map<HTMLElement, Center>();
  const cache = new Map<string, HTMLCanvasElement | HTMLImageElement>();

  function clear() {
    visibility?.cancel();
    visibility = undefined;
    map.hidden = true;
    map.replaceChildren();
    map.style.backgroundImage = '';
    layers.clear();
  }

  function stop() {
    cancel?.();
    cancel = undefined;
    center = undefined;
    visibility?.cancel();
    visibility = undefined;
  }

  function update(photo: Photo, timing?: KeyframeAnimationOptions) {
    const { lat, lon } = photo;
    const previous = center;
    const opacity =
      visibility && !map.hidden ? Number(getComputedStyle(map).opacity) : 1;
    if (lat === null || lon === null) {
      stop();
      map.removeAttribute('title');
      map.removeAttribute('aria-label');
      map.removeAttribute('role');
      if (previous && timing) {
        const fade = map.animate({ opacity: [opacity, 0] }, timing);
        visibility = fade;
        fade.onfinish = () => {
          if (visibility === fade) clear();
        };
      } else clear();
      return;
    }
    const point = project(lat, lon);
    const key = `${point.x},${point.y}`;
    const label = `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
    map.title = `Camera location: ${label} · Elevation: AWS Terrain Tiles`;
    map.setAttribute('aria-label', map.title);
    map.setAttribute('role', 'img');
    const background = `url("${placeholder(photo.terrainHash)}")`;
    map.style.backgroundImage = background;
    if (point.x === previous?.x && point.y === previous.y) {
      map.firstElementChild?.setAttribute('data-location', label);
      return;
    }
    const wasVisible = !map.hidden && visibility?.playState === 'running';
    stop();
    center = point;
    map.hidden = false;
    const layer = document.createElement('div');
    layer.style.backgroundImage = background;
    layer.dataset.location = label;
    map.prepend(layer);
    const offset = previous && displacement(point, previous);
    for (const [old, position] of layers) {
      if (!timing || !previous || layers.size > 3) {
        old.remove();
        layers.delete(old);
        continue;
      }
      const style = getComputedStyle(old);
      const from = { transform: style.transform, opacity: style.opacity };
      old.getAnimations().forEach((motion) => motion.cancel());
      const to = offset && displacement(position, point);
      const fade = old.animate(
        [from, { transform: to ?? from.transform, opacity: 0 }],
        { ...timing, fill: 'forwards' },
      );
      fade.onfinish = () => {
        if (fade.playState !== 'finished') return;
        old.remove();
        layers.delete(old);
      };
    }
    layers.set(layer, point);
    if (timing) {
      if (!previous || wasVisible)
        visibility = map.animate(
          { opacity: [wasVisible ? opacity : 0, 1] },
          timing,
        );
      else if (offset) layer.animate({ transform: [offset, 'none'] }, timing);
    }
    const cached = cache.get(key);
    if (cached) {
      if (!cached.isConnected) layer.append(cached);
      else if (cached instanceof HTMLCanvasElement) {
        const copy = cached.cloneNode() as HTMLCanvasElement;
        copy.getContext('2d')!.drawImage(cached, 0, 0);
        layer.append(copy);
      } else layer.append(cached.cloneNode());
      return;
    }
    const fiber = Micro.runFork(
      render({ ...photo, lat, lon }).pipe(
        Micro.match({
          onFailure: () => {
            if (center === point && !photo.terrainHash)
              layer.textContent = layer.dataset.location!;
          },
          onSuccess: (terrain) => {
            if (center !== point) return;
            cache.set(key, terrain);
            if (cache.size > 6) cache.delete(cache.keys().next().value!);
            layer.replaceChildren(terrain);
            if (!reduced.matches)
              terrain.animate(
                { opacity: [0, 1] },
                { duration: 130, easing: 'ease-out' },
              );
          },
        }),
      ),
    );
    cancel = () => fiber.unsafeInterrupt();
  }
  return { update, stop };
}
