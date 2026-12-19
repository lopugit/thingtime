import React from 'react';
import type {PasswordStorage} from '~/passwords/storage';
import {openStoredPasswordIconBlob} from './PasswordIcon';
import type {PasswordMetadata} from '~/passwords/model';
import type {PasswordVault} from '~/passwords/vaults';
import {passwordVaultTint} from './passwordVaultBlocks';
import {openPasswordPreviewIcon, clearPasswordPreviewIcons, passwordPreviewThumbnail} from '~/passwords/icons.client';
import {SettingsDocumentHost} from '../Settings/SettingsDocumentHost';
import {TransientBlockHost} from '../Builder/TransientBlockHost';
import {WebpageBlocksRenderer} from '../Builder/WebpageBlocksRenderer';
import type {WebpageBlock} from '../Builder/webpageBlocks';
import {QUIET} from '~/theme/quiet';
import {PASSWORD_BRAND_ICON, PASSWORD_PREVIEW_ICON_CSS, migratePasswordPreviewContrast} from './passwordBrandingBlocks';
const text=(id:string,tag:string,value:string,css:Record<string,string>={}):WebpageBlock=>({id:`pp-${id}`,type:'element',tag,text:value,css:{'min-width':'0','overflow-wrap':'anywhere','line-height':'1.5',...css}} as WebpageBlock);
const badge:Record<string,string>={padding:'2px 8px','border-radius':'999px','font-size':'12px','line-height':'18px','font-weight':'600','max-width':'100%',overflow:'hidden','text-overflow':'ellipsis','white-space':'nowrap','box-sizing':'border-box'};
/** Which vault an item lives in (only when browsing every vault) and whether it is shared.
 * The card wraps, so on narrow screens the badges take their own row rather than
 * squeezing the username into mid-word breaks. */
const PASSWORD_PREVIEW_BADGES={id:'pp-badges',type:'element',tag:'span',css:{display:'flex','flex-wrap':'wrap','justify-content':'flex-end',gap:'4px',flex:'0 1 auto','margin-left':'auto','max-width':'100%','min-width':'0'},children:[
 {id:'pp-vault-visible',type:'condition',condition:{arg:'item.vaultLabel'},children:[{id:'pp-vault',type:'element',tag:'span',text:'{item.vaultLabel}',props:{style:{background:'{item.vaultTint}'}},css:badge}]},
 {id:'pp-shared-visible',type:'condition',condition:{arg:'item.sharedLabel'},children:[{id:'pp-shared',type:'element',tag:'span',text:'{item.sharedLabel}',css:{...badge,background:'var(--tt-surface-alt, #f5f5f7)'}}]},
]} as unknown as WebpageBlock;
export const PASSWORD_PREVIEW_BLOCKS:WebpageBlock[]=[{id:'pp-list',type:'collection',props:{itemsPath:'result.entries',size:'all',transparent:true},children:[{
 id:'pp-card',type:'element',tag:'button',props:{type:'button',disabled:'{result.disabled}','data-tt-action':'$transient','data-tt-action-inputs':{operation:'password.open',id:'{item.id}'}},
 css:{...QUIET.rowAction,'flex-wrap':'wrap','padding-block':'12px'},children:[
 {id:'pp-icon',type:'element',tag:'img',props:{src:'{item.image}',alt:'','aria-hidden':true,width:32,height:32},css:PASSWORD_PREVIEW_ICON_CSS} as WebpageBlock,
 {id:'pp-copy',type:'element',tag:'span',css:{display:'flex','flex-direction':'column','min-width':'0',flex:'1 1 200px'},children:[text('title','strong','{item.title}'),text('username','span','{item.usernameLabel}',{'font-size':'14px',color:'inherit'}),text('type','span','{item.typeLabel}',{'font-size':'12px',color:'inherit'})]} as WebpageBlock,
 PASSWORD_PREVIEW_BADGES,
 ]} as WebpageBlock]} as unknown as WebpageBlock];
/** Saved card layouts gain the badges once, beside their text. The wrapper is the
 * marker: removing a badge inside it stays removed, and layouts without the
 * shipped text column are authored and left alone. */
export const migratePasswordPreviewVaults=(blocks:WebpageBlock[]):WebpageBlock[]=>{
 const has=(items:WebpageBlock[]):boolean=>items.some(block=>block.id==='pp-badges'||block.id==='pp-vault'||block.id==='pp-shared'||(!!block.children&&has(block.children)));
 if(has(blocks))return blocks;
 const visit=(items:WebpageBlock[]):WebpageBlock[]=>{
  let changed=false;
  const next=items.map(block=>{
   if(!block.children)return block;
   const at=block.id==='pp-card'?block.children.findIndex(child=>child.id==='pp-copy'):-1;
   const children=at<0?visit(block.children):[...block.children.slice(0,at+1),PASSWORD_PREVIEW_BADGES,...block.children.slice(at+1)];
   if(children===block.children)return block;
   changed=true;return {...block,children};
  });
  return changed?next:items;
 };
 return visit(blocks);
};
const migratePreviewBlocks=(blocks:WebpageBlock[])=>migratePasswordPreviewVaults(migratePasswordPreviewContrast(blocks));
/** Metadata only: one lookup in the already loaded vault list, never a request per card. */
export const passwordPreviewBadges=(entry:Pick<PasswordMetadata,'vaultId'|'shared'|'ownerId'>,viewerId:string,vaults?:PasswordVault[])=>{
 const vault=entry.vaultId?vaults?.find(value=>value.id===entry.vaultId):undefined,mine=(entry.ownerId??viewerId)===viewerId;
 return {vaultLabel:!vaults||!entry.vaultId?'':vault?`${vault.icon} ${vault.name}`:'🔐 Shared vault',vaultTint:passwordVaultTint(vault?.color),
  sharedLabel:entry.shared?(mine?'Shared':'Shared with you'):!mine&&!entry.vaultId?'Shared with you':''};
};
/** Preview text and image are ordinary editable blocks. The adapter alone opens
 * an exact metadata ID; no secret entry or image bytes enter saved layout data. */
