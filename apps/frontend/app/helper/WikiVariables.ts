import { StringHelper } from 'repo-depkit-common';

/**
 * Placeholders a wiki can use when its "replace_variables" switch is on. The values come from the
 * app settings of the app that shows the wiki (for a tenant: its row over the one of the server),
 * so one wiki can serve every app, e.g. "Über {{app_name}}".
 */
export type WikiVariableValues = {
	app_name?: string | null;
	app_description?: string | null;
	organization_name?: string | null;
};

export const WIKI_VARIABLE_NAMES: (keyof WikiVariableValues)[] = ['app_name', 'app_description', 'organization_name'];

export class WikiVariables {
	/** Replaces {{name}} (also with spaces inside the braces) by its value. Unknown or empty placeholders stay as they are. */
	static apply(text: string | null | undefined, values: WikiVariableValues): string {
		const source = text ?? '';
		return WIKI_VARIABLE_NAMES.reduce((result, name) => {
			const value = values[name];
			if (value === null || value === undefined || value === '') {
				return result;
			}
			// Callback instead of a replacement string, so a "$" in the value is not read as a group reference
			return StringHelper.replaceAllWithCallback({ str: result, find: new RegExp(String.raw`\{\{\s*${name}\s*\}\}`, 'g'), replace: () => value });
		}, source);
	}

	/** Only wikis with the switch on get their placeholders replaced. */
	static applyForWiki(text: string | null | undefined, wiki: { replace_variables?: boolean | null } | null | undefined, values: WikiVariableValues): string {
		return wiki?.replace_variables ? WikiVariables.apply(text, values) : text ?? '';
	}

	/** Values for the placeholders from the server info (name, description, already with the tenant's) and the app settings. */
	static valuesFrom(serverInfo: any, appSettings: any): WikiVariableValues {
		return {
			app_name: serverInfo?.info?.project?.project_name ?? appSettings?.project_name ?? null,
			app_description: serverInfo?.info?.project?.project_descriptor ?? appSettings?.project_descriptor ?? null,
			organization_name: appSettings?.food_responsible_organization_name ?? null,
		};
	}
}
