/**
 * registry.tsx – runtime part of the component playbook registry.
 *
 * Merges the serializable entry data from `registryData.ts` with everything
 * that needs React at runtime: the component itself, named variants with
 * non-serializable props (icons, elements), fixed base props and `bindProps`,
 * which wires component callbacks back into the knob state so components stay
 * interactive inside the playbook (e.g. a toggle actually toggles).
 *
 * Adding a new component to the playbook:
 * 1. Add a `PlaybookEntryData` entry (name + knobs) in `registryData.ts`.
 * 2. Add the matching runtime entry (component, variants, bindProps) below.
 * The playbook screens, Maestro smoke tests and accessibility audits pick the
 * new entry up automatically.
 */

import React, { useMemo } from 'react';
import { commonTranslations, createTranslator, TranslationLanguage } from 'repo-depkit-common';
import type { CommonTranslationKeys } from 'repo-depkit-common';
import { Text, View } from 'react-native';
import type { ViewStyle } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTheme } from '../context/ThemeContext';
import { DriveSyncButton, SettingsListDriveSync } from '../components/DriveSync';
import type { DriveSyncSource } from '../components/DriveSync';
import { buildDriveSyncTexts } from '../helpers/DriveSyncHelper';
import type { DriveSyncStatus } from '../helpers/DriveSyncController';
import SettingsList from '../components/SettingsList';
import SettingsListBoolean from '../components/SettingsListBoolean';
import SettingsListTriState from '../components/SettingsListTriState';
import SettingsListGroupTitle from '../components/SettingsListGroupTitle';
import SettingsListEditable from '../components/SettingsListEditable';
import SettingsListTextInput from '../components/SettingsListTextInput';
import SettingsListNumberInput from '../components/SettingsListNumberInput';
import SettingsListDate from '../components/SettingsListDate';
import SettingsListColor from '../components/SettingsListColor';
import MyCalendarMonth from '../components/MyCalendarMonth';
import SettingsListTimeInput from '../components/SettingsListTimeInput';
import SettingsListProgress from '../components/SettingsListProgress';
import MyButton, { MyDeleteButton, MyUpdateButton } from '../components/MyButton';
import SettingsListLikeButton from '../components/SettingsListLikeButton';
import SettingsListLikeDislikeFast from '../components/SettingsListLikeDislikeFast';
import SettingsListSelectOptionSingle from '../components/SettingsListSelectOptionSingle';
import SettingsListSelectOption from '../components/SettingsListSelectOption';
import SettingsListCoordinate from '../components/SettingsListCoordinate';
import FeatureWishesScreen from '../components/FeatureWishesScreen';
import SettingsListCloudKvBackup from '../components/SettingsListCloudKvBackup';
import { buildCloudKvBackupTexts } from '../helpers/CloudKvBackupHelper';
import type { CloudKvBackupStorage } from '../helpers/CloudKvBackupHelper';
import { useMyScrollViewModal } from '../components/GlobalModal/useMyScrollViewModal';
import CardWithText from '../components/CardWithText';
import QrCode from '../components/QrCode';
import WeatherPreview from '../components/WeatherPreview';
import ScreenHeader from '../components/ScreenHeader';
import Boxplot from '../components/Boxplot';
import MyAvatar, { AvatarStyle } from '../components/MyAvatar';
import CustomMarkdown from '../components/CustomMarkdown/CustomMarkdown';
import { CommonUiComponentIds } from '../constants/ComponentIds';
import {
	KnobValue,
	PlaybookEntryData,
	getDefaultKnobValues,
	parseKnobValue,
	playbookRegistryData,
} from './registryData';

export type SetKnobValue = (knobName: string, value: KnobValue) => void;

