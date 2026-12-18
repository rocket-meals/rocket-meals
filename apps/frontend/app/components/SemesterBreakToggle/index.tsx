import React from 'react';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useDispatch } from 'react-redux';
import { SettingsListTriState, TriStateValue } from 'repo-depkit-common-ui';
import { useAppSelector } from '@/redux/hooks';
import { SET_SEMESTER_BREAK_ACTIVE } from '@/redux/Types/types';
import { useLanguage } from '@/hooks/useLanguage';
import { useSemesterBreakAutomatic } from '@/hooks/useSemesterBreakActive';
import { TranslationKeys } from '@/locales/keys';
import { SemesterBreakVotesHelper } from '@/redux/actions/SemesterBreakVotes/SemesterBreakVotes';

interface SemesterBreakToggleProps {
	groupPosition: 'top' | 'middle' | 'bottom' | 'single';
	iconBgColor?: string;
	showSeparator?: boolean;
	iconSize?: number;
}

/**
 * Setting "Semesterferien" with three states: automatic (default), yes or no. A choice by hand is
 * sent as the own vote, the server switches "automatic" for everyone once enough people agree
 * (semester-break-votes-hook). Shown in the settings and on top of the business hours modal.
 */
const SemesterBreakToggle: React.FC<SemesterBreakToggleProps> = ({ groupPosition, iconBgColor, showSeparator, iconSize = 20 }) => {
	const { translate } = useLanguage();
	const dispatch = useDispatch();
	const ownChoice = useAppSelector(state => state.settings.semesterBreakActive ?? null);
	const automatic = useSemesterBreakAutomatic();
	const profileId = useAppSelector(state => state.authReducer.profile?.id as string | undefined);
	const primaryColor = useAppSelector(state => state.settings.primaryColor);

	const onChange = (next: TriStateValue) => {
		dispatch({ type: SET_SEMESTER_BREAK_ACTIVE, payload: next });
		if (profileId) {
			new SemesterBreakVotesHelper().saveOwnVote(profileId, next).catch(error => console.error('Could not save semester break vote', error));
		}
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
			labelUnset={`${translate(TranslationKeys.automatic)}: ${translate(automatic ? TranslationKeys.yes : TranslationKeys.no)}`}
			groupPosition={groupPosition}
			showSeparator={showSeparator}
		/>
	);
};

export default SemesterBreakToggle;
