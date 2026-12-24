/**
 * hribi.net's numbers for well-known summits ("name;height;number"). hribi.net offers its forecast to other sites
 * as a script with the summit's number in its address; the number also opens the summit's own page there.
 */
import { fold } from "./hills";

const KNOWN = `
Triglav;2864;1|Škrlatica;2740;2|Mangart;2679;4|Jalovec;2645;6|Razor;2601;9|Kanjavec;2569;14|Rogljica;2547;19|Prisank/Prisojnik;2547;18
Dovški križ;2542;22|Kredarica;2541;2990|Rjavina;2532;27|Stenar;2501;33|Špik;2472;43|Planja;2453;423|Kukova špica;2427;402|Križ;2410;257
Cmir;2393;155|Bovški Gamsovec;2392;647|Bavški Grintavec;2347;679|Briceljk;2346;1370|Velika Mojstrovka;2366;386|Mala Mojstrovka;2332;224
Tosc;2275;83|Visoka Ponca;2274;90|Krn;2244;150|Veliki Draški vrh;2243;397|Vernar;2225;1388|Batognica;2164;374|Mali Draški vrh;2132;256
Goličica;2101;2708|Tolminski Kuk;2085;153|Sleme;2077;332|Vrh nad Škrbino;2054;698|Viševnik;2050;77|Jelenk;2049;3479|Velika Baba;2016;675
Debela peč;2014;84|Mahavšček;2008;327|Brda;2008;263|Ablanca;2004;461|Bogatin;1977;326|Lipanski vrh;1974;82|Rodica;1966;310|Mrežce;1965;81
Vogel;1922;588|Rdeči rob;1913;1590|Slemenova špica;1911;240|Šija;1880;463|Črna prst;1844;87|Krasji vrh;1773;605|Luknja;1766;197
Ciprnik;1745;709|Stol;1673;750|Svinjak;1653;419|Matajur;1642;747|Kobla;1498;373
Grintovec;2558;16|Jezerska Kočna;2540;25|Skuta;2532;28|Planjava;2392;80|Ojstrica;2350;146|Brana;2253;96|Turska gora;2251;391
Kalški greben;2224;318|Mrzla gora;2203;433|Storžič;2132;85|Veliki vrh;2110;438|Vrh Korena;1999;316|Kompotela;1989;319|Veliki Zvoh;1971;73
Lanež;1925;1269|Krvavec;1853;1068|Srednji vrh;1853;244|Mali Grintovec;1813;356|Veliki vrh;1742;295|Tolsti vrh;1715;125|Gradišče;1666;169
Dobrča;1634;129|Smrekovec;1577;485|Vivodnik;1508;445|Mala Poljana;1325;208|Potoška gora;1283;497|Kamniški vrh;1259;351
Stol/Veliki Stol/Hochstuhl;2236;53|Vrtača;2181;78|Kepa;2143;97|Košutnikov turn;2133;331|Vajnež;2104;376|Veliki vrh;2088;74|Begunjščica;2060;52
Palec;2026;363|Zelenjak;2024;692|Mali vrh;2017;1123|Košutica;1968;72|Struška;1944;200|Dovška Baba;1891;275|Golica;1835;252|Na Možeh;1784;542
Ajdna;1046;498|Boč;978;543|Donačka gora;884;837|Potoški Stol;2014;480|Svačica;1953;586|Celovška špica;2102;3432|Srednja peč;1920;2815
Altemaver;1678;1310|Porezen;1630;209|Blegoš;1562;176|Jelenk;1107;835|Lubnik;1025;135|Šmarjetna gora;646;126
Tošč;1021;122|Pasja ravan;1020;493|Polhograjska Grmada/Grmada;898;75|Osolnik;858;188|Sveti Jakob;806;119|Grmada;676;451|Šmarna gora;669;117
Veliki Snežnik/Snežnik;1796;127|Veliki Javornik;1268;821|Kucelj;1237;501|Čaven;1185;1210|Krim;1107;178|Slavnik;1028;778|Vremščica;1027;571
Ulovka;801;744|Sveta Gora;681;450|Trstelj;643;868|Sabotin;609;541
Kum;1220;192|Trdinov vrh;1178;735|Mrzlica;1122;678|Mirna gora;1047;475|Lisca;948;766|Črni vrh;1543;519|Velika Kopa;1542;521|Rogla;1517;512`;

let all: { keys: string[]; ele: number; id: number }[] | null = null;
const known = () =>
  (all ??= KNOWN.trim()
    .split(/[|\n]/)
    .map((x) => {
      const [names, ele, id] = x.split(";");
      return { keys: names.split("/").map(fold), ele: +ele, id: +id };
    }));

/** The number of a well-known summit: the same name and a height within 25 m (there are two Stols). */
export function hribiNumber(name: string, ele: number | null): number | null {
  if (ele == null) return null;
  const k = fold(name);
  const [best] = known()
    .filter((p) => p.keys.includes(k) && Math.abs(p.ele - ele) <= 25)
    .sort((a, b) => Math.abs(a.ele - ele) - Math.abs(b.ele - ele));
  return best?.id ?? null;
}

/**
 * The summit's number in what the user pastes: a link to its page, its forecast or a route up it, the code of the
 * forecast for other sites, or just the number. hike.uno and hiking-trail.net are hribi.net in other languages.
 */
export function parseHribi(text: string): number | null {
  const t = text.trim();
  if (/^\d{1,6}$/.test(t)) return +t || null;
  const m =
    t.match(/vreme_hribi_net\/[0-9a-f]{3,8}\/\d+\/(\d{1,6})\//i) ??
    t.match(/vreme_hribi_net_(\d{1,6})\b/i) ??
    t.match(/(?:hribi\.net|hike\.uno|hiking-trail\.net)\/[a-z_]+\/[^/\s"]+\/\d+\/(\d{1,6})\b/i);
  return m ? +m[1] || null : null;
}
