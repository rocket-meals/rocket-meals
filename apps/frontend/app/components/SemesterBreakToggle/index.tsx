import React, { useCallback } from 'react';
import { View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import SettingsList from '@/components/SettingsList/SettingsList';
import SemesterBreakControls from '@/components/SemesterBreakControls';
import { useMyScrollViewModal } from '@/components/GlobalModal/useMyScrollViewModal';
import { useAppSelector } from '@/redux/hooks';
import { useLanguage } from '@/hooks/useLanguage';
import { useTheme } from '@/hooks/useTheme';
import { useSemesterBreakState } from '@/hooks/useSemesterBreakState';
import { TranslationKeys } from '@/locales/keys';

interface SemesterBreakToggleProps {
	groupPosition: 'top' | 'middle' | 'bottom' | 'single';
	iconBgColor?: string;
	showSeparator?: boolean;
	iconSize?: number;
}

/**
 * Row in the settings: shows the own choice (lecture period, lecture free period, intelligent) and
 * opens the same controls as on top of the business hours modal in a modal.
 */
const SemesterBreakToggle: React.FC<SemesterBreakToggleProps> = ({ groupPosition, iconBgColor, showSeparator, iconSize = 20 }) => {
	const { translate } = useLanguage();
	const { theme } = useTheme();
	const { show } = useMyScrollViewModal();
	const semesterBreakState = useSemesterBreakState();
	const ownChoice = useAppSelector(state => state.settings.semesterBreakActive ?? null);
	const primaryColor = useAppSelector(state => state.settings.primaryColor);

	const valueKeyOfChoice = (): TranslationKeys => {
		if (ownChoice === true) {
			return TranslationKeys.lecture_free_period;
		}
		if (ownChoice === false) {
			return TranslationKeys.lecture_period;
		}
		return semesterBreakState.reportPossible ? TranslationKeys.semester_break_intelligent : TranslationKeys.semester_break_please_choose;
	};

	const openModal = useCallback(() => {
		show({
			title: translate(TranslationKeys.semester_break),
			children: (
				<View style={{ paddingHorizontal: 20, paddingBottom: 20, width: '100%' }}>
					<SemesterBreakControls />
				</View>
			),
		});
	}, [show, translate]);

	return (
		<SettingsList
			iconBgColor={iconBgColor ?? primaryColor}
			leftIcon={<MaterialCommunityIcons name="palm-tree" size={iconSize} color={theme.screen.icon} />}
			label={translate(TranslationKeys.semester_break)}
			value={translate(valueKeyOfChoice())}
			rightIcon={<MaterialCommunityIcons name="chevron-right" size={24} color={theme.screen.icon} />}
			handleFunction={openModal}
			groupPosition={groupPosition}
			showSeparator={showSeparator}
		/>
	);
};

export default SemesterBreakToggle;
