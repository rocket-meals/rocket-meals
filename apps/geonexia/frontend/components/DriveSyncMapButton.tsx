import React, { useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { buildDriveSyncTexts, getDriveSyncButtonText, getDriveSyncIconName, getDriveSyncStatusText, useDriveSyncSheet, useDriveSyncStatus, useTheme } from 'repo-depkit-common-ui';
import type { DriveSyncSource } from 'repo-depkit-common-ui';
import { useTranslation } from '../hooks/useTranslation';
import { MAP_CONTROL_ICON_COLOR, MAP_CONTROL_ICON_SIZE, MAP_CONTROL_SIZE, mapControlStyles } from './MapControlButton';
import { GEONEXIA_BLUE } from './StartupLoader';

const WARNING_COLOR = '#f59e0b';

/**
 * Sync over Google Drive on the start screen. Looks like the other map buttons, but always
 * says in words whether everything is synced. It grows to the left, so the column of
 * buttons below stays where it is.
 */
export default function DriveSyncMapButton({ sync }: Readonly<{ sync: DriveSyncSource }>) {
	const { translate, language } = useTranslation();
	const { theme } = useTheme();
	const texts = useMemo(() => buildDriveSyncTexts(translate), [translate]);
	const status = useDriveSyncStatus(sync);
	const formatDate = (date: Date): string => date.toLocaleString(language);
	const openSheet = useDriveSyncSheet({ sync, texts, accentColor: GEONEXIA_BLUE, textColor: theme.screen.text, formatDate });
	const iconColor = status.error !== null || status.skipped > 0 ? WARNING_COLOR : GEONEXIA_BLUE;
	return (
		<View style={styles.slot} pointerEvents="box-none">
			<TouchableOpacity style={[mapControlStyles.button, styles.button]} onPress={openSheet} activeOpacity={0.8} accessibilityRole="button" accessibilityLabel={texts.label} accessibilityValue={{ text: getDriveSyncStatusText(status, texts, formatDate) }}>
				<Text style={styles.text} numberOfLines={1}>
					{getDriveSyncButtonText(status, texts)}
				</Text>
				<MaterialCommunityIcons name={getDriveSyncIconName(status)} size={MAP_CONTROL_ICON_SIZE} color={iconColor} />
			</TouchableOpacity>
		</View>
	);
}

const styles = StyleSheet.create({
	slot: {
		width: MAP_CONTROL_SIZE,
		height: MAP_CONTROL_SIZE,
	},
	button: {
		position: 'absolute',
		right: 0,
		width: 'auto',
		flexDirection: 'row',
		gap: 6,
		paddingHorizontal: (MAP_CONTROL_SIZE - MAP_CONTROL_ICON_SIZE) / 2,
	},
	text: {
		color: MAP_CONTROL_ICON_COLOR,
		fontSize: 13,
		fontWeight: '600',
	},
});
