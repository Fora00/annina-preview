/**
 * The entrance. A device signs in once, online, with an account that is also in `staff`; from then on
 * it is remembered here and the app never asks the network again: an expired session, no signal or a
 * paused Supabase project must not keep her from her records. "Esci" forgets the device, not the data.
 * AppLayout's inline script does the check on every page. It stops people, not someone with developer
 * tools: what protects the records is that they exist only on her iPad, behind its own passcode.
 */
import { supabase } from "./supabase";

const KEY = "baubau-access";

/** Signed in → is it one of ours? Remembers the device if so; otherwise signs out and says why. */
export async function admit(): Promise<void> {
  const { data, error } = await supabase.from("staff").select("email").limit(1);
  if (error) throw new Error("Non riesco a controllare l'accesso. Serve internet solo adesso: riprova tra poco.");
  if (data.length === 0) {
    await supabase.auth.signOut({ scope: "local" });
    throw new Error("Questo indirizzo non ha accesso all'app.");
  }
  localStorage.setItem(KEY, new Date().toISOString());
}

export async function leave(): Promise<void> {
  localStorage.removeItem(KEY);
  await supabase.auth.signOut({ scope: "local" }).catch(() => {}); // offline: the device is forgotten anyway
}
