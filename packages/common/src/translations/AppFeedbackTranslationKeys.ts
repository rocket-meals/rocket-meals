/**
 * AppFeedbackTranslationKeys.ts – texts of an app feedback that the app writes and the backend has to recognise.
 *
 * The button "Send debug request" in the feedback form of the app fills title and content of the
 * feedback with these texts, in the language of the user. The backend (`app-feedbacks-hook`) compares
 * a new feedback with them in every language: a feedback that only carries these texts does not say
 * what the problem is, so the backend asks back in the support chat. Spread into
 * {@link CommonTranslationKeys}, the texts into `commonTranslations`.
 */

export const AppFeedbackTranslationKeys = {
	debug_request_default_title: 'debug_request_default_title',
	debug_request_default_content: 'debug_request_default_content',
} as const;

export type AppFeedbackTranslationKeys = (typeof AppFeedbackTranslationKeys)[keyof typeof AppFeedbackTranslationKeys];
