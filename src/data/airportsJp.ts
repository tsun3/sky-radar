import { getLang } from '../i18n';

/**
 * Airports, military airfields and major heliports in Japan. Coordinates,
 * elevations and codes come from OurAirports (https://ourairports.com/data/,
 * public domain); the Japanese names, the kinds, the operators and the coast
 * guard air stations were added for this app.
 */

export type AirportKind = 'civil' | 'base' | 'joint';
export type BaseOperator = 'jasdf' | 'jgsdf' | 'jmsdf' | 'jsdf' | 'usmil';

export interface Airport {
  icao: string;
  iata?: string;
  /** Short Japanese name (羽田, 入間…). */
  ja: string;
  /** Full Japanese name (東京国際空港（羽田）). */
  jaFull: string;
  /** English name. */
  en: string;
  lat: number;
  lon: number;
  elevFt?: number;
  kind: AirportKind;
  /** Military operators of a base or joint airfield. */
  ops: BaseOperator[];
  /** 海上保安庁 air station. */
  jcg: boolean;
  heliport: boolean;
  /** 1 = major airport, 2 = airport or main airfield, 3 = small airfield or heliport. */
  rank: 1 | 2 | 3;
}

type Row = [icao: string, iata: string, ja: string, jaFull: string, en: string, lat: number, lon: number, elevFt: number | null, kind: 'c' | 'b' | 'j', flags: string];

