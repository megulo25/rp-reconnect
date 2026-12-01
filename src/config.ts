// Site-wide settings. Edit these values instead of hunting through pages.

import content from './content/site.json';

export const site = {
  name: 'Renascence Project',
  shortName: 'RP Reconnect',
  description: content.description,
  foundedYear: 2019,
};

// Where the admin (see admin/README.md) is deployed, e.g.
// 'https://rp-admin.<your-subdomain>.workers.dev'. /admin/ on the site
// forwards there. Leave empty until the admin is deployed.
export const adminUrl = 'https://rp-admin.meguloabebe.workers.dev';

// GitHub Pages only serves static files, so forms post to a hosted form
// service. Create a free form at https://formspree.io (or any service that
// accepts a POST and returns JSON) and paste each endpoint below, e.g.
// 'https://formspree.io/f/abcdwxyz'. Several forms can share one endpoint.
// While an endpoint is empty, that form shows a "not set up yet" message.
export const formEndpoints = {
  contact: '',
  volunteer: '',
  newsletter: '',
  question: '',
};
