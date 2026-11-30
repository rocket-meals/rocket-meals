import { StyleSheet } from 'react-native';

export default StyleSheet.create({
	card: {
		borderRadius: 18,
		justifyContent: 'space-between',
		paddingBottom: 10,
	},
	// Rounded only at the top (by the card), the bottom edge meets the color line like on the food cards
	imageContainer: {
		width: '100%',
		position: 'relative',
	},
	overlay: {
		width: '100%',
		height: '100%',
		position: 'absolute',
		top: 0,
		left: 0,
		backgroundColor: 'rgba(0,0,0,0.2)',
		borderTopRightRadius: 18,
		borderTopLeftRadius: 18,
	},
	image: {
		width: '100%',
		height: '100%',
		borderTopRightRadius: 18,
		borderTopLeftRadius: 18,
		resizeMode: 'cover',
	},
	editImageButton: {
		position: 'absolute',
		bottom: 10,
		left: 5,
		width: 35,
		height: 35,
		borderRadius: 50,
		backgroundColor: 'rgba(0,0,0,0.5)',
		justifyContent: 'center',
		alignItems: 'center',
	},
	distanceActions: {
		position: 'absolute',
		bottom: 0,
		right: 0,
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
	},
	freeBadge: {
		position: 'absolute',
		top: 5,
		right: 5,
		borderRadius: 8,
		flexDirection: 'row',
		justifyContent: 'center',
		alignItems: 'center',
		gap: 10,
		paddingVertical: 5,
		paddingHorizontal: 10,
	},
	freeBadgeText: {
		fontSize: 16,
		fontFamily: 'Poppins_400Regular',
	},
	cardContent: {
		alignItems: 'stretch',
		justifyContent: 'center',
		flex: 1,
	},
	campusName: {
		fontSize: 16,
		fontFamily: 'Poppins_400Regular',
		textAlign: 'center',
		marginBottom: 5,
	},
	dummy: {},
});