// prettier-ignore
const ROWS: Row[] = [
  ["RJ01", "", "赤坂プレスセンター", "赤坂プレスセンター", "Akasaka Press Center", 35.6633, 139.7256, 97, "b", "3Uh"],
  ["RJ02", "", "ノース・ドック", "横浜ノース・ドック", "North Pier Yokohama", 35.4554, 139.645, 8, "b", "3Uh"],
  ["RJ03", "", "相模補給廠", "相模総合補給廠", "Sagami Depot", 35.5856, 139.3847, 374, "b", "3Uh"],
  ["RJ04", "", "鹿部", "鹿部飛行場", "Shikabe", 42.045, 140.7933, 63, "c", "3"],
  ["RJA2", "", "大利根", "大利根飛行場", "Otone", 35.8594, 140.2412, 8, "c", "3"],
  ["RJA3", "", "竜ヶ崎", "竜ヶ崎飛行場", "Ryugasaki", 35.9063, 140.2422, null, "c", "3"],
  ["RJAA", "NRT", "成田", "成田国際空港", "Narita", 35.7686, 140.3887, 141, "c", "1"],
  ["RJAF", "MMJ", "松本", "", "Shinshu-Matsumoto", 36.1668, 137.923, 2182, "c", "2"],
  ["RJAH", "IBR", "茨城", "茨城空港（百里飛行場）", "Ibaraki", 36.1815, 140.4144, 105, "j", "1A"],
  ["RJAK", "", "霞ヶ浦", "霞ヶ浦駐屯地", "Kasumigaura", 36.0347, 140.193, 92, "b", "3G"],
  ["RJAM", "MUS", "南鳥島", "南鳥島航空基地", "Minami Torishima", 24.2897, 153.979, 22, "b", "3M"],
  ["RJAN", "", "新島", "", "Niijima", 34.3694, 139.269, 92, "c", "3"],
  ["RJAO", "", "父島", "父島基地", "Chichijima", 27.0902, 142.192, null, "b", "3M"],
  ["RJAW", "IWO", "硫黄島", "硫黄島航空基地", "Ioto", 24.7842, 141.3226, 384, "b", "2M"],
  ["RJAZ", "", "神津島", "", "Kozushima", 34.19, 139.134, 452, "c", "3"],
  ["RJBB", "KIX", "関西", "関西国際空港", "Kansai", 34.4273, 135.244, 26, "c", "1g"],
  ["RJBD", "SHM", "南紀白浜", "", "Nanki Shirahama", 33.6622, 135.364, 298, "c", "2"],
  ["RJBE", "UKB", "神戸", "", "Kobe", 34.6328, 135.224, 22, "c", "1"],
  ["RJBH", "HIW", "広島ヘリポート", "広島ヘリポート", "Hiroshima Heliport", 34.3715, 132.4177, 15, "c", "3h"],
  ["RJBK", "", "岡南", "岡南飛行場", "Kohnan", 34.5908, 133.933, 3, "c", "3"],
  ["RJBM", "", "舞鶴", "舞鶴航空基地", "Maizuru", 35.4904, 135.3772, 16, "b", "3Mh"],
  ["RJBT", "TJH", "但馬", "", "Konotori Tajima", 35.5128, 134.787, 584, "c", "2"],
  ["RJCA", "", "旭川駐屯地", "旭川駐屯地", "Camp Asahikawa", 43.7947, 142.3654, 377, "b", "3G"],
  ["RJCB", "OBO", "帯広", "", "Tokachi-Obihiro", 42.7333, 143.217, 505, "c", "2"],
  ["RJCC", "CTS", "新千歳", "", "New Chitose", 42.7748, 141.6904, 82, "c", "1g"],
  ["RJCH", "HKD", "函館", "", "Hakodate", 41.77, 140.822, 151, "c", "1g"],
  ["RJCJ", "", "千歳", "千歳基地", "Chitose", 42.7945, 141.666, 87, "b", "2A"],
  ["RJCK", "KUH", "釧路", "", "Kushiro", 43.041, 144.193, 327, "c", "2"],
  ["RJCM", "MMB", "女満別", "", "Memanbetsu", 43.8806, 144.164, 135, "c", "2"],
  ["RJCN", "SHB", "中標津", "", "Nakashibetsu", 43.5775, 144.96, 234, "c", "2"],
  ["RJCO", "OKD", "丘珠", "札幌丘珠空港（札幌飛行場）", "Sapporo Okadama", 43.1174, 141.3813, 25, "j", "2G"],
  ["RJCR", "RBJ", "礼文", "", "Rebun", 45.455, 141.039, 92, "c", "3"],
  ["RJCS", "", "計根別", "計根別飛行場", "Kenebetsu", 43.4252, 144.7414, null, "b", "2S"],
  ["RJCT", "", "十勝", "十勝飛行場", "Tokachi", 42.8905, 143.158, 281, "b", "2G"],
  ["RJCW", "WKJ", "稚内", "", "Wakkanai", 45.4042, 141.801, 30, "c", "2"],
  ["RJCY", "", "八雲", "八雲飛行場", "Yakumo", 42.246, 140.2657, 65, "b", "3S"],
  ["RJDA", "AXJ", "天草", "天草飛行場", "Amakusa", 32.4825, 130.159, 340, "c", "2"],
  ["RJDB", "IKI", "壱岐", "", "Iki", 33.749, 129.785, 41, "c", "2"],
  ["RJDC", "UBJ", "山口宇部", "", "Yamaguchi Ube", 33.93, 131.279, 23, "c", "2"],
  ["RJDK", "", "上五島", "", "Kamigoto", 33.0136, 129.1924, 263, "c", "3"],
  ["RJDM", "", "目達原", "目達原駐屯地", "Metabaru", 33.3254, 130.4138, 49, "b", "3G"],
  ["RJDO", "", "小値賀", "", "Ojika", 33.1908, 129.09, 30, "c", "3"],
  ["RJDT", "TSJ", "対馬", "", "Tsushima", 34.2849, 129.331, 213, "c", "2"],
  ["RJDU", "OMJ", "大村", "大村航空基地", "Omura", 32.928, 129.9342, null, "b", "3M"],
  ["RJEB", "MBE", "紋別", "オホーツク紋別空港", "Monbetsu", 44.3039, 143.404, 80, "c", "2"],
  ["RJEC", "AKJ", "旭川", "", "Asahikawa", 43.6708, 142.447, 721, "c", "2"],
  ["RJEO", "OIR", "奥尻", "", "Okushiri", 42.0717, 139.433, 161, "c", "2"],
  ["RJER", "RIS", "利尻", "", "Rishiri", 45.242, 141.186, 112, "c", "2"],
  ["RJFA", "", "芦屋", "芦屋基地", "Ashiya", 33.8831, 130.653, 98, "b", "2A"],
  ["RJFC", "KUM", "屋久島", "", "Yakushima", 30.3856, 130.659, 124, "c", "2"],
  ["RJFE", "FUJ", "福江", "五島福江空港", "Fukue", 32.6663, 128.833, 273, "c", "2"],
  ["RJFF", "FUK", "福岡", "", "Fukuoka", 33.5859, 130.451, 32, "c", "1g"],
  ["RJFG", "TNE", "種子島", "", "New Tanegashima", 30.6051, 130.991, 768, "c", "2"],
  ["RJFK", "KOJ", "鹿児島", "", "Kagoshima", 31.8034, 130.719, 906, "c", "1g"],
  ["RJFM", "KMI", "宮崎", "", "Miyazaki", 31.8772, 131.449, 20, "c", "1g"],
  ["RJFN", "", "新田原", "新田原基地", "Nyutabaru", 32.0836, 131.451, 259, "b", "2A"],
  ["RJFO", "OIT", "大分", "", "Oita", 33.4794, 131.737, 19, "c", "2"],
  ["RJFR", "KKJ", "北九州", "", "Kitakyushu", 33.8459, 131.035, 21, "c", "1g"],
  ["RJFS", "HSG", "佐賀", "九州佐賀国際空港", "Kyushu Saga", 33.1497, 130.302, 6, "c", "1"],
  ["RJFT", "KMJ", "熊本", "", "Kumamoto", 32.8373, 130.855, 642, "c", "1"],
  ["RJFU", "NGS", "長崎", "", "Nagasaki", 32.9169, 129.914, 15, "c", "1"],
  ["RJFY", "", "鹿屋", "鹿屋航空基地", "Kanoya", 31.3667, 130.8388, 214, "b", "2M"],
  ["RJFZ", "", "築城", "築城基地", "Tsuiki", 33.685, 131.04, 55, "b", "2A"],
  ["RJGG", "NGO", "中部", "中部国際空港", "Chubu Centrair", 34.8584, 136.805, 15, "c", "1"],
  ["RJKA", "ASJ", "奄美", "", "Amami", 28.4306, 129.713, 27, "c", "2"],
  ["RJKB", "OKE", "沖永良部", "", "Okinoerabu", 27.4316, 128.7056, 101, "c", "2"],
  ["RJKI", "KKX", "喜界", "", "Kikai", 28.3213, 129.928, 21, "c", "2"],
  ["RJKN", "TKN", "徳之島", "", "Tokunoshima", 27.8364, 128.8814, 17, "c", "2"],
  ["RJNA", "NKM", "名古屋", "名古屋飛行場（県営名古屋空港）", "Nagoya", 35.2558, 136.9241, 52, "j", "2A"],
  ["RJNF", "FKJ", "福井", "", "Fukui", 36.1428, 136.224, 19, "c", "2"],
  ["RJNG", "", "岐阜", "岐阜基地", "Gifu", 35.3941, 136.87, 128, "b", "2A"],
  ["RJNH", "", "浜松", "浜松基地", "Hamamatsu", 34.7502, 137.703, 150, "b", "2A"],
  ["RJNK", "KMQ", "小松", "小松空港（小松飛行場）", "Komatsu", 36.3934, 136.4069, 36, "j", "1A"],
  ["RJNO", "OKI", "隠岐", "", "Oki Global Geopark", 36.1784, 133.3236, 311, "c", "2"],
  ["RJNS", "FSZ", "静岡", "", "Mount Fuji Shizuoka", 34.795, 138.191, 433, "c", "1"],
  ["RJNT", "TOY", "富山", "", "Toyama Kitokito", 36.6484, 137.1874, 95, "c", "2"],
  ["RJNW", "NTQ", "能登", "", "Noto Satoyama", 37.2931, 136.962, 718, "c", "2"],
  ["RJNY", "", "静浜", "静浜基地", "Shizuhama", 34.8128, 138.298, 23, "b", "2A"],
  ["RJOA", "HIJ", "広島", "", "Hiroshima", 34.4361, 132.919, 1088, "c", "1g"],
  ["RJOB", "OKJ", "岡山", "", "Okayama Momotaro", 34.7569, 133.855, 806, "c", "1"],
  ["RJOC", "IZO", "出雲", "", "Izumo Enmusubi", 35.4136, 132.89, 15, "c", "2"],
  ["RJOE", "", "明野", "明野駐屯地", "Akeno", 34.5333, 136.672, 20, "b", "3G"],
  ["RJOF", "", "防府", "防府北基地", "Hofu", 34.0347, 131.5487, 7, "b", "2A"],
  ["RJOH", "YGJ", "米子", "米子空港（美保飛行場）", "Yonago Kitaro", 35.4922, 133.236, 20, "j", "2Ag"],
  ["RJOI", "IWK", "岩国", "岩国飛行場", "Iwakuni Kintaikyo", 34.1463, 132.2472, 7, "j", "2UM"],
  ["RJOK", "KCZ", "高知", "", "Kochi Ryoma", 33.5452, 133.6702, 42, "c", "1"],
  ["RJOM", "MYJ", "松山", "", "Matsuyama", 33.8269, 132.7001, 25, "c", "1"],
  ["RJOO", "ITM", "伊丹", "大阪国際空港（伊丹）", "Osaka Itami", 34.7809, 135.4408, 50, "c", "1"],
  ["RJOP", "", "小松島", "小松島航空基地", "Komatsushima", 34.0053, 134.6265, 13, "b", "3Mh"],
  ["RJOR", "TTJ", "鳥取", "", "Tottori Sand Dunes Conan", 35.5301, 134.165, 65, "c", "2"],
  ["RJOS", "TKS", "徳島", "徳島空港（徳島飛行場）", "Tokushima Awaodori", 34.1326, 134.6078, 26, "j", "1M"],
  ["RJOT", "TAK", "高松", "", "Takamatsu", 34.215, 134.0155, 607, "c", "1"],
  ["RJOW", "IWJ", "石見", "萩・石見空港", "Iwami", 34.6764, 131.79, 184, "c", "2"],
  ["RJOY", "", "八尾", "", "Yao", 34.5963, 135.603, 39, "c", "2"],
  ["RJOZ", "", "小月", "小月航空基地", "Ozuki", 34.0453, 131.052, 13, "b", "3M"],
  ["RJSA", "AOJ", "青森", "", "Aomori", 40.7338, 140.6895, 664, "c", "1"],
  ["RJSC", "GAJ", "山形", "", "Yamagata", 38.4119, 140.371, 353, "c", "2"],
  ["RJSD", "SDS", "佐渡", "", "Sado", 38.0602, 138.414, 88, "c", "2"],
  ["RJSF", "FKS", "福島", "", "Fukushima", 37.2274, 140.431, 1221, "c", "2"],
  ["RJSH", "HHE", "八戸", "八戸航空基地", "Hachinohe", 40.5512, 141.4654, 152, "b", "2M"],
  ["RJSI", "HNA", "花巻", "いわて花巻空港", "Iwate Hanamaki", 39.4286, 141.135, 297, "c", "2"],
  ["RJSK", "AXT", "秋田", "", "Akita", 39.6156, 140.219, 313, "c", "2"],
  ["RJSM", "MSJ", "三沢", "三沢空港（三沢飛行場）", "Misawa", 40.7032, 141.368, 119, "j", "2UA"],
  ["RJSN", "KIJ", "新潟", "", "Niigata", 37.9542, 139.1122, 29, "c", "1g"],
  ["RJSO", "", "大湊", "大湊航空基地", "Ominato", 41.2328, 141.1322, 24, "b", "3M"],
  ["RJSR", "ONJ", "大館能代", "", "Odate Noshiro", 40.1919, 140.371, 292, "c", "2"],
  ["RJSS", "SDJ", "仙台", "", "Sendai", 38.1397, 140.917, 15, "c", "1g"],
  ["RJST", "", "松島", "松島基地", "Matsushima", 38.4049, 141.22, 7, "b", "2A"],
  ["RJSU", "", "霞目", "霞目駐屯地", "Kasuminome", 38.2356, 140.923, 20, "b", "3G"],
  ["RJSY", "SYO", "庄内", "", "Shonai", 38.8122, 139.787, 86, "c", "2"],
  ["RJTA", "NJA", "厚木", "厚木基地", "Atsugi", 35.4546, 139.45, 205, "b", "2UM"],
  ["RJTC", "", "立川", "立川飛行場", "Tachikawa", 35.7121, 139.4032, 312, "b", "2G"],
  ["RJTE", "", "館山", "館山航空基地", "Tateyama", 34.9871, 139.829, 10, "b", "2M"],
  ["RJTF", "", "調布", "調布飛行場", "Chofu", 35.6717, 139.528, 141, "c", "2"],
  ["RJTH", "HAC", "八丈島", "", "Hachijojima", 33.1148, 139.7856, 303, "c", "2"],
  ["RJTI", "", "東京ヘリポート", "東京ヘリポート", "Tokyo Heliport", 35.6359, 139.8395, 14, "c", "3h"],
  ["RJTJ", "", "入間", "入間基地", "Iruma", 35.8419, 139.411, 295, "b", "2A"],
  ["RJTK", "", "木更津", "木更津駐屯地", "Kisarazu", 35.3983, 139.91, 10, "b", "2G"],
  ["RJTL", "", "下総", "下総航空基地", "Shimofusa", 35.7989, 140.011, 98, "b", "2M"],
  ["RJTO", "OIM", "大島", "", "Oshima", 34.782, 139.36, 130, "c", "2"],
  ["RJTQ", "MYE", "三宅島", "", "Miyakejima", 34.0736, 139.56, 67, "c", "2"],
  ["RJTR", "", "キャンプ座間", "キャンプ座間", "Camp Zama Kastner", 35.5128, 139.3934, 360, "b", "3Uh"],
  ["RJTS", "", "相馬原", "相馬原駐屯地", "Somagahara", 36.4348, 138.9529, 1300, "b", "3Gh"],
  ["RJTT", "HND", "羽田", "東京国際空港（羽田）", "Tokyo Haneda", 35.5497, 139.787, 35, "c", "1g"],
  ["RJTU", "", "宇都宮", "北宇都宮駐屯地", "Utsunomiya", 36.5145, 139.871, 334, "b", "2G"],
  ["RJTX", "", "横須賀", "横須賀海軍施設", "Yokosuka", 35.2897, 139.68, null, "b", "3Uh"],
  ["RJTY", "OKO", "横田", "横田基地", "Yokota", 35.7485, 139.348, 463, "b", "2U"],
  ["ROAH", "OKA", "那覇", "那覇空港", "Naha", 26.1924, 127.6398, 12, "j", "1Ag"],
  ["RODE", "", "伊江島補助", "伊江島補助飛行場", "Iejima Auxiliary", 26.726, 127.7652, 184, "b", "3U"],
  ["RODN", "DNA", "嘉手納", "嘉手納基地", "Kadena", 26.3517, 127.7694, 143, "b", "1U"],
  ["ROIG", "ISG", "石垣", "新石垣空港", "New Ishigaki", 24.3964, 124.245, 102, "c", "2g"],
  ["ROIT", "", "大分県央", "大分県央飛行場", "Oita Prefectural", 33.0263, 131.5056, 771, "c", "3"],
  ["ROKJ", "UEO", "久米島", "", "Kumejima", 26.3634, 126.7138, 23, "c", "2"],
  ["ROKR", "KJP", "慶良間", "", "Kerama", 26.1683, 127.2934, 156, "c", "3"],
  ["ROMD", "MMD", "南大東", "", "Minamidaito", 25.8465, 131.263, 167, "c", "2"],
  ["ROMY", "MMY", "宮古", "", "Miyako", 24.7828, 125.295, 150, "c", "2"],
  ["RORA", "AGJ", "粟国", "", "Aguni", 26.5928, 127.2403, 38, "c", "3"],
  ["RORE", "IEJ", "伊江島", "", "Iejima", 26.7225, 127.7868, 246, "c", "2"],
  ["RORH", "HTR", "波照間", "", "Hateruma", 24.0598, 123.8056, 43, "c", "3"],
  ["RORK", "KTD", "北大東", "", "Kitadaito", 25.9447, 131.327, 80, "c", "2"],
  ["RORS", "SHI", "下地島", "", "Shimojishima", 24.8267, 125.145, 54, "c", "2"],
  ["RORT", "TRA", "多良間", "", "Tarama", 24.6538, 124.6755, 36, "c", "2"],
  ["RORY", "RNJ", "与論", "", "Yoron", 27.0438, 128.4016, 52, "c", "2"],
  ["ROTM", "", "普天間", "普天間飛行場", "Futenma", 26.2743, 127.756, 247, "b", "2U"],
  ["ROYN", "OGN", "与那国", "", "Yonaguni", 24.4673, 122.9798, 70, "c", "2"]
];

