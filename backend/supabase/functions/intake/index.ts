// POST from /scheda/ on the public site → an "intake" row in her inbox.
// The owner ticks the consent box and types their name; she turns the row into
// owner + dog + consent with one click in the app. Nothing here touches the
// real tables, so a spam submission can only ever be a row she deletes.
import { handleForm } from "../_shared/form.ts";
import { intakeCheck, intakeFields } from "../_shared/specs.ts";

Deno.serve((req) =>
  handleForm(req, "intake", intakeFields, "/grazie/", "/scheda/#errore", intakeCheck)
);
