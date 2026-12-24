// Which sign-in services a teacher may use. Google always; Apple only where NEXT_PUBLIC_APPLE_LOGIN=true, because it
// needs an Apple developer account and the Apple provider switched on in Firebase first. Pure: used by server and browser.
export const appleLoginOn = () => process.env.NEXT_PUBLIC_APPLE_LOGIN === 'true';

/** The email must be verified whichever service was used. */
export function teacherSignInAllowed(emailVerified: boolean, providerIds: readonly string[], apple = appleLoginOn()) {
  return emailVerified && providerIds.some(id => id === 'google.com' || (apple && id === 'apple.com'));
}
