-- Demo data to try the app with: 3 invented dogs, one appointment today, one tomorrow, one
-- waiting request. Every name says "(demo)", the phone numbers cannot exist.
-- Run remove.sql FIRST if it was loaded before: "today" is the day this runs.
begin;
insert into public.owners (id, name, phone, email, notes) values
  ('de300000-0000-4000-8000-000000000001', 'Carla (demo)', '000 000 0001', 'carla@demo.baubaubarber.example', 'Dati finti, solo per provare.'),
  ('de300000-0000-4000-8000-000000000002', 'Piero (demo)', '000 000 0002', 'piero@demo.baubaubarber.example', 'Dati finti, solo per provare.');

insert into public.dogs (id, owner_id, name, breed, birth_year, weight_kg, coat, health_notes, allergies, behaviour, products, frequency) values
  ('de300000-0000-4000-8000-000000000011', 'de300000-0000-4000-8000-000000000001', 'Birillo (demo)', 'Labrador Retriever', 2019, 32, 'corto, perde molto pelo',
   'Pelle sensibile, si arrossa sulla pancia.', null, 'Tranquillo, ma il phon non gli piace.', 'Shampoo dermatologico', 'ogni 2-3 mesi'),
  ('de300000-0000-4000-8000-000000000012', 'de300000-0000-4000-8000-000000000001', 'Nuvola (demo)', 'Barboncino', 2022, 6, 'riccio', null, null, 'Vivace.', null, 'ogni mese'),
  ('de300000-0000-4000-8000-000000000013', 'de300000-0000-4000-8000-000000000002', 'Otto (demo)', 'Pastore Tedesco', 2014, 30, 'lungo',
   'Anziano: soffio al cuore, artrosi alle anche. Fare delle pause.', 'Pollo', 'Buono, si stanca presto.', null, null);

insert into public.consents (dog_id, signed_name, text_version, source) values
  ('de300000-0000-4000-8000-000000000011', 'Carla (demo)', 'carta', 'paper');

insert into public.visits (dog_id, visited_on, service, products_used, notes) values
  ('de300000-0000-4000-8000-000000000011', (now() at time zone 'Europe/Rome')::date - 80, 'Bagno e asciugatura', 'Shampoo dermatologico', 'Pelle un po'' arrossata: phon tiepido, a distanza.');

insert into public.appointments (dog_id, title, starts_at, duration_min, notes) values
  ('de300000-0000-4000-8000-000000000011', 'Birillo (demo)', ((now() at time zone 'Europe/Rome')::date + time '16:00') at time zone 'Europe/Rome', 90, 'Bagno completo'),
  ('de300000-0000-4000-8000-000000000013', 'Otto (demo)', ((now() at time zone 'Europe/Rome')::date + 1 + time '10:00') at time zone 'Europe/Rome', 120, null);

insert into public.inbox (kind, payload) values ('booking', jsonb_build_object(
  'nome', 'Giulia (demo)', 'telefono', '000 000 0003', 'email', 'giulia@demo.baubaubarber.example',
  'cane', 'Pepe (demo)', 'razza', 'Chihuahua', 'razza_id', 'chihuahua', 'servizio', 'Bagno',
  'giorni', 'Un pomeriggio della prossima settimana', 'messaggio', 'È la prima volta, è un po'' timido.'));

-- Prices to look at in Altro → Prezzi and on the site (after its next build).
insert into public.listino (taglia, esempio, prezzo_cents, ordine) values
  ('Taglia piccola', 'fino a 10 kg (demo)', 3000, 0),
  ('Taglia media', '10–25 kg (demo)', 4000, 1),
  ('Taglia grande', 'oltre 25 kg (demo)', 5000, 2);
commit;
