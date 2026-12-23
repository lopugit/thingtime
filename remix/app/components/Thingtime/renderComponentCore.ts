import { defaultsFromArgs, resolvePreview, sanitizeArgSpecs } from '../ComponentsLibrary/componentTemplate';
import { hasRenderComponent, renderComponentDeclaration, referencedRenderComponent, type ThingRenderComponent } from './renderComponentDeclaration';

const recordOf = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;

export { hasRenderComponent, renderComponentDeclaration, referencedRenderComponent };
export type { ThingRenderComponent };

/** A render Component's argument values for one Thing: the Component's
 * defaults, then its saved arguments, then the Thing's own renderArgs. */
export const renderComponentArgValues = (component: Record<string, unknown>, renderArgs?: unknown): Record<string, unknown> => ({
  ...defaultsFromArgs(sanitizeArgSpecs(component.args)),
  ...(recordOf(component.savedArgs) || {}),
  ...(recordOf(renderArgs) || {})
});

/** Same Component argument/template DSL as Builder. The display never runs a
 * Component source or Action, and bindings only receive the displayed data. */
export const renderComponentScope = (component: Record<string, unknown>, thing: unknown): Record<string, unknown> => {
  const data = recordOf(thing) || {};
  return { ...renderComponentArgValues(component, data.renderArgs), ...data, thing: data };
};

export const renderComponentNode = (component: Record<string, unknown>, thing: unknown): unknown =>
  resolvePreview(component.render, renderComponentScope(component, thing));

export const renderComponentReadOptions = (scope: { actor?: string; character?: string; plane: string | null; origin: string }, signal: AbortSignal) => ({
  signal, expectedActor: scope.actor, characterId: scope.character, expectedDataPlane: scope.plane, expectedApiOrigin: scope.origin
});
