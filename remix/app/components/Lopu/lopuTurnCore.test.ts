import assert from 'node:assert/strict';
import test from 'node:test';

// @ts-ignore Node executes this TypeScript test directly and requires the .ts extension.
import {
	buildAssistantMessages,
	buildLopuTimeline,
	buildUserMessage,
	chatTitleFromText,
	decorateLopuTimeline,
	describeLopuCodeBlock,
	describeLopuStatusLine,
	describeLopuTurnMeta,
	initialLopuTurn,
	historicalToolStatus,
	isLopuAssistantMessage,
	isLopuChatEvent,
	isOptimisticLopuMessage,
	isSiteRelativePath,
	LIVE_PREVIEW_TOOLS,
	LOPU_TOOL_DETAILS_MAX_CHARS,
	lopuMessageMeta,
	markLopuTurnAborted,
	markLopuTurnFailed,
	mergeMessages,
	parseLopuInlines,
	parseLopuMarkdown,
	pendingUserMessageId,
	reduceLopuTurn,
	toolLabel,
	toolLinks,
	toolRowDetails,
	toolRowSummary,
	type LopuChatEvent,
	type LopuTurnState,
	lopuPlainText,
	confirmationMessageText,
	isLopuConfirmUsable,
	resolveLopuToolConfirm,
	describeTurnCredits,
	lopuGateFromResponse,
	markLopuTurnGated,
	formatLopuElapsed,
	lopuThinkingPreview,
	LOPU_THINKING_PREVIEW_CHARS,
	isLopuTurnAccepted
} from './lopuTurnCore.ts';

const fold = (events: LopuChatEvent[], start?: LopuTurnState): LopuTurnState =>
	events.reduce((state, event) => reduceLopuTurn(state, event), start ?? initialLopuTurn({ requestId: 'req-1', userText: 'hello', startedAt: 1000 }));

test('historical approval receipts are not failures and never imply later success', () => {
	const summary = 'Waiting for the user’s confirmation: Post a comment';
	assert.equal(historicalToolStatus({ ok: false, summary }), 'confirm');
	assert.equal(historicalToolStatus({ ok: true, summary }), 'ok');
	assert.equal(historicalToolStatus({ ok: false, summary: 'Permission denied' }), 'error');
	assert.equal(historicalToolStatus({ ok: false, summary: '' }), 'error');
	assert.equal(historicalToolStatus({ ok: false, summary: 'Provider said: ' + summary }), 'error');
});

const META: LopuChatEvent = {
	type: 'meta',
	chatId: 'chat-1',
	userMessageId: 'msg-user',
	requestId: 'req-1',
	model: 'claude-opus-5',
	effort: 'high',
	speed: 'normal',
	provider: 'claude',
	label: 'Claude Opus 5'
};

test('initial turn is streaming with a pending user id and no content', () => {
	const turn = initialLopuTurn({ requestId: 'req-1', chatId: null, userText: 'hi', startedAt: 5 });
	assert.equal(turn.status, 'streaming');
	assert.equal(turn.userMessageId, pendingUserMessageId('req-1'));
	assert.equal(turn.text, '');
	assert.deepEqual(turn.tools, []);
	assert.equal(turn.sequence, 0);
});

test('meta adopts the chat id and the persisted user message id', () => {
	const turn = fold([META]);
	assert.equal(turn.chatId, 'chat-1');
	assert.equal(turn.userMessageId, 'msg-user');
	assert.equal(turn.meta?.provider, 'claude');
	assert.equal(turn.meta?.model, 'claude-opus-5');
	assert.equal(turn.sequence, 1);
});

test('accepted (reply 1.27.0) binds the chat and saved message before meta; meta alone still accepts on an older server', () => {
	const early = fold([{ type: 'accepted', chatId: 'chat-9', userMessageId: 'msg-9', requestId: 'req-1' }]);
	assert.equal(early.chatId, 'chat-9');
	assert.equal(early.userMessageId, 'msg-9');
	assert.equal(early.accepted, true);
	assert.equal(early.meta, null);
	assert.equal(isLopuTurnAccepted(early), true);
	const both = fold([META], early);
	assert.equal(both.meta?.model, 'claude-opus-5');
	assert.equal(isLopuTurnAccepted(both), true);
	assert.equal(isLopuTurnAccepted(fold([META])), true);
	assert.equal(isLopuTurnAccepted(initialLopuTurn({ requestId: 'r', chatId: 'chat-1', userText: 'x' })), false);
	// a malformed accepted line changes nothing
	const ignored = fold([{ type: 'accepted', chatId: '', userMessageId: 'x', requestId: 'req-1' } as LopuChatEvent]);
	assert.equal(ignored.accepted, false);
	assert.equal(ignored.sequence, 0);
	// a continuation keeps its flag whichever frame says so
	const continued = fold([{ type: 'accepted', chatId: 'chat-9', userMessageId: 'm', requestId: 'req-1', continuation: true }, { ...META, continuation: undefined } as LopuChatEvent]);
	assert.equal(continued.continuation, true);
});

test('live and settled user rows retain a snapshot of uploaded attachment metadata', () => {
	const attachment = { id: 'att-qa', name: 'qa.txt', size: 150, contentType: 'text/plain', mediaKind: 'file' as const };
	const turn = initialLopuTurn({ requestId: 'req-1', userText: 'File attached', userAttachments: [attachment] });
	attachment.name = 'changed-after-send.txt';
	assert.equal(buildUserMessage(turn, 'owner').attachments[0].name, 'qa.txt');
	const settled = fold([META, { type: 'done', assistantMessageId: 'assistant', messages: [], stopReason: 'end_turn' }], turn);
	const timeline = buildLopuTimeline([], [settled], 'owner');
	assert.equal(timeline[0].kind, 'message');
	if (timeline[0].kind === 'message') assert.equal(timeline[0].message.attachments[0].id, 'att-qa');
});

test('deltas accumulate text and stay in one text segment', () => {
	const turn = fold([META, { type: 'delta', text: 'Hello ' }, { type: 'delta', text: 'there' }]);
	assert.equal(turn.text, 'Hello there');
	assert.deepEqual(turn.segments, [{ kind: 'text', text: 'Hello there' }]);
	// an empty delta is a no-op — no paint forced
	assert.equal(reduceLopuTurn(turn, { type: 'delta', text: '' }), turn);
});

