import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { ChakraProvider } from '@chakra-ui/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { typographyFromCss } from '../Builder/WebpageBlocksRenderer.tsx';
import { isOwnStyleKey, isOwnStyleValue } from '../Builder/componentStyleRules.ts';
import { ChakraThingRenderer } from './ChakraThingRenderer.tsx';

/** What the block itself draws, with its own styles beside it. */
const draw = (props: Record<string, unknown>, chakra = 'Box') =>
	/<main>(.*)<\/main>/s.exec(renderToStaticMarkup(React.createElement(ChakraProvider, { resetCSS: false, disableGlobalStyle: true } as any,
		React.createElement('main', null, React.createElement(ChakraThingRenderer, { node: { chakra, props, children: ['x'] } as any })))))![1];

test('keys of a style object', () => {
	for (const key of ['color', 'base', '_hover', '--gap', '-webkit-line-clamp', '@media (min-width: 40em)', '@container (min-width: 300px)', '& > *', '&:hover', '&::before', '&:nth-of-type(2n + 1)', '& .a + .b', '& > * + *', '& label', '& label:hover', '.a + .b', 'p:hover', ':hover', '&:hover, &:focus', '&[title="a + b"]'])
		assert.equal(isOwnStyleKey(key), true, key);
	for (const key of ['body:has(&) dialog', '.x &', '&, body &', '& + *', '&~*', '&:hover + *', ':hover + *', '+ *', '&:nth-child(2n + 1) + *', '&[title=")" i] + *', ':is(&, body)', '&:has(+ input)', 'color:red;} body dialog', 'a{} b', '@import "x"', '@font-face', '@media print{} body', '&/*', '&[title="a', '&\\+ a', '&, + a', 'label', '--Label', 'whiteLabel', 'styles', 'anim', 'toString', '__proto__', ''])
		assert.equal(isOwnStyleKey(key), false, key);
});

test('values of a style object', () => {
	for (const value of ['red', 'rgb(0, 0, 0)', 'url("data:image/svg+xml;utf8,<svg/>")', 'url(data:image/png;base64,AA==)', '"a; b"', '"\\201C"', '1px solid var(--tt-border)', '"a b" "c d"'])
		assert.equal(isOwnStyleValue(value), true, value);
	for (const value of ['red;} body dialog{display:none', 'red;display:none', 'red}', '{', 'red/*', 'rgb(0', '"a', '"\\"; } body{}"', 'a);}(b', 'label:x,dialog', '"label:x,dialog"'])
		assert.equal(isOwnStyleValue(value), false, value);
});

test('styles of a drawn block', () => {
	const escape = 'display:none';
	for (const props of [
		{ sx: { 'body:has(&) dialog': { display: 'none' } } },
		{ sx: { '& ~ *': { display: 'none' } } },
		{ sx: { _hover: { 'body &': { display: 'none' } } } },
		{ sx: { 'color:red;}body dialog{display:none;--x': '1' } },
		{ sx: { color: 'red;}body dialog{display:none' } },
		{ color: 'red;}body dialog{display:none' },
		{ _hover: { color: 'red;}body dialog{display:none' } },
		{ css: 'body & {display:none}' },
		{ css: { 'body &': { display: 'none' } } },
		{ theme: { __cssMap: { 'colors.a': { varRef: 'red;}dialog{display:none' } } }, color: 'a' }
	]) assert.ok(!draw(props).includes(escape), JSON.stringify(props));
	for (const [chakra, props] of [['SimpleGrid', { columns: '1fr);}body dialog{display:none' }], ['Stack', { spacing: '1px;}body dialog{display:none' }], ['Button', { colorScheme: 'red;}body dialog{display:none;--x:' }]] as const)
		assert.ok(!draw(props, chakra).includes(escape), chakra);
});

test('class names of a block', () => {
	for (const props of [{ sx: { label: 'x,dialog' } }, { sx: { content: '"label:x,dialog"' } }, { css: { '--label': 'x,dialog' } },
		...['& label', '> label', '& .mylabel', '& label:hover', '@media label'].flatMap((key) => ['x,dialog', ['x,dialog'], { base: 'x,dialog' }, [{ base: ['x,dialog'] }], { base: { md: 'x,dialog' } }].flatMap((value) => [{ sx: { [key]: value } }, { css: { [key]: value } }, { sx: { _hover: { [key]: value } } }]))]) assert.ok(!draw({ ...props, color: 'red' }).includes('dialog'), JSON.stringify(props));
	assert.deepEqual(typographyFromCss({ color: 'a;--a:label:x,dialog', 'font-size': '12px' }), { fontSize: '12px' });
});

test('position of a block', () => {
	for (const position of ['fixed', 'FIXED !important', 'var(--p)', '-webkit-sticky', 'absolute'])
		for (const props of [{ position }, { pos: { base: position } }, { sx: { '& > *': { position } } }])
			assert.ok(!/position:(?!static|relative)/.test(draw(props)), JSON.stringify(props));
	assert.match(draw({ position: 'relative' }), /position:relative/);
});

test('ordinary styles and texts are kept', () => {
	assert.match(draw({ sx: { '& > *': { marginTop: '7px' } } }), /margin-top:7px/);
	assert.match(draw({ sx: { '& label': { marginTop: '7px' }, '& label:hover': { base: { marginTop: '8px' }, md: { marginTop: '9px' } } } }), /label\{margin-top:7px;\}.*label:hover\{margin-top:8px;\}.*label:hover\{margin-top:9px;\}/s);
	assert.match(draw({ marginTop: { base: '7px', '2xl': '9px' } }), /margin-top:7px.*margin-top:9px/s);
	assert.match(draw({ sx: { listStyleImage: 'url("data:image/svg+xml;utf8,a")' } }), /data:image\/svg\+xml;utf8,a/);
	assert.ok(draw({ isLoading: true, loadingText: "Don't close" }, 'Button').includes('Don&#x27;t close'));
	assert.match(draw({ sx: { '--a': { base: '7px', md: '9px' } } }), /--a:7px;.*--a:9px;/s);
	assert.ok(!draw({ sx: { '--a': { display: 'none', base: { color: 'red' } } } }).includes('--a'));
	assert.match(draw({ toString: 'x', color: 'red' }), /color:red/);
	const texts = draw({ title: 'One; two {three}', 'aria-label': 'a; b' });
	assert.ok(texts.includes('title="One; two {three}"') && texts.includes('aria-label="a; b"'), texts);
});
