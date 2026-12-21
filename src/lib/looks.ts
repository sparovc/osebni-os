/**
 * Looks: the site's styles (colours, type, card shapes). Each has a light and a dark version; the mode
 * follows the device unless the user picks one. Kept per device in localStorage, applied before paint.
 */

export type LookId = "classic" | "chrome" | "zine" | "street" | "grunge" | "collage";
export type Mode = "auto" | "light" | "dark";

export type Look = {
  id: LookId;
  name: string;
  blurb: string;
  /** Google Fonts css2 families for this look (Archivo is always loaded). */
  fonts: string | null;
  /** Preview swatches: page, card, main accent, second accent. */
  light: [string, string, string, string];
  dark: [string, string, string, string];
};

export const LOOKS: Look[] = [
  {
    id: "classic",
    name: "Classic",
    blurb: "The first look: cool grey, lime and electric blue.",
    fonts: null,
    light: ["#e9ebef", "#ffffff", "#2433ff", "#d4ff3a"],
    dark: ["#0d0d10", "#18181c", "#d4ff3a", "#2433ff"],
  },
  {
    id: "chrome",
    name: "Y2K chrome",
    blurb: "Silver gloss, periwinkle and lilac, a light that follows your pointer.",
    fonts: "family=Syncopate:wght@400;700&family=Inter:wght@400;500;600;700;800",
    light: ["#e4e8ef", "#ffffff", "#2433ff", "#c9b8ff"],
    dark: ["#0e1016", "#1a1d25", "#8b95ff", "#c9b8ff"],
  },
  {
    id: "zine",
    name: "90s skate zine",
    blurb: "Paper, thick black lines, tape labels and stickers you press in.",
    fonts: "family=Archivo+Black&family=Special+Elite",
    light: ["#efe9dc", "#fffdf7", "#d62828", "#ffd400"],
    dark: ["#15140f", "#201e18", "#ff5a4f", "#ffd400"],
  },
  {
    id: "street",
    name: "Streetwear",
    blurb: "A black and white lookbook: numbered sections, mono labels, one red accent.",
    fonts: "family=Inter+Tight:wght@400;500;600;700;800;900&family=IBM+Plex+Mono:wght@400;500;600;700",
    light: ["#f2f2ef", "#ffffff", "#d0101b", "#0a0a0a"],
    dark: ["#0a0a0a", "#131313", "#ff4136", "#f2f2ef"],
  },
  {
    id: "grunge",
    name: "Grunge",
    blurb: "A photocopied flyer: toner black, typewriter text, tape, acid green and rust.",
    fonts: "family=Rubik+Distressed&family=Courier+Prime:wght@400;700",
    light: ["#d9d6cc", "#e9e7e0", "#121211", "#b5f227"],
    dark: ["#0c0c0b", "#161614", "#b5f227", "#ff6a3d"],
  },
  {
    id: "collage",
    name: "Collage",
    blurb: "Clippings from newspapers and magazines: cut-out headlines, a ransom-note clock, tape and a red pen.",
    fonts: "family=Playfair+Display:ital,wght@0,900;1,900&family=Oswald:wght@400;500;600&family=Newsreader:opsz,wght@6..72,400;6..72,500;6..72,600",
    light: ["#dcd8ce", "#f6f3ec", "#141414", "#c3201a"],
    dark: ["#171614", "#24221f", "#ece6d8", "#ff6150"],
  },
];

export const MODES: { id: Mode; label: string }[] = [
  { id: "auto", label: "Auto" },
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
];

export const isLook = (v: unknown): v is LookId => LOOKS.some((l) => l.id === v);
export const isMode = (v: unknown): v is Mode => MODES.some((m) => m.id === v);
export const fontHref = (families: string) => `https://fonts.googleapis.com/css2?${families}&display=swap`;

/** Runs in <head> before the page paints, so a saved look never flashes the default first. */
export const LOOK_BOOT = `(function(){try{var d=document.documentElement,s=localStorage,F=${JSON.stringify(
  Object.fromEntries(LOOKS.map((l) => [l.id, l.fonts ? fontHref(l.fonts) : ""])),
)},l=s.getItem("oos-look"),m=s.getItem("oos-mode");if(!(l in F))l="classic";if(m!=="light"&&m!=="dark")m="auto";d.dataset.look=l;d.dataset.mode=m;if(F[l]){var k=document.createElement("link");k.rel="stylesheet";k.id="look-fonts";k.href=F[l];document.head.appendChild(k)}addEventListener("DOMContentLoaded",function(){var c=getComputedStyle(document.body).backgroundColor;document.querySelectorAll('meta[name="theme-color"]').forEach(function(t){t.setAttribute("content",c)})})}catch(e){}})();`;

export function currentLook(): { look: LookId; mode: Mode } {
  const d = typeof document === "undefined" ? null : document.documentElement;
  return { look: isLook(d?.dataset.look) ? d!.dataset.look : "classic", mode: isMode(d?.dataset.mode) ? d!.dataset.mode : "auto" };
}

/** A look colour as the browser resolved it, for code that can't take CSS variables (map markers). */
export function cssColor(name: string, fallback: string) {
  if (typeof document === "undefined" || !document.body) return fallback;
  // Resolved through an element, so light-dark() and var() chains come back as a plain rgb().
  const el = document.createElement("i");
  el.style.color = `var(${name}, ${fallback})`;
  document.body.appendChild(el);
  const c = getComputedStyle(el).color;
  el.remove();
  return c || fallback;
}

/** Whether the page shows its dark version now: Dark picked, or Auto on a dark device. */
export function darkNow() {
  const m = document.documentElement.dataset.mode;
  return m === "dark" || (m !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
}

/**
 * Switches the look and mode, saves them on this device and loads the look's fonts. With `from` (the
 * clicked control), the new look spreads out from there like ink, where the browser can and motion is on.
 */
export function applyLook(look: LookId, mode: Mode, from?: { x: number; y: number }) {
  const d = document.documentElement;
  const run = () => {
    d.dataset.look = look;
    d.dataset.mode = mode;
    try {
      localStorage.setItem("oos-look", look);
      localStorage.setItem("oos-mode", mode);
    } catch {
      // private mode: the look still changes for this visit
    }
    const fonts = LOOKS.find((l) => l.id === look)?.fonts;
    let link = document.getElementById("look-fonts") as HTMLLinkElement | null;
    if (fonts) {
      if (!link) {
        link = document.createElement("link");
        link.rel = "stylesheet";
        link.id = "look-fonts";
        document.head.appendChild(link);
      }
      if (link.href !== fontHref(fonts)) link.href = fontHref(fonts);
    } else link?.remove();
    const bg = getComputedStyle(document.body).backgroundColor;
    document.querySelectorAll('meta[name="theme-color"]').forEach((t) => t.setAttribute("content", bg));
  };
  const start = (document as Document & { startViewTransition?: (cb: () => void) => { ready: Promise<void> } }).startViewTransition;
  if (!from || !start || matchMedia("(prefers-reduced-motion: reduce)").matches) return run();
  const r = Math.hypot(Math.max(from.x, innerWidth - from.x), Math.max(from.y, innerHeight - from.y));
  start
    .call(document, run)
    .ready.then(() =>
      d.animate(
        { clipPath: [`circle(0px at ${from.x}px ${from.y}px)`, `circle(${r}px at ${from.x}px ${from.y}px)`] },
        { duration: 560, easing: "cubic-bezier(.3,.7,.2,1)", pseudoElement: "::view-transition-new(root)" },
      ),
    )
    .catch(() => {});
}
