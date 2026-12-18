import React from 'react';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useDispatch } from 'react-redux';
import SettingsListBoolean from '@/components/SettingsListBoolean/SettingsListBoolean';
import { useAppSelector } from '@/redux/hooks';
import { SET_SEMESTER_BREAK_ACTIVE } from '@/redux/Types/types';
import { useLanguage } from '@/hooks/useLanguage';
import { TranslationKeys } from '@/locales/keys';

interface SemesterBreakToggleProps {
	groupPosition: 'top' | 'middle' | 'bottom' | 'single';
	iconBgColor?: string;
	showSeparator?: boolean;
	iconSize?: number;
}

/**
 * Setting "Semesterferien": the user says whether it is semester break now. The app then shows the
 * business hours meant for that part of the year (in the food offers and highlighted in the modal).
 * Shown in the settings and on top of the business hours modal.
 */
const SemesterBreakToggle: React.FC<SemesterBreakToggleProps> = ({ groupPosition, iconBgColor, showSeparator, iconSize = 20 }) => {
	const { translate } = useLanguage();
	const dispatch = useDispatch();
	const semesterBreakActive = useAppSelector(state => state.settings.semesterBreakActive ?? false);
	const primaryColor = useAppSelector(state => state.settings.primaryColor);

	return (
		<SettingsListBoolean
			iconBgColor={iconBgColor ?? primaryColor}
			leftIcon={<MaterialCommunityIcons name="palm-tree" size={iconSize} />}
			label={translate(TranslationKeys.semester_break)}
			isEnabled={semesterBreakActive}
			valueActive={translate(TranslationKeys.active)}
			valueInactive={translate(TranslationKeys.inactive)}
			onToggle={() => dispatch({ type: SET_SEMESTER_BREAK_ACTIVE, payload: !semesterBreakActive })}
			groupPosition={groupPosition}
			showSeparator={showSeparator}
		/>
	);
};

export default SemesterBreakToggle;
