// Events live in src/content/events.json (editable in the admin). The Events
// page and the calendar feed (/events.ics) are generated from that list, and
// past events drop off the page automatically.
//
// Example entry:
// {
//   "title": "Love Your Wetlands Day",
//   "start": "2027-02-06T09:00:00-08:00",
//   "end": "2027-02-06T13:00:00-08:00",
//   "location": "Kendall-Frost Marsh Reserve, San Diego, CA",
//   "description": "Tule boat building and wetland restoration with the community.",
//   "link": "https://www.sandiegobirdalliance.org/"
// }
import content from '../content/events.json';

export type RPEvent = {
  title: string;
  start: string; // ISO 8601 with offset
  end?: string;
  location?: string;
  description?: string;
  link?: string;
};

// Blank optional fields (left empty in the admin) count as absent.
export const events: RPEvent[] = (content.events as Record<string, string>[])
  .filter((e) => e.title && e.start)
  .map((e) => Object.fromEntries(Object.entries(e).filter(([, v]) => v !== '')) as RPEvent);
