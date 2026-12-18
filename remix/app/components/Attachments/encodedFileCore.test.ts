import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { gzipSync, deflateSync } from 'node:zlib';

import {
	decodeEncodedBytes,
	decodeKeyedArchive,
	detectTextEncoding,
	hexDump,
	nodeSummary,
	parseBinaryPlist,
	parseXmlPlist,
	rtfToText,
	sniffEncodedBytes,
	sniffNeedsWholeFile,
	trimPartialUtf8,
	type DataNode
} from './encodedFileCore';
import { analyzeSource, decodeWholeAnalysis, decompressedSource, memorySource, prefixCachedSource, readAll, type ByteSource } from './encodedFileSources';
import { normalizeFilePreviewPreferences, DEFAULT_FILE_PREVIEW_PREFERENCES } from './filePreviewPreferences';

const fixture = (name: string) => new Uint8Array(readFileSync(join(import.meta.dirname, 'fixtures', 'encoded', name)));
const ATTRIBUTED_TEXT = 'Hi Sam\nYour plan for Friday is:\n1. Garden visit\n9:00 to 10:30am\n1 Example Rd\n\n2. Lunch 12:00 to 1:00pm — café ☕️\n\nCheers';
const utf8 = (text: string) => new TextEncoder().encode(text);
const field = (node: DataNode, key: string) => (node.kind === 'map' ? node.entries.find(([name]) => name === key)?.[1] : undefined);

test('an iOS-style rich text Document (NSKeyedArchiver binary plist) decodes to its text', async () => {
	const bytes = fixture('attributed-string.bplist');
	assert.deepEqual(sniffEncodedBytes(bytes, true), { kind: 'binary-plist' });
	const decoded = await decodeEncodedBytes(bytes);
	assert.equal(decoded.kind, 'structured');
	if (decoded.kind !== 'structured') return;
	assert.equal(decoded.readable, ATTRIBUTED_TEXT);
	assert.equal(decoded.format, 'Rich text · Apple keyed archive (binary property list)');
	assert.deepEqual(decoded.archive, { archiver: 'NSKeyedArchiver', rootClass: 'NSMutableAttributedString' });
	assert.equal(decoded.root.kind, 'map');
	// The attribute runs are decoded from NSAttributeInfo varints.
	const runs = field(decoded.root, 'attribute runs');
	assert.equal(runs?.kind, 'list');
	if (runs?.kind === 'list') assert.deepEqual(runs.items.map((run) => nodeSummary(field(run, 'characters')!)), ['6', String(ATTRIBUTED_TEXT.length - 6)]);
	const attributes = field(decoded.root, 'attributes');
	assert.equal(attributes?.kind, 'list');
	if (attributes?.kind === 'list') {
		const font = field(attributes.items[0], 'NSFont');
		assert.equal(font?.kind === 'map' ? font.label : null, 'NSFont');
	}
});

test('the XML form of the same archive decodes identically', async () => {
	const bytes = fixture('attributed-string.plist');
	const sniff = sniffEncodedBytes(bytes, true);
	assert.equal(sniff.kind === 'text' && sniff.format, 'xml-plist');
	const decoded = await decodeEncodedBytes(bytes);
	assert.equal(decoded.kind, 'text');
	if (decoded.kind !== 'text') return;
	assert.equal(decoded.readable, ATTRIBUTED_TEXT);
	assert.equal(decoded.format, 'Rich text · Apple keyed archive (XML property list)');
	assert.equal(decoded.root?.kind === 'map' && decoded.root.label, 'NSMutableAttributedString');
});

test('archived Foundation collections resolve to readable values', async () => {
	const decoded = await decodeEncodedBytes(fixture('dictionary.bplist'));
	assert.equal(decoded.kind, 'structured');
	if (decoded.kind !== 'structured') return;
	assert.equal(decoded.readable, undefined);
	assert.equal(decoded.format, 'NSDictionary · Apple keyed archive (binary property list)');
	const root = decoded.root;
	assert.deepEqual(field(root, 'title'), { kind: 'string', value: 'Fixture' });
	assert.deepEqual(field(root, 'when'), { kind: 'date', value: '2001-01-01T00:00:00.000Z' });
	const blob = field(root, 'blob');
	assert.deepEqual(blob?.kind === 'data' ? [...blob.bytes] : null, [1, 2, 3]);
	const items = field(root, 'items');
	assert.deepEqual(items?.kind === 'list' ? items.items.map(nodeSummary) : null, ['1', '2.5', 'true']);
});

