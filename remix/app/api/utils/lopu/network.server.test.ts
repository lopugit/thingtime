import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import { lopuNetworkRequest } from './network.server';

const exercise = (answers: string[][]) => {
	const connected: string[] = [];
	const deps = {
		lookup: async () => (answers.length > 1 ? answers.shift()! : answers[0]).map((address) => ({ address, family: address.includes(':') ? 6 : 4 })),
		request: (_url: URL, options: any, receive: any) => {
			options.lookup('name.example', {}, (_error: unknown, address: string) => connected.push(address));
			const sent = new EventEmitter() as any;
			sent.end = () =>
				queueMicrotask(() => {
					const response = Object.assign(new PassThrough(), { statusCode: 200, headers: { 'content-type': 'Application/JSON' } });
					receive(response);
					response.end('{}');
				});
			return sent;
		}
	};
	return { connected, result: lopuNetworkRequest({ url: 'https://name.example/a#b' }, undefined, deps as any) };
};

test('connects to the address it checked', async () => {
	const { connected, result } = exercise([['93.184.216.34', '1.1.1.1'], ['10.0.0.1']]);
	assert.deepEqual(await result, { url: 'https://name.example/a', status: 200, contentType: 'application/json', body: '{}' });
	assert.deepEqual(connected, ['93.184.216.34']);
});

test('uses the shared address check', async () => {
	for (const address of ['2606:4700:4700::1111', '3000:1::1']) await exercise([[address]]).result;
	for (const address of ['2001:1::1', '2001:0:1::1', '2002:808:808::1', '64:ff9b::808:808', '240.0.0.1'])
		await assert.rejects(exercise([[address]]).result, /public addresses/, address);
});
