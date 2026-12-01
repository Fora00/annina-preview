// The iCalendar (RFC 5545) feed of her appointments. Pure: no Deno, no Node, no
// network, so the edge function and the local mock build the SAME file and one
// test (test/ics-feed.test.mjs) covers both.
//
// Privacy: a feed is cached by Google/Apple on THEIR servers, so it carries the
// dog's name and the owner's name only — never health notes, never the notes
// field (which may hold them), never a phone number.

export interface FeedAppointment {
  id: string;
  title: string;
  starts_at: string;
  duration_min: number;
  dog_name?: string | null;
  owner_name?: string | null;
}

export interface FeedOptions {
  calendarName: string;
  /** Appears in PRODID. */
  productName: string;
  /** Host part of every UID: `<id>@<host>`. */
  host: string;
  timezone: string;
  /** DTSTAMP; fixed in tests. */
  stamp?: Date;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** 20261110T090000Z */
export function icsUtc(d: Date): string {
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
}

/** Text values: backslash, semicolon, comma and newlines are escaped (RFC 5545 §3.3.11). */
export function icsEscape(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/** Lines over 75 octets are folded with CRLF + one space (§3.1), never inside a multi-byte character. */
export function icsFold(line: string): string {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const out: string[] = [];
  let cur = "";
  for (const ch of line) {
    const limit = out.length === 0 ? 75 : 74;
    if (enc.encode(cur + ch).length > limit) {
      out.push(cur);
      cur = ch;
    } else cur += ch;
  }
  out.push(cur);
  return out.join("\r\n ");
}

export function appointmentSummary(a: FeedAppointment): string {
  const dog = a.dog_name?.trim();
  if (!dog) return a.title;
  const owner = a.owner_name?.trim();
  return owner ? `${dog} (${owner})` : dog;
}

export function buildFeed(rows: FeedAppointment[], o: FeedOptions): string {
  const stamp = icsUtc(o.stamp ?? new Date());
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:-//${icsEscape(o.productName)}//IT`,
    "CALSCALE:GREGORIAN",
    `X-WR-CALNAME:${icsEscape(o.calendarName)}`,
    `X-WR-TIMEZONE:${o.timezone}`,
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
    "X-PUBLISHED-TTL:PT1H",
  ];
  for (const r of rows) {
    const start = new Date(r.starts_at);
    const end = new Date(start.getTime() + r.duration_min * 60_000);
    lines.push(
      "BEGIN:VEVENT",
      `UID:${r.id}@${o.host}`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${icsUtc(start)}`,
      `DTEND:${icsUtc(end)}`,
      `SUMMARY:${icsEscape(appointmentSummary(r))}`,
      "STATUS:CONFIRMED",
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.map(icsFold).join("\r\n") + "\r\n";
}

export interface InviteOptions {
  productName: string;
  host: string;
  stamp?: Date;
}

export interface Invite {
  /** Stable: sending the same invitation twice must not create two events. */
  uid: string;
  title: string;
  starts_at: string;
  duration_min: number;
  description?: string;
  location?: string;
}

/**
 * ONE event as a file to attach to an email ("add to my calendar"). Not a feed:
 * no subscription headers, METHOD:PUBLISH so a mail app offers to add it rather
 * than to answer an invitation nobody asked for.
 */
export function buildInvite(e: Invite, o: InviteOptions): string {
  const start = new Date(e.starts_at);
  const end = new Date(start.getTime() + e.duration_min * 60_000);
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:-//${icsEscape(o.productName)}//IT`,
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${e.uid}@${o.host}`,
    `DTSTAMP:${icsUtc(o.stamp ?? new Date())}`,
    `DTSTART:${icsUtc(start)}`,
    `DTEND:${icsUtc(end)}`,
    `SUMMARY:${icsEscape(e.title)}`,
    ...(e.description ? [`DESCRIPTION:${icsEscape(e.description)}`] : []),
    ...(e.location ? [`LOCATION:${icsEscape(e.location)}`] : []),
    "STATUS:CONFIRMED",
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.map(icsFold).join("\r\n") + "\r\n";
}
