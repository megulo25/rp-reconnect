// Add events here; the Events page and the calendar feed (/events.ics) are
// generated from this list. Past events drop off the page automatically.
//
// Example:
// {
//   title: 'Love Your Wetlands Day',
//   start: '2027-02-06T09:00:00-08:00',
//   end: '2027-02-06T13:00:00-08:00',
//   location: 'Kendall-Frost Marsh Reserve, San Diego, CA',
//   description: 'Tule boat building and wetland restoration with the community.',
//   link: 'https://www.sandiegobirdalliance.org/',
// },

export type RPEvent = {
  title: string;
  start: string; // ISO 8601 with offset
  end?: string;
  location?: string;
  description?: string;
  link?: string;
};

export const events: RPEvent[] = [];