test('the tool lifecycle: start → input deltas → use → result, interleaved with prose', () => {
	const turn = fold([
		META,
		{ type: 'delta', text: 'Building it. ' },
		{ type: 'tool_use_start', id: 't1', name: 'create_component' },
		{ type: 'tool_input_delta', id: 't1', name: 'create_component', partial: '{"name":"Ca' },
		{ type: 'tool_input_delta', id: 't1', name: 'create_component', partial: 'rd"}' },
		{ type: 'tool_use', id: 't1', name: 'create_component', input: { name: 'Card' } },
		{ type: 'delta', text: 'Done!' }
	]);
	assert.equal(turn.tools.length, 1);
	const [tool] = turn.tools;
	assert.equal(tool.status, 'running');
	assert.equal(tool.partialInput, '{"name":"Card"}');
	assert.deepEqual(tool.input, { name: 'Card' });
	assert.deepEqual(turn.segments, [
		{ kind: 'text', text: 'Building it. ' },
		{ kind: 'tool', id: 't1' },
		{ kind: 'text', text: 'Done!' }
	]);

	const finished = reduceLopuTurn(turn, { type: 'tool_result', id: 't1', name: 'create_component', ok: true, summary: 'Created Card', data: { thing: { id: 'c1' } } });
	assert.equal(finished.tools[0].status, 'ok');
	assert.equal(finished.tools[0].result?.summary, 'Created Card');
	assert.deepEqual(finished.tools[0].result?.data, { thing: { id: 'c1' } });

	const failed = reduceLopuTurn(turn, { type: 'tool_result', id: 't1', name: 'create_component', ok: false, summary: 'render is required' });
	assert.equal(failed.tools[0].status, 'error');
});

test('a tool_input_delta for an unseen id creates the activity (providers may skip tool_use_start)', () => {
	const turn = fold([META, { type: 'tool_input_delta', id: 'tx', name: 'patch_page', partial: '{"ops":[' }]);
	assert.equal(turn.tools.length, 1);
	assert.equal(turn.tools[0].name, 'patch_page');
	assert.equal(turn.tools[0].status, 'streaming');
	assert.deepEqual(turn.segments, [{ kind: 'tool', id: 'tx' }]);
});

test('patch and thing events attach to their tool and to the turn', () => {
	const block = { id: 'hero', type: 'text' as const, text: 'Hi', style: 'heading' as const };
	const turn = fold([
		META,
		{ type: 'tool_use_start', id: 'p1', name: 'patch_page' },
		{ type: 'tool_use', id: 'p1', name: 'patch_page', input: { target: 'active', ops: [] } },
		{ type: 'patch', id: 'p1', target: 'active', ops: [{ op: 'insert', containerId: null, index: 'end', block }], pageId: 'page-9', persisted: true },
		{ type: 'thing', id: 'p1', kind: 'webpage', thing: { id: 'page-9', thingtime: ['webpage'], crystal: { name: 'Home', blocks: [block] } } },
		{ type: 'tool_result', id: 'p1', name: 'patch_page', ok: true, summary: 'Inserted 1 block' }
	]);
	assert.equal(turn.patches.length, 1);
	assert.equal(turn.patches[0].pageId, 'page-9');
	assert.equal(turn.patches[0].persisted, true);
	assert.equal(turn.things.length, 1);
	assert.equal(turn.tools[0].patch?.ops.length, 1);
	assert.equal(turn.tools[0].thing?.thing.id, 'page-9');
	assert.equal(turn.tools[0].status, 'ok');
	assert.deepEqual(toolLinks(turn.tools[0]), [{ label: 'Open Home in the builder', href: '/builder?page=page-9' }]);
});

test('a thing event for an id that is not a tool falls back to the active tool', () => {
	const turn = fold([
		META,
		{ type: 'tool_use_start', id: 'c1', name: 'create_component' },
		{ type: 'tool_use', id: 'c1', name: 'create_component', input: {} },
		{ type: 'thing', id: 'other-id', kind: 'component', thing: { id: 'comp-1', thingtime: ['component'], crystal: { name: 'Card', componentKey: 'card' } } }
	]);
	assert.equal(turn.tools[0].thing?.thing.id, 'comp-1');
	assert.deepEqual(toolLinks(turn.tools[0]), [{ label: 'Open Card', href: '/components/card' }]);
});

test('a repeated thing event for the same thing id replaces the earlier record', () => {
	const turn = fold([
		META,
		{ type: 'tool_use_start', id: 'u1', name: 'update_component' },
		{ type: 'thing', id: 'u1', kind: 'component', thing: { id: 'comp-1', crystal: { name: 'v1' } } },
		{ type: 'thing', id: 'u1', kind: 'component', thing: { id: 'comp-1', crystal: { name: 'v2' } } }
	]);
	assert.equal(turn.things.length, 1);
	assert.equal(turn.things[0].thing.crystal?.name, 'v2');
});

test('navigate only accepts site-relative paths', () => {
	assert.equal(fold([META, { type: 'navigate', path: '/builder?page=x' }]).navigate, '/builder?page=x');
	assert.equal(fold([META, { type: 'navigate', path: 'https://evil.example' }]).navigate, null);
	assert.equal(fold([META, { type: 'navigate', path: '//evil.example' }]).navigate, null);
	assert.equal(isSiteRelativePath('/ok'), true);
	assert.equal(isSiteRelativePath('/builder?page=p1&x=(1)'), true);
	// eslint-disable-next-line no-script-url -- the literal IS the thing under test
	assert.equal(isSiteRelativePath('javascript:alert(1)'), false);
	assert.equal(isSiteRelativePath('/has space'), false);
	// a backslash reads as a slash to the browser: "/\evil.com" resolves to
	// https://evil.com/ — the server's navigate guard and this one agree
	assert.equal(isSiteRelativePath('/\\evil.example'), false);
	assert.equal(isSiteRelativePath('/ok/\\evil.example'), false);
	assert.equal(isSiteRelativePath('/ok"x'), false);
	assert.equal(isSiteRelativePath("/ok'x"), false);
	assert.equal(isSiteRelativePath('/ok<x'), false);
	assert.equal(fold([META, { type: 'navigate', path: '/\\evil.example' }]).navigate, null);
	assert.deepEqual(parseLopuInlines('[Open your page](/\\evil.example)'), [{ kind: 'text', text: 'Open your page (/\\evil.example)' }]);
});

