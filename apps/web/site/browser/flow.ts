import { expect, test } from '@playwright/test';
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
