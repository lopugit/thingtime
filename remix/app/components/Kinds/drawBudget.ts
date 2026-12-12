import { exceedsLimit, isUnlimited, type FeatureLimits } from '../../api/utils/subscriptions/featureLimits';

/** Counts drawn elements against a tier's renderedElements and renderedDepth.
 * Unlimited counts nothing. Rows that draw later are separate parts, so drawing
 * one again replaces its own count. */
export class DrawBudget {
	private total = 0;
	private parts = new Map<string, number>();
	constructor(private readonly limits: Pick<FeatureLimits, 'renderedElements' | 'renderedDepth'>) {}
	/** Nothing is counted, so a row drawn before can be kept as it is. */
	get unlimited(): boolean {
		return isUnlimited(this.limits.renderedElements);
	}
	part(name: string): (depth: number) => boolean {
		const { renderedElements, renderedDepth } = this.limits;
		if (isUnlimited(renderedElements)) return (depth) => !exceedsLimit(renderedDepth, depth);
		this.total -= this.parts.get(name) ?? 0;
		this.parts.set(name, 0);
		return (depth) => {
			if (exceedsLimit(renderedDepth, depth) || this.total >= renderedElements) return false;
			this.total += 1;
			this.parts.set(name, this.parts.get(name)! + 1);
			return true;
		};
	}
}
