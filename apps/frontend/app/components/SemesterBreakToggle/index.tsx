import React from 'react';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useDispatch } from 'react-redux';
import { SettingsListTriState, TriStateValue } from 'repo-depkit-common-ui';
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
 * Setting "Semesterferien" in the settings, only for this device: automatic (default, the value
 * reported by the users, see SemesterBreakControls), yes or no.
 */
const SemesterBreakToggle: React.FC<SemesterBreakToggleProps> = ({ groupPosition, iconBgColor, showSeparator, iconSize = 20 }) => {
	const { translate } = useLanguage();
	const dispatch = useDispatch();
	const ownChoice = useAppSelector(state => state.settings.semesterBreakActive ?? null);
	const primaryColor = useAppSelector(state => state.settings.primaryColor);

	const onChange = (next: TriStateValue) => {
		dispatch({ type: SET_SEMESTER_BREAK_ACTIVE, payload: next });
	};

	return (
		<SettingsListTriState
			iconBgColor={iconBgColor ?? primaryColor}
			leftIcon={<MaterialCommunityIcons name="palm-tree" size={iconSize} />}
			label={translate(TranslationKeys.semester_break)}
			value={ownChoice}
			onChange={onChange}
			labelTrue={translate(TranslationKeys.yes)}
			labelFalse={translate(TranslationKeys.no)}
			labelUnset={translate(TranslationKeys.automatic)}
			groupPosition={groupPosition}
			showSeparator={showSeparator}
		/>
	);
};

export default SemesterBreakToggle;
