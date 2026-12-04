import assert from 'node:assert/strict';
import { after, test } from 'node:test';

// The real Claude subscription (Claude Code) adapter driven through the real
// Lopu turn: only the CLI run, the tool executor and settings reads are
// faked. Lopu must stream as the model works — reasoning first, then the tool
// card with live input — instead of staying silent until the run ends.

const originalToken = process.env.CLAUDE_CODE_OAUTH_TOKEN;
process.env.CLAUDE_CODE_OAUTH_TOKEN = 'sk-ant-oat-test-only';
after(() => {
  if (originalToken === undefined) delete process.env.CLAUDE_CODE_OAUTH_TOKEN;
  else process.env.CLAUDE_CODE_OAUTH_TOKEN = originalToken;
});

const { streamLopuChatTurn } = await import('./chat.ts');
const { createClaudeOAuthClient } = await import('../ai/claudeOAuth.ts');
const { claudeOAuthPrompt } = await import('../ai/claudeOAuthPrompt.ts');
const { parseAiWorkflowModelOptionId } = await import('../settings/prConflictResolverModelWaterfallCore.ts');

const usage = { input_tokens: 10, output_tokens: 5, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };

test('a Claude Code turn streams thinking, a live tool card and its result before the final text', async () => {
  const input = { name: 'IRL Date Rate', blocks: [{ id: 'title', type: 'text', text: 'IRL Date Rate' }] };
  const fence = '```tt-tool\n' + JSON.stringify({ name: 'create_page', input }) + '\n```';
  // the prompt each Claude Code hop would actually receive
  const hops: string[] = [];
  const executed: Array<{ name: string; input: unknown }> = [];
  const run = async function* (request: { messages: any[] }) {
    hops.push(JSON.stringify(claudeOAuthPrompt(request.messages)));
    if (hops.length === 1) {
      yield { thinking: 'Planning the couch scene, ' };
      yield { thinking: 'then the slider.' };
      yield { text: 'Building it now.\n' };
      for (let index = 0; index < fence.length; index += 9) yield { text: fence.slice(index, index + 9) };
    } else {
      yield { thinking: 'Page saved.' };
      yield { text: 'All set 🦄' };
    }
    yield { usage };
  };
  const events: any[] = [];
  const generator = streamLopuChatTurn({
    viewer: { id: 'user-1', username: 'lopu' },
    chatId: 'lopu-chat-1',
    userMessageId: 'msg-user-1',
    requestId: 'req-1',
    text: 'make me a builder app',
    history: [],
    choice: parseAiWorkflowModelOptionId('claude-opus-5:xhigh'),
    context: { route: '/builder' },
    deps: {
      createAnthropic: () => createClaudeOAuthClient({ token: 'sk-ant-oat-test-only', run: run as any }),
      getPreferredModelWaterfall: async () => ['claude-opus-5:xhigh', 'default'],
      getPromptSettings: async () => ({ basePrompt: 'You are Lopu.', instructions: [] }),
      runTool: (async (call: { name: string; input: unknown }) => {
        executed.push({ name: call.name, input: call.input });
        return { ok: true, summary: `Created page "${(call.input as any)?.name}"`, data: { pageId: 'page-new' } };
      }) as any,
      mintConfirmation: (async () => ({ token: 'grant', expiresAt: '2099-01-01T00:00:00.000Z' })) as any,
      fallbackPaceMs: 0,
      testPaceMs: 0
    } as any
  });
  let outcome: any;
  for (;;) {
    const step = await generator.next();
    if (step.done) {
      outcome = step.value;
      break;
    }
    events.push(step.value);
  }

  const types = events.map((event) => event.type);
  // meta goes out with the first reasoning, long before any reply text
  assert.equal(types[0], 'meta');
  assert.equal(events[0].provider, 'claude');
  assert.equal(types[1], 'thinking');
  assert.ok(types.indexOf('thinking') < types.indexOf('delta'));
  assert.equal(events.filter((event) => event.type === 'thinking').map((event) => event.text).join(''), 'Planning the couch scene, then the slider.Page saved.');
  // the tool card opens with its full name and paints from exact input prefixes
  const start = types.indexOf('tool_use_start');
  const use = types.indexOf('tool_use');
  assert.ok(start > 0 && start < use);
  assert.equal(events[start].name, 'create_page');
  const partials = events.filter((event) => event.type === 'tool_input_delta');
  assert.ok(partials.length > 1);
  assert.equal(partials.map((event) => event.partial).join(''), JSON.stringify(input));
  assert.deepEqual(executed, [{ name: 'create_page', input }]);
  assert.ok(types.indexOf('tool_result') > use);
  // reasoning is never persisted or replayed into the next Claude Code hop
  assert.equal(outcome.text, 'Building it now.\nAll set 🦄');
  assert.equal(outcome.stopReason, 'end_turn');
  assert.equal(hops.length, 2);
  assert.doesNotMatch(hops[1], /Planning the couch scene/);
  assert.match(hops[1], /Created page/);
});
