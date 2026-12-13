import type { WebpageBlock } from '../Builder/webpageBlocks';

export const INCOMING_SHARE_CLOSE_ID = 'incoming-share-close';
export const INCOMING_SHARE_CLOSE_OPERATION = 'share.close';

/** The composer hides the app shell, so this editable control is its exit.
 * Hosts that already show a native Cancel (the iOS Share extension) hide it. */
export const incomingShareCloseBlock = (): WebpageBlock => ({ id: 'incoming-share-close-when', type: 'condition', condition: { arg: 'share.closeAvailable', equals: true }, children: [
 { id: INCOMING_SHARE_CLOSE_ID, type: 'element', tag: 'button', text: '{share.closeLabel}', props: { type: 'button', 'data-tt-action': '$transient', 'data-tt-action-inputs': { operation: INCOMING_SHARE_CLOSE_OPERATION } },
  css: { 'justify-self': 'end', 'min-height': '44px', 'min-width': '44px', padding: '0 16px', border: '1px solid var(--tt-border, #d6d6de)', 'border-radius': '999px', background: 'transparent', color: 'inherit', font: 'inherit', 'font-size': '14px', 'font-weight': '600', cursor: 'pointer' } }
]});

/** Thingtime colour blocks are separate editable elements, including each pixel. */
export const incomingShareBlocks: WebpageBlock[] = [{ id: 'incoming-share-intro', type: 'element', tag: 'header', css: { display: 'grid', gap: '12px', 'margin-bottom': '24px' }, children: [
 { id: 'incoming-share-topbar', type: 'element', tag: 'div', css: { display: 'flex', 'align-items': 'center', 'justify-content': 'space-between', gap: '12px', 'min-height': '44px' }, children: [
  { id: 'incoming-share-pixels', type: 'element', tag: 'div', props: { 'aria-hidden': true }, css: { display: 'flex', gap: '4px' }, children: ['#59ff9c', '#ffa9dd', '#6f3198', '#59bdff', '#ffc20e'].map((color, index) => ({ id: `share-pixel-${index}`, type: 'element', tag: 'span', css: { display: 'block', width: '12px', height: '12px', background: color } })) },
  incomingShareCloseBlock()
 ] },
 { id: 'incoming-share-title', type: 'element', tag: 'h1', text: '{share.title}', css: { margin: '0', 'font-size': '28px', 'font-weight': '700', 'letter-spacing': '-.035em', 'line-height': '1.2' } },
 { id: 'incoming-share-summary', type: 'element', tag: 'p', text: '{share.summary}', css: { margin: '0', 'font-size': '14px', 'line-height': '1.6', color: 'var(--tt-text, #5a5a66)' } },
 { id: 'incoming-share-status', type: 'element', tag: 'p', text: '{share.status}', props: { role: 'status', 'aria-live': 'polite' }, css: { margin: '0', 'font-size': '14px', 'line-height': '1.5', color: 'var(--tt-text, #5a5a66)' } },
 { id: 'incoming-share-login-when', type: 'condition', condition: { arg: 'share.signedOut', equals: true }, children: [{ id: 'incoming-share-login', type: 'element', tag: 'a', text: 'Sign in to continue', props: { href: '{share.loginHref}', style: { display: '{share.loginDisplay}' } }, css: { 'min-height': '44px', display: 'inline-flex', 'align-items': 'center', color: 'inherit', 'text-decoration': 'underline' } }] }
]}];

const containsBlock = (blocks: WebpageBlock[], id: string): boolean =>
 blocks.some(block => block.id === id || (!!block.children && containsBlock(block.children, id)));

/** Layouts saved before the exit control existed gain it at the top of their
 * intro header (or the document). A layout that removed it gets it back: the
 * page has no other way out in hosts without native chrome. Restyling or
 * moving it is preserved because only its absence is repaired. */
export function migrateIncomingShareBlocks(blocks: WebpageBlock[]): WebpageBlock[] {
 if (containsBlock(blocks, INCOMING_SHARE_CLOSE_ID)) return blocks;
 let placed = false;
 const visit = (items: WebpageBlock[]): WebpageBlock[] => items.map(block => {
  if (placed) return block;
  if (block.id === 'incoming-share-intro' && block.type === 'element') { placed = true; return { ...block, children: [incomingShareCloseBlock(), ...(block.children || [])] }; }
  if (!block.children) return block;
  const children = visit(block.children);
  return children.every((child, index) => child === block.children![index]) ? block : { ...block, children };
 });
 const next = visit(blocks);
 return placed ? next : [incomingShareCloseBlock(), ...blocks];
}
