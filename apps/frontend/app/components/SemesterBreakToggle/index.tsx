import React from 'react';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useDispatch } from 'react-redux';
import { SettingsListTriState, TriStateValue } from 'repo-depkit-common-ui';
import { useAppSelector } from '@/redux/hooks';
import { SET_SEMESTER_BREAK_ACTIVE } from '@/redux/Types/types';
import { useLanguage } from '@/hooks/useLanguage';
import { TranslationKeys } from '@/locales/keys';
import { useSemesterBreakState } from '@/hooks/useSemesterBreakState';

interface SemesterBreakToggleProps {
	groupPosition: 'top' | 'middle' | 'bottom' | 'single';
	iconBgColor?: string;
	showSeparator?: boolean;
	iconSize?: number;
}

/**
 * Own choice in the settings, only for this device: lecture period, lecture free period or, in mode
 * "intelligent" of the server, intelligent (the value reported by the users, see SemesterBreakControls).
 */
const SemesterBreakToggle: React.FC<SemesterBreakToggleProps> = ({ groupPosition, iconBgColor, showSeparator, iconSize = 20 }) => {
	const { translate } = useLanguage();
	const dispatch = useDispatch();
	const semesterBreakState = useSemesterBreakState();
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
			labelTrue={translate(TranslationKeys.lecture_free_period)}
			labelFalse={translate(TranslationKeys.lecture_period)}
			labelUnset={translate(semesterBreakState.reportPossible ? TranslationKeys.semester_break_intelligent : TranslationKeys.semester_break_please_choose)}
			groupPosition={groupPosition}
			showSeparator={showSeparator}
		/>
	);
};

export default SemesterBreakToggle;
