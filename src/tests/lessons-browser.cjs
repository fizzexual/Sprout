// Usage: node src/tests/lessons-browser.cjs <served Pages directory URL>
const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');

async function main() {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const teacher = await browser.newPage();
    await teacher.goto(process.argv[2]);
    await teacher.getByRole('link', { name: 'Lessons', exact: true }).click();
    await teacher.getByRole('button', { name: 'Create a lesson' }).click();
    await teacher.getByLabel('Lesson title').fill('Square a number');
    await teacher.getByLabel('Starter code').fill('task square(n):\n    give n');
    await teacher.locator('#checks-input').fill('square(3) == 9\nsquare(0) == 0');
    await teacher.getByRole('button', { name: 'Preview lesson' }).click();
    await teacher.getByRole('heading', { name: 'Square a number' }).waitFor();
    await teacher.getByLabel('Your code').fill('task square(n):\n    give n * n');

    const student = await browser.newPage({ viewport: { width: 390, height: 800 } });
    let resume;
    const scriptReady = new Promise(resolve => { resume = resolve; });
    await student.route('**/lessons/page.js', async route => {
      await scriptReady;
      await route.continue();
    });
    await student.goto(teacher.url(), { waitUntil: 'commit' });
    await student.getByText('Loading lesson…', { exact: true }).waitFor();
    assert.equal(await student.getByRole('button', { name: 'Check answer' }).count(), 0);
    assert.equal(await student.getByRole('button', { name: 'Create a lesson' }).isEnabled(), false);
    resume();
    await student.getByRole('heading', { name: 'Square a number' }).waitFor();
    const editor = student.getByLabel('Your code');
    assert.equal(await editor.inputValue(), 'task square(n):\n    give n');
    await student.getByRole('button', { name: 'Check answer' }).click();
    await student.getByText('1 of 2 checks passed.', { exact: true }).waitFor();
    await editor.fill('task square(n):\n    give n * n');
    await student.getByLabel('Explain steps').check();
    await student.getByRole('button', { name: 'Check answer' }).click();
    await student.getByText('2 of 2 checks passed.', { exact: true }).waitFor();
    assert.ok(await student.locator('#output-panel').evaluate(panel => panel.open));
    console.log('Shared lesson passed in a fresh browser session.');
  } finally {
    await browser.close();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
