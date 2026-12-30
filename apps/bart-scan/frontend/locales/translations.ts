import { createTranslator, type TranslationResources } from 'repo-depkit-common';

// App-specific texts of Bart Scan. Writing rule of the repo: no dashes, no semicolons.
export const TranslationKeys = {
	app_title: 'app_title',
	intro: 'intro',
	start_scan: 'start_scan',
	no_truedepth: 'no_truedepth',
	no_face: 'no_face',
	gauge_turn: 'gauge_turn',
	gauge_tilt: 'gauge_tilt',
	distance: 'distance',
	computing: 'computing',
	scan_done: 'scan_done',
	points_files: 'points_files',
	share_files: 'share_files',
	scan_again: 'scan_again',
	pose_frontal: 'pose_frontal',
	pose_side_a_small: 'pose_side_a_small',
	pose_side_b_small: 'pose_side_b_small',
	pose_side_a_large: 'pose_side_a_large',
	pose_side_b_large: 'pose_side_b_large',
	pose_chin_up: 'pose_chin_up',
	pose_chin_up_a: 'pose_chin_up_a',
	pose_chin_up_b: 'pose_chin_up_b',
	only_iphone: 'only_iphone',
} as const;
export type TranslationKeys = (typeof TranslationKeys)[keyof typeof TranslationKeys];

const resources: TranslationResources = {
	app_title: { de: 'Bart Scan · Tiefenscan', en: 'Bart Scan · Depth scan' },
	intro: {
		de: 'Brille absetzen, helles Licht von vorne, Kragen frei. Handy auf Armlänge halten und nur den Kopf bewegen. Den blauen Punkt jeweils ins Kästchen bringen, die Aufnahme passiert automatisch.',
		en: 'Take off your glasses, use bright light from the front, keep your collar free. Hold the phone at arm length and only move your head. Move the blue dot into the box, the capture happens automatically.',
	},
	start_scan: { de: 'Scan starten', en: 'Start scan' },
	no_truedepth: { de: 'Dieses Gerät hat keine TrueDepth Kamera.', en: 'This device has no TrueDepth camera.' },
	no_face: { de: 'Kein Gesicht erkannt. Gesicht in die Kamera halten.', en: 'No face detected. Hold your face into the camera.' },
	gauge_turn: { de: 'Drehung', en: 'Turn' },
	gauge_tilt: { de: 'Neigung', en: 'Tilt' },
	distance: { de: 'Abstand {{cm}} cm (ideal 25 bis 40)', en: 'Distance {{cm}} cm (ideal 25 to 40)' },
	computing: { de: 'Berechne Punktwolke …', en: 'Computing point cloud …' },
	scan_done: { de: 'Scan fertig', en: 'Scan finished' },
	points_files: { de: '{{points}} Punkte, 3 Dateien', en: '{{points}} points, 3 files' },
	share_files: { de: 'Dateien teilen', en: 'Share files' },
	scan_again: { de: 'Neu scannen', en: 'Scan again' },
	pose_frontal: { de: 'Gerade in die Kamera schauen', en: 'Look straight into the camera' },
	pose_side_a_small: { de: 'Kopf leicht zur Seite drehen', en: 'Turn your head slightly to the side' },
	pose_side_b_small: { de: 'Kopf leicht zur anderen Seite drehen', en: 'Turn your head slightly to the other side' },
	pose_side_a_large: { de: 'Weiter zur Seite drehen', en: 'Turn further to the side' },
	pose_side_b_large: { de: 'Weiter zur anderen Seite drehen', en: 'Turn further to the other side' },
	pose_chin_up: { de: 'Kinn anheben, gerade schauen', en: 'Lift your chin, look straight' },
	pose_chin_up_a: { de: 'Kinn oben lassen, zur Seite drehen', en: 'Keep your chin up, turn to the side' },
	pose_chin_up_b: { de: 'Kinn oben lassen, andere Seite', en: 'Keep your chin up, other side' },
	only_iphone: { de: 'Der Tiefenscan geht nur auf einem iPhone mit Face ID.', en: 'The depth scan only works on an iPhone with Face ID.' },
};

function deviceLanguage(): 'de' | 'en' {
	try {
		return Intl.DateTimeFormat().resolvedOptions().locale.toLowerCase().startsWith('de') ? 'de' : 'en';
	} catch {
		return 'en';
	}
}

export const translate = createTranslator<TranslationKeys>({
	resources,
	language: deviceLanguage(),
	fallbackLanguages: ['en', 'de'],
});
