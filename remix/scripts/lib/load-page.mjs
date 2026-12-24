// Full page loads for the browser scripts. When the network of the computer
// changes (Wi-Fi, VPN, Tailscale), Chrome aborts every open request, also those
// to 127.0.0.1, and the app of a page that was loading never starts. These load
// such a page again, at most twice. Every other failure is left as it is.
import { basename } from 'node:path';

const CHANGED = 'net::ERR_NETWORK_CHANGED', RETRIES = 2;

async function load(page, url, options, first) {
	const { again, ...rest } = options;
	let changed = false;
	const failed = (request) => { if (request.failure()?.errorText === CHANGED) changed = true; };
	page.on('requestfailed', failed);
	try {
		for (let attempt = 1; ; attempt += 1) {
			changed = false;
			let response;
			try {
				if (attempt === 1) response = await first(rest);
				else {
					// Chrome does not load the address it is on again when it has a #hash, and
					// cannot reload a page whose document failed, so leave the page first.
					await page.goto('about:blank');
					await again?.();
					response = await page.goto(url, rest);
				}
			} catch (error) {
				if (!error.message.includes(CHANGED)) throw error;
				changed = true;
				// Chrome's own error page comes after this and would interrupt the next load.
				await page.waitForURL('chrome-error://**', { timeout: 5000 }).catch(() => {});
			}
			if (!changed) return response;
			const what = `${basename(process.argv[1] || 'browser script')}: the network of this computer changed (${CHANGED}) while ${url} loaded, attempt ${attempt} of ${RETRIES + 1}`;
			if (attempt > RETRIES) throw new Error(`${what}. The page is not at fault: run the script again on a steady network.`);
			console.warn(`${what}. Loading it again.`);
		}
	} finally { page.off('requestfailed', failed); }
}

/**
 * `page.goto`, with its options. `again` runs before each repeated load, to
 * put back what the aborted load counted.
 */
export const gotoPage = (page, url, options = {}) => load(page, url, options, (rest) => page.goto(url, rest));
/** `page.reload`, the same way. */
export const reloadPage = (page, options = {}) => load(page, page.url(), options, (rest) => page.reload(rest));
