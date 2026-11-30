import { StyleSheet } from 'react-native';

export const styles = StyleSheet.create({
	contentContainer: {
		alignItems: 'center',
	},
	header: {
		width: '100%',
		flexDirection: 'row',
		justifyContent: 'space-between',
		alignItems: 'center',
	},
	headerColumn: {
		width: '100%',
		alignItems: 'center',
		paddingTop: 8,
	},
	appName: {
		marginTop: 12,
		textAlign: 'center',
		fontSize: 24,
		lineHeight: 32,
		fontFamily: 'Poppins_700Bold',
	},
	// Small button in the top right corner, next to the centered logo
	picker: {
		position: 'absolute',
		top: 0,
		right: 0,
		borderRadius: 8,
		borderWidth: 0,
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
		paddingHorizontal: 12,
		height: 44,
	},
	pickerFlag: {
		fontSize: 24,
	},
	loginForm: {
		width: '100%',
	},
	heading: {
		fontSize: 30,
		fontFamily: 'Poppins_700Bold',
	},
	subHeading: {
		fontSize: 16,
		fontFamily: 'Poppins_400Regular',
	},
	firstRow: {
		width: '100%',
		gap: 10,
		marginTop: 20,
		alignItems: 'center',
	},
	button: {
		width: '100%',
		height: 50,
		borderRadius: 10,
		borderWidth: 1,
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
	},
	leftIcon: {
		width: 50,
		height: '100%',
		justifyContent: 'center',
		alignItems: 'center',
		borderRadius: 10,
	},
	google: {
		width: '49%',
	},
	apple: {
		width: '49%',
	},
	// Takes the room between icon and the small spacer on the right, so "Weiter mit: Uni/Hochschule"
	// fits into one line on 360 px phones, and stays centered if a translation still wraps
	buttonLabel: {
		flex: 1,
		textAlign: 'center',
		fontSize: 16,
		fontFamily: 'Poppins_400Regular',
		marginHorizontal: 6,
		marginTop: 4,
	},
	buttonRightSpacer: {
		width: 18,
	},
	managementLogin: {
		flexDirection: 'row',
		alignItems: 'center',
		marginTop: 10,
	},
	fromManagement: {
		fontSize: 12,
		fontFamily: 'Poppins_400Regular',
		marginRight: 4,
	},
	loginText: {
		fontSize: 12,
		fontFamily: 'Poppins_700Bold',
	},
	// WCAG 2.2 AA (2.5.8): text links need a touch target of at least 24px
	linkTouchTarget: {
		minHeight: 24,
		paddingVertical: 4,
		justifyContent: 'center',
	},
	section: {
		flexDirection: 'row',
		alignItems: 'center',
		marginTop: 20,
	},
	consentHint: {
		width: '100%',
		marginTop: 20,
		fontSize: 12,
		lineHeight: 18,
		fontFamily: 'Poppins_400Regular',
	},
	footer: {
		width: '100%',
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'center',
		flexWrap: 'wrap',
	},
	// WCAG sets no minimum font size, it asks for text that can be enlarged to 200% (1.4.4) and
	// for touch targets of at least 24px (2.5.8, see linkTouchTarget). 12 is still readable.
	link: {
		fontSize: 12,
		fontFamily: 'Poppins_400Regular',
	},
	divider: {
		marginHorizontal: 10,
		marginBottom: 2,
	},
	//---------------Modal-------------------
	modalContainer: {
		justifyContent: 'center',
		alignItems: 'center',
		margin: 20,
	},
	modalView: {
		borderRadius: 40,
		padding: 20,
		alignItems: 'center',
	},
	modalHeader: {
		width: '100%',
		alignItems: 'flex-end',
	},
	closeButton: {
		borderRadius: 50,
		justifyContent: 'center',
		alignItems: 'center',
	},
	modalHeading: {
		marginTop: 10,
		fontSize: 36,
		fontFamily: 'Poppins_700Bold',
	},
	modalSubHeading: {
		fontSize: 18,
		fontFamily: 'Poppins_400Regular',
		marginTop: 10,
		marginBottom: 10,
	},
	input: {
		width: '80%',
		height: 60,
		borderRadius: 20,
		paddingHorizontal: 20,
		borderWidth: 0,
		borderColor: 'transparent',
		marginTop: 20,
		fontFamily: 'Poppins_400Regular',
		fontSize: 18,
	},
	loginButton: {
		width: '80%',
		height: 60,
		backgroundColor: '#FCDE31',
		justifyContent: 'center',
		alignItems: 'center',
		borderRadius: 50,
		marginTop: 20,
	},
	loginLabel: {
		fontFamily: 'Poppins_700Bold',
		fontSize: 18,
		color: '#2E2E2E',
	},
	// ----------------Sheet------------------
	sheetView: {
		width: '100%',
		height: '100%',
		borderTopRightRadius: 28,
		borderTopLeftRadius: 28,
		padding: 15,
	},
	attentionSheetView: {
		backgroundColor: 'transparent',
		padding: 0,
	},
	sheetHeader: {
		width: '100%',
		alignItems: 'flex-end',
		borderTopRightRadius: 28,
		borderTopLeftRadius: 28,
	},
	attentionSheetHeader: {
		width: '100%',
		flexDirection: 'row',
		justifyContent: 'space-between',
		alignItems: 'center',
		borderTopRightRadius: 28,
		borderTopLeftRadius: 28,
	},
	attentionContent: {
		alignItems: 'center',
	},
	attentionBody: {
		fontSize: 16,
		fontFamily: 'Poppins_400Regular',
		marginVertical: 8,
		textAlign: 'center',
	},
	attentionActions: {
		marginTop: 10,
	},
	gifContainer: {
		width: 180,
		height: 180,
	},
	gif: {
		width: '100%',
		height: '100%',
		resizeMode: 'contain',
	},
	confirmButton: {
		width: '100%',
		height: 52,
		backgroundColor: '#FCDE31',
		justifyContent: 'center',
		alignItems: 'center',
		borderRadius: 50,
	},
	cancleButton: {
		width: '100%',
		height: 52,
		backgroundColor: '#ffffff',
		justifyContent: 'center',
		alignItems: 'center',
		borderRadius: 50,
		marginTop: 10,
	},
	confirmLabel: {
		fontSize: 16,
		fontFamily: 'Poppins_700Bold',
	},

	sheetcloseButton: {
		width: 45,
		height: 45,
		borderRadius: 50,
		justifyContent: 'center',
		alignItems: 'center',
	},
	sheetHeading: {
		fontSize: 26,
		fontFamily: 'Poppins_700Bold',
		marginTop: 20,
	},
	attentionSheetHeading: {
		fontSize: 32,
		fontFamily: 'Poppins_700Bold',
		marginTop: 4,
	},
	sheetSubHeading: {
		fontSize: 16,
		fontFamily: 'Poppins_400Regular',
		marginBottom: 10,
	},
	sheetInput: {
		width: '100%',
		height: 52,
		borderRadius: 20,
		paddingHorizontal: 20,
		marginTop: 20,
		fontFamily: 'Poppins_400Regular',
		fontSize: 16,
		borderWidth: 1,
	},
	sheetLoginButton: {
		width: '100%',
		height: 52,
		backgroundColor: '#FCDE31',
		justifyContent: 'center',
		alignItems: 'center',
		borderRadius: 50,
		marginTop: 20,
	},
	sheetLoginLabel: {
		fontSize: 16,
		fontFamily: 'Poppins_700Bold',
	},
	languageContainer: {
		marginTop: 10,
		paddingHorizontal: 10,
	},
        languageRow: {
                marginTop: 10,
                width: '100%',
                height: 50,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                borderRadius: 12,
        },
        languageEmoji: {
                fontSize: 24,
                marginRight: 10,
        },

	languageText: {
		flex: 1,
		fontSize: 18,
	},
	selectText: {
		flex: 1,
		fontSize: 14,
	},
	radioButton: {
		marginLeft: 10,
	},
});
