import { getLang } from '../i18n';
import type { Aircraft } from '../types';

/**
 * Airlines seen around Japan, by the ICAO designator that starts their
 * callsigns (ANA208 → ANA). English names and IATA codes follow Virtual Radar
 * Server's standing data (CC0); the Japanese names are the usual ones in Japan.
 */
export interface Airline {
  icao: string;
  iata?: string;
  ja: string;
  en: string;
}

// ICAO|IATA|Japanese|English
const RAW = `
JAL|JL|日本航空|Japan Airlines
ANA|NH|全日空|All Nippon Airways
SKY|BC|スカイマーク|Skymark Airlines
APJ|MM|ピーチ|Peach
JJP|GK|ジェットスター・ジャパン|Jetstar Japan
SJO|IJ|スプリング・ジャパン|Spring Japan
ADO|HD|エア・ドゥ|AIRDO
SNJ|6J|ソラシドエア|Solaseed Air
SFJ|7G|スターフライヤー|StarFlyer
FDA|JH|フジドリームエアラインズ|Fuji Dream Airlines
IBX|FW|アイベックスエアラインズ|IBEX Airlines
JTA|NU|日本トランスオーシャン航空|Japan Transocean Air
JAC|JC|日本エアコミューター|Japan Air Commuter
JLJ||ジェイエア|J-AIR
NTH||北海道エアシステム|Hokkaido Air System
RAC||琉球エアーコミューター|Ryukyu Air Commuter
ORC|OC|オリエンタルエアブリッジ|Oriental Air Bridge
AKX|EH|ANAウイングス|ANA Wings
AJX|NQ|エアージャパン|Air Japan
TZP|ZG|ZIPAIR|ZIPAIR Tokyo
AHX|MZ|天草エアライン|Amakusa Airlines
NCA|KZ|日本貨物航空|Nippon Cargo Airlines
KAL|KE|大韓航空|Korean Air
AAR|OZ|アシアナ航空|Asiana Airlines
JNA|LJ|ジンエアー|Jin Air
JJA|7C|チェジュ航空|Jeju Air
TWB|TW|ティーウェイ航空|T'way Air
ABL|BX|エアプサン|Air Busan
ASV|RS|エアソウル|Air Seoul
APZ|YP|エアプレミア|Air Premia
ESR|ZE|イースター航空|Eastar Jet
EOK|RF|エアロK|Aero K
CPA|CX|キャセイパシフィック航空|Cathay Pacific
HKE|UO|香港エクスプレス|HK Express
CRK|HX|香港航空|Hong Kong Airlines
AHK|LD|エアホンコン|Air Hong Kong
AMU|NX|マカオ航空|Air Macau
CAL|CI|チャイナエアライン|China Airlines
EVA|BR|エバー航空|EVA Air
SJX|JX|スターラックス航空|STARLUX Airlines
TTW|IT|タイガーエア台湾|Tigerair Taiwan
MDA|AE|マンダリン航空|Mandarin Airlines
UIA|B7|立栄航空|UNI Air
CCA|CA|中国国際航空|Air China
CES|MU|中国東方航空|China Eastern Airlines
CSN|CZ|中国南方航空|China Southern Airlines
CSH|FM|上海航空|Shanghai Airlines
CHH|HU|海南航空|Hainan Airlines
CXA|MF|厦門航空|Xiamen Airlines
CQH|9C|春秋航空|Spring Airlines
CDG|SC|山東航空|Shandong Airlines
CSZ|ZH|深圳航空|Shenzhen Airlines
CSC|3U|四川航空|Sichuan Airlines
DKH|HO|吉祥航空|Juneyao Airlines
CBJ|JD|首都航空|Beijing Capital Airlines
CHB|PN|西部航空|West Air
GCR|GS|天津航空|Tianjin Airlines
QDA|QW|青島航空|Qingdao Airlines
SIA|SQ|シンガポール航空|Singapore Airlines
TGW|TR|スクート|Scoot
THA|TG|タイ国際航空|Thai Airways
TAX|XJ|タイ・エアアジアX|Thai AirAsia X
AIQ|FD|タイ・エアアジア|Thai AirAsia
TLM|SL|タイ・ライオン・エア|Thai Lion Air
MAS|MH|マレーシア航空|Malaysia Airlines
XAX|D7|エアアジアX|AirAsia X
AXM|AK|エアアジア|AirAsia
APG|Z2|フィリピン・エアアジア|Philippines AirAsia
GIA|GA|ガルーダ・インドネシア航空|Garuda Indonesia
PAL|PR|フィリピン航空|Philippine Airlines
CEB|5J|セブパシフィック航空|Cebu Pacific
HVN|VN|ベトナム航空|Vietnam Airlines
VJC|VJ|ベトジェットエア|VietJet Air
BAV|QH|バンブー・エアウェイズ|Bamboo Airways
AIC|AI|エア・インディア|Air India
IGO|6E|インディゴ|IndiGo
ALK|UL|スリランカ航空|SriLankan Airlines
QFA|QF|カンタス航空|Qantas
JST|JQ|ジェットスター航空|Jetstar Airways
ANZ|NZ|ニュージーランド航空|Air New Zealand
UAL|UA|ユナイテッド航空|United Airlines
DAL|DL|デルタ航空|Delta Air Lines
AAL|AA|アメリカン航空|American Airlines
HAL|HA|ハワイアン航空|Hawaiian Airlines
ASA|AS|アラスカ航空|Alaska Airlines
ACA|AC|エア・カナダ|Air Canada
WJA|WS|ウエストジェット|WestJet
AMX|AM|アエロメヒコ|Aeroméxico
BAW|BA|ブリティッシュ・エアウェイズ|British Airways
AFR|AF|エールフランス|Air France
DLH|LH|ルフトハンザ|Lufthansa
KLM|KL|KLMオランダ航空|KLM
FIN|AY|フィンエアー|Finnair
SWR|LX|スイス インターナショナル エアラインズ|Swiss
AUA|OS|オーストリア航空|Austrian Airlines
ITY|AZ|ITAエアウェイズ|ITA Airways
SAS|SK|スカンジナビア航空|SAS
IBE|IB|イベリア航空|Iberia
LOT|LO|LOTポーランド航空|LOT Polish Airlines
THY|TK|ターキッシュ エアラインズ|Turkish Airlines
UAE|EK|エミレーツ航空|Emirates
QTR|QR|カタール航空|Qatar Airways
ETD|EY|エティハド航空|Etihad Airways
ELY|LY|エル・アル航空|El Al
MGL|OM|MIATモンゴル航空|MIAT Mongolian Airlines
SHU|HZ|オーロラ航空|Aurora
FDX|FX|フェデックス|FedEx
UPS|5X|UPS航空|UPS Airlines
GTI|5Y|アトラス航空|Atlas Air
CLX|CV|カーゴルクス|Cargolux
PAC|PO|ポーラーエアカーゴ|Polar Air Cargo
ABW|RU|エアブリッジカーゴ|AirBridgeCargo
CKS|K4|カリッタ航空|Kalitta Air
KYE|GG|スカイリース・カーゴ|Sky Lease Cargo
CAO||中国国際貨運航空|Air China Cargo
CKK|CK|中国貨運航空|China Cargo Airlines
CSS|O3|順豊航空|SF Airlines
CYZ|CF|中国郵政航空|China Postal Airlines
`;

