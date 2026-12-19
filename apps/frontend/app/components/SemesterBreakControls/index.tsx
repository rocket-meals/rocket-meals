import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useDispatch } from 'react-redux';
import { interpolateTranslation, SemesterBreakVoteHelper } from 'repo-depkit-common';
import { useSemesterBreakState } from '@/hooks/useSemesterBreakState';
import { Icon } from '@/helper/iconHelper';
import { useTheme } from '@/hooks/useTheme';
import { useLanguage } from '@/hooks/useLanguage';
import { useAppSelector } from '@/redux/hooks';
import useSelectedCanteen from '@/hooks/useSelectedCanteen';
import { SET_SEMESTER_BREAK_ACTIVE, SET_SEMESTER_BREAK_OWN_REPORT } from '@/redux/Types/types';
import { SemesterBreakReportRow, SemesterBreakVotesHelper } from '@/redux/actions/SemesterBreakVotes/SemesterBreakVotes';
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
	/** People who reported the same as the own report, for "2 of 3". */
	ownReportCount?: number;
	onReport?: (semesterBreak: boolean) => void;
};

const ReportButton = ({ icon, label, done, onPress }: { icon: string; label: string; done: boolean; onPress?: () => void }) => {
	const { theme } = useTheme();
	const primaryColor = useAppSelector(state => state.settings.primaryColor);
	return (
		<TouchableOpacity
			style={[styles.reportButton, { borderColor: done ? primaryColor : theme.screen.iconBg, backgroundColor: done ? primaryColor : 'transparent' }]}
			onPress={onPress}
			disabled={!onPress}
			accessibilityRole="button"
			accessibilityState={{ selected: done }}
			accessibilityLabel={label}
		>
			<Icon name={done ? 'MaterialCommunityIcons:check' : icon} size={16} color={theme.screen.text} />
			<Text style={[styles.reportText, { color: theme.screen.text }]}>{label}</Text>
		</TouchableOpacity>
	);
};

