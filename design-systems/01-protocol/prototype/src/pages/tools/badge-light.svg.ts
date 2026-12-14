import type { APIRoute } from 'astro';
import { badgeResponse } from './badge.svg.ts';

export const prerender = true;

const platinum = {
  top: '#FFFFFF', bottom: '#F6F7F9', border: '#DCDFE6',
  tileTop: '#22262F', tileBottom: '#16181D', tileBorder: '#16181D',
  kicker: '#646973', wordmark: '#181A1F', divider: '#DCDFE6',
  edge: '<path d="M4 48a12 12 0 0 0 8.5 3.5h191A12 12 0 0 0 212 48" stroke="#D0D4DD"/>',
};

export const GET: APIRoute = () => badgeResponse(platinum);
