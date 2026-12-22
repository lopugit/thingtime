import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { isGatewayWorkIdle, reserveGatewayWorkShutdown } from '../deployment/environmentGateway';
let beforeAssistantSave: (() => Promise<void>) | null = null;
let savedText = '', providerContext: any, writes = 0, savedContinuation = false, savedMeta: any, stopReason = 'fallback', events: any[] = [], allowContinuation = true;
let providerCheckpointResults: any, checkpointReads = 0;
mock.module('./backgroundTasks', { namedExports: { readCheckpointToolResults: async (_request: Request, chatId: string, requestId: string) => {
 checkpointReads++; return [{ id: 'saved', name: 'run_action', ok: true, summary: 'Completed', data: { chatId, requestId } }];
} } });
const ok = async () => ({ ok: true });
mock.module('../rateLimit/enforce', { namedExports: { enforceRateLimit: async () => ({ allowed: true }), rateLimitedResponseInit: () => ({status:429}) } });
mock.module('../ai/models', { namedExports: { listAiModels: async () => ({ models: [], defaults: {} }), resolveLopuModelChoice: ok } });
mock.module('./access', { namedExports: { assertLopuAccess: async () => ({ok:true}), billingForProvider: ()=>'free', lopuAccessResponse: ()=>new Response('',{status:403}), resolveLopuBilling: ()=>'free' } });
mock.module('./accounting', { namedExports: { debitLopuUsage: async () => ({ok:true,costMicros:0,priced:false,balanceMicros:0}) } });
// The account's tier allowances (every built-in tier is Unlimited).
const unlimited = { lopuFilesPerMessage: null, lopuThingsPerMessage: null, lopuPagesPerMessage: null, lopuRecalledFiles: null, reminderRelatedThings: null };
let allowances: Record<string, number | null> = { ...unlimited };
mock.module('../subscriptions/tierAllowances', { namedExports: { accountTierAllowances: async () => allowances } });
mock.module('./chatMedia.server', { namedExports: { resolveLopuMedia: async () => ({text:'',media:[]}) } });
mock.module('./chatAttachments', { namedExports: { lopuReferenceIds: () => [], resolveLopuThingReferences: async () => [], lopuReferenceContext: () => '' } });
mock.module('./chat', { namedExports: {
 hasLopuChatProviderConfigured: ()=>false, lopuChatProviderMode: ()=>'fallback',
 streamLopuChatTurn: async function* (input: any) { providerContext = input.context; providerCheckpointResults = input.checkpointResults; yield {type:'meta',chatId:input.chatId,userMessageId:input.userMessageId,requestId:input.requestId}; for (const event of events) yield event; yield {type:'delta',text:'Checked'}; return {text:'Checked',stopReason,provider:'fallback',toolCalls:[],usage:null}; }
} });
mock.module('../messenger/lopuChats', { namedExports: {
 readLopuContinuation: async () => allowContinuation ? {ok:true,meta:savedMeta ?? {}} : {ok:false,status:409,error:'Newer work'},
 createLopuNoteReader: () => async () => [],
 createLopuChat: async () => ({ok:true,chat:{id:'test-chat'}}), deleteLopuChat:ok,
 getLopuChat:async()=>({ok:true,settings:{}}), loadLopuHistory:async()=>({ok:true,history:[]}), updateLopuChat:ok,
 persistLopuUserTurn:async (_owner: string, input: any)=>{ writes++; savedText=input.text; savedContinuation=input.continuation; return {ok:true,message:{id:'user-message'}}; },
 persistLopuAssistantTurn:async(_owner: string, input: any)=>{ await beforeAssistantSave?.(); savedMeta=input.lopu; return {ok:true,messages:[{id:'assistant-message'}]}; }
} });
const { replyAsUser } = await import('../../../routes/api/v1/lopu/chats/reply/_reply.tsx');
const viewer = {id:'test-owner',username:'context-test',temporary:false} as any;
const request = (context: unknown) => new Request('https://thingtime.test/api/v1/lopu/chats/reply', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text:'Review these pages',requestId:'page-context-test',context})});
test('canceled reply response cannot permit shutdown before transcript persistence settles', async () => {
 let enter!: () => void, finish!: () => void;
 const entered = new Promise<void>(resolve => { enter = resolve; });
 const pending = new Promise<void>(resolve => { finish = resolve; });
 beforeAssistantSave = async () => { enter(); await pending; };
 try {
  const response = await replyAsUser(request({}), viewer);
  await entered;
  const cancel = response.body!.cancel();
  assert.equal(reserveGatewayWorkShutdown(), null);
  finish(); await cancel;
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(isGatewayWorkIdle(), true);
 } finally { finish(); beforeAssistantSave = null; writes = 0; }
});
test('actual reply route validates references before writes and forwards/persists sanitized pages', async () => {
 for (const pages of [[{url:'//evil.test'}], [{url:'/invite#secret'}]]) {
  const response = await replyAsUser(request({pages}),viewer);
  assert.equal(response.status,400); assert.equal(writes,0);
 }
 // No fixed page ceiling: an over-allowance turn is refused by the account tier before any write.
 allowances = { ...unlimited, lopuPagesPerMessage: 2 };
 const refused = await replyAsUser(request({pages:Array.from({length:3},(_, index)=>({url:`/feed?page=${index}`}))}),viewer);
 assert.equal(refused.status,403);
 const body = await refused.json();
 assert.equal(body.code,'TIER_ALLOWANCE'); assert.equal(body.allowance,'lopuPagesPerMessage'); assert.match(body.error,/allows 2 pages/);
 assert.equal(writes,0);
 allowances = { ...unlimited };
 const many = await replyAsUser(request({pages:Array.from({length:40},(_, index)=>({url:`/feed?page=${index}`,title:`Feed ${index}`}))}),viewer);
 assert.equal(many.status,200); await many.text();
 assert.equal(providerContext.pages.length,40,'Unlimited tiers carry every page');
 assert.match(savedText,/Feed 39: \/feed\?page=39/);
 writes = 0;
 const response = await replyAsUser(request({pages:[{url:'/feed?token=secret',title:'Feed'}]}),viewer);
 assert.equal(response.status,200);
 const stream = await response.text();
 assert.match(stream,/"type":"done"/);
 assert.match(stream,/"assistantMessageId":"assistant-message"/);
 assert.equal(stream.includes('"type":"error"'),false);
 assert.deepEqual(providerContext, {pages:[{url:'/feed',title:'Feed'}]});
 assert.equal(savedText,'Review these pages\n\nAttached pages:\nFeed: /feed');
 assert.equal(savedText.includes('secret'),false);
 const noPage = await replyAsUser(request({viewport:'desktop'}),viewer);
 await noPage.text();
 assert.deepEqual(providerContext,{viewport:'desktop'});
 assert.equal(savedText,'Review these pages');
});