test('a hand-built plist with a self-referencing array and shared children stays bounded', () => {
	// objects: 0 = array [0, 1, 1]  (cycle + shared child), 1 = "hi"
	const objects = [
		[0xa3, 0, 1, 1],
		[0x52, 0x68, 0x69]
	];
	const header = [...utf8('bplist00')];
	const body: number[] = [];
	const offsets: number[] = [];
	for (const object of objects) {
		offsets.push(header.length + body.length);
		body.push(...object);
	}
	const tableOffset = header.length + body.length;
	const trailer = [0, 0, 0, 0, 0, 0, 1, 1, ...[0, 0, 0, 0, 0, 0, 0, 2], ...[0, 0, 0, 0, 0, 0, 0, 0], ...[0, 0, 0, 0, 0, 0, 0, tableOffset]];
	const bytes = new Uint8Array([...header, ...body, ...offsets, ...trailer]);
	const root = parseBinaryPlist(bytes);
	assert.equal(root.kind, 'list');
	if (root.kind !== 'list') return;
	assert.equal(root.items[0].kind, 'reference');
	assert.deepEqual(root.items[1], { kind: 'string', value: 'hi' });
	assert.equal(root.items[1], root.items[2], 'shared objects are parsed once');
});

test('damaged binary plists fall back to bytes instead of throwing', async () => {
	const bytes = fixture('attributed-string.bplist').slice(0, 600);
	assert.throws(() => parseBinaryPlist(bytes));
	const decoded = await decodeEncodedBytes(bytes);
	assert.equal(decoded.kind, 'binary');
	assert.deepEqual(decoded.layers, ['Damaged binary property list']);
});

test('text encodings are detected from BOMs, UTF-16 patterns and legacy bytes', () => {
	assert.deepEqual(detectTextEncoding(utf8('plain ascii\n'), true)?.encoding, 'utf-8');
	assert.deepEqual(detectTextEncoding(new Uint8Array([0xef, 0xbb, 0xbf, ...utf8('bom')]), true), { encoding: 'utf-8', bom: 3, text: 'bom' });
	const le = new Uint8Array([0xff, 0xfe, ...[...'hi there'].flatMap((char) => [char.charCodeAt(0), 0])]);
	assert.equal(detectTextEncoding(le, true)?.text, 'hi there');
	const be = new Uint8Array([...'no bom here'].flatMap((char) => [0, char.charCodeAt(0)]));
	assert.equal(detectTextEncoding(be, true)?.encoding, 'utf-16be');
	assert.equal(detectTextEncoding(new Uint8Array([0x63, 0x61, 0x66, 0xe9, 0x20, 0x6e, 0x6f, 0x77]), true)?.text, 'café now');
	assert.equal(detectTextEncoding(new Uint8Array([0, 1, 2, 3, 250, 251, 7, 8, 9]), true), null);
	// A sample cut inside a multi-byte character is still text when incomplete.
	const cut = utf8('ok ☕️').slice(0, 5);
	assert.equal(detectTextEncoding(cut, false)?.text, 'ok ');
	assert.equal(trimPartialUtf8(utf8('é')).length, 2);
});

test('JSON, RTF and plain text get the right readable form', async () => {
	const json = await decodeEncodedBytes(utf8('{"b":[1,true,null],"a":"x"}'));
	assert.equal(json.kind === 'text' && json.format, 'JSON');
	assert.equal(json.kind === 'text' && json.readable, '{\n  "b": [\n    1,\n    true,\n    null\n  ],\n  "a": "x"\n}');
	const notJson = await decodeEncodedBytes(utf8('{ this is a code block }'));
	assert.equal(notJson.kind === 'text' && notJson.format, 'Plain text (UTF-8)');
	const rtf = await decodeEncodedBytes(fixture('note.rtf'));
	assert.equal(rtf.kind === 'text' && rtf.format, 'Rich Text Format');
	assert.equal(rtf.kind === 'text' && rtf.readable, 'Héllo from the fixture\nSecond line — with “quotes” and a tab\there.');
	assert.equal(rtfToText('{\\rtf1\\uc1 Snow \\u9731?man{\\*\\ignored hidden}\\par end}'), 'Snow ☃man\nend');
});

