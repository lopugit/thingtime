// Client-side decoding for stored files the server keeps opaque
// (application/octet-stream). The server deliberately never sniffs text or
// archives into an inline type, so the bytes stay an inert download; this
// module turns them into *data* for a text-only preview. Nothing here produces
// HTML, URLs to follow or executable content: callers render strings as React
// text nodes and trees as plain rows.
//
// Recognised encodings: Apple binary and XML property lists (including
// NSKeyedArchiver object graphs such as the rich-text "Document" files iOS
// shares), JSON, RTF, Unicode/legacy text, Base64-wrapped payloads and
// gzip/zlib streams. Anything else falls back to a hex view.

export type DataNode =
	| { kind: 'null' }
	| { kind: 'boolean'; value: boolean }
	| { kind: 'number'; value: string }
	| { kind: 'string'; value: string }
	| { kind: 'date'; value: string }
	| { kind: 'data'; bytes: Uint8Array }
	| { kind: 'uid'; value: number }
	| { kind: 'list'; label: string; items: DataNode[] }
	// `text` marks an object whose meaning is its text (an attributed string).
	| { kind: 'map'; label: string; entries: Array<[string, DataNode]>; text?: string }
	// A cycle or a dangling archive reference, shown instead of recursing.
	| { kind: 'reference'; label: string };

export type TextEncodingName = 'utf-8' | 'utf-16le' | 'utf-16be' | 'windows-1252';

export type EncodedSniff =
	| { kind: 'empty' }
	| { kind: 'binary-plist' }
	| { kind: 'gzip' }
	| { kind: 'zlib' }
	| { kind: 'base64'; inner: string }
	| { kind: 'text'; encoding: TextEncodingName; bom: number; format: 'plain' | 'json' | 'xml-plist' | 'rtf' }
	| { kind: 'binary' };

// Formats whose meaning needs every byte (a trailer, a closing brace).
export const sniffNeedsWholeFile = (sniff: EncodedSniff): boolean =>
	sniff.kind === 'binary-plist' ||
	sniff.kind === 'base64' ||
	sniff.kind === 'gzip' ||
	sniff.kind === 'zlib' ||
	(sniff.kind === 'text' && sniff.format !== 'plain');

const startsWith = (bytes: Uint8Array, signature: readonly number[], at = 0) =>
	bytes.length >= at + signature.length && signature.every((value, index) => bytes[at + index] === value);

const BPLIST = [0x62, 0x70, 0x6c, 0x69, 0x73, 0x74, 0x30, 0x30]; // "bplist00"
const GZIP = [0x1f, 0x8b, 0x08];

const isZlibHeader = (bytes: Uint8Array) =>
	bytes.length >= 2 && (bytes[0] & 0x0f) === 8 && bytes[0] >> 4 <= 7 && ((bytes[0] << 8) | bytes[1]) % 31 === 0 && (bytes[1] & 0x20) === 0;

// A sample may end inside a UTF-8 sequence; drop that tail before a strict decode.
export const trimPartialUtf8 = (bytes: Uint8Array): Uint8Array => {
	for (let back = 1; back <= Math.min(3, bytes.length); back += 1) {
		const byte = bytes[bytes.length - back];
		if ((byte & 0xc0) === 0x80) continue; // continuation byte
		const need = byte >= 0xf0 ? 4 : byte >= 0xe0 ? 3 : byte >= 0xc0 ? 2 : 1;
		return need > back ? bytes.subarray(0, bytes.length - back) : bytes;
	}
	return bytes;
};

const decoderFor = (encoding: TextEncodingName, fatal = false) => {
	try {
		return new TextDecoder(encoding, { fatal });
	} catch {
		return null;
	}
};

// Proportion of characters that only binary data uses. Tab, newlines, form
// feed and ESC (ANSI-coloured logs) are ordinary text.
const controlRatio = (text: string): number => {
	if (!text) return 0;
	let control = 0;
	for (let index = 0; index < text.length; index += 1) {
		const code = text.charCodeAt(index);
		if ((code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d && code !== 0x0c && code !== 0x0b && code !== 0x1b) || code === 0x7f || code === 0xfffd)
			control += 1;
	}
	return control / text.length;
};

const MAX_CONTROL_RATIO = 0.02;

const decodeStrict = (bytes: Uint8Array, encoding: TextEncodingName): string | null => {
	const decoder = decoderFor(encoding, true);
	if (!decoder) return null;
	try {
		return decoder.decode(bytes);
	} catch {
		return null;
	}
};

const utf16Guess = (bytes: Uint8Array): TextEncodingName | null => {
	const sample = bytes.subarray(0, Math.min(bytes.length, 4096));
	if (sample.length < 4) return null;
	let evenZero = 0,
		oddZero = 0;
	for (let index = 0; index + 1 < sample.length; index += 2) {
		if (sample[index] === 0) evenZero += 1;
		if (sample[index + 1] === 0) oddZero += 1;
	}
	const pairs = Math.floor(sample.length / 2);
	if (oddZero / pairs > 0.3 && evenZero / pairs < 0.05) return 'utf-16le';
	if (evenZero / pairs > 0.3 && oddZero / pairs < 0.05) return 'utf-16be';
	return null;
};

/** Detects whether a sample is text and in which encoding. `complete` says the
 * sample is the whole file, so a trailing partial character is a real error. */
