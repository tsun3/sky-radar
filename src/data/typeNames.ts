/**
 * Short manufacturer + model names for common ICAO type designators.
 * Used when the data source does not supply a description (adsb.lol does not).
 */
const NAMES: Record<string, string> = {
  // Airbus
  A19N: 'Airbus A319neo', A20N: 'Airbus A320neo', A21N: 'Airbus A321neo', A318: 'Airbus A318',
  A319: 'Airbus A319', A320: 'Airbus A320', A321: 'Airbus A321', A306: 'Airbus A300-600',
  A310: 'Airbus A310', A332: 'Airbus A330-200', A333: 'Airbus A330-300', A338: 'Airbus A330-800neo',
  A339: 'Airbus A330-900neo', A343: 'Airbus A340-300', A346: 'Airbus A340-600',
  A359: 'Airbus A350-900', A35K: 'Airbus A350-1000', A388: 'Airbus A380-800',
  BCS1: 'Airbus A220-100', BCS3: 'Airbus A220-300', A400: 'Airbus A400M Atlas',
  A3ST: 'Airbus A300-600ST Beluga', A337: 'Airbus A330-700L BelugaXL',
  // Boeing
  B712: 'Boeing 717', B733: 'Boeing 737-300', B734: 'Boeing 737-400', B735: 'Boeing 737-500',
  B736: 'Boeing 737-600', B737: 'Boeing 737-700', B738: 'Boeing 737-800', B739: 'Boeing 737-900',
  B37M: 'Boeing 737 MAX 7', B38M: 'Boeing 737 MAX 8', B39M: 'Boeing 737 MAX 9',
  B3XM: 'Boeing 737 MAX 10', B744: 'Boeing 747-400', B748: 'Boeing 747-8', B752: 'Boeing 757-200',
  B753: 'Boeing 757-300', B762: 'Boeing 767-200', B763: 'Boeing 767-300', B764: 'Boeing 767-400',
  B772: 'Boeing 777-200', B773: 'Boeing 777-300', B77L: 'Boeing 777-200LR/F',
  B77W: 'Boeing 777-300ER', B778: 'Boeing 777-8', B779: 'Boeing 777-9', B788: 'Boeing 787-8',
  B789: 'Boeing 787-9', B78X: 'Boeing 787-10', MD11: 'McDonnell Douglas MD-11',
  // Embraer / Bombardier / ATR / De Havilland
  E170: 'Embraer 170', E75L: 'Embraer 175', E75S: 'Embraer 175', E190: 'Embraer 190',
  E195: 'Embraer 195', E290: 'Embraer 190-E2', E295: 'Embraer 195-E2', E135: 'Embraer ERJ-135',
  E145: 'Embraer ERJ-145', E50P: 'Embraer Phenom 100', E55P: 'Embraer Phenom 300',
  E545: 'Embraer Praetor 500', E550: 'Embraer Praetor 600', CRJ2: 'Bombardier CRJ200',
  CRJ7: 'Bombardier CRJ700', CRJ9: 'Bombardier CRJ900', CRJX: 'Bombardier CRJ1000',
  DH8A: 'De Havilland Dash 8-100', DH8C: 'De Havilland Dash 8-300', DH8D: 'De Havilland Dash 8-400',
  AT45: 'ATR 42-500', AT46: 'ATR 42-600', AT72: 'ATR 72', AT75: 'ATR 72-500', AT76: 'ATR 72-600',
  SF34: 'Saab 340', CL30: 'Bombardier Challenger 300', CL35: 'Bombardier Challenger 350',
  CL60: 'Bombardier Challenger 600', GLEX: 'Bombardier Global Express',
  GL5T: 'Bombardier Global 5000', GL7T: 'Bombardier Global 7500',
  // Business and general aviation
  GLF4: 'Gulfstream IV', GLF5: 'Gulfstream V', GLF6: 'Gulfstream G650', G280: 'Gulfstream G280',
  GA6C: 'Gulfstream G600', GA7C: 'Gulfstream G700', F2TH: 'Dassault Falcon 2000',
  FA7X: 'Dassault Falcon 7X', FA8X: 'Dassault Falcon 8X', HDJT: 'Honda HA-420 HondaJet',
  C25A: 'Cessna Citation CJ2', C25B: 'Cessna Citation CJ3', C25C: 'Cessna Citation CJ4',
  C510: 'Cessna Citation Mustang', C525: 'Cessna CitationJet', C560: 'Cessna Citation V',
  C56X: 'Cessna Citation Excel', C680: 'Cessna Citation Sovereign', C68A: 'Cessna Citation Latitude',
  C700: 'Cessna Citation Longitude', C750: 'Cessna Citation X', LJ45: 'Learjet 45',
  LJ60: 'Learjet 60', PC12: 'Pilatus PC-12', PC24: 'Pilatus PC-24', BE20: 'Beechcraft King Air 200',
  B350: 'Beechcraft King Air 350', BE36: 'Beechcraft Bonanza', C152: 'Cessna 152',
  C172: 'Cessna 172 Skyhawk', C182: 'Cessna 182 Skylane', C206: 'Cessna 206', C208: 'Cessna 208 Caravan',
  PA28: 'Piper PA-28 Cherokee', PA34: 'Piper PA-34 Seneca', PA46: 'Piper PA-46 Malibu',
  SR20: 'Cirrus SR20', SR22: 'Cirrus SR22', DA40: 'Diamond DA40', DA42: 'Diamond DA42',
  DA62: 'Diamond DA62', TBM9: 'Daher TBM 900', MU2: 'Mitsubishi MU-2',
  // Military and government
  C130: 'Lockheed C-130 Hercules', C30J: 'Lockheed Martin C-130J Super Hercules',
  C17: 'Boeing C-17 Globemaster III', C5M: 'Lockheed C-5M Super Galaxy', K35R: 'Boeing KC-135R',
  KC46: 'Boeing KC-46 Pegasus', E3TF: 'Boeing E-3 Sentry', E767: 'Boeing E-767', P8: 'Boeing P-8 Poseidon',
  P3: 'Lockheed P-3 Orion', P1: 'Kawasaki P-1', C2: 'Kawasaki C-2', US2: 'ShinMaywa US-2',
  F15: 'Boeing F-15 Eagle', F16: 'General Dynamics F-16', F18S: 'Boeing F/A-18E/F Super Hornet',
  F35: 'Lockheed Martin F-35 Lightning II', F2: 'Mitsubishi F-2', T4: 'Kawasaki T-4',
  V22: 'Bell Boeing V-22 Osprey', R135: 'Boeing RC-135', U2: 'Lockheed U-2', GLF3: 'Gulfstream III',
  // Helicopters
  EC20: 'Airbus H120', EC25: 'Airbus H225', EC30: 'Airbus H130', EC35: 'Airbus H135',
  EC45: 'Airbus H145', EC55: 'Airbus H155', EC75: 'Airbus H175', H160: 'Airbus H160',
  AS32: 'Airbus AS332 Super Puma', AS50: 'Airbus H125 / AS350', AS55: 'Airbus AS355 Ecureuil 2',
  AS65: 'Airbus AS365 Dauphin', BK17: 'Kawasaki BK117', NH90: 'NHIndustries NH90',
  A109: 'Leonardo AW109', A119: 'Leonardo AW119', A139: 'Leonardo AW139', A169: 'Leonardo AW169',
  A189: 'Leonardo AW189', EH10: 'Leonardo AW101', B06: 'Bell 206 JetRanger', B212: 'Bell 212',
  B407: 'Bell 407', B412: 'Bell 412', B429: 'Bell 429', B505: 'Bell 505', UH1: 'Bell UH-1',
  AH1: 'Bell AH-1 Cobra', H47: 'Boeing CH-47 Chinook', H64: 'Boeing AH-64 Apache',
  H60: 'Sikorsky H-60 Black Hawk / Seahawk', H53: 'Sikorsky CH-53', S76: 'Sikorsky S-76',
  S92: 'Sikorsky S-92', R22: 'Robinson R22', R44: 'Robinson R44', R66: 'Robinson R66',
  H500: 'MD Helicopters 500', MD60: 'MD Helicopters MD 600', EXPL: 'MD Helicopters MD 900 Explorer', OH1: 'Kawasaki OH-1',
};

export function typeName(typeCode: string | undefined): string | undefined {
  return typeCode ? NAMES[typeCode] : undefined;
}
