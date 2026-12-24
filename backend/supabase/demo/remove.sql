-- Removes the demo data of load.sql, and ONLY that.
-- What marks it: an email at demo.baubaubarber.example. `.example` can never be a real domain,
-- so no real client can match. Covers what is made FROM the demo too: accepting the demo request
-- creates an owner with that email, a dog and an appointment.
-- Not covered: the record of a demo dog whose owner's email was changed to another domain; a booking somebody sent from the site with their own email while trying it.
begin;
create temporary table demo_owners on commit drop as
  select id from public.owners where email like '%@demo.baubaubarber.example';
create temporary table demo_dogs on commit drop as
  select id from public.dogs where owner_id in (select id from demo_owners);
delete from public.appointments where dog_id in (select id from demo_dogs);
delete from public.dogs where id in (select id from demo_dogs);      -- visits and consents go with the dog
delete from public.owners where id in (select id from demo_owners);
delete from public.inbox                                             -- its emails go with the request
  where payload->>'email' like '%@demo.baubaubarber.example'
     or payload->>'owner_email' like '%@demo.baubaubarber.example'
     or payload->>'contatto_originale_email' like '%@demo.baubaubarber.example'; -- corrected in the app
-- A price row she made real no longer says "(demo)", and stays.
delete from public.listino where esempio like '%(demo)%';
commit;