export const detectTextEncoding = (sample: Uint8Array, complete: boolean): { encoding: TextEncodingName; bom: number; text: string } | null => {
	const check = (encoding: TextEncodingName, bom: number, bytes: Uint8Array) => {
		const text = decodeStrict(bytes, encoding);
		return text !== null && controlRatio(text) <= MAX_CONTROL_RATIO ? { encoding, bom, text } : null;
	};
	if (startsWith(sample, [0xef, 0xbb, 0xbf])) return check('utf-8', 3, complete ? sample.subarray(3) : trimPartialUtf8(sample.subarray(3)));
	const even = (bytes: Uint8Array) => (complete ? bytes : bytes.subarray(0, bytes.length - (bytes.length % 2)));
	if (startsWith(sample, [0xff, 0xfe])) return check('utf-16le', 2, even(sample.subarray(2)));
	if (startsWith(sample, [0xfe, 0xff])) return check('utf-16be', 2, even(sample.subarray(2)));
	const utf16 = utf16Guess(sample);
	if (utf16) return check(utf16, 0, even(sample));
	if (sample.includes(0)) return null;
	return check('utf-8', 0, complete ? sample : trimPartialUtf8(sample)) || (() => {
		const legacy = check('windows-1252', 0, sample);
		if (!legacy) return null;
		let high = 0;
		for (const byte of sample) if (byte >= 0x80) high += 1;
		// Random binary is roughly half high bytes; real legacy text is mostly ASCII.
		return high / Math.max(1, sample.length) <= 0.3 ? legacy : null;
	})();
};

const BASE64_TEXT = /^[A-Za-z0-9+/_-]+={0,2}$/;

const base64Inner = (text: string): string | null => {
	const compact = text.replace(/\s+/g, '');
	if (compact.length < 24 || !BASE64_TEXT.test(compact)) return null;
	const head = decodeBase64(compact.slice(0, Math.min(compact.length, 64) - (Math.min(compact.length, 64) % 4)));
	if (!head) return null;
	if (startsWith(head, BPLIST)) return 'Binary property list';
	// zlib's two-byte header is too weak a signal inside arbitrary Base64 text.
	if (startsWith(head, GZIP)) return 'GZIP data';
	return null;
};

export const decodeBase64 = (text: string): Uint8Array | null => {
	const compact = text.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
	const padded = compact.length % 4 === 0 ? compact : compact + '='.repeat(4 - (compact.length % 4));
	if (padded.length % 4 === 1 || !/^[A-Za-z0-9+/]*={0,2}$/.test(padded)) return null;
	try {
		const binary = atob(padded);
		const bytes = new Uint8Array(binary.length);
		for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
		return bytes;
	} catch {
		return null;
	}
};

// Linear prolog scan (no backtracking regex over file text): an XML
// declaration, then comments and at most one plist DOCTYPE, then <plist.
const isXmlPlist = (text: string): boolean => {
	if (!text.startsWith('<?xml')) return false;
	let at = text.indexOf('>');
	if (at < 0) return false;
	at += 1;
	let doctype = false;
	for (;;) {
		while (at < text.length && /\s/.test(text[at])) at += 1;
		if (text.startsWith('<!--', at)) {
			const end = text.indexOf('-->', at + 4);
			if (end < 0) return false;
			at = end + 3;
		} else if (!doctype && text.slice(at, at + 9).toUpperCase() === '<!DOCTYPE') {
			const end = text.indexOf('>', at);
			if (end < 0 || !/^<!DOCTYPE\s+plist(\s|$)/i.test(text.slice(at, end))) return false;
			doctype = true;
			at = end + 1;
		} else break;
	}
	return /^<plist[\s>]/i.test(text.slice(at, at + 7));
};

const textFormat = (text: string): 'plain' | 'json' | 'xml-plist' | 'rtf' => {
	const trimmed = text.replace(/^\s+/, '');
	if (trimmed.startsWith('{\\rtf')) return 'rtf';
	if (isXmlPlist(trimmed)) return 'xml-plist';
	if (trimmed.startsWith('{') || trimmed.startsWith('[')) return 'json';
	return 'plain';
};

/** Classifies the leading bytes of a file. `complete` is true when `head`
 * holds every byte of the file. */
export const sniffEncodedBytes = (head: Uint8Array, complete: boolean): EncodedSniff => {
	if (!head.length) return { kind: 'empty' };
	if (startsWith(head, BPLIST)) return { kind: 'binary-plist' };
	if (startsWith(head, GZIP)) return { kind: 'gzip' };
	const text = detectTextEncoding(head, complete);
	if (text) {
		const inner = base64Inner(text.text);
		if (inner) return { kind: 'base64', inner };
		return { kind: 'text', encoding: text.encoding, bom: text.bom, format: textFormat(text.text) };
	}
	if (isZlibHeader(head)) return { kind: 'zlib' };
	return { kind: 'binary' };
};

// ------------------------------------------------------------------ plists

const APPLE_EPOCH_MS = Date.UTC(2001, 0, 1);

const appleDate = (seconds: number): DataNode => {
	const ms = APPLE_EPOCH_MS + seconds * 1000;
	const date = new Date(ms);
	return Number.isFinite(date.getTime()) ? { kind: 'date', value: date.toISOString() } : { kind: 'number', value: String(seconds) };
};

class PlistError extends Error {}

