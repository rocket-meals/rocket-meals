import React, { useCallback, useEffect, useSyncExternalStore } from 'react';
import { ActivityIndicator, AppState, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import SettingsList from '../SettingsList';
import { useMyScrollViewModal } from '../GlobalModal/useMyScrollViewModal';
import { getDriveSyncButtonText, getDriveSyncIconName, getDriveSyncStatusText } from '../../helpers/DriveSyncHelper';
import type { DriveSyncTexts } from '../../helpers/DriveSyncHelper';
import type { DriveSyncStatus } from '../../helpers/DriveSyncController';

/** English fallback for playbooks and prototypes. Apps pass translated texts. */
export const DRIVE_SYNC_FALLBACK_TEXTS: DriveSyncTexts = {
	label: 'Sync devices',
	button: 'Sync',
	description: 'Your data is synced between your devices through your own Google Drive.',
	deleteHint: 'If you delete something on one device, it is deleted on the others too.',
	connect: 'Connect to Google',
	syncNow: 'Sync now',
	disconnect: 'Sign out of Google',
	disconnectHint: 'Stops syncing on this device. Your data stays here and in your Google Drive.',
	synced: 'Synced',
	off: 'Not connected',
	connected: 'Connected',
	running: 'Syncing',
	last: 'Last synced: {{date}}',
	skipped: '{{count}} entries could not be synced yet.',
	errorLogin: 'Please sign in to Google again.',
	errorDenied: 'Syncing needs your permission for the app folder.',
	errorOffline: 'Google Drive cannot be reached right now. We will try again later.',
	errorNewer: 'Another device uses a newer version. Please update the app.',
	errorQuota: 'Your Google storage is full.',
	errorOther: 'Syncing did not work. We will try again later.',
};

/** The part of DriveSyncController the user interface needs. */
export interface DriveSyncSource {
	subscribe: (listener: () => void) => () => void;
	getStatus: () => DriveSyncStatus;
	initialize(): Promise<void>;
	connect(): Promise<void>;
	disconnect(): Promise<void>;
	sync(): Promise<void>;
}

export function useDriveSyncStatus(sync: DriveSyncSource): DriveSyncStatus {
	return useSyncExternalStore(sync.subscribe, sync.getStatus, sync.getStatus);
}

export interface DriveSyncUiProps {
	sync: DriveSyncSource;
	texts?: DriveSyncTexts;
	accentColor: string;
	textColor: string;
	formatDate?: (date: Date) => string;
}

const defaultFormatDate = (date: Date): string => date.toLocaleString();
/** Amber instead of red: a problem with the sync never means lost data. */
const WARNING_COLOR = '#f59e0b';

function ModalButton({ label, color, backgroundColor = 'transparent', onPress }: Readonly<{ label: string; color: string; backgroundColor?: string; onPress: () => void }>) {
	return (
		<TouchableOpacity style={[styles.modalButton, { backgroundColor }]} onPress={onPress} activeOpacity={0.8}>
			<Text style={[styles.modalButtonText, { color }]}>{label}</Text>
		</TouchableOpacity>
	);
}

function DriveSyncSheetContent({ sync, texts = DRIVE_SYNC_FALLBACK_TEXTS, accentColor, textColor, formatDate = defaultFormatDate }: Readonly<DriveSyncUiProps>) {
	const status = useDriveSyncStatus(sync);
	const needsLogin = !status.isConnected || status.error === 'login' || status.error === 'denied';
	return (
		<View style={styles.sheet}>
			<View style={styles.statusRow}>
				{status.isRunning ? <ActivityIndicator color={accentColor} /> : <MaterialCommunityIcons name={getDriveSyncIconName(status)} size={24} color={status.error || status.skipped > 0 ? WARNING_COLOR : accentColor} />}
				<Text style={[styles.status, { color: textColor }]} accessibilityLiveRegion="polite">
					{getDriveSyncStatusText(status, texts, formatDate)}
				</Text>
			</View>
			<Text style={[styles.text, { color: textColor }]}>{texts.description}</Text>
			<Text style={[styles.text, { color: textColor }]}>{texts.deleteHint}</Text>
			{needsLogin ? <ModalButton label={texts.connect} color="#ffffff" backgroundColor={accentColor} onPress={() => void sync.connect()} /> : <ModalButton label={texts.syncNow} color="#ffffff" backgroundColor={accentColor} onPress={() => void sync.sync()} />}
			{status.isConnected ? <ModalButton label={texts.disconnect} color={textColor} onPress={() => void sync.disconnect()} /> : null}
		</View>
	);
}

/** Opens the sheet with status, explanation and actions. When connected it also syncs right away. */
export function useDriveSyncSheet(props: DriveSyncUiProps): () => void {
	const { show } = useMyScrollViewModal();
	const { sync, texts = DRIVE_SYNC_FALLBACK_TEXTS, accentColor, textColor, formatDate } = props;
	return useCallback(() => {
		void sync.sync();
		show({ title: texts.label, children: <DriveSyncSheetContent sync={sync} texts={texts} accentColor={accentColor} textColor={textColor} formatDate={formatDate} /> });
	}, [show, sync, texts, accentColor, textColor, formatDate]);
}

/** Button for the start screen of an app, shows at a glance whether everything is synced. */
export function DriveSyncButton(props: Readonly<DriveSyncUiProps & { nativeID?: string }>) {
	const { sync, texts = DRIVE_SYNC_FALLBACK_TEXTS, accentColor, formatDate = defaultFormatDate, nativeID } = props;
	const status = useDriveSyncStatus(sync);
	const open = useDriveSyncSheet(props);
	const color = status.error || status.skipped > 0 ? WARNING_COLOR : accentColor;
	return (
		<TouchableOpacity nativeID={nativeID} style={[styles.button, { borderColor: color }]} onPress={open} activeOpacity={0.8} accessibilityRole="button" accessibilityLabel={texts.label} accessibilityValue={{ text: getDriveSyncStatusText(status, texts, formatDate) }}>
			{status.isRunning ? <ActivityIndicator size="small" color={color} /> : <MaterialCommunityIcons name={getDriveSyncIconName(status)} size={20} color={color} />}
			<Text style={[styles.buttonText, { color }]}>{getDriveSyncButtonText(status, texts)}</Text>
		</TouchableOpacity>
	);
}

export interface SettingsListDriveSyncProps extends DriveSyncUiProps {
	iconBgColor: string;
	iconColor: string;
	groupPosition?: 'top' | 'middle' | 'bottom' | 'single';
	nativeID?: string;
}

/** Settings row with the status of the sync, and one to sign out while connected. */
export function SettingsListDriveSync(props: Readonly<SettingsListDriveSyncProps>) {
	const { sync, texts = DRIVE_SYNC_FALLBACK_TEXTS, formatDate = defaultFormatDate, iconBgColor, iconColor, groupPosition = 'single', nativeID } = props;
	const status = useDriveSyncStatus(sync);
	const open = useDriveSyncSheet(props);
	const isFirst = groupPosition === 'top' || groupPosition === 'single';
	const isLast = groupPosition === 'bottom' || groupPosition === 'single';
	const statusRow = { iconBgColor, label: texts.label, value: getDriveSyncStatusText(status, texts, formatDate), stackedValue: true, handleFunction: open };
	const icon = <MaterialCommunityIcons name={getDriveSyncIconName(status)} size={24} color={iconColor} />;
	if (!status.isConnected) return <SettingsList nativeID={nativeID} leftIcon={icon} {...statusRow} groupPosition={groupPosition} />;
	return (
		<>
			<SettingsList nativeID={nativeID} leftIcon={icon} {...statusRow} groupPosition={isFirst ? 'top' : 'middle'} />
			<SettingsList nativeID={nativeID ? `${nativeID}-sign-out` : undefined} iconBgColor={iconBgColor} leftIcon={<MaterialCommunityIcons name="logout" size={24} color={iconColor} />} label={texts.disconnect} value={texts.disconnectHint} stackedValue handleFunction={() => void sync.disconnect()} groupPosition={isLast ? 'bottom' : 'middle'} />
		</>
	);
}

/** The app is busy with its own start in the first seconds. */
const START_DELAY_MS = 3000;
const MIN_FOREGROUND_INTERVAL_MS = 60_000;

/**
 * Keeps the data in sync without the user doing anything: after the app started, when it
 * comes back to the foreground and when it is left. Changes in between are noticed by the
 * controller itself. Render it once, it shows nothing.
 */
export function DriveAutoSync({ sync }: Readonly<{ sync: Pick<DriveSyncSource, 'initialize' | 'sync' | 'getStatus'> }>) {
	useEffect(() => {
		void sync.initialize();
		const timer = setTimeout(() => void sync.sync(), START_DELAY_MS);
		const subscription = AppState.addEventListener('change', nextState => {
			const { lastSyncAt, error } = sync.getStatus();
			const isRecent = !error && lastSyncAt !== null && Date.now() - lastSyncAt < MIN_FOREGROUND_INTERVAL_MS;
			if (nextState === 'background' || (nextState === 'active' && !isRecent)) void sync.sync();
		});
		return () => {
			clearTimeout(timer);
			subscription.remove();
		};
	}, [sync]);
	return null;
}

const styles = StyleSheet.create({
	modalButton: {
		alignItems: 'center',
		justifyContent: 'center',
		paddingVertical: 12,
		borderRadius: 10,
	},
	modalButtonText: {
		fontSize: 15,
		fontWeight: '600',
	},
	sheet: {
		paddingVertical: 8,
		gap: 12,
	},
	statusRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 10,
	},
	status: {
		flex: 1,
		fontSize: 16,
		fontWeight: '600',
	},
	text: {
		fontSize: 15,
		lineHeight: 22,
	},
	button: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
		minHeight: 44,
		paddingHorizontal: 14,
		borderWidth: 1.5,
		borderRadius: 22,
	},
	buttonText: {
		fontSize: 14,
		fontWeight: '600',
	},
});
