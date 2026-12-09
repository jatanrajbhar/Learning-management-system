import { cookieName } from '../common/http.js';

/** Student session cookie (host-only on learn.webwrightacademy.com via the /api proxy). */
export const studentCookieName = (secure: boolean) => cookieName('codeforge_session', secure);
/** Long-lived random device id, used only to recognise a returning device. */
export const deviceCookieName = (secure: boolean) => cookieName('codeforge_device', secure);
/** Admin session cookie (host-only on admin.webwrightacademy.com). */
export const adminCookieName = (secure: boolean) => cookieName('codeforge_admin', secure);

export const DEVICE_COOKIE_MAX_AGE = 400 * 86400;