test('a confirm event turns the tool into a Confirm card; the card resolves once and knows when its grant is stale', () => {
	const future = new Date(Date.now() + 60_000).toISOString();
	const turn = fold([
		META,
		{ type: 'tool_use_start', id: 't1', name: 'delete_thing' },
		{ type: 'tool_use', id: 't1', name: 'delete_thing', input: { id: 'thing-1' } },
		{ type: 'confirm', id: 't1', name: 'delete_thing', key: 'delete_thing:thing-1', token: 'grant', expiresAt: future, summary: 'Delete "Landing" (thing thing-1)', subject: { id: 'thing-1', name: 'Landing' } },
		{ type: 'tool_result', id: 't1', name: 'delete_thing', ok: false, summary: 'Waiting for the user’s confirmation', needsConfirmation: true },
		{ type: 'delta', text: 'Please confirm.' },
		{ type: 'done', assistantMessageId: 'a1', messages: [], stopReason: 'end_turn' }
	]);
	const [tool] = turn.tools;
	assert.equal(tool.status, 'confirm', 'done never downgrades a card to error');
	assert.deepEqual(tool.confirm, { key: 'delete_thing:thing-1', token: 'grant', expiresAt: future, summary: 'Delete "Landing" (thing thing-1)', subject: { id: 'thing-1', name: 'Landing' }, resolved: null });
	assert.equal(tool.result?.needsConfirmation, true);
	assert.equal(toolLabel('delete_thing', 'confirm'), 'Needs your confirmation');
	assert.equal(toolRowSummary(tool), 'Delete "Landing" (thing thing-1)');
	assert.equal(isLopuConfirmUsable(tool.confirm), true);
	assert.equal(confirmationMessageText(tool.confirm!), 'Confirmed: Delete "Landing" (thing thing-1)');

	const confirmed = resolveLopuToolConfirm(turn, 't1', 'confirmed');
	assert.equal(confirmed.tools[0].confirm?.resolved, 'confirmed');
	assert.equal(isLopuConfirmUsable(confirmed.tools[0].confirm), false, 'a spent grant is never re-sent');
	assert.equal(resolveLopuToolConfirm(confirmed, 't1', 'declined'), confirmed, 'resolving twice is a no-op');
	assert.equal(resolveLopuToolConfirm(turn, 'missing', 'declined'), turn);
	assert.equal(isLopuConfirmUsable({ token: 'grant', expiresAt: new Date(Date.now() - 1000).toISOString(), resolved: null }), false, 'expired');
	assert.equal(isLopuConfirmUsable({ token: '', expiresAt: future, resolved: null }), false, 'no grant was minted');

	// needsConfirmation without a preceding confirm event is a plain failure
	const bare = fold([META, { type: 'tool_use', id: 't2', name: 'delete_thing', input: { id: 'x' } }, { type: 'tool_result', id: 't2', name: 'delete_thing', ok: false, summary: 'Waiting', needsConfirmation: true }]);
	assert.equal(bare.tools[0].status, 'error');
	// a malformed confirm event is ignored
	assert.equal(fold([META, { type: 'confirm', id: 't3', name: 'delete_thing', key: '', token: 'x', expiresAt: future, summary: '' } as LopuChatEvent]).tools.length, 0);
});

test('error events record the error and fail in-flight tools; done closes the turn', () => {
	const errored = fold([
		META,
		{ type: 'tool_use_start', id: 't1', name: 'run_action' },
		{ type: 'error', message: 'Too many tools', retryable: false }
	]);
	assert.deepEqual(errored.error, { message: 'Too many tools', retryable: false });
	assert.equal(errored.status, 'streaming');
	assert.equal(errored.tools[0].status, 'error');

	const done = reduceLopuTurn(errored, {
		type: 'done',
		assistantMessageId: 'msg-a',
		messages: [],
		usage: { inputTokens: 10, outputTokens: 20 },
		stopReason: 'end_turn'
	});
	assert.equal(done.status, 'done');
	assert.equal(done.assistantMessageId, 'msg-a');
	assert.deepEqual(done.usage, { inputTokens: 10, outputTokens: 20 });
	assert.equal(done.stopReason, 'end_turn');
	// a server that predates credits leaves the accounting fields unknown
	assert.equal(done.costMicros, null);
	assert.equal(done.billing, null);
	assert.equal(done.balanceMicros, null);
	assert.equal(done.gate, null);
});

test('done carries the turn accounting (usage incl. cache tokens, costMicros, billing, balanceMicros); meta names who pays', () => {
	const billed = fold([
		{ ...META, billing: 'thingtime' } as LopuChatEvent,
		{ type: 'delta', text: 'hi' },
		{ type: 'done', assistantMessageId: 'a1', messages: [], stopReason: 'end_turn', usage: { inputTokens: 100, outputTokens: 50, cacheReadTokens: 20, cacheWriteTokens: -1 }, costMicros: 13_200.4, billing: 'thingtime', balanceMicros: 4_956_800 }
	]);
	assert.equal(billed.meta?.billing, 'thingtime');
	assert.deepEqual(billed.usage, { inputTokens: 100, outputTokens: 50, cacheReadTokens: 20 }, 'negative counters are dropped');
	assert.equal(billed.costMicros, 13_200, 'micros are integers');
	assert.equal(billed.billing, 'thingtime');
	assert.equal(billed.balanceMicros, 4_956_800);
	// the done event's billing wins over meta (a fallback mid-turn changes who pays)
	const fell = fold([{ ...META, billing: 'thingtime' } as LopuChatEvent, { type: 'done', billing: 'free', costMicros: 0 }]);
	assert.equal(fell.billing, 'free');
	assert.equal(fell.costMicros, 0);
	// junk billing reads as unknown, and a meta without billing keeps the null
	const junk = fold([{ ...META, billing: 'martian' } as unknown as LopuChatEvent, { type: 'done', costMicros: 'lots' as unknown as number }]);
	assert.equal(junk.billing, null);
	assert.equal(junk.meta?.billing, null);
	assert.equal(junk.costMicros, null);
});

