/**
 * Short canteen names for tight spots like the food offers header.
 *
 * Almost every canteen is called "Mensa …", so the prefix tells nothing in the header and only
 * takes the room the buttons next to it need. A name that is nothing but the prefix stays as it is.
 */
export class CanteenNameHelper {
	private static readonly PREFIX_PATTERN = /^\s*mensa(\s+|$)/i;

	static getShortName(name: string | null | undefined): string {
		const trimmed = (name ?? '').trim();
		if (!trimmed) return '';
		const prefix = CanteenNameHelper.PREFIX_PATTERN.exec(trimmed);
		const shortened = prefix ? trimmed.slice(prefix[0].length).trim() : trimmed;
		return shortened || trimmed;
	}
}
