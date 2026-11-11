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
  await page.clock.fastForward(120000);
  await expect(page.getByText('2 of 5', {exact:false})).toBeVisible();
  await expect(page.getByRole('timer')).toHaveText('02:00');
  await page.clock.fastForward(120000);
  await expect(page.getByText('3 of 5', {exact:false})).toBeVisible();
  await page.clock.fastForward(120000);
  await page.clock.fastForward(120000);
  await page.clock.fastForward(120000);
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

