// define handleLogin type
type HandleLoginType = (token: string | undefined, email: string, password: string) => void;

export type FormProps = {
	openSheet: () => void;
	openAttentionSheet: () => void;
	onSuccess: (token: string) => void;
	onGuestLogin: () => void;
	showGuestLogin: boolean;
	providers: import('@/redux/actions/Auth/Auth').AuthProvider[];
	// White text for the photo background (LoginBackground)
	onPhoto?: boolean;
}

export type SheetProps = {
	closeSheet: () => void;
	handleLogin: HandleLoginType;
	loading: boolean;
}

export type AttentionSheetProps = {
	closeSheet: () => void;
	handleLogin: () => void;
}