/** Parses an Apple binary property list (bplist00). Shared objects are parsed
 * once, so a heavily shared graph cannot expand exponentially, and cycles
 * become `reference` nodes. */
export const parseBinaryPlist = (bytes: Uint8Array): DataNode => {
	if (!startsWith(bytes, BPLIST) || bytes.length < 40) throw new PlistError('Not a binary property list');
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const trailer = bytes.length - 32;
	const offsetSize = bytes[trailer + 6];
	const refSize = bytes[trailer + 7];
	const big = (at: number) => view.getBigUint64(at);
	const objectCount = big(trailer + 8),
		top = big(trailer + 16),
		tableOffset = big(trailer + 24);
	if (![1, 2, 4, 8].includes(offsetSize) || ![1, 2, 4, 8].includes(refSize)) throw new PlistError('Unsupported property list sizes');
	if (objectCount < BigInt(1) || top >= objectCount || tableOffset < BigInt(8)) throw new PlistError('Invalid property list trailer');
	if (tableOffset + objectCount * BigInt(offsetSize) > BigInt(trailer)) throw new PlistError('Truncated property list offsets');
	const count = Number(objectCount);

	const readUint = (at: number, size: number): number => {
		if (at < 0 || at + size > trailer) throw new PlistError('Property list read out of range');
		let value = 0;
		for (let index = 0; index < size; index += 1) value = value * 256 + bytes[at + index];
		if (!Number.isSafeInteger(value)) throw new PlistError('Property list reference too large');
		return value;
	};
	const offsetOf = (index: number) => readUint(Number(tableOffset) + index * offsetSize, offsetSize);

	const memo = new Map<number, DataNode>();
	const active = new Set<number>();

	// Returns [count, start of payload] for a marker's low nibble.
	const lengthAt = (at: number, nibble: number): [number, number] => {
		if (nibble !== 0x0f) return [nibble, at + 1];
		const marker = bytes[at + 1];
		if (marker >> 4 !== 0x1) throw new PlistError('Invalid property list length');
		const size = 1 << (marker & 0x0f);
		if (size > 8) throw new PlistError('Property list length too large');
		return [readUint(at + 2, size), at + 2 + size];
	};

	const refs = (start: number, length: number): number[] => {
		if (start + length * refSize > trailer) throw new PlistError('Truncated property list container');
		return Array.from({ length }, (_, index) => readUint(start + index * refSize, refSize));
	};

	const parse = (index: number): DataNode => {
		if (index >= count) return { kind: 'reference', label: `missing object ${index}` };
		const cached = memo.get(index);
		if (cached) return cached;
		if (active.has(index)) return { kind: 'reference', label: `↺ object ${index}` };
		active.add(index);
		const node = parseAt(offsetOf(index));
		active.delete(index);
		memo.set(index, node);
		return node;
	};

	const parseAt = (at: number): DataNode => {
		if (at < 8 || at >= trailer) throw new PlistError('Property list object out of range');
		const marker = bytes[at],
			high = marker >> 4,
			low = marker & 0x0f;
		switch (high) {
			case 0x0:
				if (marker === 0x00 || marker === 0x0f) return { kind: 'null' };
				if (marker === 0x08 || marker === 0x09) return { kind: 'boolean', value: marker === 0x09 };
				throw new PlistError('Unknown property list marker');
			case 0x1: {
				const size = 1 << low;
				if (at + 1 + size > trailer) throw new PlistError('Truncated property list integer');
				if (size === 16) {
					// 128-bit integers keep their low 64 bits signed, as CoreFoundation does.
					return { kind: 'number', value: view.getBigInt64(at + 9).toString() };
				}
				if (size === 8) return { kind: 'number', value: view.getBigInt64(at + 1).toString() };
				if (size > 8) throw new PlistError('Unsupported property list integer');
				return { kind: 'number', value: String(readUint(at + 1, size)) };
			}
			case 0x2: {
				if (low === 2 && at + 5 <= trailer) return { kind: 'number', value: String(view.getFloat32(at + 1)) };
				if (low === 3 && at + 9 <= trailer) return { kind: 'number', value: String(view.getFloat64(at + 1)) };
				throw new PlistError('Unsupported property list real');
			}
			case 0x3:
				if (marker !== 0x33 || at + 9 > trailer) throw new PlistError('Invalid property list date');
				return appleDate(view.getFloat64(at + 1));
			case 0x4: {
				const [length, start] = lengthAt(at, low);
				if (start + length > trailer) throw new PlistError('Truncated property list data');
				return { kind: 'data', bytes: bytes.slice(start, start + length) };
			}
			case 0x5: {
				const [length, start] = lengthAt(at, low);
				if (start + length > trailer) throw new PlistError('Truncated property list string');
				return { kind: 'string', value: new TextDecoder('windows-1252').decode(bytes.subarray(start, start + length)) };
			}
			case 0x6: {
				const [length, start] = lengthAt(at, low);
				if (start + length * 2 > trailer) throw new PlistError('Truncated property list string');
				return { kind: 'string', value: new TextDecoder('utf-16be').decode(bytes.subarray(start, start + length * 2)) };
			}
			case 0x7: {
				// bplist15+ UTF-8 strings; harmless to accept in a 00 container.
				const [length, start] = lengthAt(at, low);
				if (start + length > trailer) throw new PlistError('Truncated property list string');
				return { kind: 'string', value: new TextDecoder('utf-8').decode(bytes.subarray(start, start + length)) };
			}
			case 0x8:
				return { kind: 'uid', value: readUint(at + 1, low + 1) };
			case 0xa:
			case 0xb:
			case 0xc: {
				const [length, start] = lengthAt(at, low);
				const label = high === 0xa ? 'array' : high === 0xb ? 'ordered set' : 'set';
				return { kind: 'list', label, items: refs(start, length).map(parse) };
			}
			case 0xd: {
				const [length, start] = lengthAt(at, low);
				const keys = refs(start, length),
					values = refs(start + length * refSize, length);
				return { kind: 'map', label: 'dictionary', entries: keys.map((key, index) => [keyText(parse(key)), parse(values[index])]) };
			}
			default:
				throw new PlistError('Unknown property list marker');
		}
	};

	return parse(Number(top));
};

