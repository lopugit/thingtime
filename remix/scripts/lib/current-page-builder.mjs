/** Opt in through Settings, or through the equivalent isolated fixture control. */
export async function enableGlobalBuilderMode(page) {
  await page.locator('[data-builder-mode-fixture], #lopuPageViewport').first().waitFor({ state: 'attached', timeout: 60000 });
  const fixture = page.locator('[data-builder-mode-fixture]');
  if (await fixture.isVisible()) {
    if (!await fixture.isChecked()) await fixture.press('Space');
    return;
  }

  const settings = await page.context().newPage();
  try {
    await settings.goto(new URL('/?settings=things', page.url()).href);
    const dialog = settings.getByRole('dialog');
    await dialog.locator('summary').filter({ hasText: /^Builder/ }).click();
    const preference = dialog.getByLabel('Builder mode', { exact: true });
    if (!await preference.isChecked()) await preference.press('Space');
  } finally {
    await settings.close();
  }
}

/** Enter Builder through the same control available to the user. */
export async function enableCurrentPageBuilder(page) {
  const toggle = page.getByRole('button', { name: 'Builder on current page', exact: true });
  // The Builder navbars name their drawer button the same whether open or closed.
  const openMenu = page.getByRole('button', { name: /^(Open menu|Open the drawer)$/ });
  if (!await toggle.isVisible()) await enableGlobalBuilderMode(page);
  await toggle.or(openMenu).first().waitFor({ timeout: 60000 });
  const openedMenu = !await toggle.isVisible();
  if (openedMenu) await openMenu.first().click();
  await toggle.waitFor();
  if (await toggle.getAttribute('aria-pressed') !== 'true') {
    await toggle.press('Enter');
  } else if (openedMenu) {
    // By keyboard: the open drawer can cover or move the navbar on a phone.
    await page.getByRole('button', { name: /^(Close menu|Open the drawer)$/ }).first().press('Enter');
  }
}
