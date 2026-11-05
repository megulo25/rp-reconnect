// Partner cards used on the Partners page (carousel + directory band).

export type Partner = {
  name: string;
  program: string;
  blurb: string;
  logo: string;
  photo: string;
  website: string;
  phone?: string;
  map?: string;
};

export const partners: Partner[] = [
  {
    name: 'San Diego Bird Alliance',
    program: 'Cultural Conservation & Competency Training',
    blurb:
      'We are excited to share our collaborations with the San Diego Bird Alliance as we provide guidance of Traditional Ecological Knowledge (TEK) systems within their wetland restoration efforts. Click to read about our initiatives!',
    logo: 'JHe7UXyE1Yo4lDu7wolCpO7ha1cfpAVCqlFhIIEV.png',
    photo: 'qtq80-R1TFt2.jpeg',
    website: 'https://www.sandiegobirdalliance.org/',
    phone: '(858) 273-7800',
    map: 'https://www.google.com/maps/dir//4010+Morena+Blvd,+San+Diego,+CA+92117',
  },
  {
    name: 'Kumeyaay Community College',
    program: 'Community Through Indigenous Collaboration',
    blurb:
      'As a community-led organization, our primary objective is to ensure that community members are informed and actively involved in all projects and that access is open to all community members that want to participate. Click below to read more!',
    logo: 'unnamed-3.png',
    photo: 'qtq80-1PqzTi.jpeg',
    website: 'http://kumeyaaycommunitycollege.com/',
    phone: '(619) 445-6917',
    map: 'https://www.google.com/maps/place/910+Willow+Glen+Dr,+El+Cajon,+CA+92019',
  },
  {
    name: 'San Diego Canyonlands',
    program: 'Ethnoecology & Conservation',
    blurb:
      'We are happy to partner with San Diego Canyonlands to blend Kumeyaay Traditional Ecological Knowledge (KTEK) with contemporary conservation practices, creating a new model for land management. Click below to read more!',
    logo: 'SanDiegoCanyonlandsLogo.webp',
    photo: 'qtq80-2kkgZY.jpeg',
    website: 'https://www.sdcanyonlands.org/',
    phone: '(619) 546-7707',
    map: 'https://www.google.com/maps/place/San+Diego+Canyonlands/@32.7220514,-117.0845869,17z',
  },
  {
    name: 'Balboa Park Cultural Partnership',
    program: 'Education & Community Collaboration',
    blurb:
      'We partner with Balboa Park museums to consult and educate on Kumeyaay perspectives in order to guide collaboration rooted in reciprocity. Click to read more about our efforts!',
    logo: 'balboa-park-cultural-partnership.png',
    photo: 'qtq80-X8IekF.jpeg',
    website: 'https://www.bacc.org/',
    phone: '(619) 236-9702',
    map: 'https://www.google.com/maps/place/Balboa+Art+Conservation+Center/@32.73111,-117.1511948,17z',
  },
  {
    name: 'San Diego Coastkeeper',
    program: 'Ethnoecology & Conservation',
    blurb:
      'We partner with San Diego Coastkeeper to inform water and wetlands restoration by bringing a cultural perspective to existing and new projects with the long-term goal of sustainable relationships and community access. Click to read more!',
    logo: 'unnamed-1.png',
    photo: 'qtq80-ydUhNJ.jpeg',
    website: 'https://www.sdcoastkeeper.org/',
    phone: '(619) 609-0860',
    map: 'https://www.google.com/maps/dir//8305+Vickers+St+Suite+209,+San+Diego,+CA+92111',
  },
  {
    name: 'Museum of Us',
    program: 'Cultural Competency',
    blurb:
      'We are happy to partner with the Museum of Us to provide cultural competency trainings, specifically educating staff on Kumeyaay perspectives and how the community wishes to be seen and represented. This work helps build a foundation for long-term collaboration and inclusivity. Read more to learn about our trainings!',
    logo: 'unnamed.png',
    photo: 'aead607a-c51a-4a3f-965d-3cf59373c04e-scaled.jpg',
    website: 'https://museumofus.org/',
    map: 'https://www.google.com/maps/search/?api=1&query=Museum+of+Us+San+Diego',
  },
];
