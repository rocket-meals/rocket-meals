import { StyleSheet } from 'react-native';

export default StyleSheet.create({
	dayContainer: {
		paddingVertical: 10,
		paddingHorizontal: 0,
	},
	// Day box left, visits box right. When both do not fit next to each other (narrow phones,
	// signed in with friends), the visits box moves into a second line instead of cutting off the day.
	dateHeaderRow: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		alignItems: 'center',
		justifyContent: 'space-between',
		rowGap: 8,
		marginBottom: 8,
		paddingHorizontal: 10,
	},
	dateHeaderLeft: {
		flexGrow: 1,
		flexShrink: 1,
		flexDirection: 'row',
		alignItems: 'center',
		flexWrap: 'wrap',
		gap: 8,
		marginRight: 8,
	},
	dateHeader: {
		fontSize: 18,
	},
	dateHeaderRight: {
		fontSize: 14,
		textAlign: 'right',
		paddingLeft: 12,
	},
	loader: {
		flex: 1,
		justifyContent: 'center',
		alignItems: 'center',
	},
	foodContainer: {
		width: '100%',
		flexDirection: 'row',
		alignItems: 'stretch',
		flexWrap: 'wrap',
		marginTop: 12,
	},
	skippedRunText: {
		width: '100%',
		textAlign: 'center',
		fontSize: 16,
		paddingHorizontal: 20,
		paddingBottom: 16,
	},
	feebackContainer: {
		width: '100%',
		marginTop: 20,
	},
	feedbackLabelsTitle: {
		fontSize: 24,
		fontFamily: 'Poppins_700Bold',
		marginBottom: 6,
	},
	elementContainer: {
		width: '100%',
		marginTop: 12,
		paddingHorizontal: 10,
	},
	dayDivider: {
		height: 1,
		marginTop: 6,
		marginHorizontal: 10,
	},
});