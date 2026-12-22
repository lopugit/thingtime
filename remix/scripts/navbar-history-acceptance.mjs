import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';

const origin = new URL(process.env.THINGTIME_WEB_URL ?? 'http://127.0.0.1:17991').origin;
assert.match(origin, /^http:\/\/127\.0\.0\.1:/, 'Use a task-owned local Vite shell');
const playwrightModule = process.env.PLAYWRIGHT_MODULE;
assert.ok(playwrightModule, 'Set PLAYWRIGHT_MODULE to the installed Playwright entry file');
const { chromium } = await import(pathToFileURL(playwrightModule).href);
const browser = await chromium.launch({ channel: 'chrome', chromiumSandbox: true });

try {
  for (const [width, host, signedIn] of [
    [1280, 'web', false], [1280, 'macOS', false], [920, 'macOS', true],
    [390, 'iOS', false], [375, 'iOS', true], [320, 'iOS', true], [320, 'web', true]
  ]) {
    const ios = host === 'iOS';
    const user = signedIn ? { id: 'nav-fixture', username: 'navigation', displayName: 'Navigation Test Account' } : null;
    const context = await browser.newContext({ viewport: { width, height: 840 }, hasTouch: ios });
    try {
      // Let NativeBridgeHost apply its real WebView class as it does on iOS.
      if (ios) {
        await context.addInitScript(() => {
          window.thingtimeNativeBridge = { isNativeWebView: true, postMessage() {} };
        });
      }
      if (host === 'macOS') {
        await context.addInitScript(() => { window.thingtimeDesktop = { platform: 'darwin' }; });
      }
      await context.route(`${origin}/api/**`, route => {
        const { pathname } = new URL(route.request().url());
        if (pathname === '/api/root-data') {
          return route.fulfill({ json: { user, dataPlane: 'home', envFromCookie: {}, devKitEnv: {} } });
        }
        if (pathname === '/api/v1/auth/me') return route.fulfill({ json: { user } });
        return route.fulfill({ status: 503, json: {} });
      });

      const page = await context.newPage();
      await page.goto(origin, { waitUntil: 'domcontentloaded' });
      const nav = page.locator('.thingtimeTopNav nav');
      const back = nav.getByRole('button', { name: 'Back', exact: true });
      const forward = nav.getByRole('button', { name: 'Forward', exact: true });
      const refresh = nav.getByRole('button', { name: 'Refresh', exact: true });
      const menu = page.getByRole('button', { name: 'Open menu', exact: true });
      const search = nav.getByRole('button', { name: 'Open Commander search', exact: true });
      const login = nav.getByRole('link', { name: /login/i });
      const home = nav.getByRole('link', { name: 'Home', exact: true });
      const account = signedIn ? nav.getByRole('link', { name: user.displayName }) : login;
      const bell = nav.getByRole('button', { name: 'Notifications', exact: true });
      const lopu = nav.getByRole('button', { name: 'Talk to Lopu' });
      if (host === 'macOS') await page.locator('html.thingtime-electron-desktop').waitFor();
      if (ios) await page.locator('html.thingtime-native-webview').waitFor();

      const boxes = await Promise.all([menu, back, forward, refresh, ...(width >= 768 ? [home] : []), search, account, ...(signedIn ? [bell] : []), lopu].map(async control => {
        await control.waitFor();
        return control.boundingBox();
      }));
      assert.ok(boxes.every(box => box.x >= 0 && box.x + box.width <= width));
      for (let i = 1; i < boxes.length; i++) {
        assert.ok(boxes[i - 1].x + boxes[i - 1].width <= boxes[i].x + 1, 'Navbar controls must not overlap');
      }

      if (width < 768) assert.equal(await home.count(), 0, 'The page menu supplies Home at phone widths');

      const press = control => ios ? control.tap() : control.click();
      const path = signedIn ? '/profile' : '/login';
      await press(account);
      await page.waitForURL(`${origin}${path}`);
      if (ios) await back.tap();
      else {
        await back.focus();
        await back.press('Enter');
      }
      await page.waitForURL(`${origin}/`);
      await press(forward);
      await page.waitForURL(`${origin}${path}`);
      const timeOrigin = await page.evaluate(() => performance.timeOrigin);
      await Promise.all([page.waitForEvent('load'), press(refresh)]);
      assert.equal(page.url(), `${origin}${path}`);
      await account.waitFor();
      await press(back);
      await page.waitForURL(`${origin}/`);
      await press(forward);
      await page.waitForURL(`${origin}${path}`);
      assert.ok(await page.evaluate(previous => performance.timeOrigin > previous, timeOrigin));
      assert.equal(await page.evaluate(() => performance.getEntriesByType('navigation')[0].type), 'reload');

      await page.goto(origin, { waitUntil: 'domcontentloaded' });
      await press(menu);
      const close = page.getByRole('button', { name: 'Close menu', exact: true });
      await press(close);
      await press(search);
      const dialog = page.getByRole('dialog').filter({ visible: true }).first();
      await dialog.waitFor();
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      if (process.env.NAVBAR_EVIDENCE_DIR) {
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.screenshot({ path: `${process.env.NAVBAR_EVIDENCE_DIR}/navbar-${host}-${width}.png` });
      }
      console.log(`${width}px ${host}, ${signedIn ? 'signed in' : 'signed out'}: navigation, reload, drawer and search passed`);
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}