const BY_ICAO = new Map<string, Airline>();
const BY_IATA = new Map<string, Airline>();
for (const line of RAW.split('\n')) {
  const [icao, iata, ja, en] = line.split('|');
  if (!icao || !ja || !en) continue;
  const a: Airline = { icao, ja, en, ...(iata ? { iata } : {}) };
  BY_ICAO.set(icao, a);
  if (iata && !BY_IATA.has(iata)) BY_IATA.set(iata, a);
}

/** Every airline in the table. */
export const AIRLINES: readonly Airline[] = [...BY_ICAO.values()];

export function airlineByIcao(code: string): Airline | undefined {
  return BY_ICAO.get(code);
}

export function airlineByIata(code: string): Airline | undefined {
  return BY_IATA.get(code);
}

/** Airline callsign: three letters, then a number that may end in one or two letters (ANA208, JAL3001, APJ12A). */
const CALLSIGN = /^([A-Z]{3})(\d[0-9A-Z]{0,4})$/;

/** ICAO designator and number of an airline-style callsign (not of a registration or a military callsign). */
export function splitCallsign(flight: string | undefined): { code: string; number: string } | null {
  if (!flight) return null;
  const m = CALLSIGN.exec(flight.trim().toUpperCase());
  return m ? { code: m[1], number: m[2] } : null;
}

/** Airline flying the aircraft, from its callsign. */
export function airlineOf(a: Aircraft): Airline | undefined {
  const s = splitCallsign(a.flight);
  return s ? BY_ICAO.get(s.code) : undefined;
}

/** Airline name in the UI language. */
export function airlineName(al: Airline): string {
  return getLang() === 'ja' ? al.ja : al.en;
}

/** For matching names as typed: upper case, without spaces, middle dots and hyphens. */
export function flatName(s: string): string {
  return s.toUpperCase().replace(/[\s・·'’\-]+/g, '');
}

const FLAT = AIRLINES.map((al) => ({ al, ja: flatName(al.ja), en: flatName(al.en) }));

/**
 * Airlines whose name (Japanese or English) starts with the query, or contains
 * it once it is three characters or more; an exact IATA or ICAO code also counts.
 */
export function airlinesMatching(query: string): Airline[] {
  const q = flatName(query);
  if (q.length < 2) return [];
  const out: Airline[] = [];
  for (const { al, ja, en } of FLAT) {
    const hit =
      ja.startsWith(q) ||
      en.startsWith(q) ||
      al.iata === q ||
      al.icao === q ||
      (q.length >= 3 && (ja.includes(q) || en.includes(q)));
    if (hit) out.push(al);
  }
  return out;
}

/**
 * Callsign for a flight number written with the airline's IATA code
 * ("NH208" → "ANA208", "jl 0915" → "JAL915"), or null.
 */
export function callsignFromIata(query: string): string | null {
  const m = /^([A-Z0-9]{2})0*(\d{1,4}[A-Z]?)$/.exec(query.toUpperCase().replace(/[\s-]+/g, ''));
  if (!m) return null;
  const al = BY_IATA.get(m[1]);
  return al ? `${al.icao}${m[2]}` : null;
}
