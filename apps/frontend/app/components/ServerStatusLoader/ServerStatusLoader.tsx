import { SET_COLOR, SET_SERVER_INFO } from '@/redux/Types/types';
import { ServerAPI, ServerInfo } from '@/redux/actions';
import { useAppSelector } from '@/redux/hooks';
import { darkTheme, lightTheme } from '@/styles/themes';
import React, { useEffect } from 'react';
import { useDispatch } from 'react-redux';
import { DatabaseTypes } from 'repo-depkit-common';
import { CollectionHelper } from '@/helper/collectionHelper';
import { TenantScope } from '@/helper/TenantScope';

export interface ServerStatusFlowLoaderProps {
	children?: React.ReactNode;
}

/** App appearance of the selected tenant, null without tenant or when the tenant has none. */
async function loadTenantAppearance(): Promise<Partial<DatabaseTypes.AppAppearances> | null> {
	const alias = TenantScope.getAlias();
	if (!alias) {
		return null;
	}
	try {
		const tenants = await new CollectionHelper<DatabaseTypes.Tenants>('tenants').readItems({
			fields: ['id', 'alias', 'app_appearance.*'],
			filter: { alias: { _eq: alias } },
			limit: 1,
		});
		const appearance = tenants[0]?.app_appearance;
		return typeof appearance === 'object' && appearance ? appearance : null;
	} catch (error) {
		console.error('Failed to fetch the app appearance of tenant ' + alias + ':', error);
		return null;
	}
}

async function loadServerInfo(): Promise<ServerInfo | null> {
	try {
		const [result, tenantAppearance] = await Promise.all([ServerAPI.downloadServerInfo(), loadTenantAppearance()]);
		// Name, logo and color of the tenant replace the ones from the Directus settings
		return TenantScope.applyAppearanceToServerInfo(result, tenantAppearance);
	} catch (error) {
		console.error('Failed to fetch server info:', error);
		return null;
	}
}

export const ServerStatusLoader: React.FC<ServerStatusFlowLoaderProps> = ({ children }) => {
	const dispatch = useDispatch();
	const { primaryColor } = useAppSelector(state => state.settings);

	async function loadInformation() {
		const TIMEOUT_IN_SECONDS = 15;
		const timeoutInMillis = 1000 * TIMEOUT_IN_SECONDS;

		const timeoutPromise = new Promise<null>((_, reject) => setTimeout(() => reject(new Error('Request timed out')), timeoutInMillis));

		const serverLoadPromise = loadServerInfo();

		try {
			const response = await Promise.race([serverLoadPromise, timeoutPromise]);
			// Without an answer (server down, maintenance) the last loaded info stays,
			// otherwise the app loses its project logo and falls back to the default color.
			if (response?.info) {
				const serverInfo = response as ServerInfo;
				darkTheme.primary = serverInfo?.info?.project?.project_color || darkTheme.primary;
				darkTheme.activeBackground = serverInfo?.info?.project?.project_color || darkTheme.activeBackground;
				darkTheme.login.linkButton = serverInfo?.info?.project?.project_color || darkTheme.login.linkButton;
				darkTheme.modal.inputBorderValid = serverInfo?.info?.project?.project_color || darkTheme.modal.inputBorderValid;
				darkTheme.sheet.inputBorderValid = serverInfo?.info?.project?.project_color || darkTheme.sheet.inputBorderValid;
				darkTheme.activeBackground = serverInfo?.info?.project?.project_color || darkTheme.activeBackground;

				//Light Theme
				lightTheme.primary = serverInfo?.info?.project?.project_color || lightTheme.primary;
				lightTheme.activeBackground = serverInfo?.info?.project?.project_color || lightTheme.activeBackground;
				lightTheme.login.linkButton = serverInfo?.info?.project?.project_color || lightTheme.login.linkButton;
				lightTheme.modal.inputBorderValid = serverInfo?.info?.project?.project_color || lightTheme.modal.inputBorderValid;
				lightTheme.sheet.inputBorderValid = serverInfo?.info?.project?.project_color || lightTheme.sheet.inputBorderValid;
				lightTheme.activeBackground = serverInfo?.info?.project?.project_color || lightTheme.activeBackground;

				dispatch({
					type: SET_COLOR,
					payload: serverInfo?.info?.project?.project_color || '#FCDE31',
				});
				dispatch({ type: SET_SERVER_INFO, payload: serverInfo });
			}
		} catch (error) {
			console.error('Error loading server information:', error);
		}
	}

	useEffect(() => {
		void loadInformation();
	}, [primaryColor]);

	return <>{children}</>;
};

export default ServerStatusLoader;
