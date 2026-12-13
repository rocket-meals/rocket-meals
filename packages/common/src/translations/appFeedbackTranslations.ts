/**
 * appFeedbackTranslations.ts – the texts for every {@link AppFeedbackTranslationKeys} entry, in all languages
 * of {@link ALL_TRANSLATION_LANGUAGES}. Spread into `commonTranslations`.
 */

import type { TranslationResources } from './TranslationTypes';

export const appFeedbackTranslations: TranslationResources = {
	debug_request_default_title: {
		de: 'Debug-Anfrage',
		en: 'Debug request',
		ar: 'طلب تصحيح الأخطاء',
		es: 'Solicitud de depuración',
		fr: 'Demande de débogage',
		ru: 'Отладочный запрос',
		tr: 'Hata ayıklama talebi',
		zh: '调试请求',
	},
	debug_request_default_content: {
		de: 'Automatisch erstellte Debug-Anfrage, gesendet über den Debug-Button im Feedback-Formular.',
		en: 'Automatically created debug request, sent via the debug button in the feedback form.',
		ar: 'طلب تصحيح أخطاء تم إنشاؤه تلقائيًا، تم إرساله عبر زر تصحيح الأخطاء في نموذج التعليقات.',
		es: 'Solicitud de depuración creada automáticamente, enviada a través del botón de depuración en el formulario de comentarios.',
		fr: 'Demande de débogage créée automatiquement, envoyée via le bouton de débogage du formulaire de retour.',
		ru: 'Автоматически созданный отладочный запрос, отправленный с помощью кнопки отладки в форме обратной связи.',
		tr: 'Geri bildirim formundaki hata ayıklama düğmesi aracılığıyla gönderilen otomatik olarak oluşturulmuş hata ayıklama talebi.',
		zh: '通过反馈表单中的调试按钮发送的自动创建的调试请求。',
	},
};
