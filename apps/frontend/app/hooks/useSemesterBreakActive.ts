import { SemesterBreakVoteHelper } from 'repo-depkit-common';
import { useAppSelector } from '@/redux/hooks';

/** The value "automatic" of the server or tenant, decided by the votes of the users. */
export const useSemesterBreakAutomatic = (): boolean => {
	const appSettings = useAppSelector(state => state.settings.appSettings) as { semester_break_automatic?: boolean | null } | undefined;
	return appSettings?.semester_break_automatic === true;
};

/** Whether the app treats now as semester break: the own choice, else the value of the server or tenant. */
export const useSemesterBreakActive = (): boolean => {
	const ownChoice = useAppSelector(state => state.settings.semesterBreakActive);
	const automatic = useSemesterBreakAutomatic();
	return SemesterBreakVoteHelper.resolveSemesterBreakActive(ownChoice, automatic);
};
