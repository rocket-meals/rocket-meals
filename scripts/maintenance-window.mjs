// Sets or clears app_settings.maintenance_start/_end through the Directus API.
//
// Runs inside the rocket-meals-directus container, piped in by
// scripts/update-and-generate-env.sh:
//   docker compose exec -T -e MAINTENANCE_ACTION=set ... rocket-meals-directus node --input-type=module - < scripts/maintenance-window.mjs
//
// The container already has PORT, ADMIN_EMAIL and ADMIN_PASSWORD in its
// environment, so no extra credentials are needed on the host.
//
// MAINTENANCE_ACTION=set    writes MAINTENANCE_START and MAINTENANCE_END
// MAINTENANCE_ACTION=clear  empties both fields if the window has already
//                           started (running or over), so the app shows no
//                           maintenance after the restart. A window planned
//                           for later is kept.

const { PORT, ADMIN_EMAIL, ADMIN_PASSWORD, MAINTENANCE_ACTION, MAINTENANCE_START, MAINTENANCE_END } = process.env;
const baseUrl = `http://localhost:${PORT}`;

async function request(path, options = {}) {
	const response = await fetch(`${baseUrl}${path}`, {
		...options,
		headers: { 'Content-Type': 'application/json', ...options.headers },
	});
	if (!response.ok) {
		throw new Error(`${options.method ?? 'GET'} ${path} failed with HTTP ${response.status}: ${await response.text()}`);
	}
	return response.status === 204 ? null : response.json();
}

/**
 * The server row of app_settings and the path to update it: the singleton itself, or the row
 * without tenant of the collection.
 */
async function readServerAppSettings(headers) {
	const response = await request('/items/app_settings?fields=*', { headers });
	if (!Array.isArray(response.data)) {
		return { row: response.data ?? null, path: '/items/app_settings' };
	}
	const row = response.data.find(appSettings => !appSettings.tenant) ?? null;
	if (!row) {
		throw new Error('app_settings has no row without tenant (settings of the server)');
	}
	return { row, path: `/items/app_settings/${encodeURIComponent(row.id)}` };
}

async function main() {
	const login = await request('/auth/login', {
		method: 'POST',
		body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
	});
	const headers = { Authorization: `Bearer ${login.data.access_token}` };

	// app_settings was a singleton, since tenants it is a collection with one row per tenant and
	// the row without tenant for the server. The window belongs to the server row. A deploy sets the
	// window with the old schema and clears it with the new one, so both shapes are handled.
	const serverSettings = await readServerAppSettings(headers);

	if (MAINTENANCE_ACTION === 'set') {
		await request(serverSettings.path, {
			method: 'PATCH',
			headers,
			body: JSON.stringify({ maintenance_start: MAINTENANCE_START, maintenance_end: MAINTENANCE_END }),
		});
		console.log(`Maintenance window set: ${MAINTENANCE_START} - ${MAINTENANCE_END}`);
		return;
	}

	if (MAINTENANCE_ACTION === 'clear') {
		const currentStart = serverSettings.row?.maintenance_start ?? null;
		const startTime = currentStart ? new Date(currentStart).getTime() : Number.NaN;
		if (Number.isNaN(startTime) || startTime > Date.now()) {
			// JSON.stringify escapes line breaks, so a value read from the API cannot forge extra log lines.
			console.log(`Maintenance window not cleared, maintenance_start is ${JSON.stringify(currentStart)} (empty or planned for later)`); // NOSONAR jssecurity:S5145 - the value is JSON.stringify-escaped (no raw line breaks) and comes from the admin-only app_settings, written to CI logs only
			return;
		}
		await request(serverSettings.path, {
			method: 'PATCH',
			headers,
			body: JSON.stringify({ maintenance_start: null, maintenance_end: null }),
		});
		console.log('Maintenance window cleared');
		return;
	}

	throw new Error(`Unknown MAINTENANCE_ACTION "${MAINTENANCE_ACTION}"`);
}

try {
	await main();
} catch (error) {
	console.error(JSON.stringify(error.message)); // NOSONAR jssecurity:S5145 - JSON.stringify escapes line breaks, so an error text from the own Directus API cannot forge extra CI log lines
	process.exit(1);
}
