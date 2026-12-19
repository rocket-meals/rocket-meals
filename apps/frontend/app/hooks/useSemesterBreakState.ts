import { SemesterBreakState, SemesterBreakVoteHelper } from 'repo-depkit-common';
import { useAppSelector } from '@/redux/hooks';

type SemesterBreakAppSettings = { semester_break_mode?: string | null; semester_break_automatic?: boolean | null };

/**
 * What the app shows for lecture period or lecture free period: the mode of the server or tenant
 * (app_settings.semester_break_mode), the own choice and the result of the reports.
 */
export const useSemesterBreakState = (): SemesterBreakState => {
	const appSettings = useAppSelector(state => state.settings.appSettings) as SemesterBreakAppSettings | undefined;
	const ownChoice = useAppSelector(state => state.settings.semesterBreakActive);
	return SemesterBreakVoteHelper.resolveState({ mode: appSettings?.semester_break_mode, ownChoice, automaticValue: appSettings?.semester_break_automatic });
};
