import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useDispatch } from 'react-redux';
import { useSemesterBreakState } from '@/hooks/useSemesterBreakState';
import { Icon } from '@/helper/iconHelper';
import SettingsList from '@/components/SettingsList/SettingsList';
import SettingsGroupTitle from '@/components/SettingsGroupTitle';
import SettingsListSelectOptionSingle from '@/components/SettingsListSelectOptionSingle/SettingsListSelectOptionSingle';
import { useTheme } from '@/hooks/useTheme';
import { useLanguage } from '@/hooks/useLanguage';
import { useAppSelector } from '@/redux/hooks';
import useSelectedCanteen from '@/hooks/useSelectedCanteen';
import { SET_SEMESTER_BREAK_ACTIVE, SET_SEMESTER_BREAK_OWN_REPORT } from '@/redux/Types/types';
import { SemesterBreakVotesHelper } from '@/redux/actions/SemesterBreakVotes/SemesterBreakVotes';
import { TranslationKeys } from '@/locales/keys';

/** Own choice: `null` intelligent (or nothing chosen yet), `true` lecture free period, `false` lecture period. */
export type SemesterBreakOwnChoice = boolean | null;

const ICON_INTELLIGENT = 'MaterialCommunityIcons:auto-fix';
const ICON_SEMESTER_BREAK = 'MaterialCommunityIcons:palm-tree';
const ICON_SEMESTER = 'MaterialCommunityIcons:school-outline';

export type SemesterBreakControlsViewProps = {
	mode: SemesterBreakOwnChoice;
	onModeChange?: (mode: SemesterBreakOwnChoice) => void;
	/** Mode "intelligent" of the server: the option "Intelligent" exists. Mode "individual": only the two periods, asks to choose without choice. */
	allowIntelligent?: boolean;
	/** Kind of the own report, `null` without one. Hidden report section when `undefined` (no profile). */
	ownReport?: boolean | null;
	onReport?: (semesterBreak: boolean) => void;
};

const getGroupPosition = (index: number, count: number): 'single' | 'top' | 'middle' | 'bottom' => {
	if (count === 1) {
		return 'single';
	}
	if (index === 0) {
		return 'top';
	}
	return index === count - 1 ? 'bottom' : 'middle';
};

/** The controls on top of the business hours modal, for given values (also used by the playbook). */
export const SemesterBreakControlsView: React.FC<SemesterBreakControlsViewProps> = ({ mode, onModeChange, allowIntelligent = true, ownReport, onReport }) => {
	const { theme } = useTheme();
	const { translate } = useLanguage();
	const primaryColor = useAppSelector(state => state.settings.primaryColor);

	const modes: { value: SemesterBreakOwnChoice; label: string; icon: string }[] = [
		...(allowIntelligent ? [{ value: null, label: translate(TranslationKeys.semester_break_intelligent), icon: ICON_INTELLIGENT }] : []),
		{ value: false, label: translate(TranslationKeys.lecture_period), icon: ICON_SEMESTER },
		{ value: true, label: translate(TranslationKeys.lecture_free_period), icon: ICON_SEMESTER_BREAK },
	];
	const needsChoice = !allowIntelligent && mode === null;

	const reports: { value: boolean; label: string; icon: string }[] = [
		{ value: false, label: translate(ownReport === false ? TranslationKeys.semester_break_reported_semester : TranslationKeys.semester_break_report_semester), icon: ICON_SEMESTER },
		{ value: true, label: translate(ownReport === true ? TranslationKeys.semester_break_reported_break : TranslationKeys.semester_break_report_break), icon: ICON_SEMESTER_BREAK },
	];

	const hasOwnReport = ownReport === true || ownReport === false;

	return (
		<View style={styles.container}>
			<SettingsGroupTitle>{translate(TranslationKeys.semester_break_mode_title)}</SettingsGroupTitle>
			{needsChoice && <Text style={[styles.hint, { color: theme.screen.text }]}>{translate(TranslationKeys.semester_break_please_choose_hint)}</Text>}
			<View>
				{modes.map((option, index) => (
					<SettingsListSelectOptionSingle
						key={String(option.value)}
						label={option.label}
						leftIcon={<Icon name={option.icon} size={20} color={theme.screen.icon} />}
						iconBgColor={primaryColor}
						isSelected={option.value === mode}
						onPress={() => onModeChange?.(option.value)}
						groupPosition={getGroupPosition(index, modes.length)}
						showSeparator={index < modes.length - 1}
					/>
				))}
			</View>

			{ownReport !== undefined && (
				<>
					<SettingsGroupTitle>{translate(TranslationKeys.semester_break_report_title)}</SettingsGroupTitle>
					<View>
						{reports.map((report, index) => (
							<SettingsList
								key={String(report.value)}
								label={report.label}
								leftIcon={<Icon name={report.icon} size={20} color={theme.screen.icon} />}
								iconBgColor={primaryColor}
								rightIcon={<Icon name={ownReport === report.value ? 'MaterialCommunityIcons:check-circle' : 'MaterialCommunityIcons:bullhorn-outline'} size={22} color={ownReport === report.value ? primaryColor : theme.screen.icon} />}
								handleFunction={() => onReport?.(report.value)}
								groupPosition={getGroupPosition(index, reports.length)}
								showSeparator={index < reports.length - 1}
							/>
						))}
					</View>
					{hasOwnReport && <Text style={[styles.hint, { color: theme.screen.text }]}>{translate(TranslationKeys.semester_break_report_progress)}</Text>}
				</>
			)}
		</View>
	);
};

