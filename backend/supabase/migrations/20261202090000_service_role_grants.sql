-- Migration 2: the service role's table rights, written out.
--
-- The edge functions (`request`, `intake`, `availability`, `ics`, `send-confirmation`)
-- talk to the database as `service_role`. Migration 1 assumed Supabase grants every new
-- public table to it automatically. A project created with "Grant API access to new tables
-- automatically" OFF (Annina's own account, 2026-12-02) does not: service_role got only
-- TRUNCATE/REFERENCES/TRIGGER, every function answered 500 "unavailable".
--
-- service_role bypasses RLS by design; it is the server side, its key never leaves the
-- functions' environment. Same four verbs as `authenticated`, nothing more.
-- Idempotent: granting twice is harmless.
grant usage on schema public to service_role;
grant select, insert, update, delete on
  staff, owners, dogs, consents, visits,
  appointments, inbox, settings, availability_settings, closures, emails
  to service_role;

-- Tables made by later migrations get the same, so this cannot silently happen again.
alter default privileges in schema public grant select, insert, update, delete on tables to service_role;
