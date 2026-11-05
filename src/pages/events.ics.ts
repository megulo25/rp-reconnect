import type { APIRoute } from 'astro';
import { events } from '../data/events';
import { toICS } from '../lib/ics';

export const GET: APIRoute = () =>
  new Response(toICS(events, 'Renascence Project Events'), {
    headers: { 'Content-Type': 'text/calendar; charset=utf-8' },
  });
