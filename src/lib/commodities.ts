/**
 * Commodities as Yahoo Finance futures symbols (front month), shared by the Finance heatmap, the watchlist
 * and the portfolio. Prices are per the unit shown; grains, coffee, sugar and cotton are quoted in US cents.
 */
export type Commodity = {
  symbol: string;
  name: string;
  group: "Energy" | "Precious metals" | "Industrial metals" | "Farm";
  unit: string;
  /** Precious metals can also be entered in grams; the price is per troy ounce. */
  metal?: boolean;
};

export const TROY_OUNCE_G = 31.1034768;

export const COMMODITIES: Commodity[] = [
  { symbol: "BZ=F", name: "Brent oil", group: "Energy", unit: "barrel" },
  { symbol: "CL=F", name: "WTI oil", group: "Energy", unit: "barrel" },
  { symbol: "NG=F", name: "US natural gas", group: "Energy", unit: "MMBtu" },
  { symbol: "TTF=F", name: "EU gas (TTF)", group: "Energy", unit: "MWh" },
  { symbol: "RB=F", name: "Gasoline", group: "Energy", unit: "gallon" },
  { symbol: "HO=F", name: "Heating oil", group: "Energy", unit: "gallon" },
  { symbol: "GC=F", name: "Gold", group: "Precious metals", unit: "troy oz", metal: true },
  { symbol: "SI=F", name: "Silver", group: "Precious metals", unit: "troy oz", metal: true },
  { symbol: "PL=F", name: "Platinum", group: "Precious metals", unit: "troy oz", metal: true },
  { symbol: "PA=F", name: "Palladium", group: "Precious metals", unit: "troy oz", metal: true },
  { symbol: "HG=F", name: "Copper", group: "Industrial metals", unit: "lb" },
  { symbol: "ALI=F", name: "Aluminium", group: "Industrial metals", unit: "tonne" },
  { symbol: "ZW=F", name: "Wheat", group: "Farm", unit: "bushel" },
  { symbol: "ZC=F", name: "Corn", group: "Farm", unit: "bushel" },
  { symbol: "ZS=F", name: "Soybeans", group: "Farm", unit: "bushel" },
  { symbol: "KC=F", name: "Coffee", group: "Farm", unit: "lb" },
  { symbol: "CC=F", name: "Cocoa", group: "Farm", unit: "tonne" },
  { symbol: "SB=F", name: "Sugar", group: "Farm", unit: "lb" },
];

export const commodity = (symbol: string) =>
  COMMODITIES.find((c) => c.symbol === symbol);
