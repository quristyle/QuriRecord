/**
 * The app's custom URL scheme.
 *
 * It used to be owned by the sign-in callback controller, which also routed
 * `<scheme>://app/open` links. Sign-in was removed, so only the scheme itself
 * and the "Open in QuriRecord" activation link remain.
 */
export function appProtocol(isDev: boolean) {
	return isDev ? "qurirecord-dev" : "qurirecord";
}