/**
 * Own choice (only on this device) and, in mode "intelligent" of the server, reporting a change for
 * everyone. A second tap on the own report takes it back. Reporting needs a profile (a guest
 * account is enough), without one only the own choice shows. Mode "individual": only the own
 * choice between the two periods.
 */
const SemesterBreakControls: React.FC = () => {
	const dispatch = useDispatch();
	const semesterBreakState = useSemesterBreakState();
	const mode = useAppSelector(state => state.settings.semesterBreakActive ?? null);
	const ownReport = useAppSelector(state => state.settings.semesterBreakOwnReport ?? null);
	const profileId = useAppSelector(state => state.authReducer.profile?.id as string | undefined);
	const selectedCanteen = useSelectedCanteen();
	const reportPossible = !!profileId && semesterBreakState.reportPossible;

	const onReport = async (semesterBreak: boolean) => {
		const helper = new SemesterBreakVotesHelper();
		try {
			if (ownReport) {
				// The server keeps only one report per person, a new one replaces the old one anyway
				await helper.deleteReport(ownReport.id).catch(() => undefined);
			}
			if (ownReport?.semester_break === semesterBreak) {
				dispatch({ type: SET_SEMESTER_BREAK_OWN_REPORT, payload: null });
			} else {
				const tenantId = await helper.fetchTenantId();
				const created = await helper.createReport(semesterBreak, tenantId, selectedCanteen?.id ? String(selectedCanteen.id) : null);
				dispatch({ type: SET_SEMESTER_BREAK_OWN_REPORT, payload: { id: created.id, semester_break: semesterBreak } });
			}
		} catch (error) {
			console.error('Could not save semester break report', error);
		}
	};

	return (
		<SemesterBreakControlsView
			mode={mode}
			onModeChange={next => dispatch({ type: SET_SEMESTER_BREAK_ACTIVE, payload: next })}
			allowIntelligent={semesterBreakState.reportPossible}
			ownReport={reportPossible ? (ownReport?.semester_break ?? null) : undefined}
			onReport={semesterBreak => void onReport(semesterBreak)}
		/>
	);
};

const styles = StyleSheet.create({
	container: { gap: 6 },
	hint: { fontSize: 12, opacity: 0.7, marginTop: 4 },
});

export default SemesterBreakControls;