test('the gate: a refused turn keeps the friendly copy and its code, and only streaming turns can be gated', () => {
	const fresh = initialLopuTurn({ requestId: 'req-1', userText: 'build me a page', startedAt: 1000 });
	const gated = markLopuTurnGated(fresh, lopuGateFromResponse(402, 'LOPU_NO_CREDITS', 'used up')!);
	assert.equal(gated.status, 'error');
	assert.deepEqual(gated.gate, { code: 'LOPU_NO_CREDITS', message: 'used up', status: 402 });
	assert.equal(gated.error?.retryable, true, 'no credits → try again after topping up');
	const unverified = markLopuTurnGated(fresh, lopuGateFromResponse(403, 'LOPU_UNVERIFIED')!);
	assert.equal(unverified.gate?.code, 'LOPU_UNVERIFIED');
	assert.equal(unverified.error?.retryable, false);
	assert.match(unverified.error?.message ?? '', /invite-only/);
	assert.equal(markLopuTurnGated(gated, { code: 'LOPU_UNVERIFIED', message: 'x', status: 403 }), gated, 'a finished turn is left alone');
	// a gated turn streamed nothing, so it persists no optimistic assistant row
	assert.deepEqual(buildAssistantMessages(gated, 'u1'), []);
});

test('the footer appends the credits a Thingtime-billed turn cost, never for BYO / free turns', () => {
	const claude = { provider: 'claude' as const, label: 'Claude Opus 5', model: 'claude-opus-5', effort: 'high', speed: 'normal' };
	assert.equal(describeLopuTurnMeta(claude, { billing: 'thingtime', costMicros: 13_200 }), 'via Claude Opus 5 · High · 0.0132 credits');
	assert.equal(describeLopuTurnMeta(claude, { billing: 'thingtime', costMicros: 0 }), 'via Claude Opus 5 · High · 0.00 credits');
	assert.equal(describeLopuTurnMeta(claude, { billing: 'byo', costMicros: 13_200 }), 'via Claude Opus 5 · High');
	assert.equal(describeLopuTurnMeta(claude, { billing: 'free', costMicros: 13_200 }), 'via Claude Opus 5 · High');
	assert.equal(describeLopuTurnMeta(claude, { billing: 'thingtime', costMicros: null }), 'via Claude Opus 5 · High');
	assert.equal(describeLopuTurnMeta(claude, null), 'via Claude Opus 5 · High');
	assert.equal(describeLopuTurnMeta({ provider: 'fallback', label: null, model: null, effort: null, speed: null }, { billing: 'thingtime', costMicros: 500_000 }), "from Lopu's little book · 0.50 credits");
	assert.equal(describeTurnCredits({ billing: 'thingtime', costMicros: 1_250_000 }), '1.25 credits');
	assert.equal(describeTurnCredits({ billing: 'thingtime', costMicros: -5 }), null);
	// a persisted row remembers its billing + cost
	const meta = lopuMessageMeta({ lopu: { role: 'assistant', provider: 'claude', model: 'claude-opus-5', billing: 'thingtime', costMicros: 13_200, usage: { inputTokens: 100, outputTokens: 50, cacheReadTokens: 20 } } });
	assert.equal(meta?.billing, 'thingtime');
	assert.equal(meta?.costMicros, 13_200);
	assert.deepEqual(meta?.usage, { inputTokens: 100, outputTokens: 50, cacheReadTokens: 20 });
	assert.equal(lopuMessageMeta({ lopu: { role: 'assistant', provider: 'claude' } })?.billing, null);
});

test('markLopuTurnFailed / markLopuTurnAborted are idempotent and only touch streaming turns', () => {
	const streaming = fold([META, { type: 'delta', text: 'partial' }, { type: 'tool_use_start', id: 't1', name: 'get_thing' }]);
	const failed = markLopuTurnFailed(streaming, 'network');
	assert.equal(failed.status, 'error');
	assert.equal(failed.error?.message, 'network');
	assert.equal(failed.tools[0].status, 'error');
	assert.equal(markLopuTurnFailed(failed, 'again'), failed);

	const aborted = markLopuTurnAborted(streaming);
	assert.equal(aborted.status, 'aborted');
	assert.equal(aborted.text, 'partial');
	assert.equal(markLopuTurnAborted(aborted), aborted);
	const done = reduceLopuTurn(streaming, { type: 'done' });
	assert.equal(markLopuTurnAborted(done), done);
});

test('unknown events leave the state untouched', () => {
	const turn = fold([META]);
	assert.equal(reduceLopuTurn(turn, { type: 'sparkle' } as unknown as LopuChatEvent), turn);
	assert.equal(isLopuChatEvent({ type: 'delta', text: 'x' }), true);
	assert.equal(isLopuChatEvent({ text: 'x' }), false);
	assert.equal(isLopuChatEvent(null), false);
});

test('tool labels read naturally in every state and unknown tools humanise', () => {
	assert.equal(toolLabel('create_component', 'streaming'), 'Building a component');
	assert.equal(toolLabel('create_component', 'running'), 'Building a component');
	assert.equal(toolLabel('create_component', 'ok'), 'Built a component');
	assert.equal(toolLabel('create_component', 'error'), "Couldn't finish: building a component");
	assert.equal(toolLabel('summon_dragons', 'ok'), 'Summon dragons');
	assert.ok(LIVE_PREVIEW_TOOLS.has('patch_page'));
	assert.ok(!LIVE_PREVIEW_TOOLS.has('search_things'));
});

test('tool links cover pages, components, actions and result data, deduplicated', () => {
	const turn = fold([
		META,
		{ type: 'tool_use_start', id: 'a1', name: 'create_action' },
		{ type: 'thing', id: 'a1', kind: 'action', thing: { id: 'act-1', thingtime: ['action'], crystal: { name: 'Pong', actionKey: 'pong' } } },
		{ type: 'tool_result', id: 'a1', name: 'create_action', ok: true, summary: 'ok', data: { thing: { id: 'act-1', thingtime: ['action'], crystal: { name: 'Pong', actionKey: 'pong' } }, pageId: 'page-2' } }
	]);
	assert.deepEqual(toolLinks(turn.tools[0]), [
		{ label: 'Open Pong', href: '/actions/pong' },
		{ label: 'Open in the builder', href: '/builder?page=page-2' }
	]);
	const nav = fold([META, { type: 'tool_use_start', id: 'n1', name: 'navigate' }, { type: 'tool_use', id: 'n1', name: 'navigate', input: { path: '/feed' } }]);
	assert.deepEqual(toolLinks(nav.tools[0]), [{ label: 'Go to /feed', href: '/feed' }]);
});

test('chat titles come from the first non-empty line, collapsed and capped', () => {
	assert.equal(chatTitleFromText('\n\n  Build me a   landing page \n more'), 'Build me a landing page');
	assert.equal(chatTitleFromText(''), 'New chat');
	const long = chatTitleFromText('x'.repeat(200));
	assert.equal(long.length, 60);
	assert.ok(long.endsWith('…'));
});

