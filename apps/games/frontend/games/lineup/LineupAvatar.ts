/**
 * LineupAvatar.ts – turns suspect traits into the options of the shared DiceBear avatar
 * (`MyAvatar` from repo-depkit-common-ui, style avataaars).
 */
import { FacialHair, HairColor, HairStyle, Outfit, OutfitColor, type Suspect } from './LineupCase';

const HAIR_STYLE_TOP: Record<HairStyle, string | null> = {
	[HairStyle.SHORT]: 'shortFlat',
	[HairStyle.LONG]: 'straight01',
	[HairStyle.CURLY]: 'shortCurly',
	[HairStyle.BUN]: 'bun',
	[HairStyle.BALD]: null,
};

const HAIR_COLOR_HEX: Record<HairColor, string> = {
	[HairColor.BLOND]: 'd6b370',
	[HairColor.BLACK]: '2c1b18',
	[HairColor.BROWN]: '724133',
	[HairColor.RED]: 'c93305',
	[HairColor.GREY]: 'c9c9c9',
};

const FACIAL_HAIR_OPTION: Record<FacialHair, string | null> = {
	[FacialHair.NONE]: null,
	[FacialHair.BEARD]: 'beardMedium',
	[FacialHair.MOUSTACHE]: 'moustacheFancy',
};

const OUTFIT_CLOTHING: Record<Outfit, string> = {
	[Outfit.HOODIE]: 'hoodie',
	[Outfit.BLAZER]: 'blazerAndShirt',
	[Outfit.SWEATER]: 'collarAndSweater',
	[Outfit.SHIRT]: 'shirtCrewNeck',
};

export const OUTFIT_COLOR_HEX: Record<OutfitColor, string> = {
	[OutfitColor.RED]: 'e05a5a',
	[OutfitColor.BLUE]: '4a7bd0',
	[OutfitColor.GREEN]: '4caf6a',
	[OutfitColor.YELLOW]: 'f2c94c',
	[OutfitColor.GREY]: '9aa0a6',
	[OutfitColor.PINK]: 'e86aa6',
};

/** Color of the mask and the black hoodie of the culprit in the camera picture. */
export const MASK_COLOR_HEX = '262e33';
/** Frame color of glasses. Over the black mask they are light, otherwise they would vanish. */
const GLASSES_COLOR_HEX = '262e33';
const GLASSES_ON_MASK_COLOR_HEX = 'e8edf2';

type AvatarOptions = Record<string, string[] | boolean | number>;

/**
 * Avatar options of a suspect. `masked` draws the culprit as the camera saw it: balaclava,
 * black hoodie, no beard (hidden by the mask), but hair and glasses visible.
 */
export function getSuspectAvatarOptions(suspect: Suspect, masked: boolean): AvatarOptions {
	const { traits } = suspect;
	const top = HAIR_STYLE_TOP[traits.hairStyle];
	const hairColor = HAIR_COLOR_HEX[traits.hairColor];
	const facialHair = masked ? null : FACIAL_HAIR_OPTION[traits.facialHair];
	return {
		...(top ? { top: [top] } : {}),
		hairColor: [hairColor],
		...(traits.glasses ? { accessories: ['prescription02'], accessoriesColor: [masked ? GLASSES_ON_MASK_COLOR_HEX : GLASSES_COLOR_HEX] } : {}),
		...(facialHair ? { facialHair: [facialHair], facialHairColor: [hairColor] } : {}),
		clothing: [masked ? OUTFIT_CLOTHING[Outfit.HOODIE] : OUTFIT_CLOTHING[traits.outfit]],
		clothesColor: [masked ? MASK_COLOR_HEX : OUTFIT_COLOR_HEX[traits.outfitColor]],
		skinColor: [masked ? MASK_COLOR_HEX : suspect.skinColor],
		eyes: ['default'],
		eyebrows: [masked ? 'flatNatural' : 'defaultNatural'],
		mouth: [suspect.smiling && !masked ? 'smile' : 'serious'],
		nose: ['default'],
	};
}

/** Body color below the avatar bust: the outfit color, or black for the masked culprit. */
export function getBodyColor(suspect: Suspect, masked: boolean): string {
	return `#${masked ? MASK_COLOR_HEX : OUTFIT_COLOR_HEX[suspect.traits.outfitColor]}`;
}