interface PlaybookEntryRuntime {
	component: React.ComponentType<any>;
	/** Fixed props always passed to the component (e.g. required complex props). */
	baseProps?: Record<string, unknown>;
	/**
	 * Named prop presets, selectable in the playbook screen via
	 * `?variant=<name>`. May contain non-serializable props such as icons.
	 */
	variants?: Record<string, Record<string, unknown>>;
	/**
	 * Wires component callbacks back into the knob state so the component is
	 * interactive inside the playbook. Returned props override knob props.
	 */
	bindProps?: (values: Record<string, KnobValue>, setKnob: SetKnobValue) => Record<string, unknown>;
	/**
	 * Extra style for the view wrapping the component under test, e.g. a fixed
	 * height for full-screen components that would otherwise collapse inside
	 * the playbook's scroll view.
	 */
	targetContainerStyle?: ViewStyle;
}

export type PlaybookEntry = PlaybookEntryData & PlaybookEntryRuntime;

/**
 * Map a three-valued knob string (e.g. `'yes' | 'no' | 'unset'`) onto the
 * `true | false | null` tri-state the component prop expects.
 */
function triStateKnobToBoolean(state: KnobValue | undefined, trueValue: string, falseValue: string): boolean | null {
	if (state === trueValue) return true;
	if (state === falseValue) return false;
	return null;
}

/** Inverse of `triStateKnobToBoolean`: the knob string for a tri-state value. */
function booleanToTriStateKnob(next: boolean | null, trueValue: string, falseValue: string): string {
	if (next === null) return 'unset';
	return next ? trueValue : falseValue;
}

/** Icon that follows the current theme, for use in variant props. */
const ThemedIcon: React.FC<{ name: React.ComponentProps<typeof MaterialCommunityIcons>['name'] }> = ({ name }) => {
	const { theme } = useTheme();
	return <MaterialCommunityIcons name={name} size={24} color={theme.screen.icon} />;
};

/** Text that follows the current theme, for use as text-only children. */
const ThemedText: React.FC<{ children: string }> = ({ children }) => {
	const { theme } = useTheme();
	return <Text style={{ color: theme.screen.text }}>{children}</Text>;
};

const LONG_TEXT_TITLE = 'This is an extremely long title that will not fit into a single line and therefore has to wrap.';
const LONG_TEXT_VALUE = 'This very long value should also wrap nicely so that everything stays readable.';

/** Demo trigger row for the global scroll-view modal (useMyScrollViewModal). */
const ScrollViewModalDemo: React.FC<{ modalTitle: string; modalBody: string }> = ({ modalTitle, modalBody }) => {
	const { theme } = useTheme();
	const { show } = useMyScrollViewModal();
	return (
		<SettingsList
			leftIcon={<ThemedIcon name="window-restore" />}
			title={modalTitle}
			value="Tap to open"
			groupPosition="single"
			handleFunction={() =>
				show(
					{
						title: modalTitle,
						children: <Text style={{ color: theme.screen.text, padding: 20 }}>{modalBody}</Text>,
					},
					{},
				)
			}
		/>
	);
};

/** Fixed demo date, so playbook screenshots stay stable. */
const CLOUD_BACKUP_DEMO_DATE = new Date('2026-12-11T08:42:00');

/**
 * SettingsListCloudKvBackup against an in-memory fake cloud. Restoring is refused on
 * purpose (readFile rejects), so the playbook can never replace the real local data.
 */
const CloudKvBackupDemo: React.FC<{ cloudState: string; hasLocalData: boolean; language: string }> = ({
	cloudState,
	hasLocalData,
	language,
}) => {
	const { theme } = useTheme();
	const storage = useMemo<CloudKvBackupStorage>(
		() => ({
			isAvailable: async () => cloudState !== 'unavailable',
			exists: async () => cloudState === 'saved',
			readFile: async () => {
				throw new Error('Playbook demo cloud cannot be restored');
			},
			writeFile: async () => undefined,
			getModifiedAt: async () => (cloudState === 'saved' ? CLOUD_BACKUP_DEMO_DATE : null),
		}),
		[cloudState],
	);
	const texts = useMemo(
		() =>
			buildCloudKvBackupTexts(
				createTranslator<CommonTranslationKeys>({
					resources: commonTranslations,
					language: language === 'en' ? TranslationLanguage.EN : TranslationLanguage.DE,
				}),
			),
		[language],
	);
	return (
		<SettingsListCloudKvBackup
			key={`${cloudState}-${String(hasLocalData)}`}
			storage={storage}
			app="playbook"
			hasLocalData={async () => hasLocalData}
			texts={texts}
			iconBgColor="#2563eb"
			iconColor="#ffffff"
			textColor={theme.screen.text}
			formatDate={(date: Date) => date.toLocaleString(language === 'en' ? 'en-GB' : 'de-DE')}
		/>
	);
};

