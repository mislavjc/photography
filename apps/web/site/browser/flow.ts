import { expect, test, type Page } from '@playwright/test';
import type { Photo } from '../src/archive';

const photos: Photo[] = Array.from({ length: 48 }, (_, i) => ({
  id: `00000000-0000-7c68-b80c-${String(i).padStart(12, '0')}`,
  w: i % 2 ? 600 : 900,
  h: i % 2 ? 900 : 600,
  date: new Date(Date.UTC(2026, 1, 1, 12, i)).toISOString(),
  place: null,
  lat: i === 0 ? null : 37.8,
  lon: i === 0 ? null : -122.48,
  aperture: 8,
  mm: 35,
  shutter: `1/${100 + i}`,
  iso: 500,
}));

test.beforeEach(async ({ page }) => {
  await page.route('**/api/photos', (route) => route.fulfill({ json: photos }));
  await page.route('**/api/terrain/**', (route) =>
    route.fulfill({ status: 503 }),
  );
  await page.route('https://r2.photos.mislavjc.com/variants/**', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="900" height="600"><rect width="100%" height="100%" fill="tan"/></svg>',
    }),
  );
});

test('only the legacy host redirects to the canonical origin', async ({
  request,
}) => {
  const id = photos[0]!.id;
  for (const path of [
    '/',
    `/photo/${id}.jpg?x=1&x=2&empty=`,
    `/${id}.jpg?via=one+two&ref=a%26b%2Fc`,
    '/about/?from=share',
    '/gallery/main.js',
    '/api/photos',
  ]) {
    const response = await request.get(path, {
      headers: { Host: 'photography.mislavjc.com' },
      maxRedirects: 0,
    });
    expect(response.status()).toBe(308);
    expect(response.headers().location).toBe(
      `https://photos.mislavjc.com${path}`,
    );
  }

  for (const host of [
    'photos.mislavjc.com',
    'photography-pr6.mislavjc.workers.dev',
    'photography-preview.vercel.app',
    'preview.photography.mislavjc.com',
    'photography.mislavjc.com.example.org',
    'photography-mislavjc-com',
    'localhost:3186',
  ]) {
    const response = await request.get('/about', {
      headers: { Host: host, 'X-Forwarded-Host': 'photography.mislavjc.com' },
      maxRedirects: 0,
    });
    expect(response.status(), host).toBe(200);
    expect(response.headers().location).toBeUndefined();
  }

  const slash = await request.get('/about/?via=a%26b', { maxRedirects: 0 });
  expect(slash.status()).toBe(308);
  expect(slash.headers().location).toBe('/about?via=a%26b');
});

