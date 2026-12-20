/** Colours per kind of SPIN call-out, shared by the list and the map. */
export const SPIN_COLOR: Record<string, string> = {
  Fire: "#e5243b",
  "Road accident": "#ff7a00",
  "Technical help": "#2f6bff",
  "Hazardous substances": "#7a3cff",
};
export const spinColor = (type: string) => SPIN_COLOR[type] ?? "#8a90a0";