// ---------------------------------------------------------- XML plists

type XmlElement = { name: string; children: XmlElement[]; text: string };

const XML_ENTITIES: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

const decodeXmlText = (text: string) =>
	text.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (whole, entity: string) => {
		if (entity[0] === '#') {
			const code = entity[1] === 'x' || entity[1] === 'X' ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10);
			return Number.isInteger(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
		}
		return XML_ENTITIES[entity.toLowerCase()] ?? whole;
	});

// A deliberately small reader for the plist DTD: elements, text, entities,
// CDATA, comments, processing instructions and a skipped DOCTYPE. It walks the
// source once with indexOf (no backtracking patterns over file text) and fails
// at the first malformed token. No DTD expansion; attributes are ignored.
const XML_NAME = /^[A-Za-z_][\w.:-]*$/;
const readXml = (source: string): XmlElement => {
	const root: XmlElement = { name: '#document', children: [], text: '' };
	const stack = [root];
	const until = (marker: string, from: number) => {
		const end = source.indexOf(marker, from);
		if (end < 0) throw new PlistError('Unterminated XML');
		return end;
	};
	let at = 0;
	while (at < source.length) {
		const current = stack[stack.length - 1];
		if (source[at] !== '<') {
			const next = source.indexOf('<', at);
			const end = next < 0 ? source.length : next;
			current.text += decodeXmlText(source.slice(at, end));
			at = end;
		} else if (source.startsWith('<!--', at)) at = until('-->', at + 4) + 3;
		else if (source.startsWith('<![CDATA[', at)) {
			const end = until(']]>', at + 9);
			current.text += source.slice(at + 9, end);
			at = end + 3;
		} else if (source.startsWith('<?', at)) at = until('?>', at + 2) + 2;
		else {
			const close = until('>', at + 1);
			const inner = source.slice(at + 1, close);
			at = close + 1;
			if (inner.includes('<')) throw new PlistError('Malformed XML');
			if (inner.startsWith('!')) continue; // DOCTYPE
			if (inner.startsWith('/')) {
				const closed = stack.pop();
				if (!closed || closed.name !== inner.slice(1).trim() || !stack.length) throw new PlistError('Mismatched XML element');
				continue;
			}
			const selfClosing = inner.endsWith('/');
			const body = selfClosing ? inner.slice(0, -1) : inner;
			const space = body.search(/\s/);
			const name = space < 0 ? body : body.slice(0, space);
			if (!XML_NAME.test(name)) throw new PlistError('Malformed XML element');
			const element: XmlElement = { name, children: [], text: '' };
			current.children.push(element);
			if (!selfClosing) stack.push(element);
		}
	}
	if (stack.length !== 1) throw new PlistError('Unterminated XML');
	return root;
};

const xmlNode = (element: XmlElement): DataNode => {
	const text = element.text;
	switch (element.name) {
		case 'string':
			return { kind: 'string', value: text };
		case 'integer': {
			const trimmed = text.trim();
			if (!/^[+-]?(0x[0-9a-f]+|\d+)$/i.test(trimmed)) throw new PlistError('Invalid plist integer');
			return { kind: 'number', value: BigInt(trimmed.replace(/^\+/, '')).toString() };
		}
		case 'real':
			return { kind: 'number', value: String(Number(text.trim())) };
		case 'true':
		case 'false':
			return { kind: 'boolean', value: element.name === 'true' };
		case 'date': {
			const date = new Date(text.trim());
			return Number.isFinite(date.getTime()) ? { kind: 'date', value: date.toISOString() } : { kind: 'string', value: text.trim() };
		}
		case 'data':
			return { kind: 'data', bytes: decodeBase64(text) || new Uint8Array() };
		case 'array':
			return { kind: 'list', label: 'array', items: element.children.map(xmlNode) };
		case 'dict': {
			const entries: Array<[string, DataNode]> = [];
			for (let index = 0; index < element.children.length; index += 2) {
				const key = element.children[index],
					value = element.children[index + 1];
				if (key?.name !== 'key' || !value) throw new PlistError('Invalid plist dictionary');
				entries.push([key.text, xmlNode(value)]);
			}
			// The XML form spells a keyed-archive UID as {CF$UID: n}.
			if (entries.length === 1 && entries[0][0] === 'CF$UID' && entries[0][1].kind === 'number')
				return { kind: 'uid', value: Number(entries[0][1].value) };
			return { kind: 'map', label: 'dictionary', entries };
		}
		default:
			throw new PlistError(`Unknown plist element ${element.name}`);
	}
};

