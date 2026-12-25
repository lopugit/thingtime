import { createHash } from 'node:crypto';
import { redactNotificationText } from '../errors/adminDiagnostic';
import { emitNotificationWithId } from './notifications';
import { historyHref } from './recordMessage';

// A connection (a personal access token, also the one behind an MCP connection)
// notifies the account that it belongs to. There is no recipient and no sender in
// the request: both come from the token.

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const FIELDS = ['requestId', 'title', 'text', 'href'];

// Without control, zero-width and text-direction characters.
const oneLine = (value: string): string => value.replace(/\s+/g, ' ').replace(/\p{C}/gu, '').trim();

/**
 * How the sender is shown. A token may be named anything, "Lopu" too, so the
 * server puts its own word in front and keeps the name inside the quotes.
 */
export const connectionSender = (tokenName: string): string => `Connection “${oneLine(tokenName.replace(/["“”„‟«»]/g, '')) || 'API token'}”`;

/** A page of this site, or null. Addresses under /api answer requests and are not pages. */
const pageHref = (value: string): string | null => {
	const href = historyHref(value);
	if (!href) return null;
	try {
		return /^\/+api(\/|$)/i.test(decodeURIComponent(new URL(href, 'https://thingtime.invalid').pathname)) ? null : href;
	} catch {
		return null;
	}
};

type Parsed = { ok: true; requestId: string; title: string; text: string; href: string | null } | { ok: false; error: string };

export const parseConnectionMessage = (body: any): Parsed => {
	const refuse = (error: string): Parsed => ({ ok: false, error });
	if (!body || typeof body !== 'object' || Array.isArray(body)) return refuse('Send { requestId, title, text?, href? }');
	const unknown = Object.keys(body).filter((key) => !FIELDS.includes(key));
	if (unknown.length) return refuse(`Unknown field: ${unknown[0].slice(0, 40)}. The recipient and the sender are always this connection's own account and name`);
	if (typeof body.requestId !== 'string' || !UUID_V4.test(body.requestId)) return refuse('requestId must be a new UUID v4; use it again only to retry the same message');
	const title = typeof body.title === 'string' ? oneLine(body.title) : '';
	if (!title || title.length > 140) return refuse('title must be 1 to 140 characters');
	if (body.text !== undefined && typeof body.text !== 'string') return refuse('text must be plain text');
	const href = body.href === undefined ? null : typeof body.href === 'string' ? pageHref(body.href) : null;
	if (body.href !== undefined && !href) return refuse('href must be the path of a page on this site, such as /things');
	return { ok: true, requestId: body.requestId.toLowerCase(), title: redactNotificationText(title), text: redactNotificationText(body.text || ''), href };
};

export const sendConnectionMessage = async (
	userId: string,
	connection: { jti: string; name: string },
	body: unknown
): Promise<{ ok: false; status: number; error: string } | { ok: true; id: string; duplicate: boolean }> => {
	const parsed = parseConnectionMessage(body);
	if (parsed.ok === false) return { ok: false, status: 400, error: parsed.error };
	const id = `notification-connection-${createHash('sha256').update(JSON.stringify([userId, connection.jti, parsed.requestId])).digest('hex')}`;
	const saved = await emitNotificationWithId(id, {
		recipientId: userId,
		type: 'connection-message',
		actor: { id: `token:${connection.jti}`, displayName: connectionSender(connection.name) },
		title: parsed.title,
		preview: parsed.text,
		detail: parsed.text,
		href: parsed.href
	});
	return { ok: true, id, duplicate: !saved };
};