const { continuationRequestId, LOPU_CONTINUE_PROMPT } = await import('./continuationCore');
test('reply parsing preserves omitted-versus-empty blocks, readiness and saved-base metadata', async () => {
 for (const page of [
  {id:'page',source:'user',dirty:true,ready:true,updatedAt:'2026-09-27T05:00:00.000Z'},
  {id:'page',source:'user',dirty:false,ready:true,blocks:[]},
  {dirty:false,ready:false}
 ]) {
  const response = await replyAsUser(request({page}),viewer); assert.equal(response.status,200); await response.text();
  assert.deepEqual(providerContext.page,page);
 }
 for (const page of [{dirty:'false'}, {ready:0}]) { const response = await replyAsUser(request({page}),viewer); assert.equal(response.status,400); }
});
test('actual reply route hides only explicit continuations and refuses replay inputs', async () => {
 const requestId = await continuationRequestId('test-chat', 'previous');
 const input = {chatId:'test-chat',requestId,continueFromRequestId:'previous',automaticContinuation:true,text:'ignored'};
 const send = (extra: any = {}) => replyAsUser(new Request('https://thingtime.test/api/v1/lopu/chats/reply', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...input,...extra})}), viewer);
 let response = await send(); assert.equal(response.status,200);
 const output = await response.text();
 assert.match(output, /"continuation":true/); assert.equal(savedContinuation,true); assert.equal(savedText,LOPU_CONTINUE_PROMPT);
 response = await send({requestId:'different'}); assert.equal(response.status,400);
 response = await send({context:{page:{id:'page',blocks:[]}}}); assert.equal(response.status,400);
 allowContinuation=false; response=await send(); assert.equal(response.status,409); allowContinuation=true;
});
test('route persists explicit safe errors but blocks unfinished tools, confirmations and unsaved pages', async () => {
 stopReason='error';
 for (const [toolEvents,context,safe] of [
  [[],undefined,true],
  [[{type:'tool_use_start',id:'write',name:'create_thing'}],undefined,false],
  [[{type:'tool_use',id:'write',name:'create_thing',input:{}},{type:'tool_result',id:'write',name:'create_thing',ok:false,summary:'Confirm',needsConfirmation:true}],undefined,false],
  [[],{page:{blocks:[]}},false],
  [[{type:'tool_use',id:'read',name:'search_things',input:{}},{type:'tool_result',id:'read',name:'search_things',ok:true,summary:'Saved'}],undefined,true]
 ] as any[]) {
  events=toolEvents; const response=await replyAsUser(request(context),viewer); await response.text(); assert.equal(savedMeta.continuationSafe,safe);
 }
 events=[]; stopReason='fallback';
});