const DRIVE_SYNC_DEMO_STATUS: DriveSyncStatus = { isReady: true, isConnected: true, isRunning: false, lastSyncAt: CLOUD_BACKUP_DEMO_DATE.getTime(), error: null, skipped: 0, hasPendingChanges: false };

/** Start screen button and settings row of the sync. Shows fixed states, nothing is sent. */
const DriveSyncDemo: React.FC<{ state: string; language: string }> = ({ state, language }) => {
	const { theme } = useTheme();
	const sync = useMemo<DriveSyncSource>(() => {
		const changes: Record<string, Partial<DriveSyncStatus>> = {
			off: { isConnected: false, lastSyncAt: null },
			running: { isRunning: true },
			offline: { error: 'offline' },
			login: { error: 'login' },
		};
		const status = { ...DRIVE_SYNC_DEMO_STATUS, ...changes[state] };
		const nothing = async () => undefined;
		return { subscribe: () => () => undefined, getStatus: () => status, initialize: nothing, connect: nothing, disconnect: nothing, sync: nothing };
	}, [state]);
	const shared = {
		sync,
		texts: useMemo(() => buildDriveSyncTexts(createTranslator<CommonTranslationKeys>({ resources: commonTranslations, language: language === 'en' ? TranslationLanguage.EN : TranslationLanguage.DE })), [language]),
		accentColor: '#2563eb',
		textColor: theme.screen.text,
		formatDate: (date: Date) => date.toLocaleString(language === 'en' ? 'en-GB' : 'de-DE'),
	};
	return (
		<View style={{ gap: 16 }}>
			<View style={{ alignItems: 'flex-start' }}>
				<DriveSyncButton {...shared} />
			</View>
			<SettingsListDriveSync {...shared} iconBgColor="#2563eb" iconColor="#ffffff" />
		</View>
	);
};

