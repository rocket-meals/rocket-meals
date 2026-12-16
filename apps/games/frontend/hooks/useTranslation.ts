import { getLocales } from 'expo-localization';
import { useMemo } from 'react';
import { createTranslator, resolveTranslationLanguage, TranslationLanguage, type Translator } from 'repo-depkit-common';
import { SUPPORTED_TRANSLATION_LANGUAGES, translationResources } from '../locales/translationResources';
import type { GamesTranslationKeys } from '../locales/keys';

/** Returns the best-matching supported language based on the device locale. */
function detectLanguage(): TranslationLanguage {
	try {
		return resolveTranslationLanguage({
			locales: getLocales().map((locale) => locale.languageCode),
			supportedLanguages: SUPPORTED_TRANSLATION_LANGUAGES,
			fallbackLanguage: TranslationLanguage.DE,
		});
	} catch {
		return TranslationLanguage.DE;
	}
}

const language: TranslationLanguage = detectLanguage();

/**
 * Resolves a {@link GamesTranslationKeys} key against the merged catalogue (shared
 * `commonTranslations` plus the texts of this app). The language is resolved once from the
 * device locale.
 */
const translator: Translator<GamesTranslationKeys> = createTranslator<GamesTranslationKeys>({
	resources: translationResources,
	language,
});

/** Translate outside of React components (module level helpers). */
export function translateText(key: GamesTranslationKeys, params?: Record<string, string | number>): string {
	return translator(key, params);
}

export function useTranslation() {
	const translate = useMemo(() => translator, []);
	return { translate, language };
}