export function PasswordPreviewList({storage,ownerId,entries,disabled,onOpen}:{storage?:PasswordStorage;ownerId:string;entries:PasswordMetadata[];disabled:boolean;onOpen:(entry:PasswordMetadata,trigger:HTMLElement|null)=>void}){
 const root=React.useRef<HTMLDivElement>(null);
 const origin=location.origin,scope=JSON.stringify([origin,ownerId]);
 const [images,setImages]=React.useState<{scope:string;urls:Record<string,string>}>({scope,urls:{}});
 const descriptor=JSON.stringify(entries.map(({id,revision,icon,websiteIcon})=>({id,revision,icon,websiteIcon})));
 const iconEntries=React.useMemo(()=>JSON.parse(descriptor) as Pick<PasswordMetadata,'id'|'revision'|'icon'|'websiteIcon'>[],[descriptor]);
 React.useEffect(()=>()=>clearPasswordPreviewIcons(ownerId,origin),[ownerId,origin]);
 React.useEffect(()=>{
  const controller=new AbortController(),requested=new Set<string>();setImages({scope,urls:{}});
  const load=(id:string)=>{
   const entry=iconEntries.find(item=>item.id===id);if(!entry||requested.has(id)||(!entry.icon&&!entry.websiteIcon))return;requested.add(id);
   void (storage ? entry.icon?.kind==='attachment' ? openStoredPasswordIconBlob(storage,entry.id,entry.icon,controller.signal) : Promise.resolve(null) : openPasswordPreviewIcon(ownerId,entry,controller.signal)).then(async blob=>{if(controller.signal.aborted||!blob)return;const source=await passwordPreviewThumbnail(blob,controller.signal);if(controller.signal.aborted)return;setImages(current=>current.scope===scope?{scope,urls:{...current.urls,[id]:source}}:current);}).catch(()=>{});
  };
  // Observe the existing editable card's exact Action input, rather than guess
  // identities from titles or array positions. Custom layouts keep their data.
  const observer=new IntersectionObserver(items=>{for(const item of items)if(item.isIntersecting){try{load(JSON.parse(item.target.getAttribute('data-tt-action-inputs')||'{}').id);}catch{}}},{rootMargin:'128px'});
  const observed=new WeakSet<Element>();
  const observe=()=>{for(const card of root.current?.querySelectorAll('[data-tt-action-inputs]')||[])if(!observed.has(card)&&card.querySelector('[data-block-id="pp-icon"]')){observed.add(card);observer.observe(card);}};
  const changes=new MutationObserver(observe);if(root.current)changes.observe(root.current,{childList:true,subtree:true});observe();
  return()=>{controller.abort();observer.disconnect();changes.disconnect();};
 },[ownerId,scope,iconEntries,storage]);
 return <div ref={root} className="tt-password-preview-list"><style>{`
  .tt-password-preview-list button[data-tt-action="$transient"]:enabled { cursor: pointer; }
  .tt-password-preview-list button[data-tt-action="$transient"]:hover:enabled { background: var(--tt-surface-alt, #f5f5f7) !important; }
  .tt-password-preview-list [data-block-id="pp-card"] ~ [data-block-id="pp-card"] { box-shadow: inset 0 1px 0 var(--tt-border-light, #f0f0f2); }
  .tt-password-preview-list button[data-tt-action="$transient"]:focus-visible { outline: 2px solid var(--tt-accent, currentColor); outline-offset: 2px; }
 `}</style><SettingsDocumentHost documentKey="password-preview-cards" title="Saved password card layout" defaultDocument={PASSWORD_PREVIEW_BLOCKS} migrateBlocks={migratePreviewBlocks} scopeKey={ownerId} layoutEditingDisabled={disabled}>
 {({blocks,chrome,editing})=><TransientBlockHost scopeKey={ownerId} enabled={!editing} actions={{'password.open':({inputs})=>{if(disabled)return;const entry=entries.find(value=>value.id===inputs.id);const active=document.activeElement;const trigger=active instanceof HTMLElement&&root.current?.contains(active)?active:null;if(entry)onOpen(entry,trigger);}}} scope={{result:{disabled,entries:entries.map(entry=>({...entry,image:(images.scope===scope?images.urls[entry.id]:undefined)||PASSWORD_BRAND_ICON,usernameLabel:entry.username||'No username or email saved',typeLabel:entry.passwordType.replace(/-/g,' '),...passwordPreviewBadges(entry,ownerId,showVault?vaults:undefined)}))}}}>
 <WebpageBlocksRenderer blocks={blocks} componentsByRef={{}} chrome={chrome} interactive={!editing} bare />
 </TransientBlockHost>}
 </SettingsDocumentHost></div>;
}
