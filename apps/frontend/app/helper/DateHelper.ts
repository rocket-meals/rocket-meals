import { useMemo } from 'react';
import * as Localization from 'expo-localization';
import { DateHelper as CommonDateHelper } from 'repo-depkit-common';
import { useLanguage } from '@/hooks/useLanguage';
import { TranslationKeys } from '@/locales/keys';

export const useSmartReadableDateMethod = () => {
	const { translate, language } = useLanguage();
	const dateLocale = language || Localization.getLocales()[0]?.languageTag || 'en';

	const relativeDaysDiffTranslations = useMemo(
		() => ({
			[-1]: translate(TranslationKeys.yesterday),
			[0]: translate(TranslationKeys.today),
			[1]: translate(TranslationKeys.tomorrow),
		}),
		[translate]
	);

	return (date: Date) => CommonDateHelper.getSmartReadableDate(date, dateLocale, relativeDaysDiffTranslations);
};

/**
 * Like useSmartReadableDateMethod, but with a short weekday ("Mo." instead of "Montag") for the
 * compact day box of the food offers on narrow phones. Heute, Morgen, Gestern and dates stay as they are.
 */
export const useShortSmartReadableDateMethod = () => {
	const smartReadableDate = useSmartReadableDateMethod();
	const { language } = useLanguage();
	const dateLocale = language || Localization.getLocales()[0]?.languageTag || 'en';
	return (date: Date) => {
		const readable = smartReadableDate(date);
		const noon = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12);
		const isWeekday = readable === CommonDateHelper.getWeekdayNameByDate(noon, dateLocale);
		return isWeekday ? CommonDateHelper.getWeekdayNameByDate(noon, dateLocale, true) : readable;
	};
};