export const parseXmlPlist = (text: string): DataNode => {
	const plist = readXml(text).children.find((child) => child.name === 'plist');
	if (!plist || plist.children.length !== 1) throw new PlistError('Missing plist root');
	return xmlNode(plist.children[0]);
};

// ------------------------------------------------------ keyed archives

const entry = (node: DataNode | undefined, key: string): DataNode | undefined =>
	node?.kind === 'map' ? node.entries.find(([name]) => name === key)?.[1] : undefined;

export const keyText = (node: DataNode): string => {
	switch (node.kind) {
		case 'string':
		case 'number':
		case 'date':
			return node.value;
		case 'boolean':
			return String(node.value);
		case 'null':
			return 'null';
		case 'uid':
			return `UID ${node.value}`;
		case 'map':
			return node.text ?? node.label;
		default:
			return node.kind === 'reference' ? node.label : node.kind;
	}
};

const uuidText = (bytes: Uint8Array) => {
	const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
	return hex.length === 32 ? `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`.toUpperCase() : hex;
};

// NSAttributeInfo packs (characters, attribute index) pairs as base-128 varints.
const attributeRuns = (bytes: Uint8Array): DataNode | null => {
	const values: number[] = [];
	let value = 0,
		shift = 0;
	for (const byte of bytes) {
		value += (byte & 0x7f) * 2 ** shift;
		if (byte & 0x80) {
			shift += 7;
			if (shift > 49) return null;
			continue;
		}
		values.push(value);
		value = 0;
		shift = 0;
	}
	if (shift || values.length % 2) return null;
	const items: DataNode[] = [];
	for (let index = 0; index < values.length; index += 2)
		items.push({ kind: 'map', label: 'run', entries: [['characters', { kind: 'number', value: String(values[index]) }], ['attributes', { kind: 'number', value: `#${values[index + 1]}` }]] });
	return { kind: 'list', label: 'attribute runs', items };
};

export type KeyedArchive = { archiver: string; rootClass?: string; root: DataNode; text?: string };

/** Resolves an NSKeyedArchiver-style object graph ($archiver/$top/$objects)
 * into readable values. Returns null when the plist is not a keyed archive. */
export const decodeKeyedArchive = (plist: DataNode): KeyedArchive | null => {
	const archiverNode = entry(plist, '$archiver'),
		objects = entry(plist, '$objects'),
		topNode = entry(plist, '$top');
	if (archiverNode?.kind !== 'string' || objects?.kind !== 'list' || topNode?.kind !== 'map') return null;
	const memo = new Map<number, DataNode>(),
		active = new Set<number>(),
		// A plist may share one container from many places; resolve each once.
		resolved = new WeakMap<DataNode, DataNode>();

	const resolve = (node: DataNode | undefined): DataNode => {
		if (!node) return { kind: 'null' };
		if (node.kind === 'uid') return object(node.value);
		if (node.kind !== 'list' && node.kind !== 'map') return node;
		const cached = resolved.get(node);
		if (cached) return cached;
		const result: DataNode =
			node.kind === 'list'
				? { kind: 'list', label: node.label, items: node.items.map(resolve) }
				: { kind: 'map', label: node.label, entries: node.entries.map(([key, value]) => [key, resolve(value)]) };
		resolved.set(node, result);
		return result;
	};

	const classOf = (node: DataNode | undefined): { name: string; chain: string[] } => {
		const info = node?.kind === 'uid' ? objects.items[node.value] : node;
		const name = entry(info, '$classname');
		const classes = entry(info, '$classes');
		const chain = classes?.kind === 'list' ? classes.items.flatMap((item) => (item.kind === 'string' ? [item.value] : [])) : [];
		const className = name?.kind === 'string' ? name.value : 'Object';
		return { name: className, chain: chain.length ? chain : [className] };
	};

	const textOfBytes = (node: DataNode | undefined) => (node?.kind === 'data' ? new TextDecoder('utf-8').decode(node.bytes) : undefined);

	const object = (index: number): DataNode => {
		const raw = objects.items[index];
		if (!raw) return { kind: 'reference', label: `missing object ${index}` };
		if (raw.kind === 'string' && raw.value === '$null') return { kind: 'null' };
		if (raw.kind !== 'map' || !entry(raw, '$class')) return resolve(raw);
		const cached = memo.get(index);
		if (cached) return cached;
		if (active.has(index)) return { kind: 'reference', label: `↺ object ${index}` };
		active.add(index);
		const node = classObject(raw, classOf(entry(raw, '$class')));
		active.delete(index);
		memo.set(index, node);
		return node;
	};

	const classObject = (raw: Extract<DataNode, { kind: 'map' }>, info: { name: string; chain: string[] }): DataNode => {
		const is = (name: string) => info.chain.includes(name);
		const field = (key: string) => entry(raw, key);
		if (is('NSAttributedString')) {
			const string = resolve(field('NSString'));
			const text = string.kind === 'string' ? string.value : keyText(string);
			const entries: Array<[string, DataNode]> = [['string', { kind: 'string', value: text }]];
			if (field('NSAttributes')) entries.push(['attributes', resolve(field('NSAttributes'))]);
			const runs = resolve(field('NSAttributeInfo'));
			if (field('NSAttributeInfo')) entries.push(['attribute runs', runs.kind === 'data' ? attributeRuns(runs.bytes) ?? runs : runs]);
			return { kind: 'map', label: info.name, entries, text };
		}
		if (is('NSString')) {
			const string = field('NS.string');
			if (string?.kind === 'string') return string;
			const bytes = textOfBytes(field('NS.bytes'));
			if (bytes !== undefined) return { kind: 'string', value: bytes };
		}
		if (is('NSDictionary')) {
			const keys = field('NS.keys'),
				values = field('NS.objects');
			if (keys?.kind === 'list' && values?.kind === 'list')
				return { kind: 'map', label: info.name, entries: keys.items.map((key, position) => [keyText(resolve(key)), resolve(values.items[position])]) };
		}
		if (is('NSArray') || is('NSSet') || is('NSOrderedSet')) {
			const values = field('NS.objects');
			if (values?.kind === 'list') return { kind: 'list', label: info.name, items: values.items.map(resolve) };
		}
		if (is('NSDate')) {
			const time = field('NS.time');
			if (time?.kind === 'number') return appleDate(Number(time.value));
		}
		if (is('NSData')) {
			const data = field('NS.data') ?? field('NS.bytes');
			if (data?.kind === 'data') return data;
		}
		if (is('NSURL')) {
			const relative = resolve(field('NS.relative')),
				base = resolve(field('NS.base'));
			if (relative.kind === 'string') return { kind: 'string', value: base.kind === 'string' ? `${base.value} ${relative.value}` : relative.value };
		}
		if (is('NSUUID')) {
			const bytes = field('NS.uuidbytes');
			if (bytes?.kind === 'data') return { kind: 'string', value: uuidText(bytes.bytes) };
		}
		if (is('NSNull')) return { kind: 'null' };
		return { kind: 'map', label: info.name, entries: raw.entries.filter(([key]) => key !== '$class').map(([key, value]) => [key, resolve(value)]) };
	};

	const tops = topNode.entries.map(([key, value]) => [key, resolve(value)] as [string, DataNode]);
	const root = tops.find(([key]) => key === 'root')?.[1] ?? (tops.length === 1 ? tops[0][1] : { kind: 'map', label: '$top', entries: tops });
	return { archiver: archiverNode.value, root, rootClass: root.kind === 'map' ? root.label : undefined, text: primaryText(root) };
};

