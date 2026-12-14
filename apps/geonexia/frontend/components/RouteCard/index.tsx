import React, { useMemo } from 'react';

import PreviewCard, { CardTitle, ChipRow, formatCardDateTime, formatCardDistance, getSportMeta, OverlayPill, PreviewOverlay, StatChip } from '../PreviewCard';
import RoutePreview from '../RoutePreview';
import { GEONEXIA_GREEN } from '../StartupLoader';
import { computeRouteLengthKm } from '../../helpers/H3Helper';
import type { SavedRoute } from '../../helpers/RouteStorage';
import { useTranslation } from '../../hooks/useTranslation';
import { GeonexiaTranslationKeys } from '../../locales/keys';

const PREVIEW_HEIGHT = 140;
const EMPTY_TILES: string[] = [];

type RouteCardProps = {
	route: SavedRoute;
	/** Overrides the activity count derived from route.activityIds when provided. */
	activityCount?: number;
	/** Start time of the most recent activity on this route, if any. */
	lastActivityAt?: number;
	index: number;
	onPress: () => void;
	/** Accent border color when this route is the chosen one in a picker. */
	selectedColor?: string;
};

/** Card for a saved route: hex tile map on top, name and key facts below. */
export default function RouteCard({ route, activityCount, lastActivityAt, index, onPress, selectedColor }: Readonly<RouteCardProps>) {
	const { translate, language } = useTranslation();
	const sport = getSportMeta(route.sportType);
	const count = activityCount ?? route.activityIds?.length ?? 0;
	const distanceKm = useMemo(() => computeRouteLengthKm(route.hexTiles), [route.hexTiles]);
	const tileCount = useMemo(() => new Set(route.hexTiles).size, [route.hexTiles]);
	const enclosed = route.enclosedTiles ?? EMPTY_TILES;
	const snapshot = useMemo(
		() => ({ id: `route-${route.id}`, hexTiles: route.hexTiles, walkedEdges: route.walkedEdges, walkedEdgesRedLine: route.walkedEdgesRedLine }),
		[route.id, route.hexTiles, route.walkedEdges, route.walkedEdgesRedLine],
	);
	const dateLabels = { today: translate(GeonexiaTranslationKeys.today), yesterday: translate(GeonexiaTranslationKeys.yesterday) };
	const subtitle =
		lastActivityAt === undefined
			? translate(GeonexiaTranslationKeys.cards_route_created, { date: formatCardDateTime(route.createdAt, language, dateLabels) })
			: translate(GeonexiaTranslationKeys.cards_last_activity, { date: formatCardDateTime(lastActivityAt, language, dateLabels) });
	const activityLabel =
		count === 1
			? translate(GeonexiaTranslationKeys.cards_activity_count_one)
			: translate(GeonexiaTranslationKeys.cards_activity_count_other, { count });

	return (
		<PreviewCard
			index={index}
			onPress={onPress}
			selectedColor={selectedColor}
			accessibilityLabel={`${route.name}, ${formatCardDistance(distanceKm, language)}, ${activityLabel}`}
			visual={
				<>
					<RoutePreview hexTiles={route.hexTiles} enclosedTiles={enclosed} height={PREVIEW_HEIGHT} accentColor={sport.color} placeName={route.name} snapshot={snapshot} />
					<PreviewOverlay
						left={route.sportType ? <OverlayPill icon={sport.icon} label={translate(sport.labelKey)} color={sport.color} /> : null}
						right={<OverlayPill icon={{ library: 'MaterialCommunityIcons', name: 'repeat' }} label={activityLabel} color={sport.color} />}
					/>
				</>
			}
		>
			<CardTitle title={route.name} subtitle={subtitle} />
			<ChipRow>
				<StatChip icon={{ library: 'MaterialCommunityIcons', name: 'map-marker-distance' }} label={formatCardDistance(distanceKm, language)} />
				<StatChip
					icon={{ library: 'MaterialCommunityIcons', name: 'hexagon-outline' }}
					label={translate(GeonexiaTranslationKeys.cards_tiles_count, { count: tileCount })}
				/>
				{enclosed.length > 0 ? (
					<StatChip
						icon={{ library: 'MaterialCommunityIcons', name: 'hexagon-slice-6' }}
						label={translate(GeonexiaTranslationKeys.cards_conquered_count, { count: enclosed.length })}
						color={GEONEXIA_GREEN}
					/>
				) : null}
			</ChipRow>
		</PreviewCard>
	);
}
