import { usePostDesigns, writePostDesigns } from '~/components/Feed/postWidth';
import type { SettingsRowsSection } from './settingsRows';

// Settings → Things → Post designs. Per-browser preference for posts whose
// author drew them with a saved Component (components/Feed/postDesign.ts).
export function usePostDesignRows(): SettingsRowsSection {
	const enabled = usePostDesigns();
	return {
		summary: enabled ? 'Posts use their own designs' : 'Every post uses the standard card',
		rows: [
			{
				id: 'customDesigns',
				label: 'Show custom post designs',
				hint: 'Turn off to draw every post as the standard card.',
				switch: { checked: enabled, onChange: writePostDesigns }
			}
		]
	};
}
