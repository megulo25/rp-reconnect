export type NavItem = { label: string; href?: string; children?: { label: string; href: string }[] };

export const nav: NavItem[] = [
  { label: 'Home', href: '/' },
  {
    label: 'About Us',
    children: [
      { label: 'Our Mission', href: '/our-mission/' },
      { label: 'Meet Our Founders', href: '/meet-our-founders/' },
      { label: 'Contact Us', href: '/contact-us/' },
    ],
  },
  {
    label: 'Our Work',
    children: [
      { label: 'Programs', href: '/programs/' },
      { label: 'Partners', href: '/partners/' },
    ],
  },
  {
    label: 'Get Involved',
    children: [
      { label: 'Events', href: '/events/' },
      { label: 'Volunteer', href: '/volunteer/' },
      { label: 'Newsletter Sign-Up', href: '/newsletter-sign-up/' },
    ],
  },
];

export const insightsNav = [
  { label: 'All Articles', href: '/insights/all-articles/' },
  { label: 'Teachings', href: '/insights/teachings/' },
  { label: 'Submit', href: '/insights/submit/' },
];
