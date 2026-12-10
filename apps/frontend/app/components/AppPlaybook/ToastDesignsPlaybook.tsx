import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { TOAST_DESIGNS, ToastView, type ToastDesign, type ToastType } from 'repo-depkit-common-ui';

import ProjectButton from '@/components/ProjectButton';
import { useMyScrollViewModal } from '@/components/GlobalModal/useMyScrollViewModal';
import { useLanguage } from '@/hooks/useLanguage';
import { useTheme } from '@/hooks/useTheme';
import useToast from '@/hooks/useToast';
import { TranslationKeys } from '@/locales/keys';

const TYPES: readonly ToastType[] = ['success', 'error', 'info'];

const DESIGN_LABELS: Record<ToastDesign, string> = {
	card: 'A: Card (surface, accent bar, icon badge)',
	solid: 'B: Solid (filled with the type color)',
	inverted: 'C: Inverted (contrast snackbar)',
};

/**
 * Playbook page of the toast: every design in every type, light and dark side by side, and a button
 * that opens a bottom sheet modal and shows a real toast above it (like collecting a collectible in
 * the food details). Developer page, so its own labels are not translated, like the rest of the playbook.
 */
const ToastDesignsPlaybook = () => {
	const { theme } = useTheme();
	const { translate } = useLanguage();
	const toast = useToast();
	const { show } = useMyScrollViewModal();

	const messages: Record<ToastType, string> = {
		success: `${translate(TranslationKeys.collectible_event_collected)} 3/10`,
		error: translate(TranslationKeys.collectible_event_save_error),
		info: translate(TranslationKeys.reset),
	};

	const openModalWithToast = () => {
		show({
			title: 'Modal',
			children: (
				<View style={styles.modalContent}>
					<ProjectButton text="Show toast" onPress={() => toast(messages.success, 'success')} />
				</View>
			),
		});
		setTimeout(() => toast(messages.success, 'success'), 800);
	};

	return (
		<View style={styles.container}>
			<ProjectButton text="Open modal and show toast" onPress={openModalWithToast} />
			{TOAST_DESIGNS.map(design => (
				<View key={design} style={styles.designBlock} nativeID={`toast-design-${design}`}>
					<Text style={[styles.designTitle, { color: theme.screen.text }]}>{DESIGN_LABELS[design]}</Text>
					<View style={styles.columns}>
						{[false, true].map(isDark => (
							<View key={String(isDark)} style={[styles.column, { backgroundColor: isDark ? '#111111' : '#f2f2f2' }]}>
								<Text style={[styles.columnTitle, { color: isDark ? '#ffffff' : '#000000' }]}>{isDark ? 'Dark' : 'Light'}</Text>
								{TYPES.map(type => (
									<ToastView key={type} message={messages[type]} type={type} design={design} isDark={isDark} />
								))}
							</View>
						))}
					</View>
				</View>
			))}
		</View>
	);
};

export default ToastDesignsPlaybook;

const styles = StyleSheet.create({
	container: {
		gap: 16,
		padding: 16,
	},
	designBlock: {
		gap: 8,
	},
	designTitle: {
		fontSize: 16,
		fontWeight: '700',
	},
	columns: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		gap: 12,
	},
	column: {
		flexGrow: 1,
		flexBasis: 300,
		gap: 12,
		padding: 16,
		borderRadius: 12,
		alignItems: 'center',
	},
	columnTitle: {
		fontSize: 13,
		fontWeight: '600',
		alignSelf: 'flex-start',
	},
	modalContent: {
		padding: 16,
		minHeight: 200,
	},
});
