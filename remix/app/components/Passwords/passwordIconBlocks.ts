import { passwordBrandingMigration } from './passwordBrandingBlocks';
import { QUIET } from '~/theme/quiet';
import type { WebpageBlock } from '../Builder/webpageBlocks';
const fieldCss = { ...QUIET.field, padding: '8px 10px' };
const el = (id: string, tag: string, text: string, props: Record<string, unknown> = {}, children?: WebpageBlock[], css?: Record<string, string>): WebpageBlock => ({ id, type: 'element', tag, ...(text ? { text } : {}), props, ...(children ? { children } : {}), ...(css ? { css } : {}) });
// The exact css an older shipped layout saved: the migration matches it, so it must not be restyled.
const legacyIconGridCss = { display: 'grid', gap: '10px', 'min-width': '0', margin: '0', padding: '12px', border: '1px solid var(--tt-border, #ddd)', 'border-radius': '10px' };
const iconGridCss = { display: 'grid', gap: '10px', 'min-width': '0', margin: '0', padding: '0', 'grid-template-columns': 'minmax(0, 1fr)' };
const iconUploadCss = { width: '100%', 'max-width': '100%', 'min-width': '0', 'box-sizing': 'border-box' };
const matchesCss = (css: WebpageBlock['css'], expected: Record<string, string>) => !!css && Object.keys(css).length === Object.keys(expected).length && Object.entries(expected).every(([key, value]) => css[key] === value);
const text = (id: string, label: string) => el(id, 'span', label);
const action = (operation: string) => ({ 'data-tt-action': '$transient', 'data-tt-action-inputs': { operation } });
const button = (id: string, label: string, operation: string, disabled = '{icon.busy}') => el(id, 'button', '', { type: 'button', disabled, ...action(operation) }, [text(`${id}-label`, label)], { ...fieldCss, cursor: 'pointer', 'min-height': '44px' });
const when = (id: string, arg: string, children: WebpageBlock[]): WebpageBlock => ({ id, type: 'condition', condition: { arg }, children });
/** Layout only: icon URLs and file contents never enter a saved document. */
const brandIconHeading=passwordBrandingMigration('icon-heading');
export const migratePasswordIconBranding=(blocks:WebpageBlock[]):WebpageBlock[]=>{
 const branded=brandIconHeading(blocks);
 const visit=(items:WebpageBlock[]):WebpageBlock[]=>{let changed=false;const next=items.map(block=>{
  const children=block.children?visit(block.children):undefined;
  const repair=block.id==='icon-help'&&block.type==='element'&&block.text==='Upload an image, or choose an HTTPS URL. URL icons contact that website anonymously when displayed. Some sites block private loading; upload the image if that happens.';
  // Only migrate the shipped layout; retain user-authored CSS, text and removals.
  const grid = block.id === 'icon-fields' && block.tag === 'fieldset' && matchesCss(block.css, legacyIconGridCss);
  const upload = block.id === 'icon-upload' && block.tag === 'input' && block.props?.type === 'file' && (!block.css || !Object.keys(block.css).length);
  if(!repair&&!grid&&!upload&&children===block.children)return block;changed=true;return{...block,...(grid?{css:iconGridCss}:upload?{css:iconUploadCss}:{}),...(repair?{text:'Saved Website fields supply an automatic icon, trying them in order. Upload an image or choose an HTTPS icon URL to override it. Remove icon returns to automatic Website icons, then the Thingtime tree if none works. Public icon lookups are anonymous.'}:{}),...(children?{children}:{})};
 });return changed?next:items;};return visit(branded);
};
const passwordIconBlocks_DEFAULTS: WebpageBlock[] = [el('icon-fields', 'fieldset', '', {}, [
 el('icon-heading', 'legend', 'Entry icon'),
 el('icon-help', 'p', 'Saved Website fields supply an automatic icon, trying them in order. Upload an image or choose an HTTPS icon URL to override it. Remove icon returns to automatic Website icons, then the Thingtime tree if none works. Public icon lookups are anonymous.'),
 el('icon-upload-label', 'label', '', {}, [text('icon-upload-text', 'Upload icon'), el('icon-upload', 'input', '', { type: 'file', name: 'icon-file', accept: '.png,.jpg,.jpeg,.webp,.gif,.ico', disabled: '{icon.cannotUpload}', 'aria-label': 'Upload entry icon', ...action('icon.upload') }, undefined, iconUploadCss)], { display: 'grid', gap: '6px' }),
 when('icon-save-first', 'icon.unsaved', [el('icon-save-note', 'p', 'Save this entry once before uploading an encrypted icon.')]),
 button('icon-url-toggle', 'Use URL instead', 'icon.show-url'),
 when('icon-url-panel', 'icon.showUrl', [el('icon-url-label', 'label', '', {}, [text('icon-url-label-text', 'HTTPS icon URL'), el('icon-url', 'input', '', { type: 'url', name: 'icon-url', 'aria-label': 'HTTPS icon URL', autoComplete: 'off', spellCheck: false, disabled: '{icon.busy}', ...action('icon.type-url') }, undefined, { ...fieldCss, width: '100%' })], { display: 'grid', gap: '6px' }), button('icon-use-url', 'Use this icon URL', 'icon.use-url')]),
 button('icon-website', 'Use website favicon', 'icon.website', '{icon.cannotWebsite}'),
 button('icon-remove', 'Remove icon', 'icon.remove', '{icon.cannotRemove}'),
 when('icon-error', 'icon.error', [el('icon-error-message', 'p', '{icon.error}', { role: 'alert' })])
], iconGridCss)];
export const passwordIconBlocks = migratePasswordIconBranding(passwordIconBlocks_DEFAULTS);
