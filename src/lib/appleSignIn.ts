/**
 * Owner decision, Dec 26 2026: "Continue with Apple" is offered on the website, the iPhone app and the Android app.
 * (It was deferred on the website on Dec 17 2026 while Apple was not set up for this project.) Inside the iPhone app
 * it uses Apple's own sheet; on Android and the website it runs in the browser.
 */
export const APPLE_SIGN_IN_ON_WEB = true;
export const appleSignInOffered = (insideIphoneApp: boolean, onWeb: boolean = APPLE_SIGN_IN_ON_WEB): boolean => onWeb || insideIphoneApp;
