import { getAppLanguage } from '../hooks/useTranslation';

/**
 * Formats numbers for display in the app language, so German users see "5,4 km"
 * instead of "5.4 km". Falls back to `toFixed` where `Intl` is not available.
 */
export class NumberFormatHelper {
	/** A number with exactly `fractionDigits` decimals in the app language. */
	static formatDecimal(value: number, fractionDigits: number, language: string = getAppLanguage()): string {
		try {
			return value.toLocaleString(language, { minimumFractionDigits: fractionDigits, maximumFractionDigits: fractionDigits });
		} catch {
			return value.toFixed(fractionDigits);
		}
	}

	/** A rounded whole number with the grouping separator of the app language. */
	static formatInteger(value: number, language: string = getAppLanguage()): string {
		return NumberFormatHelper.formatDecimal(Math.round(value), 0, language);
	}
}
