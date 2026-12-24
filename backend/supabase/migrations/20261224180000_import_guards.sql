-- Migration 4: turning a request into records is safe against two calls at once, and a typo in
-- the public form no longer makes a first-visit form impossible to import.
--
--   * `for update` locks the request row: a second "Accetta" (double tap, second device) waits,
--     then finds it handled and stops, instead of making a second owner, dog and appointment.
--   * A birth year outside 1990..2100 or a weight of 0 becomes empty, like any other junk.
--
-- Same signatures as migration 1, so the app works before and after. Idempotent.

create or replace function import_intake(p_inbox_id uuid) returns uuid
language plpgsql as $$
declare
  i   inbox%rowtype;
  v_owner uuid;
  v_dog   uuid;
begin
  select * into i from inbox where id = p_inbox_id and kind = 'intake' and not handled
    for update;
  if not found then
    raise exception 'richiesta non trovata o già gestita';
  end if;

  insert into owners (name, phone, email)
  values (i.payload->>'owner_name', nullif(i.payload->>'owner_phone', ''), nullif(i.payload->>'owner_email', ''))
  returning id into v_owner;

  insert into dogs (owner_id, name, breed, birth_year, weight_kg, coat, health_notes, allergies, behaviour)
  values (
    v_owner,
    i.payload->>'dog_name',
    nullif(i.payload->>'breed', ''),
    -- Same limits as the table: a value outside them is left empty, not an error.
    case when i.payload->>'birth_year' ~ '^\d{4}$' and i.payload->>'birth_year' between '1990' and '2100'
         then (i.payload->>'birth_year')::int end,
    case when replace(i.payload->>'weight_kg', ',', '.') ~ '^\d{1,3}(\.\d)?$'
         then nullif(replace(i.payload->>'weight_kg', ',', '.')::numeric, 0) end,
    nullif(i.payload->>'coat', ''),
    nullif(i.payload->>'health_notes', ''),
    nullif(i.payload->>'allergies', ''),
    nullif(i.payload->>'behaviour', '')
  ) returning id into v_dog;

  insert into consents (dog_id, signed_name, text_version, source, signed_at)
  values (v_dog, i.payload->>'signed_name', i.payload->>'consent_version', 'form', i.created_at);

  update inbox set handled = true, outcome = 'accepted' where id = p_inbox_id;
  return v_dog;
end $$;

create or replace function import_booking(
  p_inbox_id    uuid,
  p_dog_id      uuid default null,
  p_starts_at   timestamptz default null,
  p_duration_min int default 90
) returns uuid
language plpgsql as $$
declare
  i       inbox%rowtype;
  v_owner uuid;
  v_dog   uuid := p_dog_id;
begin
  select * into i from inbox where id = p_inbox_id and kind = 'booking' and not handled
    for update;
  if not found then
    raise exception 'richiesta non trovata o già gestita';
  end if;

  if v_dog is null then
    insert into owners (name, phone, email)
    values (i.payload->>'nome', nullif(i.payload->>'telefono', ''), nullif(i.payload->>'email', ''))
    returning id into v_owner;

    insert into dogs (owner_id, name, breed)
    values (v_owner, i.payload->>'cane', nullif(i.payload->>'razza', ''))
    returning id into v_dog;
  end if;

  if p_starts_at is not null then
    insert into appointments (dog_id, title, starts_at, duration_min, notes)
    values (
      v_dog, i.payload->>'cane', p_starts_at, p_duration_min,
      nullif(concat_ws(E'\n', nullif(i.payload->>'servizio', ''), nullif(i.payload->>'messaggio', '')), '')
    );
  end if;

  update inbox set handled = true, outcome = 'accepted' where id = p_inbox_id;
  return v_dog;
end $$;
