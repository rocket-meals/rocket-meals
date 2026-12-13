import { DatabaseTypes } from 'repo-depkit-common';
// Not the package index – see the note in translations/BackendTranslator.ts.
import { ALL_TRANSLATION_LANGUAGES, AppFeedbackTranslationKeys, commonTranslations } from 'repo-depkit-common/src/translations';

type FeedbackForClarification = Pick<DatabaseTypes.AppFeedbacks, 'title' | 'content' | 'positive'>;

/**
 * Whether a new app feedback says what the problem is, or support has to ask back first.
 *
 * Support kept answering requests like a bare debug request ("Debug request, automatically created
 * via the debug button") by hand with "How can we help you?". The `app-feedbacks-hook` asks that
 * question itself now, right in the support chat of the feedback.
 *
 * A feedback needs a question back when it is not praise and what the user wrote themselves is too
 * short to tell a problem: the texts the debug button fills in (in any language, the app writes them
 * in the language of the user) do not count as written by the user, nor do digits, spaces or
 * punctuation. "Bug", "test" or "Hilfe" are not enough, "App stürzt ab" is.
 */
export class AppFeedbackClarificationHelper {
  /** Letters a user has to write at least, so the feedback counts as a description of a problem. */
  static readonly MIN_USER_LETTERS = 10;

  /**
   * Chinese, Japanese and Korean pack a word into one or two characters, so each counts as several
   * letters. "无法加载" (cannot load) is a clear description with four characters.
   */
  static readonly CJK_CHARACTER_WEIGHT = 3;

  private static readonly LETTER_REGEX = /\p{L}/gu;
  private static readonly CJK_REGEX = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

  /** The texts the debug button of the app fills in, in every language, normalised for comparison. */
  private static readonly DEBUG_REQUEST_TEXTS: ReadonlySet<string> = new Set(
    [AppFeedbackTranslationKeys.debug_request_default_title, AppFeedbackTranslationKeys.debug_request_default_content]
      .flatMap(key => ALL_TRANSLATION_LANGUAGES.map(language => commonTranslations[key]?.[language]))
      .filter((text): text is string => typeof text === 'string' && text.length > 0)
      .map(text => AppFeedbackClarificationHelper.normalize(text))
  );

  static needsClarification(feedback: FeedbackForClarification): boolean {
    if (feedback.positive === true) {
      return false; // praise needs no question back
    }
    return AppFeedbackClarificationHelper.countUserLetters(feedback) < AppFeedbackClarificationHelper.MIN_USER_LETTERS;
  }

  /** Whether the text is one the debug button fills in, in any language. */
  static isDebugRequestText(text: string | null | undefined): boolean {
    return AppFeedbackClarificationHelper.DEBUG_REQUEST_TEXTS.has(AppFeedbackClarificationHelper.normalize(text ?? ''));
  }

  /** The letters of title and content that the user wrote themselves (CJK characters weighted). */
  static countUserLetters(feedback: Pick<FeedbackForClarification, 'title' | 'content'>): number {
    return [feedback.title, feedback.content]
      .filter(text => !AppFeedbackClarificationHelper.isDebugRequestText(text))
      .reduce((sum, text) => sum + AppFeedbackClarificationHelper.countLetters(text ?? ''), 0);
  }

  private static countLetters(text: string): number {
    const letters = text.match(AppFeedbackClarificationHelper.LETTER_REGEX) ?? [];
    return letters.reduce((sum, letter) => sum + (AppFeedbackClarificationHelper.CJK_REGEX.test(letter) ? AppFeedbackClarificationHelper.CJK_CHARACTER_WEIGHT : 1), 0);
  }

  private static normalize(text: string): string {
    return text.trim().toLowerCase();
  }
}
