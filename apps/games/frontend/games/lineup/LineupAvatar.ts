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

/** Neutral gray skin for the clue pictures: they show a feature, not a person. */
const CLUE_SKIN_HEX = 'd5d9df';
const CLUE_CLOTHES_HEX = '9aa0a6';

/** Hair of the clue picture for the hairstyle: the shape counts, so the color stays neutral. */
const CLUE_HAIR_HEX = '6b6f76';

export type ClueAvatarTrait = 'facialHair' | 'outfit' | 'hairStyle' | 'hairColor';

/**
 * Avatar options for the small picture next to a clue: a neutral face with the beard or the
 * hair of the culprit, or a neutral bust in the clothing type of the culprit. Gray skin and
 * only the feature of the clue, so the picture does not point to one suspect by itself.
 */
export function getClueAvatarOptions(suspect: Suspect, trait: ClueAvatarTrait): AvatarOptions {
	const { traits } = suspect;
	const facialHair = trait === 'facialHair' ? FACIAL_HAIR_OPTION[traits.facialHair] : null;
	const showsHair = trait === 'hairStyle' || trait === 'hairColor';
	const top = showsHair ? HAIR_STYLE_TOP[traits.hairStyle] : null;
	return {
		...(top ? { top: [top], hairColor: [trait === 'hairColor' ? HAIR_COLOR_HEX[traits.hairColor] : CLUE_HAIR_HEX] } : {}),
		...(facialHair ? { facialHair: [facialHair], facialHairColor: [HAIR_COLOR_HEX[traits.hairColor]] } : {}),
		clothing: [trait === 'outfit' ? OUTFIT_CLOTHING[traits.outfit] : OUTFIT_CLOTHING[Outfit.SHIRT]],
		clothesColor: [CLUE_CLOTHES_HEX],
		skinColor: [CLUE_SKIN_HEX],
		eyes: ['default'],
		eyebrows: ['defaultNatural'],
		mouth: ['serious'],
		nose: ['default'],
	};
}
