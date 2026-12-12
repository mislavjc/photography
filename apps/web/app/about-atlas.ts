import { html } from 'hono/html';

import { placeholder } from '../site/src/placeholder';

import { bands, cities, compact, hash, radiusKm, total } from './atlas.json';
import world from './atlas.svg';
import { cameras } from './cameras';

export function atlas(hidden = false) {
  const count = total.toLocaleString('en-US');
  const preview = (hash: string) =>
    hidden
      ? html`data-hash="${hash}"`
      : html`style="background-image:url('${placeholder(hash)}')"`;
  return html`
    <section id="about" aria-label="About" ${hidden && html`hidden`}>
      <a id="about-back" href="/" aria-label="← All photos">All photos</a>
      <div class="atlas">
        <header>
          <p>I’m Mislav Jovanic. This is my photo archive.</p>
          <p>${count} geotagged photographs</p>
        </header>
        <div class="preview" ${preview(hash)}>
          <picture>
            ${!hidden &&
            html`<source
              media="(max-width: 440px) and (max-resolution: 2dppx)"
              srcset="${compact}"
            />`}
            <img
              src="${world.src}"
              width="1344"
              height="664"
              loading="${hidden ? 'lazy' : 'eager'}"
              fetchpriority="high"
              alt="World map of ${count} geotagged photographs grouped by region. Warmer bands show more photographs within ${radiusKm} km. Nearby areas overlap."
            />
          </picture>
        </div>
        <div class="atlas-labels">
          ${cities.map(({ name, count, desktopLabel: label }) => {
            if (!label) return null;
            const right = label.align === 'right';
            const offset = label.left + (right ? label.width : 0);
            return html`<span
              style="top:${(label.top / 664) * 100}%;left:${(offset / 1344) *
              100}%;transform:translateX(${right ? -100 : 0}%)"
              >${name} ${count}</span
            >`;
          })}
        </div>
        <div class="atlas-key">
          Photographs within ${radiusKm} km
          <ol>
            ${bands.map(
              ({ color, label }) =>
                html`<li>
                  <span style="background:${color}"></span>${label}
                </li>`,
            )}
          </ol>
        </div>
        <div class="atlas-cities">
          <p>Within ${radiusKm} km of each city</p>
          <dl>
            ${cities.map(
              ({ name, count }) =>
                html`<div>
                  <dt>${name}</dt>
                  <dd>${count}</dd>
                </div>`,
            )}
          </dl>
        </div>
        <div class="equipment">
          ${cameras.map(
            ({ body, prints }) => html`
              <section>
                <div class="examples">
                  ${prints.map(
                    ({ id, hash, alt }) => html`
                      <div class="preview" ${preview(hash)}>
                        <img
                          alt="${alt}"
                          src="/cameras/${id}.webp"
                          fetchpriority="low"
                          loading="lazy"
                          width="168"
                          height="112"
                        />
                      </div>
                    `,
                  )}
                </div>
                <h2>${body}</h2>
              </section>
            `,
          )}
        </div>
      </div>
    </section>
  `;
}
