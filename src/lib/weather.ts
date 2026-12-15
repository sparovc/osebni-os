/** WMO weather codes (Open-Meteo) in Slovene. */
export function weatherText(code: number): string {
  if (code === 0) return "jasno";
  if (code <= 2) return "delno oblačno";
  if (code === 3) return "oblačno";
  if (code <= 48) return "megla";
  if (code <= 57) return "rosenje";
  if (code <= 67) return "dež";
  if (code <= 77) return "sneg";
  if (code <= 82) return "plohe";
  if (code <= 86) return "snežne plohe";
  return "nevihte";
}