test('markdown: paragraphs, inline code, bold/italic, lists, headings, fenced code — and never raw HTML', () => {
	const blocks = parseLopuMarkdown(
		'# Title\n\nHello **world** with `code` and *emphasis*.\n\n- one\n- two\n\n1. first\n2. second\n\n```ts\nconst x = 1;\n```\n\n<script>alert(1)</script>'
	);
	assert.equal(blocks[0].kind, 'heading');
	assert.equal(blocks[1].kind, 'paragraph');
	if (blocks[1].kind === 'paragraph') {
		assert.deepEqual(blocks[1].inlines, [
			{ kind: 'text', text: 'Hello ' },
			{ kind: 'strong', text: 'world' },
			{ kind: 'text', text: ' with ' },
			{ kind: 'code', text: 'code' },
			{ kind: 'text', text: ' and ' },
			{ kind: 'em', text: 'emphasis' },
			{ kind: 'text', text: '.' }
		]);
	}
	assert.equal(blocks[2].kind, 'list');
	if (blocks[2].kind === 'list') {
		assert.equal(blocks[2].ordered, false);
		assert.equal(blocks[2].items.length, 2);
	}
	assert.equal(blocks[3].kind, 'list');
	if (blocks[3].kind === 'list') assert.equal(blocks[3].ordered, true);
	assert.deepEqual(blocks[4], { kind: 'code', lang: 'ts', text: 'const x = 1;', open: false });
	// raw HTML survives only as literal text inside a paragraph
	assert.equal(blocks[5].kind, 'paragraph');
	if (blocks[5].kind === 'paragraph') assert.deepEqual(blocks[5].inlines, [{ kind: 'text', text: '<script>alert(1)</script>' }]);
});

test('markdown: an unterminated fence streams as an open code block', () => {
	const blocks = parseLopuMarkdown('Look:\n```json\n{"a":');
	assert.equal(blocks.length, 2);
	assert.deepEqual(blocks[1], { kind: 'code', lang: 'json', text: '{"a":', open: true });
	assert.deepEqual(parseLopuInlines(''), []);
	assert.deepEqual(parseLopuMarkdown(''), []);
});

test('markdown: site-relative and HTTP links are clickable; unsafe schemes stay text', () => {
	assert.deepEqual(parseLopuInlines('Open [the builder](/builder?page=p1) now'), [
		{ kind: 'text', text: 'Open ' },
		{ kind: 'link', text: 'the builder', href: '/builder?page=p1' },
		{ kind: 'text', text: ' now' }
	]);
	assert.deepEqual(parseLopuInlines('See [docs](https://evil.example/x)'), [
		{ kind: 'text', text: 'See ' },
		{ kind: 'link', text: 'docs', href: 'https://evil.example/x' }
	]);
	assert.deepEqual(parseLopuInlines('[x](//evil.example) and [y](javascript:alert(1))'), [
		{ kind: 'text', text: 'x (//evil.example)' },
		{ kind: 'text', text: ' and ' },
		{ kind: 'text', text: 'y (javascript:alert(1))' }
	]);
	// a link inside inline code stays code
	assert.deepEqual(parseLopuInlines('`[a](/b)`'), [{ kind: 'code', text: '[a](/b)' }]);
});

test('code blocks describe themselves for the header + copy button', () => {
	assert.deepEqual(describeLopuCodeBlock({ kind: 'code', lang: 'ts', text: 'const x = 1;\nconst y = 2;\n\n', open: false }), {
		label: 'TS',
		clipboardText: 'const x = 1;\nconst y = 2;',
		copyable: true,
		lines: 2
	});
	const open = describeLopuCodeBlock({ kind: 'code', lang: null, text: '{"a":', open: true });
	assert.equal(open.label, 'CODE');
	assert.equal(open.copyable, false, 'a streaming block is not copyable yet');
	assert.equal(describeLopuCodeBlock({ kind: 'code', lang: 'sh', text: '   ', open: false }).copyable, false);
	assert.equal(describeLopuCodeBlock({ kind: 'code', lang: 'averyveryverylonglanguage', text: 'x', open: false }).label.length, 12);
});

test('persisted assistant rows expose their lopu meta (provider, tool calls) defensively', () => {
	assert.equal(lopuMessageMeta(null), null);
	assert.equal(lopuMessageMeta({ lopu: 'nope' }), null);
	const meta = lopuMessageMeta({
		lopu: {
			role: 'assistant',
			model: 'gpt-5',
			effort: 'high',
			speed: 'fast',
			provider: 'vault',
			providerLabel: 'Acme proxy',
			usage: { inputTokens: 10, outputTokens: '2' },
			toolCalls: [{ name: 'create_page', ok: true, summary: 'Created Home', thingId: 'p1' }, { name: '', ok: true }, 'junk', { name: 'get_thing', ok: 'no' }],
			stopReason: 'end_turn'
		}
	});
	assert.equal(meta?.provider, 'vault');
	assert.equal(meta?.providerLabel, 'Acme proxy');
	assert.deepEqual(meta?.usage, { inputTokens: 10 });
	assert.deepEqual(meta?.toolCalls, [
		{ name: 'create_page', ok: true, summary: 'Created Home', thingId: 'p1' },
		{ name: 'get_thing', ok: false, summary: '', thingId: null }
	]);
	assert.equal(lopuMessageMeta({ lopu: { provider: 'martian' } })?.provider, null);
});

test('turn meta and status lines read as one calm line', () => {
	assert.equal(describeLopuTurnMeta(null), null);
	assert.equal(describeLopuTurnMeta({ provider: 'fallback', label: null, model: null, effort: null, speed: null }), "from Lopu's little book");
	assert.equal(describeLopuTurnMeta({ provider: 'claude', label: 'Claude Opus 5', model: 'claude-opus-5', effort: 'high', speed: 'fast' }), 'via Claude Opus 5 · High · Fast');
	assert.equal(describeLopuTurnMeta({ provider: 'vault', label: null, model: 'gpt-4o', effort: null, speed: null, providerLabel: 'Acme proxy' }), 'via Acme proxy · gpt-4o');
	assert.equal(describeLopuTurnMeta({ provider: 'vault', label: null, model: null, effort: null, speed: null }), 'via your provider');
	const base = { model: 'gpt-5', effort: 'high', speed: 'normal', providerId: null, modelLabels: { 'gpt-5': 'GPT-5' }, providerNames: { 'vp-1': 'Acme proxy' } };
	assert.equal(describeLopuStatusLine(base), 'GPT-5 · High');
	assert.equal(describeLopuStatusLine({ ...base, speed: 'fast' }), 'GPT-5 · High · Fast');
	assert.equal(describeLopuStatusLine({ ...base, providerId: 'vp-1' }), 'Acme proxy');
	assert.equal(describeLopuStatusLine({ ...base, providerId: 'ghost' }), 'Your provider');
	assert.equal(describeLopuStatusLine({ ...base, streaming: true }), 'Replying…');
	assert.equal(describeLopuStatusLine({ ...base, streaming: true, listening: true }), 'Listening…');
	assert.equal(describeLopuStatusLine({ ...base, model: null }), 'Choosing a model');
	assert.equal(describeLopuStatusLine({ ...base, model: null, modelLabels: {} }), 'Ready');
});

