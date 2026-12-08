// The consent request of a KI assistant (`/public/ai-connect?request=<id>`) that is waiting for the
// user to log in first. Kept in sessionStorage on web, because a login with SSO leaves the page and
// comes back, which would lose memory. On native a static field is enough (the login stays in the app).
// After the login, `useAiConnectPendingRedirect` in the (app) layout leads back to the consent page.
// The entry expires on its own after MAX_AGE_MS, the same time the server keeps the request, so a
// logout needs no extra cleanup.
const STORAGE_KEY = 'aiConnectPendingRequest';
const MAX_AGE_MS = 15 * 60 * 1000;

type PendingRequest = { requestId: string; savedAt: number };

const hasSessionStorage = () => typeof sessionStorage !== 'undefined';

class AiConnectPendingRequestMemory {
	static value: PendingRequest | null = null;
}

function readRaw(): PendingRequest | null {
	try {
		if (hasSessionStorage()) {
			const raw = sessionStorage.getItem(STORAGE_KEY);
			return raw ? (JSON.parse(raw) as PendingRequest) : null;
		}
	} catch {
		// sessionStorage blocked or broken entry - fall back to memory
	}
	return AiConnectPendingRequestMemory.value;
}

export function savePendingAiConnectRequest(requestId: string): void {
	const entry: PendingRequest = { requestId, savedAt: Date.now() };
	AiConnectPendingRequestMemory.value = entry;
	try {
		if (hasSessionStorage()) {
			sessionStorage.setItem(STORAGE_KEY, JSON.stringify(entry));
		}
	} catch {
		// memory copy above is enough for this session
	}
}

export function clearPendingAiConnectRequest(): void {
	AiConnectPendingRequestMemory.value = null;
	try {
		if (hasSessionStorage()) {
			sessionStorage.removeItem(STORAGE_KEY);
		}
	} catch {
		// nothing to clear
	}
}

/** Reads and removes the waiting request in one step, so it leads back only once. */
export function consumePendingAiConnectRequest(): string | null {
	const entry = readRaw();
	clearPendingAiConnectRequest();
	if (!entry || typeof entry.requestId !== 'string' || Date.now() - entry.savedAt > MAX_AGE_MS) {
		return null;
	}
	return entry.requestId;
}
