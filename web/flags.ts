// Country flags for company headquarters (#90). The HQ comes from Wikidata as a country name;
// a flag is the emoji built from the country's two-letter code. Where the system font has no
// flag glyphs (Windows), the browser shows the two letters instead, which still reads fine.

import { h } from './dom.ts';
import type { Headquarters } from './types.ts';

const ISO: Record<string, string> = {
  'Argentina': 'AR', 'Australia': 'AU', 'Austria': 'AT', 'Belgium': 'BE', 'Brazil': 'BR', 'Bulgaria': 'BG',
  'Canada': 'CA', 'Chile': 'CL', 'Colombia': 'CO', 'Croatia': 'HR', 'Cyprus': 'CY', 'Czech Republic': 'CZ', 'Czechia': 'CZ',
  'Denmark': 'DK', 'Egypt': 'EG', 'Estonia': 'EE', 'Finland': 'FI', 'France': 'FR', 'Germany': 'DE', 'Greece': 'GR',
  'Hong Kong': 'HK', 'Hungary': 'HU', 'Iceland': 'IS', 'India': 'IN', 'Indonesia': 'ID', 'Ireland': 'IE', 'Israel': 'IL',
  'Italy': 'IT', 'Japan': 'JP', 'Kenya': 'KE', 'Latvia': 'LV', 'Lithuania': 'LT', 'Luxembourg': 'LU', 'Malaysia': 'MY',
  'Malta': 'MT', 'Mexico': 'MX', 'Netherlands': 'NL', 'Kingdom of the Netherlands': 'NL', 'New Zealand': 'NZ', 'Nigeria': 'NG',
  'Norway': 'NO', 'Pakistan': 'PK', "People's Republic of China": 'CN', 'China': 'CN', 'Peru': 'PE', 'Philippines': 'PH',
  'Poland': 'PL', 'Portugal': 'PT', 'Romania': 'RO', 'Serbia': 'RS', 'Singapore': 'SG', 'Slovakia': 'SK', 'Slovenia': 'SI',
  'South Africa': 'ZA', 'South Korea': 'KR', 'Spain': 'ES', 'Sweden': 'SE', 'Switzerland': 'CH', 'Taiwan': 'TW',
  'Thailand': 'TH', 'Turkey': 'TR', 'Ukraine': 'UA', 'United Arab Emirates': 'AE', 'United Kingdom': 'GB',
  'United States': 'US', 'United States of America': 'US', 'Uruguay': 'UY', 'Vietnam': 'VN',
};

export const isoOf = (country: string): string | null => ISO[country] ?? null;

/** The flag emoji for a two-letter code, or '' for an unknown country. */
export function flagEmoji(country: string): string {
  const iso = isoOf(country);
  return iso ? String.fromCodePoint(...[...iso].map((ch) => 0x1F1E6 + ch.charCodeAt(0) - 65)) : '';
}

/** A small flag for a company's HQ, or null when the HQ or its country is not known. */
export function flagEl(hq: Headquarters | null | undefined) {
  const f = hq?.country ? flagEmoji(hq.country) : '';
  if (!hq || !f) return null;
  return h('span', { class: 'cflag', role: 'img', 'aria-label': `Headquarters: ${hq.country}`, title: `Headquarters: ${[hq.city, hq.country].filter(Boolean).join(', ')}` }, f);
}