/** The text a person would read from a decoded value, if it has one. */
// One level only: a list of texts reads as paragraphs; nested containers do not.
const leafText = (node: DataNode): string | undefined =>
	node.kind === 'string' ? node.value : node.kind === 'map' ? node.text : undefined;
export const primaryText = (node: DataNode): string | undefined => {
	const own = leafText(node);
	if (own !== undefined) return own;
	if (node.kind !== 'list' || !node.items.length) return undefined;
	const parts = node.items.map(leafText);
	return parts.every((part) => part !== undefined) ? parts.join('\n\n') : undefined;
};

// ------------------------------------------------------------------ JSON

export const jsonToNode = (value: unknown): DataNode => {
	// Iterative for depth, so a deeply nested document cannot exhaust the stack.
	type Frame = { value: unknown; assign: (node: DataNode) => void };
	let result: DataNode = { kind: 'null' };
	const stack: Frame[] = [{ value, assign: (node) => (result = node) }];
	while (stack.length) {
		const frame = stack.pop()!;
		const current = frame.value;
		if (current === null) frame.assign({ kind: 'null' });
		else if (typeof current === 'boolean') frame.assign({ kind: 'boolean', value: current });
		else if (typeof current === 'number') frame.assign({ kind: 'number', value: String(current) });
		else if (typeof current === 'string') frame.assign({ kind: 'string', value: current });
		else if (Array.isArray(current)) {
			const items: DataNode[] = new Array(current.length);
			frame.assign({ kind: 'list', label: 'array', items });
			current.forEach((item, index) => stack.push({ value: item, assign: (node) => (items[index] = node) }));
		} else if (typeof current === 'object') {
			const keys = Object.keys(current as object);
			const entries: Array<[string, DataNode]> = keys.map((key) => [key, { kind: 'null' }]);
			frame.assign({ kind: 'map', label: 'object', entries });
			keys.forEach((key, index) => stack.push({ value: (current as Record<string, unknown>)[key], assign: (node) => (entries[index][1] = node) }));
		} else frame.assign({ kind: 'string', value: String(current) });
	}
	return result;
};

// ------------------------------------------------------------------- RTF

// Destinations whose contents are formatting tables or embedded objects.
const RTF_SKIP = new Set([
	'fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'object', 'header', 'footer', 'headerl', 'headerr', 'footerl', 'footerr',
	'expandedcolortbl', 'listtable', 'listoverridetable', 'rsidtbl', 'generator', 'xmlnstbl', 'themedata', 'colorschememapping',
	'latentstyles', 'datastore', 'fldinst', 'filetbl', 'revtbl', 'pgdsctbl', 'author', 'operator', 'title', 'subject', 'keywords', 'comment', 'doccomm'
]);
const RTF_TEXT: Record<string, string> = { par: '\n', line: '\n', sect: '\n\n', page: '\n\n', tab: '\t', cell: '\t', row: '\n', emdash: '—', endash: '–', bullet: '•', lquote: '‘', rquote: '’', ldblquote: '“', rdblquote: '”', emspace: ' ', enspace: ' ', qmspace: ' ' };