test('reload preserves this entry’s camera, photo and About without web storage', async ({
  page,
  isMobile,
}) => {
  await page.addInitScript(() => {
    for (const key of ['sessionStorage', 'localStorage']) {
      Object.defineProperty(window, key, {
        get() {
          throw new DOMException('Storage disabled', 'SecurityError');
        },
      });
    }
  });
  await page.goto('/');
  const layer = page.locator('#prints');
  const camera = () => layer.evaluate((el) => el.style.transform);
  const prints = page.locator('.print');
  await prints.first().waitFor();
  await page.keyboard.press('-');
  await expect.poll(camera).toContain('scale(0.8)');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowDown');
  const before = await camera();
  await page.reload();
  await prints.first().waitFor();
  expect(await camera()).toBe(before);

  await prints.nth(1).click();
  const original = page.url();
  await page.locator('#related button').first().click();
  await page.waitForURL((url) => url.href !== original);
  const selected = page.url();
  await page.reload();
  const back = page.getByRole('button', { name: '← All photos' });
  await expect(back).toBeFocused();
  await expect(page).toHaveURL(selected);
  await expect(page.locator('#frame img')).toHaveAttribute(
    'data-photo',
    selected.split('/').pop()!,
  );
  const arrow = (el: Element) => {
    const style = getComputedStyle(el, '::before');
    const { x, y, height } = el.getBoundingClientRect();
    return [style.width, style.height, style.maskImage, x, y, height];
  };
  const icon = await back.evaluate(arrow);
  expect(icon).toEqual([
    '12px',
    '12px',
    expect.stringContaining('data:image/png'),
    isMobile ? 16 : 32,
    isMobile ? 0 : 12,
    44,
  ]);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/');
  await expect(page.locator('#detail')).toBeHidden();
  await prints.first().waitFor();
  await expect.poll(camera).toBe(before);
  await expect(prints.nth(1)).toBeFocused();

  await page.keyboard.press('Home');
  await expect(page.getByRole('link', { name: 'About' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/about');
  await page.reload();
  const link = page.getByRole('link', { name: '← All photos' });
  await expect(link).toBeVisible();
  expect(await link.evaluate(arrow)).toEqual(icon);
  await link.click();
  await expect(page).toHaveURL('/');
  await prints.first().waitFor();
  await expect.poll(camera).toBe(before);

  await page.goto(`/photo/${photos[8]!.id}`);
  await expect(back).toBeFocused();
  await expect(page).toHaveURL(`/photo/${photos[8]!.id}`);
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL('/');
  await expect.poll(camera).toContain('scale(1)');
  const centered = await camera();
  await page.reload();
  await prints.first().waitFor();
  expect(await camera()).toBe(centered);
});

test('pan, open, change photo and return to the same position', async ({
  page,
  isMobile,
}) => {
  await page.goto('/');
  const field = page.locator('#canvas');
  await expect(page.locator('.print')).toHaveCount(photos.length);
  const position = () =>
    field.evaluate((node) => [node.scrollLeft, node.scrollTop]);
  await field.evaluate((el) => el.scrollTo(50, 60));
  const before = await position();
  expect(before).toEqual([50, 60]);
  const print = page.locator('.print').nth(2);
  if (isMobile) {
    const { x, y, width, height } = (await print.boundingBox())!;
    await page.touchscreen.tap(x + width / 2, y + height - 8);
  } else await print.click();
  await expect(page).toHaveURL(`/photo/${photos[2]!.id}`);
  await expect(page.locator('#scales')).toHaveAccessibleName(/1\/102 seconds/);
  await expect(page.locator('#map')).toHaveText('37.8000, -122.4800');
  const related = page.locator('#related button').first();
  await expect(related).toBeVisible();
  if (isMobile) await related.tap();
  else await related.click();
  await expect(page.locator('#scales')).not.toHaveAccessibleName(
    /1\/102 seconds/,
  );
  await page.getByRole('button', { name: '← All photos' }).click();
  await expect(page).toHaveURL('/');
  await expect(page.locator('#detail')).toBeHidden();
  expect(await position()).toEqual(before);
});

test('navigate visible related prints by keyboard and return focus to the original print', async ({
  page,
  isMobile,
}) => {
  await page.goto('/');
  const origin = page.locator('.print').first();
  await origin.focus();
  await page.keyboard.press('Enter');
  const back = page.locator('#back');
  await expect(back).toBeFocused();
  const prints = page.locator('#related button:visible');
  await expect(prints).toHaveCount(isMobile ? 3 : 4);
  const next = isMobile ? 'ArrowRight' : 'ArrowDown';
  const previous = isMobile ? 'ArrowLeft' : 'ArrowUp';
  const detail = page.url();
  await page.keyboard.press('Tab');
  await expect(prints.first()).toBeFocused();
  await page.keyboard.press(next);
  await expect(prints.nth(1)).toBeFocused();
  await page.keyboard.press(previous);
  await expect(prints.first()).toBeFocused();
  await page.keyboard.press('End');
  await expect(prints.last()).toBeFocused();
  await page.keyboard.press(next);
  await expect(prints.last()).toBeFocused();
  await page.keyboard.press('Home');
  await expect(prints.first()).toBeFocused();
  await page.keyboard.press(previous);
  await expect(prints.first()).toBeFocused();
  await page.keyboard.press(next);
  await expect(page).toHaveURL(detail);
  const selected = await prints.nth(1).getAttribute('data-id');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(`/photo/${selected}`);
  await expect(back).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(origin).toBeFocused();
  await expect(page).toHaveURL('/');
});

test('home and direct photograph links identify the right social card', async ({
  page,
}) => {
  const id = photos[1]!.id;
  for (const route of ['/', `/photo/${id}`, `/${id}.jpg`]) {
    await page.goto(route);
    const home = route === '/';
    const title = `${home ? 'All photos' : 'Photograph'} — Mislav Jovanic`;
    const image = `https://photos.mislavjc.com/${home ? 'og-home.png' : `og/${id}`}`;
    for (const [key, prefix] of [
      ['property', 'og'],
      ['name', 'twitter'],
    ]) {
      await expect(
        page.locator(`meta[${key}="${prefix}:title"]`),
      ).toHaveAttribute('content', title);
      await expect(
        page.locator(`meta[${key}="${prefix}:image"]`),
      ).toHaveAttribute('content', image);
    }
    await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute(
      'content',
      'summary_large_image',
    );
    await expect(page).toHaveTitle(title);
    if (!home) {
      await expect(page.locator('#detail')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page).toHaveTitle('All photos — Mislav Jovanic');
    }
  }
});

test('legacy URLs, keyboard, reduced motion and missing GPS', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/photo/${photos[0]!.id}.jpg`);
  await expect(page.locator('#detail')).toBeVisible();
  await expect(page.locator('#map')).toBeHidden();
  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(`/photo/${photos[1]!.id}`);
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL('/');
  await page.locator('.print').first().click();
  await expect(page.locator('#detail')).toBeVisible();
  expect(
    await page
      .locator('#frame img')
      .evaluate((img) => img.getAnimations().length),
  ).toBe(0);
  await page.goBack();
  await expect(page.locator('#detail')).toBeHidden();
});

test('move a large field, zoom at a print and restore the exact view', async ({
  page,
  isMobile,
}) => {
  const archive = Array.from({ length: 3262 }, (_, i) => ({
    ...photos[i % photos.length]!,
    id: `00000000-0000-7c68-b80c-${String(i).padStart(12, '0')}`,
  }));
  await page.route('**/api/photos', (route) =>
    route.fulfill({ json: archive }),
  );
  await page.goto('/');
  const layer = page.locator('#prints');
  const pose = () => layer.evaluate((el) => el.style.transform);
  const prints = page.locator('.print');
  await prints.first().waitFor();
  const home = await pose();
  expect(await prints.count()).toBeLessThan(65);
  const bounds = (await prints.nth(1).boundingBox())!;
  const x = bounds.x + bounds.width / 2;
  const y = bounds.y + bounds.height / 2;
  const top = (await layer.boundingBox())!.y;
  if (isMobile) {
    const input = await page.context().newCDPSession(page);
    const touch = (
      type: 'touchStart' | 'touchMove' | 'touchEnd',
      ...xs: number[]
    ) =>
      input.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: xs.map((left, id) => ({ x: left, y, id })),
      });
    await touch('touchStart', x - 20);
    await touch('touchStart', x - 20, x + 20);
    await touch('touchMove', x - 40, x + 40);
    await touch('touchEnd');
  } else {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 60, y - 30, { steps: 4 });
    await page.waitForTimeout(110);
    await page.mouse.up();
    await expect.poll(pose).toContain('translate3d(-60px, -30px');
    await page.mouse.wheel(60, 40);
    await expect.poll(pose).toContain('translate3d(-120px, -70px');
    await page.keyboard.press('0');
    await expect.poll(pose).toBe(home);
    await page.mouse.move(x, y);
    await page.mouse.wheel(0, -100);
    await expect
      .poll(
        async () => (await prints.nth(1).boundingBox())!.width / bounds.width,
      )
      .toBeCloseTo(Math.exp(0.2), 4);
  }
  await expect.poll(pose).not.toBe(home);
  await expect(page.locator('#detail')).toBeHidden();
  const before = await pose();
  const print = page.locator(`[data-id="${archive[1]!.id}"]`);
  const box = (await print.boundingBox())!;
  expect(box.width / bounds.width).toBeCloseTo(isMobile ? 2 : Math.exp(0.2), 3);
  expect(box.x + box.width / 2).toBeCloseTo(x, 2);
  expect(box.y + box.height / 2 - top).toBeCloseTo(y - top, 2);
  if (isMobile) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
  await expect(page.locator('#detail')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await page.goBack();
  await expect(page.locator('#detail')).toBeHidden();
  expect(await pose()).toBe(before);
  await page.keyboard.press('0');
  await expect.poll(pose).toBe(home);
  await page.keyboard.press('=');
  await expect.poll(pose).toContain('scale(1.25)');
  await page.keyboard.press('-');
  await expect.poll(pose).toBe(home);
});

test('a new contact interrupts settling, and reduced motion skips it', async ({
  page,
  isMobile,
}) => {
  await page.goto('/');
  await page.locator('.print').first().waitFor();
  const layer = page.locator('#prints');
  const samples = () =>
    layer.evaluate((el) => {
      const matrix = new DOMMatrix(el.style.transform);
      return [matrix.e, matrix.f, matrix.a];
    });
  const input = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x?: number) =>
    input.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: x === undefined ? [] : [{ x, y: 340 }],
    });
  const flick = async () => {
    await touch('touchStart', 300);
    await touch('touchMove', 250);
    await touch('touchMove', 200);
    await touch('touchEnd');
  };
  if (isMobile) {
    await flick();
    await expect.poll(async () => (await samples())[0]).toBeLessThan(-100);
    await touch('touchStart', 185);
  } else {
    await page.mouse.move(620, 380);
    await page.mouse.wheel(0, -100);
    await page.waitForFunction(() => {
      const matrix = new DOMMatrix(
        document.querySelector<HTMLElement>('#prints')!.style.transform,
      );
      return matrix.a > 1 && matrix.a < Math.exp(0.2);
    });
    await page.mouse.down();
  }
  const interrupted = await samples();
  await page.waitForTimeout(270);
  expect(await samples()).toEqual(interrupted);
  if (isMobile) {
    await touch('touchMove', 170);
    await touch('touchEnd');
  } else {
    await page.mouse.move(590, 380);
    await page.mouse.up();
  }
  await expect(page.locator('#detail')).toBeHidden();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.keyboard.press('0');
  await expect.poll(samples).toEqual([0, 0, 1]);
  if (isMobile) {
    await flick();
    await expect.poll(samples).toEqual([-100, 0, 1]);
  } else {
    await page.mouse.wheel(0, -100);
    await expect
      .poll(async () => (await samples())[2])
      .toBeCloseTo(Math.exp(0.2), 4);
  }
  const final = await samples();
  await page.waitForTimeout(270);
  expect(await samples()).toEqual(final);
});

test('zoom reversals keep the print under the cursor or fingers', async ({
  page,
  isMobile,
}) => {
  await page.goto('/');
  const print = page.locator('.print').nth(1);
  const bounds = (await print.boundingBox())!;
  const x = bounds.x + bounds.width / 2;
  const y = bounds.y + bounds.height / 2;
  if (isMobile) {
    const input = await page.context().newCDPSession(page);
    for (const [i, radius] of [16, 24, 16, 12, 16].entries()) {
      await input.send('Input.dispatchTouchEvent', {
        type: i === 0 ? 'touchStart' : 'touchMove',
        touchPoints: [
          { x: x - radius, y, id: 0 },
          { x: x + radius, y, id: 1 },
        ],
      });
      await expect
        .poll(async () => (await print.boundingBox())!.width)
        .toBeCloseTo((bounds.width * radius) / 16, 2);
      const box = (await print.boundingBox())!;
      expect(box.x + box.width / 2).toBeCloseTo(x, 2);
      expect(box.y + box.height / 2).toBeCloseTo(y, 2);
    }
    await input.send('Input.dispatchTouchEvent', {
      type: 'touchEnd',
      touchPoints: [],
    });
    await expect(page.locator('#detail')).toBeHidden();
    return;
  }
  await page.mouse.move(x, y);
  await page.mouse.wheel(0, -100);
  await page.waitForFunction((width) => {
    const w = document
      .querySelectorAll('.print')[1]!
      .getBoundingClientRect().width;
    return w > width * 1.03 && w < width * 1.22;
  }, bounds.width);
  await page.mouse.wheel(0, 100);
  const samples = await print.evaluate(async (button) => {
    const frames = [];
    for (let i = 0; i < 24; i++) {
      await new Promise(requestAnimationFrame);
      const r = button.getBoundingClientRect();
      frames.push({ x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width });
    }
    return frames;
  });
  expect(samples[0]!.w).toBeGreaterThan(bounds.width);
  for (const [i, frame] of samples.entries()) {
    expect(frame.x).toBeCloseTo(x, 2);
    expect(frame.y).toBeCloseTo(y, 2);
    if (i) expect(frame.w).toBeLessThanOrEqual(samples[i - 1]!.w + 0.01);
  }
  expect(samples.at(-1)!.w).toBeCloseTo(bounds.width, 2);
});

test('the detail photo grows from and lands on its panned print', async ({
  page,
  isMobile,
}) => {
  await page.goto('/');
  const layer = page.locator('#prints');
  const print = page.locator('.print').nth(1);
  const hero = page.locator('#frame img');
  await print.waitFor();
  await page.evaluate(() => {
    document.addEventListener('click', () => {
      document.querySelector('#frame img')?.getAnimations()[0]?.pause();
    });
  });
  const origin = (await print.boundingBox())!;
  for (const zoom of [0.64, 1, 1.5625]) {
    await page.keyboard.press('0');
    await page.keyboard.press('ArrowDown');
    if (zoom !== 1) {
      const key = zoom > 1 ? '=' : '-';
      await page.keyboard.press(key);
      await page.keyboard.press(key);
    }
    await expect
      .poll(() => layer.evaluate((el) => new DOMMatrix(el.style.transform).a))
      .toBeCloseTo(zoom, 5);
    const before = await layer.evaluate((el) => el.style.transform);
    const visible = await page.locator('.print').evaluateAll((items) => {
      const print = items.find((item) => {
        const r = item.getBoundingClientRect();
        return (
          r.left > 0 &&
          r.top > 70 &&
          r.right < innerWidth &&
          r.bottom < innerHeight
        );
      })!;
      const r = print.getBoundingClientRect();
      return [r.x, r.y, r.width, r.height] as const;
    });
    const [left, top, width, height] = visible;
    expect(Math.max(width, height)).toBeCloseTo(
      Math.max(origin.width, origin.height) * zoom,
      2,
    );
    if (isMobile)
      await page.touchscreen.tap(left + width / 2, top + height / 2);
    else await page.mouse.click(left + width / 2, top + height / 2);
    const sample = (progress: number) =>
      hero.evaluate((img, fraction) => {
        const animation = img.getAnimations()[0]!;
        animation.pause();
        animation.currentTime =
          Number(animation.effect!.getTiming().duration) * fraction;
        const r = img.getBoundingClientRect();
        return [r.x, r.y, r.width, r.height];
      }, progress);
    const start = await sample(0);
    const middle = await sample(0.5);
    const full = await sample(1);
    expect(middle[2]).toBeGreaterThan(width);
    expect(middle[2]).toBeLessThan(full[2]!);
    await page.locator('#back').click();
    await expect(page).toHaveURL('/');
    const returning = await sample(0);
    const end = await sample(1);
    for (const [i, coordinate] of visible.entries()) {
      expect(start[i]).toBeCloseTo(coordinate, 2);
      expect(returning[i]).toBeCloseTo(full[i]!, 2);
      expect(end[i]).toBeCloseTo(coordinate, 2);
    }
    await hero.evaluate((img) => img.getAnimations()[0]?.finish());
    await expect(page.locator('#detail')).toBeHidden();
    expect(await layer.evaluate((el) => el.style.transform)).toBe(before);
  }
});

test('a flick coasts, grabbing stops it without a click, and a held drag stays put', async ({
  page,
  isMobile,
}) => {
  await page.goto('/');
  const field = page.locator('#canvas');
  const layer = page.locator('#prints');
  await page.locator('.print').first().waitFor();
  const x = () => layer.evaluate((el) => new DOMMatrix(el.style.transform).e);
  const input = await page.context().newCDPSession(page);
  const point = (type: 'touchStart' | 'touchMove' | 'touchEnd', left: number) =>
    input.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: type === 'touchEnd' ? [] : [{ x: left, y: 330 }],
    });
  const drag = async (hold: number) => {
    if (isMobile) await point('touchStart', 310);
    else {
      await page.mouse.move(310, 330);
      await page.mouse.down();
    }
    for (const left of [270, 230, 190, 150]) {
      if (isMobile) await point('touchMove', left);
      else await page.mouse.move(left, 330);
    }
    if (hold) await page.waitForTimeout(hold);
    if (isMobile) await point('touchEnd', 150);
    else await page.mouse.up();
  };
  await drag(0);
  await expect(field).toHaveClass(/coasting/);
  await expect.poll(x).toBeLessThan(-240);
  const [left, top] = await page.locator('.print').evaluateAll((prints) => {
    const r = prints
      .map((p) => p.getBoundingClientRect())
      .find(
        (r) =>
          r.left > 5 &&
          r.right < innerWidth &&
          r.top > 75 &&
          r.bottom < innerHeight,
      )!;
    return [r.x + r.width / 2, r.y + r.height / 2] as const;
  });
  if (isMobile) await page.touchscreen.tap(left, top);
  else await page.mouse.click(left, top);
  await expect(field).not.toHaveClass(/coasting/);
  const caught = await x();
  await page.waitForTimeout(170);
  expect(await x()).toBe(caught);
  await expect(page.locator('#detail')).toBeHidden();
  await page.keyboard.press('0');
  await expect.poll(x).toBe(0);
  await drag(125);
  await page.waitForTimeout(160);
  expect(await x()).toBe(-160);
  await expect(field).not.toHaveClass(/coasting/);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.keyboard.press('0');
  await expect.poll(x).toBe(0);
  await drag(0);
  await page.waitForTimeout(160);
  expect(await x()).toBe(-160);
  await expect(field).not.toHaveClass(/coasting/);
});

test('search advertises the platform shortcut and keeps touch navigation quiet', async ({
  page,
  isMobile,
}) => {
  await page.addInitScript(() => {
    const [platform, hint] = location.search.slice(1).split(',');
    Object.defineProperties(navigator, {
      platform: { value: platform },
      userAgentData: { value: hint ? { platform: hint } : undefined },
    });
  });
  const find = page.getByRole('button', { name: 'Search', exact: true });
  const input = page.getByRole('searchbox');
  const keys = find.locator('kbd');
  if (isMobile) {
    await page.goto('/?iPhone');
    await page.locator('.print').first().waitFor();
    await expect(keys.first()).toBeHidden();
    await find.tap();
    await expect(input).toBeFocused();
    return;
  }
  for (const [platform, modifier, shortcut] of [
    [',macOS', '⌘', 'Meta+k'],
    ['Win32,Windows', 'Ctrl', 'Control+k'],
    ['MacIntel', '⌘', 'Meta+k'],
    ['Linux', 'Ctrl', 'Control+k'],
  ] as const) {
    await page.goto(`/?${platform}`);
    await expect(keys).toHaveText([modifier, 'K']);
    await expect(keys.first()).toBeVisible();
    await page.keyboard.press(shortcut);
    await expect(input).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator('#canvas')).toBeFocused();
    await expect(page.locator('#title')).toHaveCSS('opacity', '0');
  }
});

test('search ranks live, stays on return from a related photo and restores the archive', async ({
  page,
  isMobile,
}) => {
  const order = [8, 21, 13, 6, 7].map((i) => photos[i]!.id);
  await page.route('**/api/search', (route) =>
    route.fulfill({ json: { ids: order, previews: [] } }),
  );
  await page.goto('/');
  const first = page.locator('.print').first();
  await first.waitFor();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('-');
  const pose = () =>
    page.locator('#prints').evaluate((el) => el.style.transform);
  await expect.poll(pose).toContain('scale(0.8)');
  const original = await pose();
  if (isMobile) await page.getByRole('button', { name: 'Search' }).tap();
  else await page.keyboard.press('Control+k');
  const input = page.getByRole('searchbox');
  await expect(input).toBeFocused();
  await input.fill('a street after rain');
  await expect(first).toHaveAttribute('data-id', order[0]!);
  const results = await pose();
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowRight');
  const typed = page.waitForResponse('**/api/search');
  await page.keyboard.press('0');
  await typed;
  await expect(input).toHaveValue('a0 street after rain');
  expect(await pose()).toEqual(results);
  await page.keyboard.press('Tab');
  await page.keyboard.press('ArrowUp');
  const panned = await pose();
  expect(panned).not.toEqual(results);
  await first.click();
  await expect(page).toHaveURL(`/photo/${order[0]}`);
  await expect(input).toBeHidden();
  const back = page.getByRole('button', { name: '← Results' });
  await expect(back).toBeFocused();
  await page.locator('#related button').first().click();
  await page.keyboard.press('Escape');
  await expect(input).toBeVisible();
  await expect(input).toHaveValue('a0 street after rain');
  await expect(first).toHaveAttribute('data-id', order[0]!);
  expect(await pose()).toEqual(panned);
  await page.keyboard.press('Escape');
  await expect(input).toBeHidden();
  expect(await pose()).toEqual(original);
  await expect(first).toHaveAttribute('data-id', photos[0]!.id);
});

test('search retargets visible prints mid-flight and restores the exact archive', async ({
  page,
}) => {
  await page.clock.install();
  const sets = [
    [2, 1, 8],
    [8, 2, 6],
    [1, 6, 2],
  ];
  await page.route('**/api/search', (route) => {
    const { query } = route.request().postDataJSON();
    return route.fulfill({
      json: {
        ids: sets[Number(query)]!.map((i) => photos[i]!.id),
        previews: [],
      },
    });
  });
  await page.goto('/');
  await page.locator('.print').first().waitFor();
  await page.keyboard.press('-');
  const prints = page.locator('#prints');
  const pose = () => prints.evaluate((el) => el.style.transform);
  await expect.poll(pose).toContain('scale(0.8)');
  const original = await pose();
  const shared = page.locator(`.print[data-id="${photos[2]!.id}"]`);
  const origin = (await shared.boundingBox())!;
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
  await page.keyboard.press('Control+k');
  const input = page.getByRole('searchbox');
  const set = async (i: number) => {
    await input.fill(String(i));
    await expect(prints.locator('.print').first()).toHaveAttribute(
      'data-id',
      photos[sets[i]![0]!]!.id,
    );
  };
  const check = async (rect: typeof origin) => {
    const now = (await shared.boundingBox())!;
    for (const k of ['x', 'y', 'width', 'height'] as const)
      expect(now[k]).toBeCloseTo(rect[k], 1);
    expect(await shared.evaluate((el) => el.style.transform)).toContain(
      'translate',
    );
  };
  await set(0);
  await check(origin);
  await page.clock.runFor(65);
  const halfway = (await shared.boundingBox())!;
  expect(halfway.x).not.toBeCloseTo(origin.x);
  await set(1);
  await check(halfway);
  const incoming = page.locator(`.print[data-id="${photos[6]!.id}"]`);
  const opacity = () =>
    incoming.evaluate((el) => Number(getComputedStyle(el).opacity));
  expect(await opacity()).toBeGreaterThan(0);
  await page.clock.runFor(50);
  const interrupted = (await shared.boundingBox())!;
  const midOpacity = await opacity();
  expect(midOpacity).toBeLessThan(1);
  await set(2);
  await check(interrupted);
  expect(await opacity()).toBeCloseTo(midOpacity);
  const exits = page.locator('#canvas > [inert]');
  await expect(exits).toHaveCount(1);
  await expect(exits).toHaveCSS('pointer-events', 'none');
  await page.clock.runFor(138);
  await expect(exits).toHaveCount(0);
  const returning = (await shared.boundingBox())!;
  await page.keyboard.press('Escape');
  await check(returning);
  expect(await pose()).toEqual(original);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect.poll(() => shared.boundingBox()).toEqual(origin);
  await expect(exits).toHaveCount(0);
  expect(await shared.evaluate((el) => el.style.transform)).toBe('');
});

test('crossing ranks and interrupted exits never expose two prints in one place', async ({
  page,
}) => {
  await page.clock.install();
  const orders = [
    [0, 1, 2, 3, 4, 5, 6, 7, 8],
    [8, 7, 6, 5, 4, 3, 2, 10, 11],
    [4, 5, 2, 6, 10, 8, 1, 3, 12],
  ];
  await page.route('**/api/search', (route) => {
    const { query } = route.request().postDataJSON();
    const ids = orders[Number(query)]!.map((index) => photos[index]!.id);
    return route.fulfill({ json: { ids, previews: [] } });
  });
  await page.goto('/');
  await page.locator('.print').first().waitFor();
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
  await page.keyboard.press('Control+k');
  const check = async (frames: number) => {
    for (let frame = 0; frame < frames; frame++) {
      const collisions = await page.locator('#canvas').evaluate((canvas) => {
        const prints = Array.from(canvas.querySelectorAll('.print, .departing'))
          .filter((el) => Number(getComputedStyle(el).opacity) > 0)
          .map((el) => el.getBoundingClientRect());
        return prints.some((a, i) =>
          prints
            .slice(i + 1)
            .some(
              (b) =>
                Math.min(a.right, b.right, innerWidth) -
                  Math.max(a.left, b.left, 0) >
                  0.5 &&
                Math.min(a.bottom, b.bottom, innerHeight) -
                  Math.max(a.top, b.top, 0) >
                  0.5,
            ),
        );
      });
      expect(collisions).toBe(false);
      await page.clock.runFor(16);
    }
  };
  for (const [i, order] of orders.entries()) {
    await page.getByRole('searchbox').fill(String(i));
    await expect(page.locator('.print').first()).toHaveAttribute(
      'data-id',
      photos[order[0]!]!.id,
    );
    await check(i === 1 ? 5 : 13);
  }
  await page.keyboard.press('Escape');
  await check(13);
  await expect(page.locator('.departures')).toHaveCount(0);
});

test('search keeps controls still and restores mounted prints without motion', async ({
  page,
  isMobile,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/api/search', (route) => {
    const { query } = route.request().postDataJSON();
    const ids = photos.slice(0, query === 'tram' ? 12 : 1).map((p) => p.id);
    return route.fulfill({ json: { ids, previews: [] } });
  });
  await page.goto('/');
  const original = await page.locator('.print').first().elementHandle();
  const find = page.getByRole('button', { name: 'Search' });
  const typography = (el: Element) => {
    const style = getComputedStyle(el);
    const scale =
      style.transform === 'none' ? 1 : new DOMMatrix(style.transform).a;
    return [
      style.fontFamily,
      style.fontWeight,
      parseFloat(style.fontSize) * scale,
      parseFloat(style.lineHeight) * scale,
    ];
  };
  const navigationFont = await find.evaluate(typography);
  expect(await page.locator('#about-back').evaluate(typography)).toEqual(
    navigationFont,
  );
  if (isMobile) await find.tap();
  else await find.click();
  const input = page.getByRole('searchbox');
  const status = page.locator('#search [role=status]');
  await expect(input).toBeFocused();
  expect(
    await page.locator('#search').evaluate((el) => el.getAnimations().length),
  ).toBe(0);
  const field = await input.boundingBox();
  const button = page.locator('#search button');
  for (const control of [input, status, button])
    expect(await control.evaluate(typography)).toEqual(navigationFont);
  await expect(status).toHaveCSS('font-variant-numeric', 'tabular-nums');
  expect(field?.height).toBeCloseTo(44, 1);
  const position = await button.boundingBox();
  expect(position?.height).toBeGreaterThanOrEqual(44);
  expect(position?.width).toBeGreaterThanOrEqual(44);
  await input.fill('tram');
  await expect(status).toHaveText('12 photos');
  await input.fill('rainy tram');
  await expect(status).toHaveText('1 photo');
  expect(await input.boundingBox()).toEqual(field);
  expect(await button.boundingBox()).toEqual(position);
  if (isMobile) await button.tap();
  else await button.click();
  await expect(input).toBeHidden();
  expect(await original?.evaluate((el) => el.isConnected)).toBe(true);
  await page.keyboard.press('Control+k');
  await expect(input).toBeFocused();
  await page.mouse.move(174, 33);
  await page.keyboard.press('Escape');
  await expect(page.locator('#canvas')).toBeFocused();
  const title = page.locator('#title');
  await expect(title).toHaveCSS('opacity', '0');
  await page.mouse.move(173, 33);
  await expect(title).toHaveCSS('opacity', '0');
  await page.keyboard.press('Shift+Tab');
  await expect(find).toBeFocused();
  await expect(title).toHaveCSS('opacity', '1');
  await page.keyboard.press('Control+k');
  await page.keyboard.press('Escape');
  await expect(title).toHaveCSS('opacity', '0');
  if (isMobile) await page.touchscreen.tap(3, 190);
  else {
    await page.mouse.move(320, 160);
    await page.mouse.move(210, 33);
  }
  await expect(title).toHaveCSS('opacity', '1');
});

test('search fades the top edge only while prints cross the controls', async ({
  page,
}) => {
  await page.route('**/api/search', (route) =>
    route.fulfill({
      json: { ids: photos.map((photo) => photo.id), previews: [] },
    }),
  );
  await page.goto('/');
  await page.locator('.print').first().waitFor();
  await page.keyboard.press('Control+k');
  await page.getByRole('searchbox').fill('sunrise');
  const panel = page.locator('#search');
  const opacity = () =>
    panel.evaluate((el) => getComputedStyle(el, '::before').opacity);
  await expect(panel.getByRole('status')).toHaveText('48 photos');
  await expect(panel).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect.poll(opacity).toBe('0');
  await page.keyboard.press('Tab');
  await page.keyboard.press('ArrowDown');
  await expect.poll(opacity).toBe('1');
  await page.keyboard.press('ArrowUp');
  await expect.poll(opacity).toBe('0');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.keyboard.press('ArrowDown');
  await expect.poll(opacity).toBe('1');
  expect(
    await panel.evaluate(
      (el) => getComputedStyle(el, '::before').transitionDuration,
    ),
  ).toBe('0s');
  await page.keyboard.press('Escape');
  await expect(panel).not.toHaveAttribute('data-overlap');
});

test('delayed search messages leave the caret, field and Clear target in place', async ({
  page,
}) => {
  let release!: () => void;
  const pending = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/api/search', async (route) => {
    await pending;
    return route.fulfill({ status: 429, json: { limit: 'daily' } });
  });
  await page.goto('/');
  await page.locator('.print').first().waitFor();
  await page.keyboard.press('Control+k');
  const input = page.getByRole('searchbox');
  const status = page.locator('#search [role=status]');
  const clear = page.getByRole('button', { name: 'Clear' });
  const phrase = 'sunlight through the trees by the river '.repeat(3);
  await input.fill(phrase);
  await expect(status).toHaveText('Searching…');
  const field = (await input.boundingBox())!;
  const target = (await clear.boundingBox())!;
  const scroll = await input.evaluate((el) => el.scrollLeft);
  expect(scroll).toBeGreaterThan(0);
  const text = await status.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return range.getBoundingClientRect().right;
  });
  expect(text).toBeLessThan(target.x);
  release();
  await expect(status).toHaveText('Daily limit · resets 00:00 UTC');
  await expect(input).toHaveAccessibleDescription(
    'Daily limit · resets 00:00 UTC',
  );
  expect((await status.locator('span').boundingBox())!.y).toBeGreaterThan(
    field.y + field.height / 2,
  );
  await expect(input).toBeFocused();
  expect(await input.boundingBox()).toEqual(field);
  expect(await clear.boundingBox()).toEqual(target);
  expect(await input.evaluate((el) => el.scrollLeft)).toBe(scroll);
});

test('cold search warms only on intent, retries the latest phrase and stops on Escape', async ({
  page,
}) => {
  const sent: string[] = [];
  await page.route('**/api/search', (route) => {
    const { query, warm } = route.request().postDataJSON();
    sent.push(warm ? 'warm' : query);
    if (query === 'limited') return route.fulfill({ status: 429 });
    if (query === 'tram' && sent.filter((q) => q === 'tram').length === 2)
      return route.fulfill({ json: { ids: [photos[7]!.id], previews: [] } });
    return route.fulfill({ status: 202 });
  });
  await page.goto('/');
  const first = page.locator('.print').first();
  await first.waitFor();
  await page.locator('#search').evaluate((el) => {
    el.dataset.prewarm = '1';
  });
  expect(sent).toEqual([]);
  await page.keyboard.press('Control+k');
  await expect.poll(() => sent).toEqual(['warm']);
  const input = page.getByRole('searchbox');
  const status = page.locator('#search [role=status]');
  await input.fill('tra');
  await expect(status).toHaveText('Starting search…');
  await expect(first).toHaveAttribute('data-id', photos[0]!.id);
  await input.fill('tram');
  await expect(first).toHaveAttribute('data-id', photos[7]!.id);
  expect(sent).toEqual(['warm', 'tra', 'tram', 'tram']);
  await input.fill('limited');
  await expect(status).toHaveText('Try again later');
  await expect(first).toHaveAttribute('data-id', photos[7]!.id);
  await input.fill('cancel');
  await expect(status).toHaveText('Starting search…');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(800);
  expect(sent.filter((q) => q === 'cancel')).toHaveLength(1);
  await expect(first).toHaveAttribute('data-id', photos[0]!.id);
});

test('a slow placement still returns the latest photos within one wake', async ({
  page,
}) => {
  await page.clock.install();
  await page.goto('/');
  const first = page.locator('.print').first();
  await first.waitFor();
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
  await page.locator('#search').evaluate((el, id) => {
    el.dataset.prewarm = '1';
    const start = performance.now();
    const sent: string[] = [];
    window.fetch = async (_, init) => {
      const { query, warm } = JSON.parse(init!.body as string);
      const wait = new Headers(init!.headers).get('Prefer');
      sent.push(warm ? 'open' : (wait ?? query));
      el.dataset.sent = JSON.stringify(sent);
      if (warm) throw new Error('Missed readiness notification');
      if (query === 'limit')
        return Response.json({ limit: 'daily' }, { status: 429 });
      if (performance.now() - start < 35_200) {
        if (wait) await new Promise((resolve) => setTimeout(resolve, 2_000));
        return new Response(null, { status: 202 });
      }
      return Response.json({ ids: [id], previews: [] });
    };
  }, photos[7]!.id);
  await page.keyboard.press('Control+k');
  const input = page.getByRole('searchbox');
  const status = page.locator('#search [role=status]');
  await input.fill('tra');
  await page.clock.runFor(1_000);
  await input.fill('tram');
  await page.clock.runFor(32_600);
  await expect(status).toHaveText('Still starting…');
  await expect(first).toHaveAttribute('data-id', photos[0]!.id);
  await page.clock.runFor(6_000);
  await expect(first).toHaveAttribute('data-id', photos[7]!.id);
  await expect(status).toHaveText('1 photo');
  const sent: string[] = JSON.parse(
    (await page.locator('#search').getAttribute('data-sent'))!,
  );
  expect(sent.filter((item) => item !== 'wait=2')).toEqual([
    'open',
    'tra',
    'tram',
  ]);
  expect(sent.length).toBeLessThan(22);
  await input.fill('limit');
  await expect(status).toHaveText('Daily limit · resets 00:00 UTC');
  await page.clock.runFor(52_000);
  await expect(status).toHaveText('Daily limit · resets 00:00 UTC');
  await expect(first).toHaveAttribute('data-id', photos[7]!.id);
});

test('a stalled retry stops at the deadline and does not block a fresh edit', async ({
  page,
}) => {
  await page.clock.install();
  await page.goto('/');
  await page.locator('.print').first().waitFor();
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
  await page.keyboard.press('Control+k');
  await page.evaluate(() => {
    window.fetch = async (_, init) => {
      if (JSON.parse(init!.body as string).query === 'warm')
        return Response.json({ ids: [], previews: [] });
      if (!new Headers(init!.headers).has('Prefer'))
        return new Response(null, { status: 202 });
      return new Promise((_, reject) => {
        init!.signal!.addEventListener('abort', () => {
          document.body.dataset.stopped = '1';
          reject(init!.signal!.reason);
        });
      });
    };
  });
  const input = page.getByRole('searchbox');
  const status = page.locator('#search [role=status]');
  await input.fill('stalled');
  await page.clock.runFor(50_000);
  await expect(status).toHaveText('Search unavailable');
  await expect(page.locator('body')).toHaveAttribute('data-stopped', '1');
  await input.fill('warm');
  await expect(status).toHaveText('No close matches');
});

test('readiness releases only the newest waiting phrase', async ({ page }) => {
  const sent: string[] = [];
  let ready!: () => void;
  const opening = new Promise<void>((resolve) => {
    ready = resolve;
  });
  let started = false;
  await page.route('**/api/search', async (route) => {
    const { query, warm } = route.request().postDataJSON();
    if (warm) {
      await opening;
      started = true;
      return route.fulfill({ status: 204 });
    }
    sent.push(query);
    if (!started) return route.fulfill({ status: 202 });
    return route.fulfill({ json: { ids: [photos[7]!.id], previews: [] } });
  });
  await page.goto('/');
  const first = page.locator('.print').first();
  await first.waitFor();
  await page.locator('#search').evaluate((el) => {
    el.dataset.prewarm = '1';
  });
  await page.keyboard.press('Control+k');
  const input = page.getByRole('searchbox');
  await input.fill('tra');
  await expect(page.locator('#search [role=status]')).toHaveText(
    'Starting search…',
  );
  await input.fill('tram');
  await expect.poll(() => sent).toEqual(['tra', 'tram']);
  await page.waitForTimeout(400);
  expect(sent).toEqual(['tra', 'tram']);
  ready();
  await expect(first).toHaveAttribute('data-id', photos[7]!.id);
  expect(sent).toEqual(['tra', 'tram', 'tram']);
});

test('search only cancels a pending query for distinct input or composition', async ({
  page,
}) => {
  await page.goto('/');
  await page.locator('.print').first().waitFor();
  await page.keyboard.press('Meta+k');
  const events = await page
    .getByRole('searchbox')
    .evaluate((input: HTMLInputElement) => {
      const log: string[] = [];
      window.fetch = async (_, init) => {
        const { query } = JSON.parse(init!.body as string);
        log.push(query);
        init!.signal!.addEventListener('abort', () =>
          log.push(`abort ${query}`),
        );
        return new Response(JSON.stringify({ ids: [], previews: [] }));
      };
      function type(value: string, isComposing = false) {
        input.value = value;
        input.dispatchEvent(new InputEvent('input', { isComposing }));
      }
      type('blue');
      type('blue ');
      type('blues');
      type('青', true);
      input.dispatchEvent(new CompositionEvent('compositionend'));
      type('青');
      return log;
    });
  expect(events).toEqual(['blue', 'abort blue', 'blues', 'abort blues', '青']);
});

test('search keeps ranked previews in place when one fails to decode', async ({
  page,
}) => {
  const ids = [photos[14]!.id, photos[7]!.id];
  await page.route('**/variants/**', (route) => route.abort());
  await page.goto('/');
  await page.locator('.print').first().waitFor();
  const preview = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d')!;
    context.fillStyle = 'steelblue';
    context.fillRect(0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/webp');
  });
  await page.route('**/api/search', (route) =>
    route.fulfill({
      json: { ids, previews: ['broken', preview.split(',')[1]] },
    }),
  );
  await page.keyboard.press('Meta+k');
  await page.getByRole('searchbox').fill('blue');
  await expect(page.locator('#search [role=status]')).toHaveText('2 photos');
  const prints = page.locator('.print');
  expect(
    await prints.evaluateAll((els) => els.map((el) => el.dataset.id)),
  ).toEqual(ids);
  await expect(prints.first().locator('img')).toHaveAttribute(
    'src',
    /^data:image\/png/,
  );
  await expect(prints.last().locator('img')).toHaveAttribute('src', preview);
});

test('pending, failed and cancelled searches cannot replace the wrong prints', async ({
  page,
}) => {
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => {
    finish = resolve;
  });
  let failed = false;
  await page.route('**/api/search', async (route) => {
    const { query } = route.request().postDataJSON();
    if (query === 'night') await pending;
    if (query === 'error') {
      if (failed)
        return route.fulfill({ json: { ids: [photos[3]!.id], previews: [] } });
      failed = true;
      return route.fulfill({ status: 503 });
    }
    const ids =
      query === 'none' ? [] : [photos[query === 'night' ? 7 : 12]!.id];
    await route.fulfill({ json: { ids, previews: [] } });
  });
  await page.goto('/');
  const first = page.locator('.print').first();
  await first.waitFor();
  await page.keyboard.press('Meta+k');
  const input = page.getByRole('searchbox');
  const sent = page.waitForRequest('**/api/search');
  await input.fill('night');
  await sent;
  await expect(first).toHaveAttribute('data-id', photos[0]!.id);
  await input.fill('night bus');
  await expect(first).toHaveAttribute('data-id', photos[12]!.id);
  finish();
  await input.fill('error');
  await expect(page.locator('#search [role=status]')).toHaveText(
    'Search unavailable',
  );
  await expect(first).toHaveAttribute('data-id', photos[12]!.id);
  await input.fill('error ');
  await expect(first).toHaveAttribute('data-id', photos[3]!.id);
  await expect(page.locator('#search [role=status]')).toHaveText('1 photo');
  await input.fill('none');
  await expect(page.locator('#search [role=status]')).toHaveText(
    'No close matches',
  );
  await expect(first).toHaveCount(0);
  await page.getByRole('button', { name: 'Clear' }).click();
  await expect(first).toHaveAttribute('data-id', photos[0]!.id);
});

test('the quiet navigation reveals About and returns to the same camera', async ({
  page,
  isMobile,
}) => {
  await page.goto('/');
  const nav = page.locator('#title');
  const about = page.getByRole('link', { name: 'About' });
  const layer = page.locator('#prints');
  const pose = () => layer.evaluate((el) => el.style.transform);
  await page.locator('.print').first().waitFor();
  await expect(nav).toHaveCSS('opacity', '1');
  await expect(nav).toHaveCSS('opacity', '0');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('-');
  await expect.poll(pose).toContain('scale(0.8)');
  await expect(nav).toHaveCSS('opacity', '0');
  const before = await pose();
  if (isMobile) await page.touchscreen.tap(3, 190);
  else await page.mouse.move(28, 32);
  await expect(nav).toHaveCSS('opacity', '1');
  if (isMobile) await about.tap();
  else await about.click();
  await expect(page).toHaveURL('/about');
  await expect(page.getByText(/I’m Mislav Jovanic/)).toBeVisible();
  const atlas = page.getByRole('img', {
    name: /World map of .* grouped by region/,
  });
  await expect(atlas).toBeVisible();
  await expect(atlas).toHaveCSS('opacity', '1');
  await expect(page.locator('.examples img')).toHaveCount(6);
  await expect(
    page.getByRole('heading', { name: 'Fujifilm X-E5' }),
  ).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Fujifilm X100VI' }),
  ).toBeVisible();
  const back = page.getByRole('link', { name: '← All photos' });
  await back.click();
  await expect(page).toHaveURL('/');
  await expect(nav).toHaveCSS('opacity', '1');
  expect(await pose()).toBe(before);
  await page.mouse.move(300, 400);
  await expect(nav).toHaveCSS('opacity', '0');
  await page.keyboard.press('Home');
  await expect(about).toBeFocused();
  await expect(nav).toHaveCSS('opacity', '1');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/about');
  await page.reload();
  await expect(back).toBeVisible();
  await back.click();
  await expect(page).toHaveURL('/');
});

test('the standalone atlas needs no archive or tile request', async ({
  page,
}) => {
  const requests: string[] = [];
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith('/api/')) requests.push(path);
  });
  await page.goto('/about');
  const atlas = page.locator('.atlas > .preview img');
  await expect(atlas).toHaveCSS('opacity', '1');
  expect(requests).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL('/');
  await expect(page.locator('.print').first()).toBeVisible();
});

test('photos and terrain start with the right ThumbHash and survive failures', async ({
  page,
}) => {
  const archive = [
    {
      ...photos[1],
      thumbhash: 'XSkKFQSraH9nyZaIWHSJiLaAZwtY',
      terrainHash: '7dcBLYhCYLjb2SqpVXlmd18w9RdT',
    },
    {
      ...photos[2],
      thumbhash: 'GSkKFQLGZX+Eh6hJh4V2iKpjnwn2',
      terrainHash: '7ccBLYhTYLjb2SupRnlmd18w9RhT',
    },
    photos[0],
  ];
  await page.route('**/api/photos', (route) =>
    route.fulfill({ json: archive }),
  );
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  for (const path of [
    '**/api/terrain/**',
    'https://r2.photos.mislavjc.com/variants/**',
    '**/cameras/*.webp',
  ]) {
    await page.route(path, async (route) => {
      await pending;
      await route.fulfill({ status: 503 });
    });
  }
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const first = page.locator('.print').first();
  const thumbnail = first.locator('img');
  await expect(thumbnail).toHaveAttribute('src', /^data:image\/png/);
  const initial = await thumbnail.getAttribute('src');
  await first.click();
  const map = page.locator('#map');
  const hero = page.locator('#frame img');
  const background = () => map.evaluate((el) => el.style.backgroundImage);
  await expect(hero).toHaveAttribute('src', initial!);
  await expect(page.locator('#related img').first()).toHaveAttribute(
    'src',
    /^data:image\/png/,
  );
  const firstMap = await background();
  expect(firstMap).toContain('data:image/png');
  await page.keyboard.press('ArrowRight');
  const secondMap = await background();
  expect(secondMap).toContain('data:image/png');
  expect(secondMap).not.toBe(firstMap);
  await expect(hero).not.toHaveAttribute('src', initial!);
  await page.keyboard.press('ArrowRight');
  await expect(map).toBeHidden();
  expect(await background()).toBe('');
  await expect(hero).toHaveAttribute('src', /^data:image\/png/);
  await page.keyboard.press('ArrowLeft');
  release();
  await page.waitForLoadState('networkidle');
  expect(await background()).toBe(secondMap);
  await expect(hero).toHaveAttribute('src', /^data:image\/png/);
  await expect(thumbnail).toHaveAttribute('src', initial!);
  await page.goto('/about');
  await page.waitForLoadState('networkidle');
  const examples = page.locator('.examples > div');
  await expect(examples).toHaveCount(6);
  for (const example of await examples.all()) {
    await expect(example.locator('img')).toHaveAttribute(
      'src',
      /^\/cameras\/.*\.webp$/,
    );
    await expect(example).toHaveCSS('background-image', /data:image\/png/);
    await expect(example.locator('img')).toHaveCSS('opacity', '0');
  }
});

test('related photos turn only changed markings and reverse from the visible angle', async ({
  page,
}) => {
  const archive = [
    { ...photos[2]!, shutter: '1/105' },
    { ...photos[4]!, aperture: 2.8, shutter: '1/500', mm: null },
  ];
  await page.route('**/api/photos', (route) =>
    route.fulfill({ json: archive }),
  );
  await page.goto(`/photo/${archive[0]!.id}`);
  const scales = page.locator('#scales');
  await expect(scales.locator('circle')).toHaveCount(4);
  const sample = await scales.evaluate((el) => {
    const svg = el.querySelector('svg')!;
    const row = svg.querySelector('[data-unit="f"]')!;
    const index = row.querySelector('circle')!;
    const label = row.querySelector('text[data-stop="3"]')!;
    const tick = row.querySelector('line[data-stop="3"]')!;
    const angle = (node: Element) =>
      new DOMMatrix(getComputedStyle(node).transform).b;
    const switchPhoto = (time: number) => {
      document.querySelector<HTMLButtonElement>('#related button')!.click();
      for (const move of svg.getAnimations({ subtree: true })) {
        move.pause();
        move.currentTime = time;
      }
    };
    const initial = svg.getAnimations({ subtree: true }).length;
    switchPhoto(70);
    const mid = angle(label);
    const line = angle(tick);
    const steady = svg.querySelector('[data-unit="ISO"]')!;
    const still = steady.getAnimations({ subtree: true }).length;
    const missing = !svg.querySelector('[data-unit="mm"]');
    const outgoing = Array.from(svg.querySelectorAll('text')).find(
      (text) => text.textContent === '105',
    )!;
    outgoing.getAnimations()[0]!.finish();
    switchPhoto(0);
    const reversed = angle(label);
    const fixed = index.isConnected && !el.getAnimations().length;
    svg.getAnimations({ subtree: true }).forEach((move) => move.finish());
    return {
      initial,
      mid,
      line,
      still,
      missing,
      reversed,
      fixed,
      end: angle(label),
    };
  });
  expect(sample.initial).toBe(0);
  expect(sample.mid).toBeGreaterThan(0);
  expect(sample.line).toBeCloseTo(sample.mid, 5);
  expect(sample.still).toBe(0);
  expect(sample.missing).toBe(true);
  expect(sample.reversed).toBeCloseTo(sample.mid, 5);
  expect(sample.fixed).toBe(true);
  expect(sample.end).toBeCloseTo(0, 5);
  await expect(scales.locator('circle')).toHaveCount(4);
  await expect(scales.getByText('105', { exact: true })).toBeVisible();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.locator('#related button').first().click();
  await expect(scales).toHaveAccessibleName('f 2.8, 1/500 seconds, ISO 500');
  expect(
    await scales.evaluate((el) => el.getAnimations({ subtree: true }).length),
  ).toBe(0);
});

test('browser Back starts at the current inspection pose and lands on the print', async ({
  page,
}) => {
  await page.goto('/');
  const print = page.locator('.print').first();
  const original = (await print.boundingBox())!;
  await print.click();
  await page.keyboard.press('+');
  await page.keyboard.press('+');
  await page.keyboard.press('ArrowRight');
  const photo = page.locator('#frame img');
  const inspected = (await photo.boundingBox())!;
  await page.evaluate(() => {
    window.addEventListener(
      'popstate',
      () => {
        const flight = document
          .querySelector('#frame img')!
          .getAnimations()[0]!;
        flight.pause();
        flight.currentTime = 0;
      },
      { once: true },
    );
  });
  await page.goBack();
  const start = (await photo.boundingBox())!;
  const end = await photo.evaluate((el) => {
    const flight = el.getAnimations()[0]!;
    flight.currentTime = Number(flight.effect!.getTiming().duration);
    const { x, y, width, height } = el.getBoundingClientRect();
    flight.finish();
    return { x, y, width, height };
  });
  for (const key of ['x', 'y', 'width', 'height'] as const) {
    expect(start[key]).toBeCloseTo(inspected[key], 2);
    expect(end[key]).toBeCloseTo(original[key], 2);
  }
  await expect(print).toBeFocused();
});

test('early keyboard and pointer zoom interrupt opening without a fitted frame', async ({
  page,
}) => {
  await page.goto('/');
  const print = page.locator('.print').first();
  for (const key of [true, false]) {
    const { fitted, opening, interrupted } = await print.evaluate(
      (button: HTMLButtonElement, key) => {
        button.click();
        const image = document.querySelector<HTMLImageElement>('#frame img')!;
        const flight = image.getAnimations()[0]!;
        flight.pause();
        flight.currentTime = 400;
        const fitted = image.getBoundingClientRect().width;
        flight.currentTime = 70;
        const r = image.getBoundingClientRect();
        if (key)
          document.dispatchEvent(new KeyboardEvent('keydown', { key: '+' }));
        else
          image.dispatchEvent(
            new WheelEvent('wheel', {
              bubbles: true,
              cancelable: true,
              clientX: r.left + r.width / 2,
              clientY: r.top + r.height / 2,
              deltaY: -160,
            }),
          );
        return {
          fitted,
          opening: r.width,
          interrupted: image.getBoundingClientRect().width,
        };
      },
      key,
    );
    expect(opening).toBeLessThan(fitted);
    expect(interrupted).toBeCloseTo(key ? fitted * 1.5 : opening, 2);
    await expect
      .poll(async () => (await page.locator('#frame img').boundingBox())!.width)
      .toBeGreaterThan(fitted);
    await page.goBack();
    await expect(print).toBeFocused();
  }
});

test('inspect a print without navigating or moving its gallery', async ({
  page,
  isMobile,
}) => {
  const large: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/large/webp/2560/')) large.push(request.url());
  });
  await page.goto('/');
  const print = page.locator('.print').first();
  await print.waitFor();
  await page.keyboard.press('ArrowDown');
  const pose = () =>
    page.locator('#prints').evaluate((el) => el.style.transform);
  const before = await pose();
  await print.click();
  const url = page.url();
  const photo = page.locator('#frame img');
  const fit = page.getByRole('button', { name: 'Fit photo' });
  await page.waitForFunction(
    () => !document.querySelector('#frame img')?.getAnimations().length,
  );
  await expect(photo).toHaveCSS('cursor', 'zoom-in');
  const original = (await photo.boundingBox())!;
  const x = original.x + original.width * 0.54;
  const y = original.y + original.height * 0.45;
  expect(large).toHaveLength(0);
  if (isMobile) {
    await page.touchscreen.tap(x, y);
    await expect(fit).toHaveCount(0);
    await page.touchscreen.tap(x, y);
  } else await page.mouse.click(x, y);
  await expect(fit).toBeFocused();
  await expect(photo).toHaveAttribute('src', /large\/webp\/2560\//);
  expect(large).toHaveLength(1);
  await expect(page.locator('#related')).toHaveJSProperty('inert', true);
  await expect(page.locator('#title')).toHaveJSProperty('inert', true);
  const viewport = page.viewportSize()!;
  const settled = Math.max(
    original.width * 4,
    viewport.width * 1.4,
    (viewport.height * 1.4 * original.width) / original.height,
  );
  await expect
    .poll(async () => (await photo.boundingBox())!.width)
    .toBeCloseTo(settled, 1);
  const enlarged = (await photo.boundingBox())!;
  expect((x - enlarged.x) / enlarged.width).toBeCloseTo(0.54, 2);
  expect((y - enlarged.y) / enlarged.height).toBeCloseTo(0.45, 2);
  if (isMobile) {
    const input = await page.context().newCDPSession(page);
    for (const dx of [0, 35, 70])
      await input.send('Input.dispatchTouchEvent', {
        type: dx ? 'touchMove' : 'touchStart',
        touchPoints: [{ x: x + dx, y }],
      });
    await input.send('Input.dispatchTouchEvent', {
      type: 'touchEnd',
      touchPoints: [],
    });
  } else {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 70, y, { steps: 6 });
    await page.mouse.up();
  }
  await expect(fit).toBeVisible();
  expect((await photo.boundingBox())!.x).toBeGreaterThan(enlarged.x + 50);
  await expect(page).toHaveURL(url);
  if (isMobile) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
  await expect(fit).toHaveCount(0);
  expect(await photo.boundingBox()).toEqual(original);
  await expect(page.locator('#related')).toHaveJSProperty('inert', false);
  await page.keyboard.press('Escape');
  await expect(print).toBeFocused();
  expect(await pose()).toBe(before);
});

test('pinch or wheel on a portrait, then pan and fit by keyboard', async ({
  page,
  isMobile,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/large/webp/2560/**', (route) => route.abort());
  const route = `/photo/${photos[1]!.id}`;
  await page.goto(route);
  const photo = page.locator('#detail #frame img');
  await expect(photo).toBeVisible();
  const original = (await photo.boundingBox())!;
  const x = original.x + original.width / 2;
  const y = original.y + original.height / 2;
  if (isMobile) {
    const input = await page.context().newCDPSession(page);
    for (const dx of [35, 55, 80, 110])
      await input.send('Input.dispatchTouchEvent', {
        type: dx === 35 ? 'touchStart' : 'touchMove',
        touchPoints: [
          { x: x - dx, y, id: 1 },
          { x: x + dx, y, id: 2 },
        ],
      });
    await input.send('Input.dispatchTouchEvent', {
      type: 'touchEnd',
      touchPoints: [],
    });
    expect(await page.evaluate(() => visualViewport!.scale)).toBe(1);
  } else {
    await page.mouse.move(x, y);
    await page.mouse.wheel(0, -400);
  }
  const fit = page.getByRole('button', { name: 'Fit photo' });
  await expect(fit).toBeFocused();
  const zoomed = (await photo.boundingBox())!;
  expect(zoomed.height).toBeGreaterThan(original.height * 2);
  await expect(photo).not.toHaveAttribute('src', /large\/webp\/2560\//);
  await page.keyboard.press('ArrowUp');
  expect((await photo.boundingBox())!.y).toBeGreaterThan(zoomed.y);
  await page.keyboard.press('-');
  const smaller = (await photo.boundingBox())!;
  expect(smaller.width).toBeLessThan(zoomed.width);
  await page.keyboard.press('=');
  expect((await photo.boundingBox())!.width).toBeCloseTo(zoomed.width, 1);
  for (let i = 0; i < 7; i++) await page.keyboard.press('+');
  const max = (await photo.boundingBox())!;
  expect(max.width).toBeCloseTo(original.width * 16, 1);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + max.width, y + max.height);
  await expect.poll(async () => (await photo.boundingBox())!.x).toBeCloseTo(0);
  expect((await photo.boundingBox())!.y).toBeCloseTo(0);
  await page.mouse.move(x, y);
  await page.mouse.up();
  const edge = (await photo.boundingBox())!;
  expect(edge.x + edge.width).toBeCloseTo(page.viewportSize()!.width, 1);
  expect(edge.y + edge.height).toBeCloseTo(page.viewportSize()!.height, 1);
  await page.keyboard.press('0');
  expect(await photo.boundingBox()).toEqual(original);
  await page.keyboard.press('Enter');
  await expect(fit).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(route);
  expect(await photo.boundingBox()).toEqual(original);
  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(`/photo/${photos[2]!.id}`);
});

test('a panned photo settles into fit once and can be grabbed on the way', async ({
  page,
}) => {
  await page.clock.install();
  await page.goto(`/photo/${photos[0]!.id}`);
  const photo = page.locator('#detail #frame img');
  await expect(photo).toBeVisible();
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
  const original = (await photo.boundingBox())!;
  const wheel = (deltaY: number) =>
    photo.dispatchEvent('wheel', {
      ctrlKey: true,
      deltaY,
      clientX: original.x + original.width / 2,
      clientY: original.y + original.height / 2,
    });
  await wheel(-80);
  await page.keyboard.press('ArrowUp');
  const panned = (await photo.boundingBox())!;
  await wheel(100);
  expect(await photo.boundingBox()).toEqual(panned);
  await page.clock.runFor(80);
  const returning = (await photo.boundingBox())!;
  expect(returning.width).toBeLessThan(panned.width);
  expect(returning.width).toBeGreaterThan(original.width);
  await wheel(-30);
  const grabbed = (await photo.boundingBox())!;
  expect(grabbed.width).toBeGreaterThan(returning.width);
  await page.clock.runFor(500);
  expect(await photo.boundingBox()).toEqual(grabbed);
  await page.keyboard.press('0');
  await page.clock.runFor(160);
  const frame = page.locator('#frame');
  await expect(frame).toHaveAccessibleName('Fit photo');
  const near = (await photo.boundingBox())!;
  for (let i = 0; i < 8; i++) {
    await wheel(10);
    await page.clock.runFor(20);
  }
  const landing = (await photo.boundingBox())!;
  expect(landing.width).toBeLessThan(near.width);
  expect(landing.width - original.width).toBeLessThan(1);
  await page.clock.runFor(160);
  await expect(frame).toHaveAccessibleName('Zoom in on photo');
  expect(await photo.boundingBox()).toEqual(original);
});

test('touch browsing keeps the same rail, frame and return path across orientations', async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile);
  const archive = [photos[0]!, photos[1]!, photos[3]!, photos[5]!];
  await page.route('**/api/photos', (route) =>
    route.fulfill({ json: archive }),
  );
  await page.goto('/');
  const source = page.locator('.print').first();
  await source.tap();
  const frame = page.locator('#frame');
  const shortcuts = page.locator('#related button');
  const pose = () =>
    page.locator('#frame, #related button').evaluateAll((els) =>
      els.map((el) => {
        const { x, y, width, height } = el.getBoundingClientRect();
        return [x, y, width, height];
      }),
    );
  await expect(shortcuts).toHaveCount(3);
  await page.waitForFunction(
    () => !document.querySelector('#related')!.getAnimations().length,
  );
  const before = await pose();
  const input = await page.context().newCDPSession(page);
  const touch = (
    type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel',
    x = 0,
    y = 200,
  ) =>
    input.send('Input.dispatchTouchEvent', {
      type,
      touchPoints:
        type === 'touchEnd' || type === 'touchCancel' ? [] : [{ x, y }],
    });
  const drag = async (from: number, to: number) => {
    await touch('touchStart', from);
    await touch('touchMove', (from + to) / 2);
    await touch('touchMove', to);
  };
  const still = () => expect(frame.locator('img')).toHaveCount(1);
  const route = (i: number) =>
    expect(page).toHaveURL(`/photo/${archive[i]!.id}`);
  await drag(280, 220);
  await expect
    .poll(() =>
      frame
        .locator('img')
        .first()
        .evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).e),
    )
    .toBeCloseTo(-60);
  await page.waitForTimeout(120);
  await touch('touchEnd');
  await still();
  await route(0);
  await drag(300, 105);
  await touch('touchCancel');
  await still();
  await route(0);
  await drag(300, 105);
  await touch('touchEnd');
  await route(1);
  await drag(100, 300);
  await touch('touchEnd');
  await still();
  await route(0);
  await drag(310, 90);
  await touch('touchEnd');
  await still();
  await route(1);
  expect(await pose()).toEqual(before);
  await expect(shortcuts.first()).toHaveAttribute('data-id', archive[0]!.id);
  await expect(shortcuts.nth(1)).toHaveAttribute('data-id', archive[2]!.id);
  await shortcuts.first().tap();
  await route(0);
  await still();
  expect(await pose()).toEqual(before);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await drag(300, 130);
  await touch('touchEnd');
  await route(1);
  await still();
  expect(
    await frame.evaluate((el) => el.getAnimations({ subtree: true }).length),
  ).toBe(0);
  await page.goBack();
  await expect(page).toHaveURL('/');
  await expect(source).toBeFocused();
});

test('an offscreen related choice reveals the new photo immediately in landscape', async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile);
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto(`/photo/${photos[1]!.id}`);
  const related = page.locator('#related button').first();
  const next = await related.getAttribute('data-id');
  const detail = page.locator('#detail');
  await detail.evaluate((el) => (el.scrollTop = el.scrollHeight));
  const frame = page.locator('#frame');
  await expect(frame).not.toBeInViewport();
  await related.tap();
  await expect(page).toHaveURL(`/photo/${next}`);
  expect(await detail.evaluate((el) => el.scrollTop)).toBe(0);
  expect(await frame.locator('img').count()).toBe(1);
  await expect(frame).toBeInViewport({ ratio: 1 });
});

test('vertical touch input over a photo still scrolls the detail', async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile);
  await page.setViewportSize({ width: 390, height: 480 });
  const route = `/photo/${photos[1]!.id}`;
  await page.goto(route);
  await expect(page.locator('#frame img')).toBeVisible();
  const input = await page.context().newCDPSession(page);
  for (const y of [280, 250, 220, 175, 130, 90])
    await input.send('Input.dispatchTouchEvent', {
      type: y === 280 ? 'touchStart' : 'touchMove',
      touchPoints: [{ x: 195, y }],
    });
  await input.send('Input.dispatchTouchEvent', {
    type: 'touchEnd',
    touchPoints: [],
  });
  await expect
    .poll(() => page.locator('#detail').evaluate((el) => el.scrollTop))
    .toBeGreaterThan(0);
  await expect(page).toHaveURL(route);
  await page.locator('#related button').first().tap();
  await expect(page).not.toHaveURL(route);
  expect(
    await page.locator('#detail').evaluate((el) => el.scrollTop),
  ).toBeGreaterThan(0);
});

test('terrain tracks nearby centers, dissolves distant changes and survives a reversal', async ({
  page,
}) => {
  const here = { ...photos[1]!, terrainHash: '7dcBLYhCYLjb2SqpVXlmd18w9RdT' };
  const near = {
    ...here,
    id: photos[3]!.id,
    lon: here.lon! + 0.02,
    terrainHash: '7ccBLYhTYLjb2SupRnlmd18w9RhT',
  };
  const far = { ...near, id: photos[5]!.id, lon: 30 };
  const same = { ...here, id: photos[7]!.id };
  await page.route('**/api/photos', (route) =>
    route.fulfill({ json: [here, near, far, same] }),
  );
  await page.goto(`/photo/${here.id}`);
  const map = page.locator('#map');
  await expect(map).toBeVisible();
  const result = await map.evaluate(
    (el, ids) => {
      const pick = (id: string) =>
        document
          .querySelector<HTMLButtonElement>(`#related [data-id="${id}"]`)!
          .click();
      const original = el.firstElementChild!;
      const hash = el.style.backgroundImage;
      const freeze = (ms: number) => {
        for (const motion of el.getAnimations({ subtree: true })) {
          motion.pause();
          motion.currentTime = ms;
        }
      };
      const x = (node: Element) =>
        new DOMMatrix(getComputedStyle(node).transform).e;
      const dot = () => getComputedStyle(el, '::after').left;
      const before = dot();
      pick(ids.same);
      const steady =
        el.firstElementChild === original &&
        !el.getAnimations({ subtree: true }).length;
      pick(ids.near);
      freeze(60);
      const left = x(original);
      const right = x(el.firstElementChild!);
      const moved = hash !== el.style.backgroundImage;
      pick(ids.here);
      freeze(0);
      const reversal = x(original);
      const restored = hash === el.style.backgroundImage;
      el.getAnimations({ subtree: true }).forEach((m) => m.finish());
      const local = el.firstElementChild!;
      pick(ids.far);
      freeze(80);
      const opacity = Number(getComputedStyle(local).opacity);
      const farTravel = x(local);
      const anchored = before === dot();
      el.getAnimations({ subtree: true }).forEach((m) => m.finish());
      return {
        steady,
        left,
        right,
        moved,
        reversal,
        restored,
        opacity,
        farTravel,
        anchored,
      };
    },
    { here: here.id, near: near.id, far: far.id, same: same.id },
  );
  expect(result.steady).toBe(true);
  expect(result.left).toBeLessThan(0);
  expect(result.right).toBeGreaterThan(0);
  expect(result.moved).toBe(true);
  expect(result.reversal).toBeCloseTo(result.left, 3);
  expect(result.restored).toBe(true);
  expect(result.opacity).toBeGreaterThan(0);
  expect(result.opacity).toBeLessThan(1);
  expect(result.farTravel).toBe(0);
  expect(result.anchored).toBe(true);
  await expect(map.locator('> div')).toHaveCount(1);
  await expect(map).toHaveAttribute('title', /30\.0000/);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.locator('#related button').first().click();
  expect(
    await map.evaluate((el) => el.getAnimations({ subtree: true }).length),
  ).toBe(0);
});