const runtimeByName: Record<string, PlaybookEntryRuntime> = {
	SettingsList: {
		component: SettingsList,
		variants: {
			'with-icon': { leftIcon: <ThemedIcon name="format-list-text" /> },
			'long-text': { title: LONG_TEXT_TITLE, value: LONG_TEXT_VALUE },
		},
	},
	SettingsListBoolean: {
		component: SettingsListBoolean,
		variants: {
			'with-icon': { leftIcon: <ThemedIcon name="toggle-switch-outline" /> },
		},
		bindProps: (values, setKnob) => ({
			onToggle: () => setKnob('isEnabled', values.isEnabled !== true),
		}),
	},
	SettingsListTriState: {
		component: SettingsListTriState,
		bindProps: (values, setKnob) => ({
			value: triStateKnobToBoolean(values.state, 'yes', 'no'),
			onChange: (next: boolean | null) => setKnob('state', booleanToTriStateKnob(next, 'yes', 'no')),
		}),
	},
	SettingsListGroupTitle: {
		component: SettingsListGroupTitle,
	},
	SettingsListEditable: {
		component: SettingsListEditable,
		variants: {
			'with-icon': { leftIcon: <ThemedIcon name="pencil" /> },
		},
	},
	SettingsListTextInput: {
		component: SettingsListTextInput,
		bindProps: (values, setKnob) => ({
			value: String(values.value ?? ''),
			initialValue: String(values.value ?? ''),
			onSave: (saved: string) => setKnob('value', saved),
		}),
	},
	SettingsListNumberInput: {
		component: SettingsListNumberInput,
		bindProps: (values, setKnob) => ({
			value: String(values.value ?? ''),
			initialValue: Number(values.value ?? 0),
			onSave: (saved: number) => setKnob('value', saved),
		}),
	},
	SettingsListTimeInput: {
		component: SettingsListTimeInput,
		baseProps: { nativeID: CommonUiComponentIds.TIME_INPUT_ROW },
		bindProps: (values, setKnob) => ({
			initialValue: Number(values.value ?? 0),
			onSave: (totalSeconds: number) => setKnob('value', totalSeconds),
		}),
	},
	SettingsListDate: {
		component: SettingsListDate,
		bindProps: (values, setKnob) => ({
			id: 'playbook-date',
			custom_type: 'date',
			onChange: (_id: string, nextValue: string) => setKnob('value', nextValue),
			onError: (_id: string, error: string) => setKnob('error', error),
		}),
	},
	SettingsListColor: {
		component: SettingsListColor,
		bindProps: (_values, setKnob) => ({
			onChange: (color: string) => setKnob('value', color),
		}),
	},
	MyCalendarMonth: {
		component: MyCalendarMonth,
		bindProps: (_values, setKnob) => ({
			onSelect: (dateString: string) => setKnob('selectedDate', dateString),
		}),
	},
	SettingsListProgress: {
		component: SettingsListProgress,
		variants: {
			'with-icon': { leftIcon: <ThemedIcon name="progress-check" /> },
		},
	},
	MyButton: {
		component: MyButton,
		baseProps: { onPress: () => {} },
	},
	MyUpdateButton: {
		component: MyUpdateButton,
		baseProps: { onPress: () => {} },
	},
	MyDeleteButton: {
		component: MyDeleteButton,
		bindProps: (_values, setKnob) => ({
			onPress: () => setKnob('loading', true),
		}),
	},
	SettingsListLikeButton: {
		component: SettingsListLikeButton,
		bindProps: (values, setKnob) => ({
			onPressLike: () => setKnob('liked', values.liked !== true),
		}),
	},
	SettingsListLikeDislikeFast: {
		component: SettingsListLikeDislikeFast,
		bindProps: (values, setKnob) => ({
			like: triStateKnobToBoolean(values.state, 'like', 'dislike'),
			onPressLike: () => setKnob('state', values.state === 'like' ? 'unset' : 'like'),
			onPressDislike: () => setKnob('state', values.state === 'dislike' ? 'unset' : 'dislike'),
		}),
	},
	CardWithText: {
		component: CardWithText,
		// Without an image the aspect-ratio constraint would render a large empty
		// square above the text, so it is disabled by default.
		baseProps: { aspectRatio: false },
		bindProps: (values) => ({
			children: <ThemedText>{String(values.text ?? '')}</ThemedText>,
		}),
	},
	QrCode: {
		component: QrCode,
	},
	WeatherPreview: {
		component: WeatherPreview,
	},
	ScreenHeader: {
		component: ScreenHeader,
	},
	Boxplot: {
		component: Boxplot,
		baseProps: {
			stats: { min: 2, q1: 4, median: 5, q3: 7, max: 9 },
		},
	},
	SettingsListSelectOptionSingle: {
		component: SettingsListSelectOptionSingle,
		bindProps: (values, setKnob) => ({
			onPress: () => setKnob('isSelected', values.isSelected !== true),
		}),
	},
	SettingsListSelectOption: {
		component: SettingsListSelectOption,
		bindProps: (values, setKnob) => ({
			options: [
				{ id: 'small', label: 'Small' },
				{ id: 'medium', label: 'Medium' },
				{ id: 'large', label: 'Large' },
			],
			selectedOption: String(values.selectedOption),
			onSelect: (option: { id: string }) => setKnob('selectedOption', option.id),
		}),
	},
	SettingsListCoordinate: {
		component: SettingsListCoordinate,
		bindProps: (values) => ({
			location: { latitude: Number(values.latitude), longitude: Number(values.longitude) },
			value: `${values.latitude}, ${values.longitude}`,
		}),
	},
	SettingsListCloudKvBackup: {
		component: CloudKvBackupDemo,
		bindProps: (values) => ({
			cloudState: String(values.cloudState ?? 'saved'),
			hasLocalData: values.hasLocalData !== false,
			language: String(values.language ?? 'de'),
		}),
	},
	DriveSync: {
		component: DriveSyncDemo,
		bindProps: (values) => ({
			state: String(values.state ?? 'synced'),
			language: String(values.language ?? 'de'),
		}),
	},
	MyScrollViewModal: {
		component: ScrollViewModalDemo,
		bindProps: (values) => ({
			modalTitle: String(values.title ?? ''),
			modalBody: String(values.body ?? ''),
		}),
	},
	FeatureWishesScreen: {
		component: FeatureWishesScreen,
		// Full-screen component (internal list) – needs a fixed height inside
		// the playbook scroll view.
		targetContainerStyle: { height: 520 },
	},
	MyAvatar: {
		component: MyAvatar,
		bindProps: (values) => ({
			style: values.style as AvatarStyle,
		}),
	},
	CustomMarkdown: {
		component: CustomMarkdown,
		// Renders its own scrollable content (tables/images/sections) - give it
		// room instead of collapsing inside the playbook's outer scroll view.
		targetContainerStyle: { minHeight: 600 },
	},
};

