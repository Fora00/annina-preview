/**
 * The consent wording is shared with the confirmation email, so it lives in the backend's
 * shared folder (see there for the rules about versions). The site only shows the CURRENT text.
 */
import { CONSENT_TEXTS, CONSENT_VERSION } from "../../backend/supabase/functions/_shared/consent.ts";

export { CONSENT_VERSION };
export const consentParagraphs = CONSENT_TEXTS[CONSENT_VERSION]!;
