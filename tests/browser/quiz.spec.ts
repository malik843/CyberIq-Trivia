import { test, expect } from '@playwright/test';

test('keyboard entry, five answers, results and clean restart', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByLabel('Your name')).toBeFocused();
  await page.getByLabel('Your name').fill('   ');
  await page.getByRole('button', {name:'Let’s play'}).click();
  await expect(page.locator('#name-error')).toHaveText('Please enter your name to begin.');
  await page.getByLabel('Your name').fill('  Alex  ');
  await page.getByLabel('Your name').press('Enter');
  await expect(page.locator('.option-letter')).toHaveText(['A', 'B', 'C', 'D']);
  await expect(page.locator('video')).toHaveCount(0);
  for (const [index, option] of ['C','D','A','B','A'].entries()) {
    await expect(page.getByText(`${index+1} of 5`, {exact:false})).toBeVisible();
    await expect(page.getByRole('heading', {level:1})).toBeFocused();
    const radio = page.locator(`input[value="${option}"]`);
    await radio.focus();
    await page.keyboard.press('Space');
    await expect(radio).toBeChecked();
    await page.getByRole('button', {name:index===4 ? 'See my results':'Next'}).click();
  }
  await expect(page.getByText(/% accuracy/)).toBeVisible();
  await expect(page.locator('video')).toHaveCount(0);
  await expect(page.getByRole('heading', {level:1})).toContainText('Alex!');
  await page.getByRole('button', {name:'Play again'}).click();
  await expect(page.getByLabel('Your name')).toHaveValue('');
  await expect(page.getByLabel('Your name')).toBeFocused();
  expect(await page.evaluate(()=>window.scrollY)).toBe(0);
});

test('launches a valid welcome form once and bypasses the motion for reduced-motion users', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Your name').fill('Launch');
  const start = page.getByRole('button', { name: 'Let’s play' });
  await start.click();
  await expect(start).toBeDisabled();
  await expect(page.getByText('1 of 5', { exact: false })).toBeVisible();

  await page.goto('/');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.getByLabel('Your name').fill('Accessible');
  await page.getByRole('button', { name: 'Let’s play' }).click();
  await expect(page.getByText('1 of 5', { exact: false })).toBeVisible();
});

test('deadline auto-submits selections and unanswered questions', async ({ page }) => {
  await page.clock.install();
  await page.goto('/');
  await page.getByLabel('Your name').fill('Timer');
  await page.getByRole('button', {name:'Let’s play'}).click();
  await page.locator('label.option').filter({has: page.locator('input[value="C"]')}).click();
  await page.clock.fastForward(30000);
  await expect(page.getByText('2 of 5', {exact:false})).toBeVisible();
  await expect(page.getByRole('timer')).toHaveText('00:30');
  await page.clock.fastForward(30000);
  await expect(page.getByText('3 of 5', {exact:false})).toBeVisible();
  await page.clock.fastForward(30000);
  await page.clock.fastForward(30000);
  await page.clock.fastForward(30000);
  await expect(page.getByText(/% accuracy/)).toBeVisible();
  await expect(page.getByText('Unanswered · Time expired', {exact:true})).toHaveCount(4);
});