test('Base64 and compression layers unwrap in order', async () => {
	const archive = fixture('attributed-string.bplist');
	const base64 = utf8(Buffer.from(archive).toString('base64').replace(/(.{76})/g, '$1\n'));
	const sniff = sniffEncodedBytes(base64, true);
	assert.deepEqual(sniff, { kind: 'base64', inner: 'Binary property list' });
	const fromBase64 = await decodeEncodedBytes(base64);
	assert.deepEqual(fromBase64.layers, ['Base64']);
	assert.equal(fromBase64.kind === 'structured' && fromBase64.readable, ATTRIBUTED_TEXT);
	const gz = await decodeEncodedBytes(new Uint8Array(gzipSync(base64)));
	assert.deepEqual(gz.layers, ['GZIP', 'Base64']);
	assert.equal(gz.kind === 'structured' && gz.readable, ATTRIBUTED_TEXT);
	const zlib = await decodeEncodedBytes(new Uint8Array(deflateSync(utf8('compressed words'))));
	assert.deepEqual(zlib.layers, ['zlib']);
	assert.equal(zlib.kind === 'text' && zlib.text, 'compressed words');
	// A hex hash is Base64-alphabet text but not a Base64 payload.
	assert.equal(sniffEncodedBytes(utf8('9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08'), true).kind, 'text');
});

test('unknown binary keeps a hex view and summaries stay single-line', async () => {
	const bytes = new Uint8Array([0x00, 0x01, 0x41, 0x7f, 0xff, ...Array(16).fill(0x2e)]);
	assert.equal((await decodeEncodedBytes(bytes)).kind, 'binary');
	assert.equal(hexDump(bytes.subarray(0, 5), 16), '00000010  00 01 41 7f ff                                    |..A..|');
	assert.equal(nodeSummary({ kind: 'string', value: 'a\nb' }), '"a\\nb"');
	assert.equal((await decodeEncodedBytes(new Uint8Array())).kind, 'empty');
});

test('keyed archives with dangling references and cycles do not recurse forever', () => {
	const uid = (value: number): DataNode => ({ kind: 'uid', value });
	const plist: DataNode = {
		kind: 'map',
		label: 'dictionary',
		entries: [
			['$archiver', { kind: 'string', value: 'NSKeyedArchiver' }],
			['$top', { kind: 'map', label: 'dictionary', entries: [['root', uid(1)]] }],
			[
				'$objects',
				{
					kind: 'list',
					label: 'array',
					items: [
						{ kind: 'string', value: '$null' },
						{ kind: 'map', label: 'dictionary', entries: [['$class', uid(2)], ['self', uid(1)], ['gone', uid(99)], ['nothing', uid(0)]] },
						{ kind: 'map', label: 'dictionary', entries: [['$classname', { kind: 'string', value: 'Loop' }], ['$classes', { kind: 'list', label: 'array', items: [{ kind: 'string', value: 'Loop' }] }]] }
					]
				}
			]
		]
	};
	const archive = decodeKeyedArchive(plist);
	assert.equal(archive?.rootClass, 'Loop');
	const root = archive!.root;
	assert.equal(field(root, 'self')?.kind, 'reference');
	assert.equal(field(root, 'gone')?.kind, 'reference');
	assert.deepEqual(field(root, 'nothing'), { kind: 'null' });
});

test('XML plist reader handles entities, CDATA and refuses malformed input', () => {
	const node = parseXmlPlist('<?xml version="1.0"?><!-- c --><plist version="1.0"><dict><key>a&amp;b</key><string><![CDATA[<x>]]> &#x263A;</string><key>n</key><integer>-12</integer><key>d</key><data>AQID</data></dict></plist>');
	assert.deepEqual(field(node, 'a&b'), { kind: 'string', value: '<x> ☺' });
	assert.deepEqual(field(node, 'n'), { kind: 'number', value: '-12' });
	assert.throws(() => parseXmlPlist('<plist><dict><key>a</key></plist>'));
});

