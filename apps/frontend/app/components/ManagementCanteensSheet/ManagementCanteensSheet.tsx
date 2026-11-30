import { Dimensions, Image, Text, TouchableOpacity, View } from 'react-native';
import React, { useEffect, useState } from 'react';
import { useDispatch } from 'react-redux';
import { BottomSheetScrollView } from '@gorhom/bottom-sheet';
import styles from './styles';
import { useTheme } from '@/hooks/useTheme';
import { ManagementCanteensSheetProps } from './types';
import { canteensData, isWeb } from '@/constants/Constants';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { getImageUrl } from '@/constants/HelperFunctions';
import { useLanguage } from '@/hooks/useLanguage';
import { CanteenHelper } from '@/redux/actions';
import { BuildingsHelper } from '@/redux/actions/Buildings/Buildings';
import { DatabaseTypes } from 'repo-depkit-common';
import { SET_BUILDINGS_DICT, SET_CANTEENS } from '@/redux/Types/types';
import { TranslationKeys } from '@/locales/keys';
import { useAppSelector } from '@/redux/hooks';

const ManagementCanteensSheet: React.FC<ManagementCanteensSheetProps> = ({ closeSheet, handleSelectCanteen }) => {
	const { theme } = useTheme();
	const { translate } = useLanguage();
	const dispatch = useDispatch();
	const canteenHelper = new CanteenHelper();
	const buildingsHelper = new BuildingsHelper();
	const { serverInfo } = useAppSelector((state) => state.settings);
	const { isManagement } = useAppSelector((state) => state.authReducer);
	const { canteens } = useAppSelector((state) => state.canteenReducer);
	const defaultImage = getImageUrl(serverInfo?.info?.project?.project_logo);
	const [screenWidth, setScreenWidth] = useState(Dimensions.get('window').width);

	const getCanteensWithBuildings = async () => {
		try {
			const buildingsData = (await buildingsHelper.fetchBuildings({})) as DatabaseTypes.Buildings[];
			const buildings = buildingsData || [];

			const buildingsDict = buildings.reduce((acc: Record<string, any>, building: any) => {
				acc[building.id] = building;
				return acc;
			}, {});

			dispatch({ type: SET_BUILDINGS_DICT, payload: buildingsDict });

			const canteensData = (await canteenHelper.fetchCanteens({})) as DatabaseTypes.Canteens[];

			const filteredCanteens = canteensData.filter(canteen => {
				const status = canteen.status || '';

				// Normal users: only show published
				if (!isManagement) {
					return status === 'published';
				}

				// Management: show all, but only handle published + archived
				return status === 'published' || status === 'archived';
			});

			filteredCanteens.sort((a, b) => {
				const aPublished = a.status === 'published';
				const bPublished = b.status === 'published';

				// Move unpublished (archived) to the end
				if (aPublished !== bPublished) {
					return aPublished ? -1 : 1;
				}

				// If both are same status, sort by sort value
				return (a.sort || 0) - (b.sort || 0);
			});
			const sortedCanteens = filteredCanteens;

			const updatedCanteens = sortedCanteens.map(canteen => {
				const building = buildingsDict[canteen?.building as string];
				return {
					...canteen,
					imageAssetId: building?.image,
					thumbHash: building?.image_thumb_hash,
					image_url: building?.image_remote_url || getImageUrl(building?.image),
				};
			});

			dispatch({ type: SET_CANTEENS, payload: updatedCanteens });
		} catch (error) {
			console.error('Error fetching data:', error);
		}
	};

	useEffect(() => {
		void getCanteensWithBuildings();
	}, [isManagement]);

	useEffect(() => {
		const handleResize = () => {
			setScreenWidth(Dimensions.get('window').width);
		};

		const subscription = Dimensions.addEventListener('change', handleResize);

		return () => subscription?.remove();
	}, []);

	let canteensContainerGap = 5;
	if (isWeb) {
		canteensContainerGap = screenWidth < 500 ? 10 : 20;
	}

	return (
		<BottomSheetScrollView style={{ ...styles.sheetView, backgroundColor: theme.sheet.sheetBg }} contentContainerStyle={styles.contentContainer}>
			<View
				style={{
					...styles.sheetHeader,
					paddingRight: isWeb ? 10 : 0,
					paddingTop: isWeb ? 10 : 0,
				}}
			></View>
			<Text
				style={{
					...styles.sheetHeading,
					fontSize: isWeb ? 40 : 32,
					color: theme.sheet.text,
				}}
			>
				{translate(TranslationKeys.canteen)}
			</Text>
			<View
				style={{
					...styles.canteensContainer,
					width: '100%',
					gap: canteensContainerGap,
					marginTop: isWeb ? 40 : 20,
				}}
			>
				{canteens?.map((canteen, index: number) => (
						<TouchableOpacity
							style={{
								...styles.card,
								width: screenWidth > 800 ? 210 : 160,
								backgroundColor: theme.card.background,
								marginBottom: 10,
							}}
							key={canteen.alias}
							onPress={() => {
								handleSelectCanteen(canteen);
							}}
						>
							<View
								style={{
									...styles.imageContainer,
									height: screenWidth > 800 ? 210 : 160,
								}}
							>
								<Image
									style={styles.image}
									source={
										canteen?.image_url || canteensData[index]?.image
											? {
													uri: canteen?.image_url || canteensData[index]?.image || undefined,
												}
											: { uri: defaultImage || undefined }
									}
								/>
								{canteen.status === 'archived' && (
									<View style={styles.archiveContainer}>
										<MaterialCommunityIcons name="archive" size={18} color={theme.screen.text} />
									</View>
								)}
							</View>
							<Text style={{ ...styles.foodName, color: theme.screen.text }} numberOfLines={3} ellipsizeMode="tail">
								{String(canteen.alias ?? '')}
							</Text>
						</TouchableOpacity>
					))}
			</View>
		</BottomSheetScrollView>
	);
};

export default ManagementCanteensSheet;