/** Extracts readable text from an RTF document (Word, TextEdit, Pages). */
export const rtfToText = (source: string): string => {
	type Group = { skip: boolean; unicodeSkip: number; codepage: string };
	const stack: Group[] = [];
	let group: Group = { skip: false, unicodeSkip: 1, codepage: 'windows-1252' };
	let output = '';
	let pendingSkip = 0; // ANSI fallback characters to drop after \uN
	let pendingBytes: number[] = [];
	const flushBytes = () => {
		if (!pendingBytes.length) return;
		const decoder = decoderFor(group.codepage as TextEncodingName) || decoderFor('windows-1252');
		if (!group.skip && decoder) output += decoder.decode(new Uint8Array(pendingBytes));
		pendingBytes = [];
	};
	const emit = (text: string) => {
		flushBytes();
		if (!group.skip) output += text;
	};
	let index = 0;
	while (index < source.length) {
		const char = source[index];
		if (char === '{') {
			flushBytes();
			stack.push(group);
			group = { ...group };
			index += 1;
			if (source.startsWith('\\*', index)) group.skip = true;
			continue;
		}
		if (char === '}') {
			flushBytes();
			group = stack.pop() ?? group;
			index += 1;
			continue;
		}
		if (char === '\\') {
			const next = source[index + 1];
			if (next === undefined) break;
			if (next === "'") {
				const byte = parseInt(source.slice(index + 2, index + 4), 16);
				index += 4;
				if (pendingSkip > 0) pendingSkip -= 1;
				else if (Number.isInteger(byte)) pendingBytes.push(byte);
				continue;
			}
			if (!/[a-zA-Z]/.test(next)) {
				index += 2;
				if (pendingSkip > 0) {
					pendingSkip -= 1;
					continue;
				}
				if (next === '\\' || next === '{' || next === '}') emit(next);
				else if (next === '~') emit(' ');
				else if (next === '-') emit('');
				else if (next === '_') emit('‑');
				else if (next === '\n' || next === '\r') emit('\n');
				continue;
			}
			const word = /^([a-zA-Z]+)(-?\d+)? ?/.exec(source.slice(index + 1, index + 40));
			if (!word) {
				index += 1;
				continue;
			}
			index += 1 + word[0].length;
			const name = word[1],
				parameter = word[2] === undefined ? undefined : Number(word[2]);
			if (RTF_SKIP.has(name)) {
				group.skip = true;
				continue;
			}
			if (name === 'uc' && parameter !== undefined) group.unicodeSkip = parameter;
			else if (name === 'u' && parameter !== undefined) {
				emit(String.fromCharCode(parameter < 0 ? parameter + 65536 : parameter));
				pendingSkip = group.unicodeSkip;
			} else if (name === 'ansicpg' && parameter !== undefined) group.codepage = parameter === 65001 ? 'utf-8' : `windows-${parameter}`;
			else if (name === 'mac') group.codepage = 'macintosh';
			else if (RTF_TEXT[name] !== undefined) emit(RTF_TEXT[name]);
			continue;
		}
		if (char === '\r' || char === '\n') {
			index += 1;
			continue;
		}
		if (pendingSkip > 0) {
			pendingSkip -= 1;
			index += 1;
			continue;
		}
		emit(char);
		index += 1;
	}
	flushBytes();
	return output.replace(/\n+$/, '\n').trimEnd();
};

// ------------------------------------------------------------- decoding

export type DecodedFile =
	| { kind: 'empty'; layers: string[] }
	| { kind: 'text'; layers: string[]; format: string; text: string; readable?: string; root?: DataNode; encoding: TextEncodingName }
	| { kind: 'structured'; layers: string[]; format: string; root: DataNode; readable?: string; archive?: { archiver: string; rootClass?: string } }
	| { kind: 'binary'; layers: string[]; bytes: Uint8Array };

const ENCODING_LABEL: Record<TextEncodingName, string> = { 'utf-8': 'UTF-8', 'utf-16le': 'UTF-16 LE', 'utf-16be': 'UTF-16 BE', 'windows-1252': 'Windows-1252' };
export const encodingLabel = (encoding: TextEncodingName) => ENCODING_LABEL[encoding];

const decompress = async (bytes: Uint8Array, format: 'gzip' | 'deflate'): Promise<Uint8Array> => {
	const stream = new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream(format));
	return new Uint8Array(await new Response(stream).arrayBuffer());
};

const structured = (plist: DataNode, format: string, layers: string[]): DecodedFile => {
	const archive = decodeKeyedArchive(plist);
	if (archive) {
		const label = archive.text !== undefined && archive.rootClass?.includes('AttributedString') ? 'Rich text' : archive.rootClass || 'Object';
		return {
			kind: 'structured',
			layers,
			format: `${label} · ${archive.archiver === 'NSKeyedArchiver' ? 'Apple keyed archive' : archive.archiver} (${format})`,
			root: archive.root,
			readable: archive.text,
			archive: { archiver: archive.archiver, rootClass: archive.rootClass }
		};
	}
	return { kind: 'structured', layers, format, root: plist, readable: plist.kind === 'string' ? plist.value : undefined };
};

/** Decodes a complete file. Nested encodings (Base64 inside, compression
 * around) unwrap into `layers`, outermost first. */
