import { WikiVariables } from '@/helper/WikiVariables';

describe('WikiVariables', () => {
	const values = { app_name: 'IssDa', app_description: 'Mensen in Darmstadt', organization_name: 'Studierendenwerk Darmstadt' };

	it('replaces the placeholders, also with spaces inside the braces', () => {
		expect(WikiVariables.apply('Über {{app_name}}: {{ app_description }} von {{organization_name}}', values)).toBe('Über IssDa: Mensen in Darmstadt von Studierendenwerk Darmstadt');
	});

	it('keeps unknown or empty placeholders and treats $ in values literally', () => {
		expect(WikiVariables.apply('{{app_name}} {{unknown}}', { app_name: '' })).toBe('{{app_name}} {{unknown}}');
		expect(WikiVariables.apply('{{app_name}}', { app_name: 'A $1 B' })).toBe('A $1 B');
	});

	it('only replaces in wikis with the switch on', () => {
		expect(WikiVariables.applyForWiki('Über {{app_name}}', { replace_variables: true }, values)).toBe('Über IssDa');
		expect(WikiVariables.applyForWiki('Über {{app_name}}', { replace_variables: false }, values)).toBe('Über {{app_name}}');
		expect(WikiVariables.applyForWiki(null, { replace_variables: true }, values)).toBe('');
	});

	it('takes the app name from the server info (with the tenant name) before the app settings', () => {
		expect(WikiVariables.valuesFrom({ info: { project: { project_name: 'IssDa' } } }, { project_name: 'Other', food_responsible_organization_name: 'StW' })).toEqual({
			app_name: 'IssDa',
			app_description: null,
			organization_name: 'StW',
		});
	});
});