const OPS: Record<string, BaseOperator> = { A: 'jasdf', G: 'jgsdf', M: 'jmsdf', S: 'jsdf', U: 'usmil' };
const KINDS = { c: 'civil', b: 'base', j: 'joint' } as const;

function parse(r: Row): Airport {
  const [icao, iata, ja, jaFull, en, lat, lon, elevFt, kind, flags] = r;
  const ops: BaseOperator[] = [];
  for (const ch of flags) if (OPS[ch]) ops.push(OPS[ch]);
  return {
    icao,
    ...(iata ? { iata } : {}),
    ja,
    jaFull: jaFull || `${ja}空港`,
    en,
    lat,
    lon,
    ...(elevFt !== null ? { elevFt } : {}),
    kind: KINDS[kind],
    ops,
    jcg: flags.includes('g'),
    heliport: flags.includes('h'),
    rank: Number(flags[0]) as 1 | 2 | 3,
  };
}

export const AIRPORTS: readonly Airport[] = ROWS.map(parse);

const BY_ICAO = new Map(AIRPORTS.map((a) => [a.icao, a]));
const BY_IATA = new Map(AIRPORTS.filter((a) => a.iata).map((a) => [a.iata!, a]));

export function airportByIcao(code: string): Airport | undefined {
  return BY_ICAO.get(code);
}

export function airportByIata(code: string): Airport | undefined {
  return BY_IATA.get(code);
}

/** Short name in the UI language. */
export function airportName(a: Airport): string {
  return getLang() === 'ja' ? a.ja : a.en;
}

/** Full name in the UI language. */
export function airportFullName(a: Airport): string {
  return getLang() === 'ja' ? a.jaFull : a.en;
}

/** The code shown beside the name: IATA, else ICAO. */
export function airportCode(a: Airport): string {
  return a.iata ?? a.icao;
}

/** Short label for a crowded view: the IATA code, else the name (bases, heliports). */
export function airportLabelShort(a: Airport): string {
  return a.iata ?? airportName(a);
}

/** Label when there is room: name and IATA code (羽田 HND), or the name alone. */
export function airportLabelLong(a: Airport): string {
  return a.iata ? `${airportName(a)} ${a.iata}` : airportName(a);
}

/** ICAO and IATA codes of the table, for leaving these airports out of the map tiles' own labels. */
export const AIRPORT_ICAOS: readonly string[] = AIRPORTS.map((a) => a.icao);
export const AIRPORT_IATAS: readonly string[] = AIRPORTS.flatMap((a) => (a.iata ? [a.iata] : []));