test('All photos stays put as the arrow gives way to About during the return', async ({
  page,
  isMobile,
}) => {
  await page.goto('/');
  const print = page.locator('.print').first();
  const nav = page.getByRole('navigation', { name: 'Archive' });
  const heading = nav.locator('h1');
  const label = heading.locator('span');
  const back = nav.locator('#back');
  const about = nav.locator('a');
  await print.waitFor();
  await page.evaluate(() => document.fonts.ready);
  const anchor = await heading.boundingBox();
  const rest = await label.boundingBox();
  expect(rest!.x).toBe(isMobile ? 16 : 32);
  if (isMobile) await print.tap();
  else await print.click();
  await expect(back).toBeFocused();
  await expect(about).toHaveJSProperty('inert', true);
  await expect(about).toHaveCSS('opacity', '0');
  expect(await heading.boundingBox()).toEqual(anchor);
  await expect
    .poll(async () => (await label.boundingBox())!.x)
    .toBe(rest!.x + 16);
  expect((await back.boundingBox())!.width).toBe(rest!.width + 16);
  await page.evaluate(() => {
    document.addEventListener(
      'click',
      () => document.getAnimations().forEach((move) => move.pause()),
      { once: true },
    );
  });
  if (isMobile) await back.tap();
  else await back.click();
  await expect(page).toHaveURL('/');
  await expect(about).toHaveJSProperty('inert', true);
  const mid = await nav.evaluate((el) => {
    document.getAnimations().forEach((move) => (move.currentTime = 80));
    return {
      arrow: Number(getComputedStyle(el.querySelector('button')!).opacity),
      about: Number(getComputedStyle(el.querySelector('a')!).opacity),
    };
  });
  expect(mid.arrow).toBeGreaterThan(0);
  expect(mid.arrow).toBeLessThan(1);
  expect(mid.about).toBeGreaterThan(0);
  expect(mid.about).toBeLessThan(0.72);
  const during = await label.boundingBox();
  expect(during!.x).toBeGreaterThan(rest!.x);
  expect(during!.x).toBeLessThan(rest!.x + 16);
  await expect(nav).toHaveCSS('opacity', '1');
  await expect(nav).toHaveCSS('mix-blend-mode', 'difference');
  expect(await heading.boundingBox()).toEqual(anchor);
  await page.evaluate(() =>
    document.getAnimations().forEach((a) => a.finish()),
  );
  await expect(print).toBeFocused();
  await expect(back).toHaveJSProperty('inert', true);
  await expect(about).toHaveJSProperty('inert', false);
  await expect(about).toHaveCSS('opacity', '0.72');
  expect(await heading.boundingBox()).toEqual(anchor);
  expect(await label.boundingBox()).toEqual(rest);
  await expect(nav).toHaveCSS('opacity', '0');
  expect(
    await about.evaluate((el) => {
      const { x, y } = el.getBoundingClientRect();
      return document.elementFromPoint(x + 5, y + 20)?.closest('#title');
    }),
  ).toBeNull();
});

