import React from 'react';
import { ComponentDataScope } from '../Builder/ComponentSelect';
import { ComponentUploadEnabled } from '../Builder/ComponentUpload';
import { ComponentDisplayOnly, ComponentLocalControl, NativeControlsEnabled } from '../Builder/NativeComponentControls';
import { ChakraThingRenderer, isChakraThingNode, type ChakraThingNode } from '../Kinds/ChakraThingRenderer';
import { HtmlThingRenderer, type HtmlThingNode } from '../Kinds/HtmlThingRenderer';
import { renderComponentNode, renderComponentScope } from './renderComponentCore';

/**
 * A resolved Component template drawn for display only. Both canonical
 * Component renderers are inert here: no source hooks, action runtime or
 * visitor authority is installed for a display template.
 */
export function ComponentDisplay({ node, scope }: { node: unknown; scope: Record<string, unknown> }) {
	return (
		<ComponentDisplayOnly.Provider value={true}>
			<ComponentUploadEnabled.Provider value={false}>
				<ComponentDataScope.Provider value={scope}>
					<NativeControlsEnabled.Provider value={false}>
						<ComponentLocalControl.Provider value={null}>
							{isChakraThingNode(node) ? <ChakraThingRenderer node={node as ChakraThingNode} /> : <HtmlThingRenderer node={node as HtmlThingNode} />}
						</ComponentLocalControl.Provider>
					</NativeControlsEnabled.Provider>
				</ComponentDataScope.Provider>
			</ComponentUploadEnabled.Provider>
		</ComponentDisplayOnly.Provider>
	);
}

/** A Thing's data drawn by an already loaded Component, for display only. */
export function RenderComponentDisplay({ component, thing }: { component: Record<string, unknown>; thing: unknown }) {
	return <ComponentDisplay node={renderComponentNode(component, thing)} scope={renderComponentScope(component, thing)} />;
}
