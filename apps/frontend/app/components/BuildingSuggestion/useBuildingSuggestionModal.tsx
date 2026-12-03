import React, { useCallback, useState } from 'react';
import { Image, Keyboard, StyleSheet, Text, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import * as Location from 'expo-location';
import { customEndpoint } from '@directus/sdk';
import { BuildingSuggestionError, BuildingSuggestionHelper, type BuildingSuggestionRequest, DatabaseTypes } from 'repo-depkit-common';
import { MyButton, MySubmitButton } from 'repo-depkit-common-ui';
import ModalTextInput from '@/components/ModalTextInput';
import { ImagePickerMediaTypes } from '@/components/FileUpload/FileUpload';
import { useMyScrollViewModal } from '@/components/GlobalModal/useMyScrollViewModal';
import { useTheme } from '@/hooks/useTheme';
import { useLanguage } from '@/hooks/useLanguage';
import useToast from '@/hooks/useToast';
import { useAppSelector } from '@/redux/hooks';
import { ServerAPI } from '@/redux/actions/Auth/Auth';
import { UserHelper } from '@/helper/UserHelper';
import { myContrastColor } from '@/helper/ColorHelper';
import { TranslationKeys } from '@/locales/keys';

/**
 * Lets app users suggest a building that is missing, or a change to an existing one: another name,
 * the website, the position or a photo (e.g. when a building has none yet). Sent to
 * `POST /building-suggestions`. Nothing changes right away: the team accepts or rejects the
 * suggestion in Directus (module page "Gebäude-Vorschläge"), see `BuildingSuggestionHelper`.
 */

/** Error codes of the endpoint besides those of the validation. */
enum BuildingSuggestionEndpointErrorCode {
	PROFILE_REQUIRED = 'profile_required',
	DAILY_LIMIT = 'daily_limit',
}

const ERROR_KEYS: Record<string, TranslationKeys> = {
	[BuildingSuggestionError.NAME_MISSING]: TranslationKeys.building_suggestion_name_missing,
	[BuildingSuggestionError.NOTHING_SUGGESTED]: TranslationKeys.building_suggestion_nothing_changed,
	[BuildingSuggestionError.INVALID_URL]: TranslationKeys.building_suggestion_invalid_url,
	[BuildingSuggestionEndpointErrorCode.PROFILE_REQUIRED]: TranslationKeys.building_suggestion_account_required,
	[BuildingSuggestionEndpointErrorCode.DAILY_LIMIT]: TranslationKeys.building_suggestion_daily_limit,
};

/** The `code` of a refused request, however the SDK hands the answer over. */
function getErrorCode(error: unknown): string | null {
	const candidate = error as { code?: unknown; data?: { code?: unknown }; errors?: { extensions?: { code?: unknown } }[] } | null | undefined;
	const code = candidate?.code ?? candidate?.data?.code ?? candidate?.errors?.[0]?.extensions?.code;
	return typeof code === 'string' ? code : null;
}

type Position = { latitude: number; longitude: number };

/** A photo, scaled down and as JPEG data URI, ready to be sent. */
type PickedPhoto = { uri: string; dataUri: string };

async function pickPhoto(useCamera: boolean): Promise<PickedPhoto | null> {
	const permission = useCamera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
	if (!permission.granted) {
		return null;
	}
	const result = useCamera
		? await ImagePicker.launchCameraAsync({ mediaTypes: [ImagePickerMediaTypes.Images], allowsEditing: true, aspect: [4, 3], quality: 1 })
		: await ImagePicker.launchImageLibraryAsync({ mediaTypes: [ImagePickerMediaTypes.Images], allowsEditing: true, aspect: [4, 3], quality: 1 });
	const asset = result.canceled ? null : result.assets[0];
	if (!asset) {
		return null;
	}
	const max = BuildingSuggestionHelper.IMAGE_MAX_DIMENSION;
	const resize = asset.width >= asset.height ? { width: Math.min(asset.width || max, max) } : { height: Math.min(asset.height || max, max) };
	const scaled = await ImageManipulator.manipulateAsync(asset.uri, [{ resize }], { compress: 0.7, format: ImageManipulator.SaveFormat.JPEG, base64: true });
	if (!scaled.base64) {
		return null;
	}
	return { uri: scaled.uri, dataUri: `data:image/jpeg;base64,${scaled.base64}` };
}

type BuildingSuggestionFormProps = {
	building: DatabaseTypes.Buildings | null;
	focusPhoto: boolean;
	onSubmitted: () => void;
};

export const BuildingSuggestionForm: React.FC<BuildingSuggestionFormProps> = ({ building, focusPhoto, onSubmitted }) => {
	const { theme } = useTheme();
	const { translate } = useLanguage();
	const showToast = useToast();
	const { selectedTheme } = useAppSelector(state => state.settings);
	const initialName = building?.alias ?? '';
	const initialUrl = building?.url ?? '';
	const [name, setName] = useState(initialName);
	const [url, setUrl] = useState(initialUrl);
	const [comment, setComment] = useState('');
	const [position, setPosition] = useState<Position | null>(null);
	const [photo, setPhoto] = useState<PickedPhoto | null>(null);
	const [locating, setLocating] = useState(false);
	const [submitting, setSubmitting] = useState(false);

	const isChange = !!building;

	const takeCurrentLocation = useCallback(async () => {
		setLocating(true);
		try {
			const { status } = await Location.requestForegroundPermissionsAsync();
			if (status !== 'granted') {
				showToast(translate(TranslationKeys.building_suggestion_location_error), 'error');
				return;
			}
			const location = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
			setPosition({ latitude: location.coords.latitude, longitude: location.coords.longitude });
		} catch (error) {
			console.error('Could not read the location for a building suggestion', error);
			showToast(translate(TranslationKeys.building_suggestion_location_error), 'error');
		} finally {
			setLocating(false);
		}
	}, [showToast, translate]);

	const choosePhoto = useCallback(
		async (useCamera: boolean) => {
			try {
				const picked = await pickPhoto(useCamera);
				if (picked) {
					setPhoto(picked);
				}
			} catch (error) {
				console.error('Could not pick a photo for a building suggestion', error);
				showToast(translate(TranslationKeys.building_suggestion_error), 'error');
			}
		},
		[showToast, translate]
	);

	const handleSubmit = useCallback(async () => {
		if (submitting) {
			return;
		}
		// For a change only what differs from the building is sent.
		const request: BuildingSuggestionRequest = {
			building: building?.id,
			alias: name.trim() === initialName.trim() ? null : name,
			url: url.trim() === initialUrl.trim() ? null : url,
			latitude: position?.latitude ?? null,
			longitude: position?.longitude ?? null,
			image: photo?.dataUri ?? null,
			comment,
		};
		const validation = BuildingSuggestionHelper.validate(request);
		if (!validation.ok) {
			showToast(translate(ERROR_KEYS[validation.error] ?? TranslationKeys.building_suggestion_error), 'error');
			return;
		}
		Keyboard.dismiss();
		setSubmitting(true);
		try {
			const client = ServerAPI.getClient() as any;
			await client.request(customEndpoint({ path: BuildingSuggestionHelper.ENDPOINT_PATH, method: 'POST', body: JSON.stringify(request) }));
			showToast(translate(TranslationKeys.building_suggestion_submitted), 'success');
			onSubmitted();
		} catch (error) {
			console.error('Could not send the building suggestion', error);
			const code = getErrorCode(error);
			showToast(translate((code ? ERROR_KEYS[code] : undefined) ?? TranslationKeys.building_suggestion_error), 'error');
		} finally {
			setSubmitting(false);
		}
	}, [submitting, building, name, url, initialName, initialUrl, position, photo, comment, showToast, translate, onSubmitted]);

	const inputStyle = [styles.input, { color: theme.screen.text, borderColor: theme.screen.placeholder }];
	const labelStyle = [styles.label, { color: theme.screen.text }];
	// The placeholder gray was hardly readable on the hint box, the text takes the contrast color of the box.
	const hintColor = myContrastColor(theme.screen.iconBg, theme as Parameters<typeof myContrastColor>[1], selectedTheme === 'dark');
	const hintStyle = [styles.hint, { color: hintColor, backgroundColor: theme.screen.iconBg }];

	const photoSection = (
		<View style={styles.section}>
			<Text style={labelStyle}>{translate(TranslationKeys.building_suggestion_photo)}</Text>
			{photo ? <Image source={{ uri: photo.uri }} style={styles.photo} resizeMode="cover" accessibilityIgnoresInvertColors /> : null}
			<View style={styles.row}>
				<MyButton text={translate(TranslationKeys.camera)} icon="camera-outline" variant="secondary" onPress={() => void choosePhoto(true)} style={styles.rowButton} />
				<MyButton text={translate(TranslationKeys.gallery)} icon="image-outline" variant="secondary" onPress={() => void choosePhoto(false)} style={styles.rowButton} />
			</View>
			{photo ? <MyButton text={translate(TranslationKeys.delete)} icon="trash-can-outline" variant="secondary" onPress={() => setPhoto(null)} /> : null}
		</View>
	);

	return (
		<View style={styles.form}>
			<Text style={hintStyle}>{translate(isChange ? TranslationKeys.building_suggestion_change_intro : TranslationKeys.building_suggestion_new_intro)}</Text>

			{focusPhoto ? photoSection : null}

			<Text style={labelStyle}>{translate(TranslationKeys.building_suggestion_name)}</Text>
			<ModalTextInput
				value={name}
				onChangeText={setName}
				maxLength={BuildingSuggestionHelper.NAME_MAX_LENGTH}
				style={inputStyle}
				placeholderTextColor={theme.screen.placeholder}
				accessibilityLabel={translate(TranslationKeys.building_suggestion_name)}
			/>

			<Text style={labelStyle}>{translate(TranslationKeys.building_suggestion_website)}</Text>
			<ModalTextInput
				value={url}
				onChangeText={setUrl}
				maxLength={BuildingSuggestionHelper.URL_MAX_LENGTH}
				style={inputStyle}
				placeholderTextColor={theme.screen.placeholder}
				keyboardType="url"
				autoCapitalize="none"
				autoCorrect={false}
				accessibilityLabel={translate(TranslationKeys.building_suggestion_website)}
			/>

			<View style={styles.section}>
				<Text style={labelStyle}>{translate(TranslationKeys.building_suggestion_position)}</Text>
				{position ? <Text style={[styles.position, { color: theme.screen.text }]}>{`${position.latitude.toFixed(5)}, ${position.longitude.toFixed(5)}`}</Text> : null}
				<MyButton text={translate(TranslationKeys.building_suggestion_use_current_location)} icon="crosshairs-gps" variant="secondary" loading={locating} onPress={() => void takeCurrentLocation()} />
			</View>

			{focusPhoto ? null : photoSection}

			<Text style={labelStyle}>{translate(TranslationKeys.building_suggestion_comment)}</Text>
			<ModalTextInput
				value={comment}
				onChangeText={setComment}
				maxLength={BuildingSuggestionHelper.COMMENT_MAX_LENGTH}
				multiline
				numberOfLines={4}
				textAlignVertical="top"
				style={[inputStyle, styles.inputMultiline]}
				placeholderTextColor={theme.screen.placeholder}
				accessibilityLabel={translate(TranslationKeys.building_suggestion_comment)}
			/>

			<MySubmitButton onPress={() => void handleSubmit()} loading={submitting} style={styles.submit} />
		</View>
	);
};

export type OpenBuildingSuggestionOptions = {
	/** The building to change; without it a new building is suggested. */
	building?: DatabaseTypes.Buildings | null;
	/** Shows the photo first, for a building without photo. */
	focusPhoto?: boolean;
};

export const useBuildingSuggestionModal = () => {
	const { show, close } = useMyScrollViewModal();
	const { translate } = useLanguage();
	const showToast = useToast();
	const { user, profile } = useAppSelector(state => state.authReducer);

	const openBuildingSuggestion = useCallback(
		(options: OpenBuildingSuggestionOptions = {}) => {
			// The endpoint needs an account with profile, guest accounts count.
			if (UserHelper.isAnonymousUser(user) || !profile?.id) {
				showToast(translate(TranslationKeys.building_suggestion_account_required), 'error');
				return;
			}
			const building = options.building ?? null;
			show({
				title: translate(building ? TranslationKeys.building_suggestion_change_title : TranslationKeys.building_suggestion_new_title),
				children: <BuildingSuggestionForm building={building} focusPhoto={options.focusPhoto === true} onSubmitted={close} />,
			});
		},
		[user, profile, show, close, showToast, translate]
	);

	return { openBuildingSuggestion };
};

const styles = StyleSheet.create({
	form: {
		gap: 8,
		paddingBottom: 24,
	},
	section: {
		gap: 8,
	},
	label: {
		fontSize: 14,
		fontFamily: 'Poppins_600SemiBold',
	},
	input: {
		borderWidth: 1,
		borderRadius: 10,
		paddingHorizontal: 12,
		paddingVertical: 10,
		fontSize: 16,
	},
	inputMultiline: {
		minHeight: 100,
	},
	hint: {
		fontSize: 13,
		lineHeight: 19,
		borderRadius: 10,
		padding: 12,
	},
	row: {
		flexDirection: 'row',
		gap: 8,
	},
	rowButton: {
		flex: 1,
	},
	photo: {
		width: '100%',
		aspectRatio: 4 / 3,
		borderRadius: 10,
	},
	position: {
		fontSize: 15,
	},
	submit: {
		marginTop: 8,
	},
});
