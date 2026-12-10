// A layer set on the controller (#1126, #1127): its supporting layers are switches in its card, a
// magnifier that starts off comes on from there with its glass, and the card shows one legend.
const { test, assert, controller, devSurface } = require('./studio.cjs');

test.use({ setup: 'set' });

test.describe('layer set', () => {
  test('a magnifier in a set starts off and is switched on from the set\'s card (#1126)', async ({ studio }) => {
    await devSurface(studio);
    const { tv, press } = await controller(studio);
    // A slow controller, as CI's runner: there the drawing's legend was made small, and showed twice (#1126).
    const cdp = await tv.context().newCDPSession(tv);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 8 });
    await press('Drawing', true);
    const row = tv.locator('.set-member', { hasText: 'Magnifier' });
    await row.waitFor();
    const toggle = row.locator(':scope > .control input.switch');
    assert.equal(await toggle.isChecked(), false, 'the magnifier starts off');
    assert.equal(await row.locator('.layer-hero').isVisible(), false, 'no glass while it is off');
    // The drawing's picture shows, on black as the table shows it (#1127).
    await tv.locator('.set-main .mrs-plan.is-on-black').waitFor();
    // Back and Next only: the phases come one at a time, as a guide shows them (#1129).
    await tv.waitForFunction(() => getComputedStyle(document.querySelector('.set-main .step-button.is-play')).display === 'none');
    // Every phase in, for the picture.
    for (let i = 0; i < 6; i++) await tv.locator('.layer-open:not([hidden]) button[aria-label="Next step"]:visible:enabled').first().click({ timeout: 5000 }).catch(() => {});
    await toggle.click({ force: true });
    await row.locator('.layer-hero .mrs-lens-glass').waitFor();
    assert.equal(await toggle.isChecked(), true);
    // The glass takes the drawing's place on the controller, and the card shows its legend once.
    await tv.locator('.set-main .mrs-plan').waitFor({ state: 'hidden' });
    // One legend once the set's card is laid out: the drawing's own is nested in it, not beside it.
    // (On the slower CI runner the drawing's card can stand on its own for a moment before it is nested.)
    await tv.waitForFunction(() => [...document.querySelectorAll('.stage-legend')].filter((e) => e.checkVisibility()).length <= 1, null, { timeout: 15000 }).catch(async (error) => {
      const shown = await tv.evaluate(() =>
        [...document.querySelectorAll('.stage-legend')].filter((e) => e.checkVisibility()).map((e) => {
          const card = e.closest('.layer-card, .layer-open, [data-layer]');
          const chain = []; for (let n = e.parentElement; n && n !== document.body; n = n.parentElement) chain.push(`${n.tagName.toLowerCase()}.${[...n.classList].join('.')}${n.dataset.layer ? '#' + n.dataset.layer : ''}`);
          return `${getComputedStyle(e).display} ${e.className} hidden=${e.hidden} :: ${chain.join(' < ')}`;
        })
      );
      throw new Error(`${error.message}\nlegends shown: ${JSON.stringify(shown, null, 1)}`);
    });
    // The drawing's own legend stays away inside the set, even when it is small (#1126).
    assert.equal(await tv.evaluate(() => [...document.querySelectorAll('.set-main .stage-legend')].filter((e) => e.checkVisibility()).length), 0);
    await tv.locator('.set-member .mrs-lens-glass p').waitFor({ state: 'hidden' });
    await tv.waitForTimeout(1500);
    await studio.shot(tv, 'tv-set-magnifier');
    await toggle.click({ force: true });
    await row.locator('.layer-hero').waitFor({ state: 'hidden' });
    // Closed and opened again, the set starts as its places say: the magnifier off.
    await press('Drawing', false);
    await press('Drawing', true);
    await tv.locator('.set-member', { hasText: 'Magnifier' }).waitFor();
    assert.equal(await tv.locator('.set-member > .control input.switch').isChecked(), false);
  });
});
