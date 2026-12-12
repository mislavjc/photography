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
