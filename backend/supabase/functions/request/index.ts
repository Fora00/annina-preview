// POST from /prenota/ on the public site → a "booking" row in her inbox.
import { handleForm } from "../_shared/form.ts";
import { requestCheck, requestFields, sameRequest } from "../_shared/specs.ts";
import { dateOfInstant, slotIsOffered } from "../_shared/availability.ts";
import { loadAvailability } from "../_shared/load-availability.ts";

Deno.serve((req) =>
  handleForm(req, "booking", requestFields, "/grazie/", "/prenota/#errore", requestCheck, async (values, db) => {
    if (values.slot === "") return null; // free text: nothing to check
    // A resubmission by the same visitor (Back button, double click) is not "someone else
    // took it": the earlier request is already holding that slot. Say thanks, store nothing.
    // Compared here, not in the query: `ilike` would read a "_" in an address as a wildcard.
    const held = await db.from("inbox").select("email:payload->>email, telefono:payload->>telefono, cane:payload->>cane")
      .eq("kind", "booking").eq("handled", false).eq("payload->>slot", values.slot).limit(20);
    if (held.data?.some((r) => sameRequest(r, values))) return "/grazie/";
    // The calendar showed this slot a moment ago; someone may have taken it since.
    // Ask the same code that draws the calendar, for just that day.
    const probe = await loadAvailability(db, new Date(Date.parse(values.slot) - 86_400_000).toISOString().slice(0, 10),
      new Date(Date.parse(values.slot) + 86_400_000).toISOString().slice(0, 10),
      { breedId: values.razza_id });
    const day = dateOfInstant(values.slot, probe.settings.timezone);
    return slotIsOffered({ [day]: probe.days[day] ?? [] }, values.slot) ? null : "/prenota/#orario";
  })
);