test('automatic requests inherit persisted error streak while explicit Continue resets it', async () => {
 events = []; stopReason = 'error'; savedMeta = undefined;
 let response = await replyAsUser(request(undefined), viewer);
 await response.text();
 assert.equal(savedMeta.recoveryFailures, 1);
 let previousRequestId = 'page-context-test';
 const send = async (automaticContinuation: boolean) => {
  const requestId = await continuationRequestId('test-chat', previousRequestId);
  const response = await replyAsUser(new Request('https://thingtime.test/api/v1/lopu/chats/reply', {
   method: 'POST', headers: {'Content-Type':'application/json'},
   body: JSON.stringify({chatId:'test-chat', requestId, continueFromRequestId:previousRequestId, automaticContinuation, text:'continue'})
  }), viewer);
  previousRequestId = requestId;
  assert.equal(response.status, 200);
  return (await response.text()).trim().split('\n').map(line => JSON.parse(line)).find(event => event.type === 'done');
 };
 for (let count = 2; count <= 5; count++) {
  const done = await send(true);
  assert.equal(done.recoveryFailures, count);
  assert.equal(savedMeta.recoveryFailures, count);
 }
 assert.equal((await send(false)).recoveryFailures, 1, 'manual Continue starts a fresh bounded streak');
 stopReason = 'checkpoint';
 assert.equal((await send(true)).recoveryFailures, 0, 'successful progress resets the error streak');
 stopReason = 'fallback';
});

test('only a verified continuation reads stored tool results; caller-supplied results are ignored', async () => {
 checkpointReads = 0; allowContinuation = true; events = []; stopReason = 'fallback';
 const send = (body: any) => replyAsUser(new Request('https://thingtime.test/api/v1/lopu/chats/reply', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), viewer);
 await (await send({ chatId: 'test-chat', requestId: 'ordinary', text: 'Hi', checkpointResults: [{ data: 'injected' }] })).text();
 assert.equal(checkpointReads, 0); assert.equal(providerCheckpointResults, undefined);
 const previous = 'prior-checkpoint', requestId = await continuationRequestId('test-chat', previous);
 await (await send({ chatId: 'test-chat', requestId, continueFromRequestId: previous, checkpointResults: [{ data: 'injected' }] })).text();
 assert.equal(checkpointReads, 1);
 assert.deepEqual(providerCheckpointResults[0].data, { chatId: 'test-chat', requestId: previous });
 allowContinuation = false;
 assert.equal((await send({ chatId: 'test-chat', requestId, continueFromRequestId: previous })).status, 409);
 assert.equal(checkpointReads, 1); allowContinuation = true;
});