export const decodeEncodedBytes = async (bytes: Uint8Array, layers: string[] = []): Promise<DecodedFile> => {
	const sniff = sniffEncodedBytes(bytes, true);
	switch (sniff.kind) {
		case 'empty':
			return { kind: 'empty', layers };
		case 'binary-plist':
			try {
				return structured(parseBinaryPlist(bytes), 'binary property list', layers);
			} catch {
				return { kind: 'binary', layers: [...layers, 'Damaged binary property list'], bytes };
			}
		case 'gzip':
		case 'zlib':
			try {
				if (layers.length >= 8) throw new Error('Too many nested layers');
				return await decodeEncodedBytes(await decompress(bytes, sniff.kind === 'gzip' ? 'gzip' : 'deflate'), [...layers, sniff.kind === 'gzip' ? 'GZIP' : 'zlib']);
			} catch {
				return { kind: 'binary', layers: [...layers, `Damaged ${sniff.kind === 'gzip' ? 'GZIP' : 'zlib'} stream`], bytes };
			}
		case 'base64': {
			const text = new TextDecoder('utf-8').decode(bytes);
			const inner = decodeBase64(text);
			if (inner && layers.length < 8) return decodeEncodedBytes(inner, [...layers, 'Base64']);
			return decodeEncodedBytes(new TextEncoder().encode(text), [...layers]);
		}
		case 'text': {
			const text = new TextDecoder(sniff.encoding).decode(bytes.subarray(sniff.bom));
			const base = { kind: 'text' as const, layers, encoding: sniff.encoding, text };
			if (sniff.format === 'json') {
				try {
					const value = JSON.parse(text);
					return { ...base, format: 'JSON', readable: JSON.stringify(value, null, 2), root: jsonToNode(value) };
				} catch {
					return { ...base, format: `Plain text (${encodingLabel(sniff.encoding)})` };
				}
			}
			if (sniff.format === 'xml-plist') {
				try {
					const decoded = structured(parseXmlPlist(text), 'XML property list', layers);
					if (decoded.kind === 'structured') return { ...base, format: decoded.format, readable: decoded.readable, root: decoded.root };
				} catch {
					// Malformed XML stays readable as its own text.
				}
				return { ...base, format: `XML (${encodingLabel(sniff.encoding)})` };
			}
			if (sniff.format === 'rtf') return { ...base, format: 'Rich Text Format', readable: rtfToText(text) };
			return { ...base, format: `Plain text (${encodingLabel(sniff.encoding)})` };
		}
		default:
			return { kind: 'binary', layers, bytes };
	}
};

/** Human label for the first look at a file, before every byte is read. */
export const sniffLabel = (sniff: EncodedSniff): string => {
	switch (sniff.kind) {
		case 'empty':
			return 'Empty file';
		case 'binary-plist':
			return 'Binary property list';
		case 'gzip':
			return 'GZIP-compressed data';
		case 'zlib':
			return 'zlib-compressed data';
		case 'base64':
			return `Base64-encoded ${sniff.inner}`;
		case 'text':
			return sniff.format === 'json'
				? 'JSON'
				: sniff.format === 'rtf'
				? 'Rich Text Format'
				: sniff.format === 'xml-plist'
				? 'XML property list'
				: `Plain text (${encodingLabel(sniff.encoding)})`;
		default:
			return 'Binary data';
	}
};

// ---------------------------------------------------------------- hex view

const PRINTABLE = (byte: number) => (byte >= 0x20 && byte < 0x7f ? String.fromCharCode(byte) : '.');

/** Classic 16-bytes-per-row dump: offset, hex pairs, printable ASCII. */
export const hexDump = (bytes: Uint8Array, offset = 0): string => {
	const lines: string[] = [];
	for (let start = 0; start < bytes.length; start += 16) {
		const row = bytes.subarray(start, start + 16);
		const hex = Array.from({ length: 16 }, (_, index) => (index < row.length ? row[index].toString(16).padStart(2, '0') : '  '));
		lines.push(`${(offset + start).toString(16).padStart(8, '0')}  ${hex.slice(0, 8).join(' ')}  ${hex.slice(8).join(' ')}  |${Array.from(row, PRINTABLE).join('')}|`);
	}
	return lines.join('\n');
};

/** One-line summary of a tree node for collapsed rows. */
export const nodeSummary = (node: DataNode): string => {
	switch (node.kind) {
		case 'string':
			return JSON.stringify(node.value.length > 160 ? `${node.value.slice(0, 160)}…` : node.value);
		case 'number':
		case 'date':
			return node.value;
		case 'boolean':
			return String(node.value);
		case 'null':
			return 'null';
		case 'uid':
			return `UID ${node.value}`;
		case 'data':
			return `${node.bytes.length.toLocaleString()} byte${node.bytes.length === 1 ? '' : 's'}`;
		case 'list':
			return `${node.label} · ${node.items.length.toLocaleString()} item${node.items.length === 1 ? '' : 's'}`;
		case 'map':
			return node.text !== undefined
				? `${node.label} · ${JSON.stringify(node.text.length > 80 ? `${node.text.slice(0, 80)}…` : node.text)}`
				: `${node.label} · ${node.entries.length.toLocaleString()} field${node.entries.length === 1 ? '' : 's'}`;
		case 'reference':
			return node.label;
	}
};