export const playbookRegistry: PlaybookEntry[] = playbookRegistryData.map((data) => {
	const runtime = runtimeByName[data.name];
	if (!runtime) {
		throw new Error(`Playbook registry: missing runtime entry for "${data.name}" – add it to runtimeByName in registry.tsx.`);
	}
	return { ...data, ...runtime };
});

export function getPlaybookEntry(name: string): PlaybookEntry | undefined {
	return playbookRegistry.find((entry) => entry.name === name);
}

/**
 * Build the props for a playbook entry's component from URL query parameters.
 *
 * Merge order (later wins): baseProps → variant props → knob values
 * (defaults, overridden by variant values, overridden by explicit URL params)
 * → bound callback props.
 *
 * Returns the final component props plus the effective knob values (for the
 * knob panel UI).
 */
export function buildPlaybookProps(
	entry: PlaybookEntry,
	params: Record<string, string | string[] | undefined>,
	setKnob: SetKnobValue,
): { componentProps: Record<string, unknown>; knobValues: Record<string, KnobValue>; variantName: string | undefined } {
	const rawVariant = Array.isArray(params.variant) ? params.variant[0] : params.variant;
	const variantName = rawVariant && entry.variants?.[rawVariant] ? rawVariant : undefined;
	const variantProps = variantName ? entry.variants?.[variantName] ?? {} : {};

	// Effective knob values: defaults → serializable variant overrides → explicit URL params.
	const knobValues = getDefaultKnobValues(entry);
	for (const [knobName, knob] of Object.entries(entry.knobs)) {
		const variantValue = variantProps[knobName];
		if (typeof variantValue === 'string' || typeof variantValue === 'number' || typeof variantValue === 'boolean') {
			knobValues[knobName] = variantValue;
		}
		const rawParam = params[knobName];
		const raw = Array.isArray(rawParam) ? rawParam[0] : rawParam;
		if (raw !== undefined) {
			knobValues[knobName] = parseKnobValue(knob, raw);
		}
	}

	const knobProps: Record<string, unknown> = {};
	for (const [knobName, knob] of Object.entries(entry.knobs)) {
		if (knob.passAsProp !== false) {
			knobProps[knobName] = knobValues[knobName];
		}
	}

	const boundProps = entry.bindProps ? entry.bindProps(knobValues, setKnob) : {};

	return {
		componentProps: { ...entry.baseProps, ...variantProps, ...knobProps, ...boundProps },
		knobValues,
		variantName,
	};
}
