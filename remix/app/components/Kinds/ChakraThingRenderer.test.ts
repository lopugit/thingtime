import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { ChakraProvider } from '@chakra-ui/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { isOwnStyleKey, isOwnStyleValue } from '../Builder/componentStyleRules.ts';
import { ChakraThingRenderer } from './ChakraThingRenderer.tsx';

/** What the block itself draws, with its own styles beside it. */
const draw = (props: Record<string, unknown>, chakra = 'Box') =>
	/<main>(.*)<\/main>/s.exec(renderToStaticMarkup(React.createElement(ChakraProvider, { resetCSS: false, disableGlobalStyle: true } as any,
		React.createElement('main', null, React.createElement(ChakraThingRenderer, { node: { chakra, props, children: ['x'] } as any })))))![1];

test('a style key names a property, a condition, the element or what is in it', () => {
	for (const key of ['color', 'base', '_hover', '--gap', '-webkit-line-clamp', '@media (min-width: 40em)', '@container (min-width: 300px)', '& > *', '&:hover', '&::before', '&:nth-of-type(2n + 1)', '& .a + .b', '& > * + *', '.a + .b', 'p:hover', ':hover', '&:hover, &:focus', '&[title="a + b"]'])
		assert.equal(isOwnStyleKey(key), true, key);
	for (const key of ['body:has(&) dialog', '.x &', '&, body &', '& + *', '&~*', '&:hover + *', ':hover + *', '+ *', '&:nth-child(2n + 1) + *', '&[title=")" i] + *', ':is(&, body)', '&:has(+ input)', 'color:red;} body dialog', 'a{} b', '@import "x"', '@font-face', '@media print{} body', '&/*', '&[title="a', '&\\+ a', '&, + a', ''])
		assert.equal(isOwnStyleKey(key), false, key);
});

test('a style value ends with its declaration', () => {
	for (const value of ['red', 'rgb(0, 0, 0)', 'url("data:image/svg+xml;utf8,<svg/>")', 'url(data:image/png;base64,AA==)', '"a; b"', '"\\201C"', '1px solid var(--tt-border)', '"a b" "c d"'])
		assert.equal(isOwnStyleValue(value), true, value);
	for (const value of ['red;} body dialog{display:none', 'red;display:none', 'red}', '{', 'red/*', 'rgb(0', '"a', '"\\"; } body{}"', 'a);}(b'])
		assert.equal(isOwnStyleValue(value), false, value);
});

test('a drawn block styles nothing outside it', () => {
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
		{ css: { 'body &': { display: 'none' } } }
	]) assert.ok(!draw(props).includes(escape), JSON.stringify(props));
	for (const [chakra, props] of [['SimpleGrid', { columns: '1fr);}body dialog{display:none' }], ['Stack', { spacing: '1px;}body dialog{display:none' }], ['Button', { colorScheme: 'red;}body dialog{display:none;--x:' }]] as const)
		assert.ok(!draw(props, chakra).includes(escape), chakra);
});

test('a block stays in the flow, however its position is written', () => {
	for (const position of ['fixed', 'FIXED !important', 'var(--p)', '-webkit-sticky', 'absolute'])
		for (const props of [{ position }, { pos: { base: position } }, { sx: { '& > *': { position } } }])
			assert.ok(!/position:(?!static|relative)/.test(draw(props)), JSON.stringify(props));
	assert.match(draw({ position: 'relative' }), /position:relative/);
});

test('ordinary styles and texts are kept', () => {
	assert.match(draw({ sx: { '& > *': { marginTop: '7px' } } }), /margin-top:7px/);
	assert.match(draw({ sx: { listStyleImage: 'url("data:image/svg+xml;utf8,a")' } }), /data:image\/svg\+xml;utf8,a/);
	const texts = draw({ title: 'One; two {three}', 'aria-label': 'a; b' });
	assert.ok(texts.includes('title="One; two {three}"') && texts.includes('aria-label="a; b"'), texts);
});