test('tool rows: a one-line summary and a bounded details drawer', () => {
	const turn = fold([
		META,
		{ type: 'tool_use_start', id: 't1', name: 'create_component' },
		{ type: 'tool_input_delta', id: 't1', name: 'create_component', partial: '{"name":"Ca' },
		{ type: 'tool_use', id: 't1', name: 'create_component', input: { name: 'Card', render: { tag: 'div' } } },
		{ type: 'tool_result', id: 't1', name: 'create_component', ok: true, summary: 'Created Card\nwith two props', data: { thing: { id: 'c1' } } }
	]);
	const [tool] = turn.tools;
	assert.equal(toolRowSummary(tool), 'Created Card');
	const details = toolRowDetails(tool);
	assert.equal(details.hasDetails, true);
	assert.equal(details.input, JSON.stringify({ name: 'Card', render: { tag: 'div' } }, null, 2));
	assert.ok(details.result?.includes('"summary": "Created Card\\nwith two props"'));
	// streaming: the partial fragment stands in for the input
	const streaming = fold([META, { type: 'tool_input_delta', id: 't2', name: 'patch_page', partial: '{"ops":[' }]);
	assert.equal(toolRowDetails(streaming.tools[0]).input, '{"ops":[');
	assert.equal(toolRowSummary(streaming.tools[0]), '');
	assert.equal(toolRowSummary({ name: 'get_thing', status: 'error', result: null }), 'This step did not finish.');
	const long = toolRowSummary({ name: 'x', status: 'ok', result: { ok: true, summary: 'y'.repeat(400) } });
	assert.equal(long.length, 140);
	assert.ok(long.endsWith('…'));
	const huge = toolRowDetails({ input: { blob: 'z'.repeat(LOPU_TOOL_DETAILS_MAX_CHARS * 2) }, partialInput: '', result: null });
	assert.ok(huge.input!.length < LOPU_TOOL_DETAILS_MAX_CHARS + 32);
	assert.ok(huge.input!.endsWith('… (truncated)'));
	assert.equal(toolRowDetails({ input: null, partialInput: '', result: null }).hasDetails, false);
});

test('the timeline decorates same-author runs and time gaps for drawing', () => {
	const at = (ms: number) => new Date(ms).toISOString();
	const user = (id: string, ms: number) => ({ ...buildUserMessage(initialLopuTurn({ requestId: id, userText: id, startedAt: ms }), 'u1', 'chat-1'), id, createdAt: at(ms) });
	const lopu = (id: string, ms: number) => ({ ...user(id, ms), externalSource: { provider: 'lopu', role: 'assistant' } as any });
	const T0 = Date.UTC(2026, 8, 3, 10, 0, 0);
	const messages = [user('u1', T0), user('u2', T0 + 30_000), lopu('a1', T0 + 60_000), lopu('a2', T0 + 90_000), user('u3', T0 + 40 * 60_000), lopu('a3', T0 + 41 * 60_000)];
	const rows = decorateLopuTimeline(buildLopuTimeline(messages, [], 'u1'), { now: T0 + 3_600_000, format: (value) => `sep:${(value - T0) / 60_000}` });
	assert.deepEqual(
		rows.map((row) => `${row.role}:${row.first ? 'F' : '-'}${row.last ? 'L' : '-'}${row.separator ? `[${row.separator}]` : ''}`),
		['user:F-[sep:0]', 'user:-L', 'assistant:F-', 'assistant:-L', 'user:FL[sep:40]', 'assistant:FL']
	);
	// a session turn sits in the assistant run right after its user row
	const turn = fold([{ ...META, userMessageId: 'u3' }, { type: 'delta', text: 'hi' }], initialLopuTurn({ requestId: 'r3', userText: 'u3', startedAt: T0 + 40 * 60_000 + 500 }));
	const withTurn = decorateLopuTimeline(buildLopuTimeline(messages.slice(0, 5), [turn], 'u1'), { now: T0 + 3_600_000, format: () => 'sep' });
	const last = withTurn[withTurn.length - 1];
	assert.equal(last.item.kind, 'turn');
	assert.equal(last.first, true);
	assert.equal(last.separator, null);
	const written = messages.slice(0, 2).map((row, index) => (index ? { ...row, writtenWith: 'token' as const } : row));
	assert.deepEqual(decorateLopuTimeline(buildLopuTimeline(written, [], 'u1'), { format: () => 'sep' }).map((row) => [row.first, row.last]), [[true, true], [true, true]], 'another writer starts a new run');
	assert.deepEqual(decorateLopuTimeline([]), []);
});

test('optimistic messages: user row re-keys after meta, assistant rows prefer the persisted segments', () => {
	const before = initialLopuTurn({ requestId: 'req-1', userText: 'hi', startedAt: 1000 });
	assert.equal(buildUserMessage(before, 'u1', 'chat-x').id, pendingUserMessageId('req-1'));
	const after = fold([META, { type: 'delta', text: 'Hey!' }], before);
	const user = buildUserMessage(after, 'u1');
	assert.equal(user.id, 'msg-user');
	assert.equal(user.chatId, 'chat-1');
	assert.equal(user.text, 'hi');

	const optimistic = buildAssistantMessages(reduceLopuTurn(after, { type: 'done' }), 'u1', 2000);
	assert.equal(optimistic.length, 1);
	assert.equal(optimistic[0].text, 'Hey!');
	assert.equal(isLopuAssistantMessage(optimistic[0]), true);
	assert.equal(isLopuAssistantMessage(user), false);

	const persisted = buildUserMessage(after, 'u1');
	const doneWithRows = reduceLopuTurn(after, { type: 'done', assistantMessageId: 'a1', messages: [{ ...persisted, id: 'a1', text: 'server copy' }] });
	assert.equal(buildAssistantMessages(doneWithRows, 'u1')[0].text, 'server copy');

	const aborted = buildAssistantMessages(markLopuTurnAborted(after), 'u1', 2000);
	assert.ok(aborted[0].text.endsWith('_(stopped)_'));
	const empty = buildAssistantMessages(markLopuTurnAborted(fold([META], before)), 'u1', 2000);
	assert.deepEqual(empty, []);
});

