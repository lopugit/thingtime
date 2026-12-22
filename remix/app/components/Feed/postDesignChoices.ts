import { defaultsFromArgs, sanitizeArgSpecs, type ComponentArgSpec } from '../ComponentsLibrary/componentTemplate';
import type { PublicPost } from './feedTypes';
import { POST_LEGACY_PART_NAMES, POST_PART_NAMES, postDesignPlaces, postRenderArgsOf, type PostPresentation, type PostRenderArgs, type PostRenderComponent } from './postDesign';

// The pure half of PostDesignPicker: which Components are post designs, what a
// chosen design stores on the post, and how a choice reads in one line.

type Crystal = Record<string, any>;
export type DesignComponent = { id: string; crystal: Crystal };

export const componentName = (crystal: Crystal | null | undefined): string => (typeof crystal?.name === 'string' && crystal.name.trim()) || 'Untitled Component';

/** Marked as one, places a native post part, or reads the post's data. */
export const isPostDesign = (crystal: Crystal): boolean =>
	crystal.category === 'post' || postDesignPlaces(crystal.render, [...POST_PART_NAMES, ...POST_LEGACY_PART_NAMES]) || /[{"]post\.[a-zA-Z]/.test(JSON.stringify(crystal.render) || '');

export const isLinkedDesign = (design: PostRenderComponent | null | undefined): design is { id: string } =>
	!!design && !('render' in design) && typeof design.id === 'string';

const argDefaults = (crystal: Crystal): Record<string, unknown> => ({ ...defaultsFromArgs(sanitizeArgSpecs(crystal.args)), ...(crystal.savedArgs || {}) });

/** The Component's arguments, each with the default it is really drawn with. */
export const designArgSpecs = (crystal: Crystal | null | undefined): ComponentArgSpec[] => {
	if (!crystal) return [];
	const defaults = argDefaults(crystal);
	return sanitizeArgSpecs(crystal.args).map((spec) => (defaults[spec.name] === undefined ? spec : { ...spec, default: defaults[spec.name] as ComponentArgSpec['default'] }));
};

/** The copy kept in the post. Saved argument values become the copy's defaults,
 * so it looks the same as the Component it came from. */
export const designCopy = (crystal: Crystal): PostRenderComponent => {
	const args = designArgSpecs(crystal);
	return { name: componentName(crystal), ...(args.length ? { args } : {}), render: crystal.render };
};

/** The saved Component a post's design came from, when the account still has it unchanged. */
export const designSource = <T extends DesignComponent>(design: PostRenderComponent | null | undefined, rows: T[], pickedId?: string | null): T | null => {
	if (!design) return null;
	if (isLinkedDesign(design)) return rows.find((row) => row.id === design.id) || null;
	const render = JSON.stringify((design as Crystal).render);
	const matches = rows.filter((row) => componentName(row.crystal) === (design as Crystal).name && JSON.stringify(row.crystal.render) === render);
	return matches.find((row) => row.id === pickedId) || matches[0] || null;
};

/** One argument edit. A value equal to its default is not stored. */
export const withRenderArg = (args: PostRenderArgs | null | undefined, spec: ComponentArgSpec, value: unknown): PostRenderArgs | null => {
	const next = { ...args };
	if (value === undefined || JSON.stringify(value) === JSON.stringify(spec.default)) delete next[spec.name];
	else next[spec.name] = value;
	return postRenderArgsOf(next);
};

export const presentationOf = (post: PostPresentation | null | undefined): PostPresentation => ({
	renderComponent: post?.renderComponent || null,
	renderArgs: postRenderArgsOf(post?.renderArgs),
	width: post?.width || null,
	thingFrame: post?.thingFrame || null
});

/** The crystal fields to send: every choice made, plus null for each one the
 * saved post had and no longer has. Nothing chosen sends nothing. */
export const presentationFields = (value: PostPresentation, saved?: PostPresentation | null): PostPresentation => {
	const next = presentationOf(value);
	const before = presentationOf(saved);
	return Object.fromEntries(Object.entries(next).filter(([key, entry]) => entry !== null || before[key as keyof PostPresentation] !== null)) as PostPresentation;
};

export const presentationSummary = (value: PostPresentation, linkedName?: string | null): string => {
	const design = value.renderComponent;
	const name = !design ? 'Standard' : isLinkedDesign(design) ? linkedName || 'Linked Component' : componentName(design as Crystal);
	return [name, value.width === 'full' && 'Full width', value.thingFrame === 'bare' && 'Borderless Things'].filter(Boolean).join(' · ');
};

/** The post being written, as the feed would return it before anyone reacts. */
export const draftPost = (
	draft: Pick<PublicPost, 'id' | 'type' | 'title' | 'text' | 'tags' | 'author' | 'attachments' | 'images' | 'thing' | 'createdAt'>
): PublicPost => ({
	thingtime: ['post'],
	acl: [],
	visibility: 'private',
	mediaLayout: null,
	listing: null,
	comments: [],
	shareCount: 0,
	isShare: false,
	shareOf: null,
	...draft
});
