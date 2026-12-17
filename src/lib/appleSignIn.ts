/**
 * Owner decision, Dec 17 2026: Apple sign-in is deferred for the first web launch, so the website does not offer it
 * (it was refused with no explanation, because Apple is not set up for this project). Inside the iPhone app the button
 * stays: Apple's App Review Guideline 4.8 expects an app that offers Google sign-in to offer an equivalent privacy-
 * focused option such as Sign in with Apple. Set this to true only after Apple sign-in is configured and tried.
 */
export const APPLE_SIGN_IN_ON_WEB = false;
export const appleSignInOffered = (insideIphoneApp: boolean, onWeb: boolean = APPLE_SIGN_IN_ON_WEB): boolean => onWeb || insideIphoneApp;
