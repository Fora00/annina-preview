// POST from /prenota/ on the public site → a "booking" row in her inbox.
import { handleForm } from "../_shared/form.ts";
import { requestCheck, requestFields } from "../_shared/specs.ts";
import { dateOfInstant, slotIsOffered } from "../_shared/availability.ts";
import { loadAvailability } from "../_shared/load-availability.ts";

Deno.serve((req) =>
  handleForm(req, "booking", requestFields, "/grazie/", "/prenota/#errore", requestCheck, async (values, db) => {
    if (values.slot === "") return null; // free text: nothing to check
    // A resubmission by the same visitor (Back button, double click) is not "someone else
    // took it": the earlier request is already holding that slot. Say thanks, store nothing.
    const again = await db.from("inbox").select("id").eq("kind", "booking").eq("handled", false)
      .eq("payload->>slot", values.slot).eq("payload->>email", values.email).limit(1);
    if (!again.error && (again.data?.length ?? 0) > 0) return "/grazie/";
    // The calendar showed this slot a moment ago; someone may have taken it since.
    // Ask the same code that draws the calendar, for just that day.
    const probe = await loadAvailability(db, new Date(Date.parse(values.slot) - 86_400_000).toISOString().slice(0, 10),
      new Date(Date.parse(values.slot) + 86_400_000).toISOString().slice(0, 10),
      { breedId: values.razza_id });
    const day = dateOfInstant(values.slot, probe.settings.timezone);
    return slotIsOffered({ [day]: probe.days[day] ?? [] }, values.slot) ? null : "/prenota/#orario";
  })
);
