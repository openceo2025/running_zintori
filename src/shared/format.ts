import type { Lang } from './types.ts';

export function formatArea(km2: number, lang: Lang): string {
  if (km2 >= 0.01) return `${km2.toLocaleString(lang, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} km²`;
  return `${Math.round(km2 * 1e6).toLocaleString(lang)} m²`;
}

export function formatKm(km: number, lang: Lang, digits = 2): string {
  return `${km.toLocaleString(lang, { minimumFractionDigits: digits, maximumFractionDigits: digits })} km`;
}