for (const width of [320,390,640,768,1024,1280,1920]) test(`layout fits ${width}px viewport`, async ({page}, testInfo) => {
  await page.setViewportSize({width,height:844});
  await page.goto('/');
  await expect(page.getByRole('button', {name:'Let’s play'})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({path:testInfo.outputPath('welcome.png'),fullPage:true});
  await page.getByLabel('Your name').fill('A'.repeat(80));
  await page.getByRole('button', {name:'Let’s play'}).click();
  await expect(page.getByRole('heading', {level:1})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({path:testInfo.outputPath('question.png'),fullPage:true});
  for (let i=0;i<5;i++) {
    await page.locator('label.option').filter({has: page.locator('input[value="A"]')}).click();
    await expect(page.locator('input[value="A"]')).toBeChecked();
    await page.getByRole('button', {name:i===4 ? 'See my results':'Next'}).click();
  }
  await expect(page.getByText(/% accuracy/)).toBeVisible();
  await page.screenshot({path:testInfo.outputPath('results.png'),fullPage:true});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});


test('200% zoom reflows welcome, questions and results', async ({page}) => {
  await page.setViewportSize({width:1280,height:900});
  await page.goto('/');
  await page.evaluate(() => { document.documentElement.style.zoom = '2'; });
  const fits = async () => expect(await page.evaluate(() => {
    return [...document.querySelectorAll('main, section, input, button, label.option')].every(el => {
      const rect = el.getBoundingClientRect();
      return rect.left >= -1 && rect.right <= window.innerWidth + 1;
    });
  })).toBe(true);
  await fits();
  await page.getByLabel('Your name').fill('A'.repeat(80));
  await page.getByRole('button',{name:'Let’s play'}).click();
  for(let i=0;i<5;i++) {
    await fits();
    await expect(page.getByRole('heading',{level:1})).toBeVisible();
    await page.locator('label.option').filter({has:page.locator('input[value="A"]')}).click();
    await page.getByRole('button',{name:i===4?'See my results':'Next'}).click();
  }
  await fits();
  await expect(page.getByText(/% accuracy/)).toBeVisible();
  await page.getByRole('button',{name:'Play again'}).click();
  await expect(page.getByLabel('Your name')).toBeFocused();
});

for (const viewport of [
  { width: 1280, height: 720 },
  { width: 1366, height: 768 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
  { width: 2560, height: 1440 },
  { width: 3840, height: 2160 },
]) test(`all stages fit within ${viewport.width}x${viewport.height} desktop viewport`, async ({ page }) => {
  await page.setViewportSize(viewport);
  await page.goto('/');
  const assertFitsViewport = async () => {
    const metrics = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      scrollHeight: document.documentElement.scrollHeight,
      innerHeight: window.innerHeight,
    }));
    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth);
    expect(metrics.scrollHeight).toBeLessThanOrEqual(metrics.innerHeight);
  };
  await expect(page.getByRole('button', { name: 'Let’s play' })).toBeVisible();
  await assertFitsViewport();
  await page.getByLabel('Your name').fill('Alex Morgan');
  await page.getByRole('button', { name: 'Let’s play' }).click();
  for (let i = 0; i < 5; i++) {
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await assertFitsViewport();
    await page.locator('label.option').filter({ has: page.locator('input[value="A"]') }).click();
    await page.getByRole('button', { name: i === 4 ? 'See my results' : 'Next' }).click();
  }
  await expect(page.getByText(/% accuracy/)).toBeVisible();
  await assertFitsViewport();
});