test('browser Forward can interrupt Back without leaving stale navigation', async ({
  page,
}) => {
  await page.goto('/');
  const print = page.locator('.print').first();
  const nav = page.locator('#title');
  const about = nav.locator('a');
  await print.click();
  await expect(about).toHaveCSS('opacity', '0');
  await page.evaluate(() => {
    window.addEventListener(
      'popstate',
      () => {
        for (const move of document.getAnimations()) {
          move.pause();
          move.currentTime = 100;
        }
      },
      { once: true },
    );
  });
  await page.goBack();
  const opacity = await about.evaluate((el) =>
    Number(getComputedStyle(el).opacity),
  );
  expect(opacity).toBeGreaterThan(0);
  expect(opacity).toBeLessThan(0.72);
  await page.goForward();
  await expect(nav.getByRole('button', { name: '← All photos' })).toBeFocused();
  await expect(about).toHaveCSS('opacity', '0');
  await page.goBack();
  await expect(print).toBeFocused();
  await expect(nav.getByRole('link', { name: 'About' })).toHaveCSS(
    'opacity',
    '0.72',
  );
});

test('reduced motion switches the navigation immediately and keeps keyboard order', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const print = page.locator('.print').first();
  const nav = page.locator('#title');
  const animations = () =>
    nav.evaluate((el) => el.getAnimations({ subtree: true }).length);
  await print.focus();
  await page.keyboard.press('Enter');
  await expect(nav.locator('#back')).toBeFocused();
  expect(await animations()).toBe(0);
  await page.keyboard.press('Tab');
  await expect(page.locator('#related button').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(print).toBeFocused();
  expect(await animations()).toBe(0);
  await page.keyboard.press('Home');
  await expect(nav.getByRole('link', { name: 'About' })).toBeFocused();
});

