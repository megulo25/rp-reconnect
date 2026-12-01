// Partner cards used on the Partners page (carousel + directory band).
// The list itself lives in src/content/partners.json (editable in the admin).
import content from '../content/partners.json';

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

export const partners: Partner[] = content.partners;