test('optimistic assistant rows are flagged so a server page can replace them', () => {
	const turn = fold([META, { type: 'delta', text: 'Hey!' }, { type: 'done' }]);
	const [row] = buildAssistantMessages(turn, 'u1', 2000);
	assert.equal(isOptimisticLopuMessage(row), true);
	assert.equal(isOptimisticLopuMessage(buildUserMessage(turn, 'u1')), false);
	assert.equal(isOptimisticLopuMessage(null), false);
});

test('the timeline places turns after their user row, absorbs the Lopu rows that follow, and appends unplaced turns', () => {
	const at = (ms: number) => new Date(ms).toISOString();
	const user = (id: string, ms: number): ReturnType<typeof buildUserMessage> => ({ ...buildUserMessage(initialLopuTurn({ requestId: id, userText: id, startedAt: ms }), 'u1', 'chat-1'), id });
	const lopu = (id: string, ms: number) => ({ ...user(id, ms), externalSource: { provider: 'lopu', role: 'assistant' } as any });
	const system = { ...user('sys', 50), systemType: 'chat-created' };
	const older = fold([{ ...META, userMessageId: 'u-1' }, { type: 'delta', text: 'first reply' }, { type: 'done', messages: [lopu('a-1', 200)] }]);
	const streaming = fold([{ ...META, userMessageId: 'u-2' }, { type: 'delta', text: 'second…' }]);
	const unplaced = fold([{ ...META, userMessageId: 'u-3' }], initialLopuTurn({ requestId: 'req-3', userText: 'third', startedAt: 900 }));
	const messages = [system, user('u-1', 100), lopu('a-1', 200), lopu('a-1b', 210), user('u-2', 300), lopu('a-2', 400), user('u-x', 500), lopu('a-x', 600)];
	const items = buildLopuTimeline(messages, [older, streaming, unplaced], 'u1');
	assert.deepEqual(
		items.map((item) => (item.kind === 'turn' ? `turn:${item.turn.userMessageId}` : `${item.role}:${item.message.id}`)),
		['user:u-1', 'turn:u-1', 'user:u-2', 'turn:u-2', 'user:u-x', 'assistant:a-x', 'user:u-3', 'turn:u-3']
	);
	// a plain reload (no session turns) draws every persisted row
	assert.equal(buildLopuTimeline(messages, [], 'u1').length, messages.length - 1);
	assert.equal(at(0), '1970-01-01T00:00:00.000Z');
});

test('mergeMessages dedupes by id, re-keys pending rows and orders oldest first', () => {
	const base = initialLopuTurn({ requestId: 'req-1', userText: 'hi', startedAt: 1000 });
	const pending = buildUserMessage(base, 'u1', 'chat-1');
	const later = { ...pending, id: 'later', createdAt: new Date(3000).toISOString() };
	const merged = mergeMessages([later, pending], [{ ...pending, id: 'msg-user', text: 'hi (server)' }], { [pending.id]: 'msg-user' });
	assert.deepEqual(
		merged.map((message) => message.id),
		['msg-user', 'later']
	);
	assert.equal(merged[0].text, 'hi (server)');
});

test('lopuPlainText drops markdown markers for conversation previews', () => {
	assert.equal(lopuPlainText('Hello! I can build **pages**, `sections`.\n\n_(reply stopped)_'), 'Hello! I can build pages, sections. (reply stopped)');
	assert.equal(lopuPlainText('# Title\n- one\n- *two*\n[Open](/p/x)'), 'Title one · two Open');
	assert.equal(lopuPlainText(''), '');
});

test('explicit continuation metadata hides synthetic user rows both live and after reload', () => {
 const prompt = 'Continue the interrupted reply from its saved progress.';
 const turn = { ...initialLopuTurn({ requestId: 'resume', chatId: 'chat', userText: prompt }), continuation: true };
 const savedUser = buildUserMessage(turn, 'owner');
 assert.equal(lopuMessageMeta(savedUser)?.continuation, true);
 assert.equal(buildLopuTimeline([], [turn], 'owner').filter(item => item.kind === 'message').length, 0);
 assert.equal(buildLopuTimeline([savedUser], [], 'owner').length, 0);
 const typed = buildUserMessage(initialLopuTurn({ requestId: 'typed', chatId: 'chat', userText: prompt }), 'owner');
 assert.equal(buildLopuTimeline([typed], [], 'owner').length, 1);
});


test('unplaced recovered turns keep assistant progress without inventing an empty user message', () => {
  for (const stopReason of ['aborted', 'error', 'end_turn']) {
    const recovered = fold([META, { type: 'done', stopReason }], initialLopuTurn({ requestId: 'recovered', chatId: 'chat-1', userText: '' }));
    const items = buildLopuTimeline([], [recovered], 'owner');
    assert.deepEqual(items.map(item => item.kind), ['turn']);
    assert.equal(items[0].kind === 'turn' && items[0].turn.stopReason, stopReason);
  }
});

test('recovered turns retain their real persisted user message when available', () => {
  const user = { ...buildUserMessage(initialLopuTurn({ requestId: 'request', userText: 'A real question' }), 'owner', 'chat-1'), id: 'msg-user' };
  const recovered = fold([META, { type: 'done', stopReason: 'aborted' }], initialLopuTurn({ requestId: 'request', chatId: 'chat-1', userText: '' }));
  const items = buildLopuTimeline([user], [recovered], 'owner');
  assert.deepEqual(items.map(item => item.kind), ['message', 'turn']);
  assert.equal(items[0].kind === 'message' && items[0].message.text, 'A real question');
});

