import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdtemp,readFile,mkdir,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createServer} from 'node:http';
import {once} from 'node:events';
const root=resolve(import.meta.dirname,'..'), require=createRequire(join(root,'package.json'));
const esbuild=createRequire(require.resolve('tsx'))('esbuild');
const evidence=resolve(process.argv[2]||join(tmpdir(),'thingtime-restore-execution-hold-ui'));
const scratch=await mkdtemp(join(tmpdir(),'thingtime-restore-hold-'));
let browser,server; const results=[],errors=[];
try {
 await mkdir(evidence,{recursive:true});
 await esbuild.build({entryPoints:[join(root,'scripts/restore-execution-hold.browser.tsx')],bundle:true,format:'esm',platform:'browser',target:'esnext',outfile:join(scratch,'fixture.js'),tsconfig:join(root,'tsconfig.json'),define:{'process.env.NODE_ENV':'"development"'},loader:{'.wasm':'file'},logLevel:'error',plugins:[{name:'isolated-restored-content-fixture',setup(build){
  const mock=(filter,contents)=>build.onLoad({filter},()=>({contents,loader:'tsx',resolveDir:root}));
  mock(/Attachments\/AttachmentComposer\.tsx$/,`import React from 'react'; export const AttachmentComposer=React.forwardRef((props,ref)=>{React.useImperativeHandle(ref,()=>({markCommitted:()=>{}})); return <input type="file" aria-label="Synthetic upload picker" disabled={props.disabled} onChange={()=>window.restoreFixture.calls.push('upload-select')} />;});`);
  mock(/ContextMenu\/ThingActionMenuButton\.tsx$/,`export const ThingActionMenuButton=()=>null;`);
  mock(/hooks\/useApi\.tsx?$/,`export const useApi=()=>window.restoreFixture.api; export const listUserBadges=async()=>({});`);
  mock(/hooks\/useCurrentUser\.tsx?$/,`export const useCurrentUser=()=>({id:'isolated-viewer'});`);
  mock(/hooks\/useDataPlane\.tsx?$/,`export const useDataPlane=()=> 'isolated-test';`);
  mock(/Characters\/CharacterScope\.tsx?$/,`export const useCharacterScope=()=>null; export const CHARACTER_HEADER='X-Thingtime-Character'; export const CharacterScope=({children})=>children;`);
  mock(/Lopu\/useLopu\.tsx?$/,`export const useLopu=()=>()=>{};`);
  mock(/Builder\/webpageRuntime\.tsx?$/,`export const WebpageRuntimeProvider=({children})=>children; export const useWebpageRuntime=()=>window.restoreFixture.runtime; export const useStableWebpageRuntime=useWebpageRuntime; export const useVisitRuntime=useWebpageRuntime; export const readSourceCache=()=>undefined; export const writeSourceCache=()=>{}; export const clearSourceCache=()=>{}; export const gatherFormFields=(root)=>Object.fromEntries([...root.querySelectorAll('input[name]')].map(field=>[field.name,field.value]));`);
 }}]});
 const bundle=await readFile(join(scratch,'fixture.js'));
 server=createServer((req,res)=>{res.writeHead(200,{'Content-Type':req.url==='/fixture.js'?'application/javascript':'text/html','Cache-Control':'no-store'});res.end(req.url==='/fixture.js'?bundle:'<!doctype html><title>Restore execution hold regression</title><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="/fixture.js"></script>');});
 server.listen(0,'127.0.0.1');await once(server,'listening');
 const origin=`http://127.0.0.1:${server.address().port}`;
 browser=await createRequire(join(root,'../MCP/package.json'))('playwright').chromium.launch({headless:true,chromiumSandbox:true,...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:process.platform==='linux'?{executablePath:'/usr/bin/chromium'}:{})});
 for(const [label,width,height] of [['desktop',1440,1000],['mobile',390,844]]) {
  const context=await browser.newContext({viewport:{width,height},serviceWorkers:'block'}),page=await context.newPage();page.setDefaultTimeout(10000);page.on('pageerror',error=>errors.push(error.message));
  try {
   await page.goto(origin);await page.getByRole('heading',{name:'Restored content remains readable'}).waitFor();
   const library=page.getByRole('region',{name:'Library held preview'}), referenced=page.getByRole('region',{name:'Referenced held renderer'}), embedded=page.getByRole('region',{name:'Held embedded renderer'});
   await referenced.getByText('Referenced presentation remains readable.',{exact:true}).waitFor();
   for(const surface of [library,referenced,embedded])assert.equal(await surface.getByRole('status').count(),1,'authoritative envelope hold survives preview/renderer extraction');
   const state=()=>page.evaluate(()=>({calls:[...window.restoreFixture.calls],confirms:window.restoreFixture.confirms}));
   const setHeld=held=>page.evaluate(held=>window.restoreFixture.setHeld(held),held);
   assert.equal(await page.getByTestId('held').innerText(),'true','child false cannot override ancestor');
   assert.equal(await page.getByTestId('source-state').innerText(),'inert');
   assert.equal(await page.getByTestId('native-enabled').innerText(),'false');assert.equal(await page.getByTestId('upload-enabled').innerText(),'false');
   assert.equal(await page.getByRole('combobox',{name:'Native selection'}).isDisabled(),true);
   assert.equal(await page.getByLabel('Synthetic upload picker').count(),0,'held upload picker never mounts');
   assert.equal(await page.getByRole('textbox',{name:'Ordinary draft',exact:true}).inputValue(),'Before restore');
   for(const name of ['$ui','$refresh','$install','saved-action','Template action']) await page.getByRole('button',{name,exact:true}).dispatchEvent('click');
   assert.deepEqual(await state(),{calls:[],confirms:0},'held actions, pseudo-actions and automatic source never run');
   assert.equal(await page.getByTestId('inherited-boundary').getByRole('status').count(),1,'one quiet held notice for nested boundaries');
   const projection=page.getByRole('region',{name:'Projected saved component'});
   assert.equal(await projection.getByRole('status').count(),1,'independent held component displays its notice');
   await page.getByRole('button',{name:'Projected action',exact:true}).dispatchEvent('click');
   assert.equal((await state()).calls.includes('projected-source'),false);assert.equal((await state()).calls.includes('projected-action'),false);
   // The boundary draws no box, yet still disables and fences what it holds.
   const boundary=page.getByTestId('inherited-boundary');
   assert.deepEqual(await page.evaluate(()=>[...new Set([...document.querySelectorAll('fieldset[data-tt-execution-held]')].map(node=>getComputedStyle(node).display))]),['contents']);
   for(const control of [boundary.getByRole('button',{name:'Template action',exact:true}),boundary.getByRole('textbox',{name:'Rendered draft',exact:true})]) {
    assert.equal(await control.isDisabled(),true,'a held boundary disables nested controls');
    assert.deepEqual(await control.evaluate(node=>[getComputedStyle(node).cursor,getComputedStyle(node).opacity]),['not-allowed','0.55']);
   }
   await page.evaluate(()=>{const root=document.querySelector('[data-testid="inherited-boundary"]');window.restoreFixture.nativeClicks=0;for(const node of root.querySelectorAll('button'))node.addEventListener('click',()=>{window.restoreFixture.nativeClicks++;});window.restoreFixture.heldNodes=[...root.querySelectorAll('fieldset, input, button')];});
   await boundary.getByRole('button',{name:'Template action',exact:true}).click({force:true});
   assert.equal(await page.evaluate(()=>window.restoreFixture.nativeClicks),0,'a real click on a held control never reaches it');
   await page.screenshot({path:join(evidence,`${label}-held-top.png`),fullPage:true});
   await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'no horizontal overflow');
   await page.screenshot({path:join(evidence,`${label}-held-bottom.png`),fullPage:true});
   await setHeld(false);await page.waitForFunction(()=>window.restoreFixture.calls.includes('source-autorun'));
   assert.equal(await page.getByRole('textbox',{name:'Ordinary draft',exact:true}).inputValue(),'Before restore');
   assert.equal(await page.evaluate(()=>window.restoreFixture.heldNodes.every(node=>node.isConnected)),true,'releasing a hold keeps the same DOM nodes');
   assert.equal(await boundary.getByRole('button',{name:'Template action',exact:true}).isEnabled(),true);
   assert.equal(await library.getByRole('status').count(),0,'library preview releases only after server projection releases');
   assert.equal(await embedded.getByRole('status').count(),0,'embedded renderer follows displayed data hold');
   assert.equal(await referenced.getByRole('status').count(),1,'unheld data cannot release independently held referenced Component');
   await page.evaluate(()=>{window.restoreFixture.referenceHeld=false;window.dispatchEvent(new Event('focus'));});
   await referenced.getByRole('status').waitFor({state:'hidden'});
   await referenced.getByText('Referenced presentation remains readable.',{exact:true}).waitFor();
   await page.getByRole('textbox',{name:'Ordinary draft',exact:true}).fill('Draft retained across hold');
   assert.equal(await page.getByTestId('native-enabled').innerText(),'true');assert.equal(await page.getByTestId('upload-enabled').innerText(),'true');
   assert.equal(await page.getByRole('combobox',{name:'Native selection'}).isEnabled(),true);
   await page.getByLabel('Synthetic upload picker').setInputFiles({name:'synthetic.txt',mimeType:'text/plain',buffer:Buffer.from('synthetic')});
   assert.equal((await state()).calls.includes('upload-select'),true,'unheld upload adapter receives selection');
   for(const name of ['$ui','$refresh','$install','saved-action','Template action']) {await page.getByRole('button',{name,exact:true}).click();await page.waitForFunction(name=>window.restoreFixture.calls.includes(name==='Template action'?'template-action':name),name);}
   assert.equal((await state()).calls.includes('projected-source'),false,'releasing another boundary cannot release projected component');
   await page.evaluate(()=>window.restoreFixture.setProjectionHeld(false));
   await page.waitForFunction(()=>window.restoreFixture.calls.includes('projected-source'));
   await page.getByRole('button',{name:'Projected action',exact:true}).click();await page.waitForFunction(()=>window.restoreFixture.calls.includes('projected-action'));
   assert.equal(await projection.getByRole('status').count(),0);
   for(const row of ['first','second']) {
    await page.getByRole('button',{name:`Run ${row} row`,exact:true}).click();
    await page.waitForFunction(row=>window.restoreFixture.runs.some(run=>run.action===`row-${row}`),row);
    assert.deepEqual(await page.evaluate(row=>window.restoreFixture.runs.find(run=>run.action===`row-${row}`).inputs,row),{title:row},'expanded row collects only its own fields despite surrounding fieldset');
   }
   await page.evaluate(()=>{window.restoreFixture.defer=true;});
   await page.getByRole('button',{name:'saved-action',exact:true}).click();await page.waitForFunction(()=>window.restoreFixture.confirmPending);
   const before=(await state()).calls.filter(action=>action==='saved-action').length;
   await page.evaluate(()=>{window.restoreFixture.savedLocalControls={...window.restoreFixture.localControls}; window.restoreFixture.setPageHeld(true);});
   await setHeld(true);await page.getByTestId('held').filter({hasText:'true'}).waitFor();
   await page.waitForFunction(()=>window.restoreFixture.localControls.live===null && window.restoreFixture.localControls.page===null);
   await page.evaluate(()=>{for(const [name,control] of Object.entries(window.restoreFixture.savedLocalControls)) {if(typeof control!=='function')throw new Error('Expected unheld local callback '+name);control({op:'query',scope:'page',params:{marker:name+'-stale'}});}});
   assert.deepEqual(await page.evaluate(()=>window.restoreFixture.queryCalls),[],'native async adapters cannot dispatch through captured unheld local callbacks after hold');
   await page.evaluate(()=>window.restoreFixture.resolveConfirm(true));
   await page.waitForFunction(()=>!document.querySelector('[aria-busy="true"]'));
   assert.equal((await state()).calls.filter(action=>action==='saved-action').length,before,'hold transition fences pending confirmation');
   await page.evaluate(()=>window.restoreFixture.setPageHeld(false));
   await setHeld(false);
   await page.waitForFunction(()=>typeof window.restoreFixture.localControls.live==='function' && typeof window.restoreFixture.localControls.page==='function');
   await page.evaluate(()=>{for(const [name,control] of Object.entries(window.restoreFixture.localControls))control({op:'query',scope:'page',params:{marker:name+'-current'}});});
   assert.deepEqual(await page.evaluate(()=>window.restoreFixture.queryCalls.sort()),['live-current','page-current'],'current native callbacks dispatch after release');
   assert.equal(await page.getByRole('textbox',{name:'Ordinary draft',exact:true}).inputValue(),'Draft retained across hold');
   const quiet=page.getByRole('region',{name:'Background verification'});
   await page.getByLabel('Quiet draft').fill('Quiet verification preserves draft');await page.getByLabel('Quiet draft').focus();
   const quietBefore=await page.evaluate(()=>{window.restoreFixture.savedQuiet=window.restoreFixture.quietLocal;window.restoreFixture.quietInput=document.querySelector('[aria-label="Quiet draft"]');return window.restoreFixture.queryCalls.length;});
   await page.evaluate(()=>window.restoreFixture.setQuiet(true));await page.getByTestId('quiet-native-enabled').filter({hasText:'false'}).waitFor();
   assert.equal(await page.evaluate(()=>window.restoreFixture.quietInput===document.querySelector('[aria-label="Quiet draft"]')&&document.activeElement===window.restoreFixture.quietInput),true,'pending verification keeps ordinary input DOM and focus');
   assert.equal(await quiet.getByRole('status').count(),0,'verification does not claim restoration');
   await page.evaluate(()=>window.restoreFixture.savedQuiet({op:'query',scope:'page',params:{marker:'quiet-stale'}}));
   await page.getByRole('button',{name:'Quiet action',exact:true}).click();
   assert.equal(await page.evaluate(()=>window.restoreFixture.queryCalls.length),quietBefore);
   assert.equal((await state()).calls.includes('quiet-action'),false);
   const quietUrl=page.url();await page.getByRole('link',{name:'Quiet navigation',exact:true}).click();assert.equal(page.url(),quietUrl);await page.getByRole('link',{name:'Quiet navigation',exact:true}).focus();await page.keyboard.press('Enter');assert.equal(page.url(),quietUrl);await page.locator('form[data-quiet-form]').evaluate(form=>form.requestSubmit());assert.equal(page.url(),quietUrl);
   await page.evaluate(()=>window.restoreFixture.setQuiet(false));await page.getByTestId('quiet-native-enabled').filter({hasText:'true'}).waitFor();
   await page.evaluate(()=>window.restoreFixture.quietLocal({op:'query',scope:'page',params:{marker:'quiet-current'}}));
   assert.equal(await page.evaluate(()=>window.restoreFixture.queryCalls.length),quietBefore+1);
   assert.equal(await page.getByLabel('Quiet draft').inputValue(),'Quiet verification preserves draft');
   await page.evaluate(()=>window.scrollTo(0,0));
   await page.screenshot({path:join(evidence,`${label}-released-top.png`),fullPage:true});
   await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'released controls have no overflow');
   await page.screenshot({path:join(evidence,`${label}-released-bottom.png`),fullPage:true});
   results.push({label,scope:'synthetic browser fixture with real hooks, renderer and controls; mocked API/session/runtime/upload-byte adapter',heldDispatchRefused:true,sourceAutorunRefused:true,projectedComponentHoldAndRelease:true,libraryAndReferencedRendererHold:true,expandedRowsIsolated:true,ancestorHold:true,nativeAndUploadGated:true,pendingConfirmationFenced:true,capturedNativeLocalCallbacksFenced:true,draftRetained:true,quietVerificationDraftFocusAndCapturedCallbackFenced:true,unheldActions:true,noOverflow:true});
  } catch(error){await page.screenshot({path:join(evidence,`${label}-failure.png`),fullPage:true});await writeFile(join(evidence,`${label}-failure.txt`),await page.locator('body').innerText());throw error;} finally {await context.close();}
 }
 assert.deepEqual(errors,[]);await writeFile(join(evidence,'results.json'),JSON.stringify({results,errors},null,2));console.log(JSON.stringify({results,errors,evidence}));
} finally {await browser?.close();if(server)await new Promise(resolve=>server.close(resolve));await rm(scratch,{recursive:true,force:true});}