/** The controls on top of the business hours modal, for given values (also used by the playbook). */
export const SemesterBreakControlsView: React.FC<SemesterBreakControlsViewProps> = ({ mode, onModeChange, allowIntelligent = true, ownReport, ownReportCount = 0, onReport }) => {
	const { theme } = useTheme();
	const { translate } = useLanguage();
	const primaryColor = useAppSelector(state => state.settings.primaryColor);
	const needed = String(SemesterBreakVoteHelper.MIN_VOTERS);

	const modes: { value: SemesterBreakOwnChoice; label: string; icon: string }[] = [
		...(allowIntelligent ? [{ value: null, label: translate(TranslationKeys.semester_break_intelligent), icon: ICON_INTELLIGENT }] : []),
		{ value: false, label: translate(TranslationKeys.lecture_period), icon: ICON_SEMESTER },
		{ value: true, label: translate(TranslationKeys.lecture_free_period), icon: ICON_SEMESTER_BREAK },
	];
	const needsChoice = !allowIntelligent && mode === null;

	const reportHint =
		ownReport === true || ownReport === false
			? interpolateTranslation(translate(TranslationKeys.semester_break_report_progress), { count: String(ownReportCount), needed })
			: interpolateTranslation(translate(TranslationKeys.semester_break_report_needed), { needed });

	return (
		<View style={styles.container}>
			<Text style={[styles.sectionTitle, { color: theme.screen.text }]}>{translate(TranslationKeys.semester_break_mode_title)}</Text>
			{needsChoice && <Text style={[styles.chooseHint, { color: theme.screen.text }]}>{translate(TranslationKeys.semester_break_please_choose_hint)}</Text>}
			<View style={[styles.segment, { backgroundColor: theme.screen.iconBg }]} accessibilityRole="radiogroup">
				{modes.map(option => {
					const selected = option.value === mode;
					return (
						<TouchableOpacity
							key={String(option.value)}
							style={[styles.segmentItem, selected && { backgroundColor: primaryColor }]}
							onPress={onModeChange ? () => onModeChange(option.value) : undefined}
							disabled={!onModeChange}
							accessibilityRole="radio"
							accessibilityState={{ selected }}
							accessibilityLabel={option.label}
						>
							<Icon name={option.icon} size={16} color={theme.screen.text} />
							<Text style={[styles.segmentText, { color: theme.screen.text }]} numberOfLines={1}>
								{option.label}
							</Text>
						</TouchableOpacity>
					);
				})}
			</View>

			{ownReport !== undefined && (
				<>
					<Text style={[styles.sectionTitle, { color: theme.screen.text }]}>{translate(TranslationKeys.semester_break_report_title)}</Text>
					<View style={styles.reportRow}>
						<ReportButton
							icon={ICON_SEMESTER_BREAK}
							label={translate(ownReport === true ? TranslationKeys.semester_break_reported_break : TranslationKeys.semester_break_report_break)}
							done={ownReport === true}
							onPress={onReport ? () => onReport(true) : undefined}
						/>
						<ReportButton
							icon={ICON_SEMESTER}
							label={translate(ownReport === false ? TranslationKeys.semester_break_reported_semester : TranslationKeys.semester_break_report_semester)}
							done={ownReport === false}
							onPress={onReport ? () => onReport(false) : undefined}
						/>
					</View>
					<Text style={[styles.hint, { color: theme.screen.text }]}>{reportHint}</Text>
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
	const [reports, setReports] = useState<SemesterBreakReportRow[]>([]);
	const [tenantId, setTenantId] = useState<string | null>(null);

	const loadReports = useCallback(async () => {
		try {
			const helper = new SemesterBreakVotesHelper();
			const loadedTenantId = await helper.fetchTenantId();
			setTenantId(loadedTenantId);
			setReports(await helper.fetchReports(loadedTenantId));
		} catch (error) {
			console.error('Could not load semester break reports', error);
		}
	}, []);

	const reportPossible = !!profileId && semesterBreakState.reportPossible;

	useEffect(() => {
		if (reportPossible) {
			void loadReports();
		}
	}, [reportPossible, loadReports]);

	const ownReportCount = useMemo(() => {
		if (!ownReport) {
			return 0;
		}
		return SemesterBreakVoteHelper.countReports(SemesterBreakVotesHelper.toVotes(reports), ownReport.semester_break);
	}, [reports, ownReport]);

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
				const created = await helper.createReport(semesterBreak, tenantId, selectedCanteen?.id ? String(selectedCanteen.id) : null);
				dispatch({ type: SET_SEMESTER_BREAK_OWN_REPORT, payload: { id: created.id, semester_break: semesterBreak } });
			}
		} catch (error) {
			console.error('Could not save semester break report', error);
		}
		await loadReports();
	};

	return (
		<SemesterBreakControlsView
			mode={mode}
			onModeChange={next => dispatch({ type: SET_SEMESTER_BREAK_ACTIVE, payload: next })}
			allowIntelligent={semesterBreakState.reportPossible}
			ownReport={reportPossible ? (ownReport?.semester_break ?? null) : undefined}
			ownReportCount={ownReportCount}
			onReport={semesterBreak => void onReport(semesterBreak)}
		/>
	);
};

const styles = StyleSheet.create({
	container: { gap: 8 },
	sectionTitle: { fontSize: 14, fontWeight: '600', marginTop: 6 },
	segment: { borderRadius: 10, padding: 3, gap: 3 },
	segmentItem: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 9, paddingHorizontal: 10, borderRadius: 8 },
	segmentText: { fontSize: 14, flexShrink: 1 },
	chooseHint: { fontSize: 13 },
	hint: { fontSize: 12, opacity: 0.7 },
	reportRow: { gap: 8 },
	reportButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 9, paddingHorizontal: 6, borderRadius: 10, borderWidth: 1.5 },
	reportText: { fontSize: 13, flexShrink: 1 },
});

export default SemesterBreakControls;