test('an attachment-only user turn remains visible before its persisted row loads', () => {
  const attachment = { id: 'only-file', name: 'note.txt', size: 12, contentType: 'text/plain', mediaKind: 'file' as const };
  const turn = initialLopuTurn({ requestId: 'attachment-turn', userText: '', userAttachments: [attachment] });
  const items = buildLopuTimeline([], [turn], 'owner');
  assert.deepEqual(items.map(item => item.kind), ['message', 'turn']);
  assert.equal(items[0].kind === 'message' && items[0].message.attachments[0].id, 'only-file');
});

test('empty stopped recovery yields to the same saved assistant without hiding its terminal text', () => {
  for (const hasMeta of [true, false]) {
    for (const hasAssistantId of [true, false]) {
      for (const hasSavedMessages of [true, false]) {
        const base = initialLopuTurn({ requestId: 'req-1', chatId: 'chat-1', userText: '' });
        const user = { ...buildUserMessage(base, 'owner'), id: 'msg-user', text: 'Stop test' };
        const assistant = {
          ...user, id: 'saved-stop', text: 'Lopu’s reply was stopped before it started.',
          externalSource: { provider: 'lopu', role: 'assistant' } as any,
          lopu: { role: 'assistant', requestId: 'req-1', stopReason: 'aborted' }
        } as any;
        const recovered = fold([
          ...(hasMeta ? [META] : []),
          { type: 'done', assistantMessageId: hasAssistantId ? 'saved-stop' : undefined,
            messages: hasSavedMessages ? [assistant] : [], stopReason: 'aborted' }
        ], base);
        const items = buildLopuTimeline([user, assistant], [recovered], 'owner');
        assert.deepEqual(items.map(item => item.kind === 'message' ? item.message.id : 'duplicate-turn'), ['msg-user', 'saved-stop']);
        assert.equal(items[1].kind === 'message' && items[1].message.text, assistant.text);
        assert.equal(items[1].kind === 'message' && lopuMessageMeta(items[1].message)?.stopReason, 'aborted');
      }
    }
  }
});

test('recovered turns only yield to a visible saved assistant with their exact identity', () => {
  const recovered = fold([{ type: 'done', assistantMessageId: 'saved-stop', stopReason: 'aborted' }],
    initialLopuTurn({ requestId: 'req-1', chatId: 'chat-1', userText: '' }));
  const saved = {
    ...buildUserMessage(recovered, 'owner'), id: 'saved-stop', text: 'Stopped',
    externalSource: { provider: 'lopu', role: 'assistant' } as any,
    lopu: { role: 'assistant', requestId: 'req-1', stopReason: 'aborted' }
  };
  for (const message of [
    { ...saved, lopu: { ...saved.lopu, requestId: 'another-request' } },
    { ...saved, lopu: { ...saved.lopu, requestId: null } },
    { ...saved, lopu: { ...saved.lopu, stopReason: null } },
    { ...saved, lopu: { ...saved.lopu, stopReason: 'end_turn' } },
    { ...saved, text: '' },
    { ...saved, deleted: true },
    { ...saved, systemType: 'hidden' },
    { ...saved, externalSource: null },
    { ...saved, systemMeta: { lopuOptimistic: true } }
  ]) {
    assert.ok(buildLopuTimeline([message], [recovered], 'owner').some(item => item.kind === 'turn'));
  }
  const active = initialLopuTurn({ requestId: 'req-1', chatId: 'chat-1', userText: '' });
  for (const turn of [
    { ...active, assistantMessageId: 'saved-stop' },
    { ...recovered, userText: 'A genuine user turn' },
    { ...recovered, userAttachments: [{ id: 'file', name: 'note.txt', size: 12, contentType: 'text/plain', mediaKind: 'file' as const }] },
    { ...recovered, text: 'Partial output' },
    { ...recovered, segments: [{ kind: 'text' as const, text: 'Partial output' }] },
    { ...recovered, messages: [saved, { ...saved, id: 'not-loaded' }] },
    reduceLopuTurn(recovered, { type: 'tool_use', id: 'read', name: 'get_thing', input: { id: 'missing' } })
  ]) {
    assert.ok(buildLopuTimeline([saved], [turn], 'owner').some(item => item.kind === 'turn'));
  }
  const second = { ...saved, id: 'second-saved-segment' };
  assert.equal(buildLopuTimeline([saved, second], [{ ...recovered, messages: [saved, second] }], 'owner')
    .filter(item => item.kind === 'turn').length, 0, 'all persisted segments remain visible before recovery yields');
});

test('a tier allowance refusal is an ordinary refusal, not an access gate', () => {
	assert.equal(lopuGateFromResponse(403, 'TIER_ALLOWANCE', 'Your plan allows 2 files here'), null);
	assert.equal(lopuGateFromResponse(403, 'LOPU_UNVERIFIED')?.code, 'LOPU_UNVERIFIED');
	assert.equal(lopuGateFromResponse(403, undefined)?.code, 'LOPU_FORBIDDEN');
});

test('streamed reasoning accumulates on the turn and previews its newest tail on one line', () => {
	const state = fold([
		{ type: 'thinking', text: 'Planning the couch\n\nscene ' },
		{ type: 'thinking', text: 'and the slider.' }
	]);
	// reasoning is progress only: no reply segment, text or tool appears
	assert.equal(state.thinking, 'Planning the couch\n\nscene and the slider.');
	assert.equal(state.segments.length, 0);
	assert.equal(state.text, '');
	assert.equal(lopuThinkingPreview(state.thinking), 'Planning the couch scene and the slider.');
	assert.equal(lopuThinkingPreview(''), '');
	const long = `${'early words '.repeat(60)}newest idea`;
	const preview = lopuThinkingPreview(long);
	assert.ok(preview.startsWith('…'));
	assert.ok(preview.endsWith('newest idea'));
	assert.ok(preview.length <= LOPU_THINKING_PREVIEW_CHARS + 1);
	// a clipped tail never starts with half of a surrogate pair
	const emoji = lopuThinkingPreview('🦄'.repeat(200), 9);
	assert.doesNotMatch(emoji, /^…[\uDC00-\uDFFF]/);
});

test('waiting replies show compact elapsed time', () => {
	assert.equal(formatLopuElapsed(0), '');
	assert.equal(formatLopuElapsed(-5), '');
	assert.equal(formatLopuElapsed(Number.NaN), '');
	assert.equal(formatLopuElapsed(999), '');
	assert.equal(formatLopuElapsed(12_400), '12s');
	assert.equal(formatLopuElapsed(65_000), '1m 05s');
	assert.equal(formatLopuElapsed(3_725_000), '1h 02m');
});