const similarTable = {
  archive: 'fixture',
  model: 'siglip2-base-patch16-224@fixture',
  ids: photos.map((photo) => photo.id),
  similar: photos.map((_, i) =>
    i === 47 ? [] : [(i + 17) % 47, (i + 5) % 47, (i + 30) % 47],
  ),
};

async function similarRoutes(page: Page) {
  const searches: string[] = [];
  await page.route('**/gallery/similar.json', (route) =>
    route.fulfill({ json: similarTable }),
  );
  await page.route('**/api/search', (route) => {
    searches.push(route.request().postData() ?? '');
    const { query } = route.request().postDataJSON();
    return route.fulfill({
      json: query
        ? { ids: [9, 4, 22, 31].map((i) => photos[i]!.id), previews: [] }
        : {},
      status: query ? 200 : 204,
    });
  });
  return searches;
}

test('Find similar leaves the hero landing still, then Clear animates the archive back', async ({
  page,
}) => {
  const searches = await similarRoutes(page);
  await page.goto('/');
  const first = page.locator('.print').first();
  await first.waitFor();
  const original = await first.boundingBox();
  await first.click();
  const similar = page.getByRole('button', { name: 'Find similar' });
  await expect(similar).toBeVisible();
  const transforms = await similar.evaluate((button: HTMLButtonElement) => {
    button.click();
    return Array.from(
      document.querySelectorAll<HTMLElement>('.print'),
      (print) => print.style.transform,
    );
  });
  expect(transforms[0]).toBe('');
  expect(transforms.slice(1).every(Boolean)).toBe(true);
  const clear = page.getByRole('button', { name: 'Clear' });
  await expect(clear).toBeVisible();
  const returning = await clear.evaluate((button: HTMLButtonElement) => {
    button.click();
    return document.querySelector<HTMLElement>('.print')!.style.transform;
  });
  expect(returning).toContain('translate');
  await expect(page.locator('#canvas > [inert]')).toHaveCount(0);
  await expect.poll(() => first.boundingBox()).toEqual(original);
  expect(searches).toEqual([]);
});

