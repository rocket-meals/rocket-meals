import React, { useMemo } from 'react';

import PreviewCard, {
	CardTitle,
	ChipRow,
	formatCardDateTime,
	formatCardDistance,
	formatCardDuration,
	formatCardPace,
	formatCardSpeed,
	getSportMeta,
	OverlayPill,
	PreviewOverlay,
	StatChip,
} from '../PreviewCard';
import RoutePreview from '../RoutePreview';
import { GEONEXIA_GREEN } from '../StartupLoader';
import { getEffectiveEnclosedHexTiles, type SavedActivity } from '../../helpers/ActivityStorage';
import { useTranslation } from '../../hooks/useTranslation';
import { GeonexiaTranslationKeys } from '../../locales/keys';

const PREVIEW_HEIGHT = 140;
const EMPTY_TILES: string[] = [];

type ActivityCardProps = {
	activity: SavedActivity;
	/** Name of the assigned route, used as title when present. */
	routeName?: string;
	index: number;
	onPress: () => void;
};

/**
 * Card for one activity in the activities feed: stylized route map on top,
 * title, date and the key stats as chips below.
 */
export default function ActivityCard({ activity, routeName, index, onPress }: Readonly<ActivityCardProps>) {
	const { translate, language } = useTranslation();
	const sport = getSportMeta(activity.sportType);
	const sportLabel = translate(sport.labelKey);
	const title = routeName ?? sportLabel;
	const date = formatCardDateTime(activity.startedAt, language, {
		today: translate(GeonexiaTranslationKeys.today),
		yesterday: translate(GeonexiaTranslationKeys.yesterday),
	});
	const enclosed = activity.computed?.enclosedHexTiles ?? getEffectiveEnclosedHexTiles(activity);
	const conqueredCount = activity.enclosedTileCount ?? enclosed.length;
	const { stats } = activity;
	const snapshot = useMemo(
		() =>
			(activity.hexTilesOrdered?.length ?? 0) > 0
				? { id: `activity-${activity.id}`, hexTiles: activity.hexTilesOrdered ?? EMPTY_TILES, walkedEdgesRedLine: activity.walkedEdgesRedLine }
				: undefined,
		[activity.id, activity.hexTilesOrdered, activity.walkedEdgesRedLine],
	);
	const tempoLabel = sport.usesSpeed ? formatCardSpeed(stats.avgSpeedKmh, language) : formatCardPace(stats.paceMinPerKm);

	return (
		<PreviewCard
			index={index}
			onPress={onPress}
			accessibilityLabel={`${title}, ${date}, ${formatCardDistance(stats.distanceKm, language)}`}
			visual={
				<>
					<RoutePreview
						points={activity.routePoints}
						hexTiles={activity.hexTilesOrdered ?? EMPTY_TILES}
						enclosedTiles={enclosed}
						height={PREVIEW_HEIGHT}
						accentColor={sport.color}
						placeName={routeName}
						snapshot={snapshot}
					/>
					<PreviewOverlay
						left={<OverlayPill icon={sport.icon} label={sportLabel} color={sport.color} />}
						right={
							<>
								{activity.isManual ? <OverlayPill icon={{ library: 'MaterialIcons', name: 'edit' }} label={translate(GeonexiaTranslationKeys.cards_manual)} color={sport.color} /> : null}
								{conqueredCount > 0 ? (
									<OverlayPill
										icon={{ library: 'MaterialCommunityIcons', name: 'hexagon-slice-6' }}
										label={translate(GeonexiaTranslationKeys.cards_conquered_count, { count: conqueredCount })}
										color={GEONEXIA_GREEN}
									/>
								) : null}
							</>
						}
					/>
				</>
			}
		>
			<CardTitle title={title} subtitle={date} />
			<ChipRow>
				<StatChip icon={{ library: 'MaterialCommunityIcons', name: 'map-marker-distance' }} label={formatCardDistance(stats.distanceKm, language)} />
				<StatChip icon={{ library: 'MaterialIcons', name: 'timer' }} label={formatCardDuration(stats.durationSeconds)} />
				<StatChip icon={sport.usesSpeed ? { library: 'MaterialIcons', name: 'speed' } : { library: 'MaterialCommunityIcons', name: 'run-fast' }} label={tempoLabel} />
			</ChipRow>
		</PreviewCard>
	);
}