test('XML detection and parsing stay linear on hostile prologs and tokens', () => {
	// CodeQL js/redos: '<?xml>' + '<!--' followed by many '--><!--' repetitions.
	const started = performance.now();
	const comments = `<?xml><!--${'--><!--'.repeat(50_000)}x`;
	assert.equal(sniffEncodedBytes(utf8(comments), true).kind === 'text' && (sniffEncodedBytes(utf8(comments), true) as { format: string }).format, 'plain');
	const withPlist = `<?xml version="1.0"?>\n<!-- a -->\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "x">\n<!-- b --><plist version="1.0"><true/></plist>`;
	assert.equal((sniffEncodedBytes(utf8(withPlist), true) as { format: string }).format, 'xml-plist');
	assert.deepEqual(parseXmlPlist(withPlist), { kind: 'boolean', value: true });
	assert.throws(() => parseXmlPlist(`<plist>${'<!-->'.repeat(100_000)}`));
	assert.throws(() => parseXmlPlist(`<plist><${'a'.repeat(200_000)}`));
	assert.throws(() => parseXmlPlist(`<plist>${'<a '.repeat(100_000)}`));
	assert.ok(performance.now() - started < 2000, `hostile XML took ${Math.round(performance.now() - started)} ms`);
});

test('analysis reads only what it needs and decodes whole files on request', async () => {
	const archive = fixture('attributed-string.bplist');
	const reads: Array<[number, number]> = [];
	const counted = (bytes: Uint8Array): ByteSource => ({ size: () => bytes.length, read: async (begin, end) => {
			reads.push([begin, end]);
			return bytes.subarray(begin, Math.min(end, bytes.length));
		}
	});
	const cached = prefixCachedSource(counted(archive));
	const analysis = await analyzeSource(cached);
	assert.equal(analysis.decoded?.kind === 'structured' && analysis.decoded.readable, ATTRIBUTED_TEXT);
	await cached.read(0, 4096);
	assert.deepEqual(reads, [[0, archive.length]], 'a small file costs one read, reused by later views');

	// A file already inside the first sniff read decodes whatever the budget.
	assert.equal((await analyzeSource(memorySource(archive), 100)).wholePending, false);
	// Past the work-on-open budget the whole-file decode waits for the viewer.
	const json = utf8(JSON.stringify(Array.from({ length: 30_000 }, (_, index) => index)));
	const pending = await analyzeSource(memorySource(json), 100);
	assert.equal(pending.wholePending, true);
	assert.equal(pending.decoded, null);
	assert.ok(sniffNeedsWholeFile(pending.sniff));
	const finished = await decodeWholeAnalysis(pending);
	assert.equal(finished.decoded?.kind === 'text' && finished.decoded.format, 'JSON');
	assert.equal(finished.decoded?.kind === 'text' && finished.decoded.root?.kind === 'list' && finished.decoded.root.items.length, 30_000);

	// Plain text never needs a whole read; gzip text inflates as a derived layer.
	const text = utf8('line\n'.repeat(50_000));
	const gzipped = await analyzeSource(memorySource(new Uint8Array(gzipSync(text))));
	assert.deepEqual(gzipped.layers, ['GZIP']);
	assert.equal(gzipped.sniff.kind, 'text');
	assert.equal(gzipped.decoded, null);
	assert.equal(new TextDecoder().decode(await gzipped.inner.read(0, 10)), 'line\nline\n');
	assert.equal((await readAll(gzipped.inner)).length, text.length);
	gzipped.dispose();
});

test('decompressed layers serve ordered reads and report their size at the end', async () => {
	const text = utf8('abcdefghij'.repeat(1000));
	const source = decompressedSource(memorySource(new Uint8Array(gzipSync(text))), 'gzip');
	assert.equal(source.size(), null);
	const [first, second] = await Promise.all([source.read(5, 15), source.read(0, 5)]);
	assert.equal(new TextDecoder().decode(first), 'fghijabcde');
	assert.equal(new TextDecoder().decode(second), 'abcde');
	assert.equal((await source.read(9990, 20_000)).length, 10);
	assert.equal(source.size(), text.length);
	const broken = decompressedSource(memorySource(new Uint8Array([0x1f, 0x8b, 0x08, 0, 1, 2, 3])), 'gzip');
	await assert.rejects(broken.read(0, 10));
});

test('file preview preferences normalize unknown and partial values', () => {
	assert.deepEqual(normalizeFilePreviewPreferences(null), DEFAULT_FILE_PREVIEW_PREFERENCES);
	assert.deepEqual(normalizeFilePreviewPreferences({ enabled: false, wrap: 'yes', startView: 'hex', extra: 1 }), { enabled: false, expandInPosts: false, wrap: true, startView: 'hex' });
});