test('find similar shows precomputed neighbours, keeps them on Back and Escape restores the archive', async ({
  page,
  isMobile,
}) => {
  const searches = await similarRoutes(page);
  await page.goto('/');
  const first = page.locator('.print').first();
  await first.waitFor();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('-');
  const pose = () =>
    page.locator('#prints').evaluate((el) => el.style.transform);
  await expect.poll(pose).toContain('scale(0.8)');
  const original = await pose();
  const source = photos[3]!;
  const print = page.locator(`.print[data-id="${source.id}"]`);
  if (isMobile) await print.tap();
  else await print.click();
  await expect(page).toHaveURL(`/photo/${source.id}`);
  const similar = page.getByRole('button', { name: 'Find similar' });
  await expect(similar).toBeVisible();
  const navigation = await page.locator('#back').evaluate((el) => {
    const style = getComputedStyle(el.nextElementSibling!);
    return [style.fontFamily, style.fontSize, style.lineHeight];
  });
  expect(
    await similar.evaluate((el) => {
      const style = getComputedStyle(el);
      return [style.fontFamily, style.fontSize, style.lineHeight];
    }),
  ).toEqual(navigation);
  const box = await similar.boundingBox();
  expect(box?.height).toBeGreaterThanOrEqual(44);
  expect(box?.width).toBeGreaterThanOrEqual(44);
  if (isMobile) await similar.tap();
  else await similar.click();
  await expect(page).toHaveURL('/');
  const order = [3, 20, 8, 33].map((i) => photos[i]!.id);
  await expect
    .poll(() =>
      page
        .locator('.print')
        .evaluateAll((prints) => prints.map((el) => el.dataset.id)),
    )
    .toEqual(order);
  const panel = page.locator('#search');
  await expect(panel.getByRole('status')).toHaveText('3 similar photos');
  const chip = panel.getByRole('link', { name: /^Similar to/ });
  await expect(chip).toBeVisible();
  await expect(chip).toHaveAttribute('href', `/photo/${source.id}`);
  await expect(page.getByRole('searchbox')).toBeHidden();
  await expect(similar).toBeHidden();
  const results = await pose();
  const result = page.locator(`.print[data-id="${order[2]}"]`);
  if (isMobile) await result.tap();
  else await result.click();
  await expect(page).toHaveURL(`/photo/${order[2]}`);
  await expect(page.getByRole('button', { name: '← Results' })).toBeFocused();
  await page.goBack();
  await expect(page).toHaveURL('/');
  await expect(panel.getByRole('status')).toHaveText('3 similar photos');
  await expect(first).toHaveAttribute('data-id', source.id);
  expect(await pose()).toEqual(results);
  if (isMobile) await chip.tap();
  else await chip.click();
  await expect(page).toHaveURL(`/photo/${source.id}`);
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL('/');
  await expect(chip).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(first).toHaveAttribute('data-id', photos[0]!.id);
  expect(await pose()).toEqual(original);
  await expect(print).toBeVisible();
  expect(searches).toEqual([]);
});