test('saves compact session with name locally, renders local QR code, and opens /r link with name', async ({ page }) => {
  const externalRequests: string[] = [];
  page.on('request', req => {
    const url = req.url();
    if (!url.startsWith('http://127.0.0.1:3100') && !url.startsWith('data:') && !url.startsWith('blob:')) {
      externalRequests.push(url);
    }
  });

  await page.goto('/');
  await expect(page.locator('input[type="checkbox"]')).toHaveCount(0);
  await page.getByLabel('Your name').fill('Ada Lovelace');
  await page.getByRole('button', { name: 'Let’s play' }).click();
  for (let i = 0; i < 5; i += 1) {
    await page.locator('label.option').first().click();
    await page.getByRole('button', { name: i === 4 ? 'See my results' : 'Next' }).click();
  }

  await expect(page.getByText(/% accuracy/)).toBeVisible();
  const qr = page.locator('svg.result-qr');
  await expect(qr).toBeVisible();
  await expect(qr.locator('path')).toHaveCount(1);
  expect(externalRequests).toEqual([]);

  const saved = await page.evaluate(() => {
    const index = JSON.parse(localStorage.getItem('identiko-cyber-iq-sessions:index:v1') ?? '[]');
    const id = index[index.length - 1];
    const raw = id ? localStorage.getItem(`identiko-cyber-iq-session:v1:${id}`) : null;
    return { index, id, raw, record: raw ? JSON.parse(raw) : null };
  });

  expect(saved.id).toMatch(/^[A-Z0-9]{6}$/);
  expect(saved.raw).toBeTruthy();
  expect(saved.raw!.length).toBeLessThan(220);
  expect(saved.record.n).toBe('Ada Lovelace');
  expect('c' in saved.record).toBe(false);
  expect(saved.record.q).toHaveLength(5);
  expect(saved.record.a).toHaveLength(5);
  expect(saved.record.ms).toHaveLength(5);

  const shareLink = page.getByRole('link', { name: /Open phone summary/i });
  const href = await shareLink.getAttribute('href');
  expect(href).toMatch(/^\/r#[A-Za-z0-9_-]+$/);

  // Open the stateless /r#<base64url> link in a fresh browser context (like a participant's phone with no localStorage)
  const phoneContext = await page.context().browser()!.newContext();
  const phonePage = await phoneContext.newPage();
  await phonePage.goto(`http://127.0.0.1:3100${href!}`);
  await expect(phonePage).toHaveURL(/\/r#[A-Za-z0-9_-]+$/);
  await expect(phonePage.getByRole('heading', { level: 1 })).toHaveText('Nice playing, Ada Lovelace!');
  await expect(phonePage.locator('.share-review-row')).toHaveCount(5);
  await expect(phonePage.getByText(saved.id).first()).toBeVisible();
  await phoneContext.close();

  await page.goto('/staff');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Staff Results Export');
  await expect(page.locator('.staff-table tbody tr')).toHaveCount(1);
  await expect(page.locator('.staff-table')).toContainText('Ada Lovelace');
  await expect(page.locator('.staff-table')).toContainText('Synced');

  const [jsonDownload] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export JSON' }).click(),
  ]);
  expect(jsonDownload.suggestedFilename()).toMatch(/^identiko-sessions-\d{4}-\d{2}-\d{2}\.json$/);

  const [csvDownload] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export CSV' }).click(),
  ]);
  expect(csvDownload.suggestedFilename()).toMatch(/^identiko-sessions-\d{4}-\d{2}-\d{2}\.csv$/);
});

test('queues failed syncs offline, retries cleanly, and keeps /api/sessions idempotent', async ({ page, request }) => {
  let failSync = true;
  await page.route('**/api/sessions', async route => {
    if (route.request().method() === 'POST' && failSync) {
      await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ ok: false }) });
      return;
    }
    await route.continue();
  });

  await page.goto('/');
  await page.getByLabel('Your name').fill('Offline Guest');
  await page.getByRole('button', { name: 'Let’s play' }).click();
  for (let i = 0; i < 5; i += 1) {
    await page.locator('label.option').first().click();
    await page.getByRole('button', { name: i === 4 ? 'See my results' : 'Next' }).click();
  }

  await expect(page.locator('svg.result-qr')).toBeVisible();
  await page.waitForFunction(() => {
    const queue = JSON.parse(localStorage.getItem('identiko-cyber-iq-sync-queue:v1') ?? '[]');
    return queue.length === 1;
  });

  await page.goto('/staff');
  await expect(page.locator('.staff-table')).toContainText('Offline Guest');
  await expect(page.locator('.staff-table')).toContainText('Pending');

  failSync = false;
  await page.getByRole('button', { name: 'Sync now' }).click();
  await expect(page.locator('.staff-table')).toContainText('Synced');
  const queueAfter = await page.evaluate(() => JSON.parse(localStorage.getItem('identiko-cyber-iq-sync-queue:v1') ?? '[]'));
  expect(queueAfter).toEqual([]);

  // Verify backend POST /api/sessions is idempotent by id
  const payload = {
    id: 'IDEMP9',
    t: Date.now(),
    v: 1,
    q: ['Q01', 'Q02', 'Q03', 'Q04', 'Q05'],
    a: [0, 1, 2, 3, null],
    ms: [2000, 3000, 4000, 5000, 30000],
    s: 2,
    n: 'Offline Guest',
  };
  const first = await request.post('/api/sessions', { data: payload });
  expect(first.status()).toBe(200);
  const firstJson = await first.json();
  expect(firstJson.ok).toBe(true);
  expect(firstJson.duplicate).toBe(false);

  const second = await request.post('/api/sessions', { data: payload });
  expect(second.status()).toBe(200);
  const secondJson = await second.json();
  expect(secondJson.ok).toBe(true);
  expect(secondJson.duplicate).toBe(true);
});


