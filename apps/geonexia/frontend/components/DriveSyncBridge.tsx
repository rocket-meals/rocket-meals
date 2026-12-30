import React, { useEffect } from 'react';
import { DriveAutoSync } from 'repo-depkit-common-ui';
import { useSelector } from 'react-redux';
import { drawPendingActivitiesOnMap, geonexiaDriveSync } from '../helpers/DriveSync';
import type { RootState } from '../store/store';

/** Runs the automatic sync over Google Drive. Renders nothing, does nothing without a client id. */
export default function DriveSyncBridge() {
	const isMapLoaded = useSelector((state: RootState) => state.hexTiles.resetToken > 0);

	// The app may have been closed after an activity arrived and before it was on the map.
	useEffect(() => {
		if (!geonexiaDriveSync || !isMapLoaded) return;
		drawPendingActivitiesOnMap().catch((err) => console.warn('[DriveSyncBridge] Failed to update the map:', err));
	}, [isMapLoaded]);

	return geonexiaDriveSync ? <DriveAutoSync sync={geonexiaDriveSync} /> : null;
}