test('find similar from text results returns to the same phrase and view on Escape', async ({
  page,
}) => {
  await similarRoutes(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.locator('.print').first().waitFor();
  await page.keyboard.press('Control+k');
  const input = page.getByRole('searchbox');
  await input.fill('tram');
  const first = page.locator('.print').first();
  await expect(first).toHaveAttribute('data-id', photos[9]!.id);
  await page.keyboard.press('Tab');
  await page.keyboard.press('ArrowUp');
  const pose = () =>
    page.locator('#prints').evaluate((el) => el.style.transform);
  const panned = await pose();
  await first.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(`/photo/${photos[9]!.id}`);
  const similar = page.getByRole('button', { name: 'Find similar' });
  await similar.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/');
  await expect(first).toHaveAttribute('data-id', photos[9]!.id);
  await expect(page.locator('.print').nth(1)).toHaveAttribute(
    'data-id',
    photos[26]!.id,
  );
  await expect(first).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(input).toBeVisible();
  await expect(input).toHaveValue('tram');
  await expect(page.locator('#search [role=status]')).toHaveText('4 photos');
  await expect(page.locator('.print').nth(1)).toHaveAttribute(
    'data-id',
    photos[4]!.id,
  );
  expect(await pose()).toEqual(panned);
  await page.keyboard.press('Escape');
  await expect(input).toBeHidden();
  await expect(first).toHaveAttribute('data-id', photos[0]!.id);
});

test('find similar stays hidden for photos without precomputed neighbours', async ({
  page,
}) => {
  await similarRoutes(page);
  const table = page.waitForResponse('**/gallery/similar.json');
  await page.goto(`/photo/${photos[47]!.id}`);
  await expect(
    page.getByRole('button', { name: '← All photos' }),
  ).toBeVisible();
  await table;
  await expect(page.getByRole('button', { name: 'Find similar' })).toBeHidden();
  await page.keyboard.press('ArrowLeft');
  await expect(page).toHaveURL(`/photo/${photos[46]!.id}`);
  await expect(
    page.getByRole('button', { name: 'Find similar' }),
  ).toBeVisible();
});

test('a direct photo link focuses the navigation without a ring until the keyboard moves', async ({
  page,
  isMobile,
}) => {
  const back = page.getByRole('button', { name: '← All photos' });
  const ring = () => back.evaluate((el) => el.matches(':focus-visible'));
  await page.goto('/');
  const print = page.locator('.print').first();
  if (isMobile) await print.tap();
  else await print.click();
  await expect(back).toBeFocused();
  expect(await ring()).toBe(false);
  await page.goto(`/photo/${photos[5]!.id}`);
  await expect(page.locator('#frame img')).toBeVisible();
  await expect(back).toBeFocused();
  expect(await ring()).toBe(false);
  await expect(back).toHaveCSS('outline-style', 'none');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(back).toBeFocused();
  expect(await ring()).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL('/');
});
