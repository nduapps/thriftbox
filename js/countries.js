// Every country, with the settings a new society there starts with.
// One line per country: code | currency | phone code | date format | currency symbol (empty = the usual one) | time zones, the most used first.
// The Admin can change every value after choosing a country.
const LIST = `
AF|AFN|+93|DD/MM/YYYY||Asia/Kabul
AX|EUR|+358|DD/MM/YYYY||Europe/Mariehamn
AL|ALL|+355|DD/MM/YYYY||Europe/Tirane
DZ|DZD|+213|DD/MM/YYYY||Africa/Algiers
AS|USD|+1|MM/DD/YYYY||Pacific/Pago_Pago
AD|EUR|+376|DD/MM/YYYY||Europe/Andorra
AO|AOA|+244|DD/MM/YYYY||Africa/Luanda
AI|XCD|+1|DD/MM/YYYY||America/Anguilla
AG|XCD|+1|DD/MM/YYYY||America/Antigua
AR|ARS|+54|DD/MM/YYYY||America/Argentina/Buenos_Aires,America/Argentina/Cordoba,America/Argentina/Salta,America/Argentina/Jujuy,America/Argentina/Tucuman,America/Argentina/Catamarca,America/Argentina/La_Rioja,America/Argentina/San_Juan,America/Argentina/Mendoza,America/Argentina/San_Luis,America/Argentina/Rio_Gallegos,America/Argentina/Ushuaia
AM|AMD|+374|DD/MM/YYYY||Asia/Yerevan
AW|AWG|+297|DD/MM/YYYY||America/Aruba
AU|AUD|+61|DD/MM/YYYY||Australia/Sydney,Australia/Lord_Howe,Antarctica/Macquarie,Australia/Hobart,Australia/Melbourne,Australia/Broken_Hill,Australia/Brisbane,Australia/Lindeman,Australia/Adelaide,Australia/Darwin,Australia/Perth,Australia/Eucla
AT|EUR|+43|DD/MM/YYYY||Europe/Vienna
AZ|AZN|+994|DD/MM/YYYY||Asia/Baku
BS|BSD|+1|DD/MM/YYYY||America/Nassau
BH|BHD|+973|DD/MM/YYYY||Asia/Bahrain
BD|BDT|+880|DD/MM/YYYY||Asia/Dhaka
BB|BBD|+1|DD/MM/YYYY||America/Barbados
BY|BYN|+375|DD/MM/YYYY||Europe/Minsk
BE|EUR|+32|DD/MM/YYYY||Europe/Brussels
BZ|BZD|+501|DD/MM/YYYY||America/Belize
BJ|XOF|+229|DD/MM/YYYY|CFA|Africa/Porto-Novo
BM|BMD|+1|DD/MM/YYYY||Atlantic/Bermuda
BT|BTN|+975|DD/MM/YYYY||Asia/Thimphu
BO|BOB|+591|DD/MM/YYYY||America/La_Paz
BA|BAM|+387|DD/MM/YYYY||Europe/Sarajevo
BW|BWP|+267|DD/MM/YYYY||Africa/Gaborone
BR|BRL|+55|DD/MM/YYYY||America/Sao_Paulo,America/Noronha,America/Belem,America/Fortaleza,America/Recife,America/Araguaina,America/Maceio,America/Bahia,America/Campo_Grande,America/Cuiaba,America/Santarem,America/Porto_Velho,America/Boa_Vista,America/Manaus,America/Eirunepe,America/Rio_Branco
VG|USD|+1|DD/MM/YYYY||America/Tortola
BN|BND|+673|DD/MM/YYYY||Asia/Brunei
BG|EUR|+359|DD/MM/YYYY||Europe/Sofia
BF|XOF|+226|DD/MM/YYYY||Africa/Ouagadougou
BI|BIF|+257|DD/MM/YYYY||Africa/Bujumbura
KH|KHR|+855|DD/MM/YYYY||Asia/Phnom_Penh
CM|XAF|+237|DD/MM/YYYY|FCFA|Africa/Douala
CA|CAD|+1|YYYY-MM-DD|$|America/Toronto,America/St_Johns,America/Halifax,America/Glace_Bay,America/Moncton,America/Goose_Bay,America/Blanc-Sablon,America/Iqaluit,America/Atikokan,America/Winnipeg,America/Resolute,America/Rankin_Inlet,America/Regina,America/Swift_Current,America/Edmonton,America/Cambridge_Bay,America/Inuvik,America/Vancouver,America/Creston,America/Dawson_Creek,America/Fort_Nelson,America/Whitehorse,America/Dawson
CV|CVE|+238|DD/MM/YYYY||Atlantic/Cape_Verde
BQ|USD|+599|DD/MM/YYYY||America/Kralendijk
KY|KYD|+1|DD/MM/YYYY||America/Cayman
CF|XAF|+236|DD/MM/YYYY||Africa/Bangui
TD|XAF|+235|DD/MM/YYYY||Africa/Ndjamena
CL|CLP|+56|DD/MM/YYYY||America/Santiago,America/Coyhaique,America/Punta_Arenas,Pacific/Easter
CN|CNY|+86|YYYY-MM-DD||Asia/Shanghai,Asia/Urumqi
CX|AUD|+61|DD/MM/YYYY||Indian/Christmas
CC|AUD|+61|DD/MM/YYYY||Indian/Cocos
CO|COP|+57|DD/MM/YYYY||America/Bogota
KM|KMF|+269|DD/MM/YYYY||Indian/Comoro
CG|XAF|+242|DD/MM/YYYY||Africa/Brazzaville
CD|CDF|+243|DD/MM/YYYY||Africa/Kinshasa,Africa/Lubumbashi
CK|NZD|+682|DD/MM/YYYY||Pacific/Rarotonga
CR|CRC|+506|DD/MM/YYYY||America/Costa_Rica
CI|XOF|+225|DD/MM/YYYY|CFA|Africa/Abidjan
HR|EUR|+385|DD/MM/YYYY||Europe/Zagreb
CU|CUP|+53|DD/MM/YYYY||America/Havana
CW|XCG|+599|DD/MM/YYYY||America/Curacao
CY|EUR|+357|DD/MM/YYYY||Asia/Nicosia,Asia/Famagusta
CZ|CZK|+420|DD/MM/YYYY||Europe/Prague
DK|DKK|+45|DD/MM/YYYY||Europe/Copenhagen
DJ|DJF|+253|DD/MM/YYYY||Africa/Djibouti
DM|XCD|+1|DD/MM/YYYY||America/Dominica
DO|DOP|+1|DD/MM/YYYY||America/Santo_Domingo
EC|USD|+593|DD/MM/YYYY||America/Guayaquil,Pacific/Galapagos
EG|EGP|+20|DD/MM/YYYY|E£|Africa/Cairo
SV|USD|+503|DD/MM/YYYY||America/El_Salvador
GQ|XAF|+240|DD/MM/YYYY||Africa/Malabo
ER|ERN|+291|DD/MM/YYYY||Africa/Asmara
EE|EUR|+372|DD/MM/YYYY||Europe/Tallinn
SZ|SZL|+268|DD/MM/YYYY||Africa/Mbabane
ET|ETB|+251|DD/MM/YYYY|Br|Africa/Addis_Ababa
FK|FKP|+500|DD/MM/YYYY||Atlantic/Stanley
FO|DKK|+298|DD/MM/YYYY||Atlantic/Faroe
FJ|FJD|+679|DD/MM/YYYY||Pacific/Fiji
FI|EUR|+358|DD/MM/YYYY||Europe/Helsinki
FR|EUR|+33|DD/MM/YYYY||Europe/Paris
GF|EUR|+594|DD/MM/YYYY||America/Cayenne
PF|XPF|+689|DD/MM/YYYY||Pacific/Tahiti,Pacific/Marquesas,Pacific/Gambier
GA|XAF|+241|DD/MM/YYYY||Africa/Libreville
GM|GMD|+220|DD/MM/YYYY|D|Africa/Banjul
GE|GEL|+995|DD/MM/YYYY||Asia/Tbilisi
DE|EUR|+49|DD/MM/YYYY||Europe/Berlin,Europe/Busingen
GH|GHS|+233|DD/MM/YYYY|GH₵|Africa/Accra
GI|GIP|+350|DD/MM/YYYY||Europe/Gibraltar
GR|EUR|+30|DD/MM/YYYY||Europe/Athens
GL|DKK|+299|DD/MM/YYYY||America/Nuuk,America/Danmarkshavn,America/Scoresbysund,America/Thule
GD|XCD|+1|DD/MM/YYYY||America/Grenada
GP|EUR|+590|DD/MM/YYYY||America/Guadeloupe
GU|USD|+1|MM/DD/YYYY||Pacific/Guam
GT|GTQ|+502|DD/MM/YYYY||America/Guatemala
GG|GBP|+44|DD/MM/YYYY||Europe/Guernsey
GN|GNF|+224|DD/MM/YYYY||Africa/Conakry
GW|XOF|+245|DD/MM/YYYY||Africa/Bissau
GY|GYD|+592|DD/MM/YYYY||America/Guyana
HT|HTG|+509|DD/MM/YYYY||America/Port-au-Prince
HN|HNL|+504|DD/MM/YYYY||America/Tegucigalpa
HK|HKD|+852|DD/MM/YYYY||Asia/Hong_Kong
HU|HUF|+36|YYYY-MM-DD||Europe/Budapest
IS|ISK|+354|DD/MM/YYYY||Atlantic/Reykjavik
IN|INR|+91|DD/MM/YYYY|₹|Asia/Kolkata
ID|IDR|+62|DD/MM/YYYY||Asia/Jakarta,Asia/Pontianak,Asia/Makassar,Asia/Jayapura
IR|IRR|+98|YYYY-MM-DD||Asia/Tehran
IQ|IQD|+964|DD/MM/YYYY||Asia/Baghdad
IE|EUR|+353|DD/MM/YYYY|€|Europe/Dublin
IM|GBP|+44|DD/MM/YYYY||Europe/Isle_of_Man
IL|ILS|+972|DD/MM/YYYY||Asia/Jerusalem
IT|EUR|+39|DD/MM/YYYY||Europe/Rome
JM|JMD|+1|DD/MM/YYYY|$|America/Jamaica
JP|JPY|+81|YYYY-MM-DD||Asia/Tokyo
JE|GBP|+44|DD/MM/YYYY||Europe/Jersey
JO|JOD|+962|DD/MM/YYYY||Asia/Amman
KZ|KZT|+7|DD/MM/YYYY||Asia/Almaty,Asia/Qyzylorda,Asia/Qostanay,Asia/Aqtobe,Asia/Aqtau,Asia/Atyrau,Asia/Oral
KE|KES|+254|DD/MM/YYYY|KSh|Africa/Nairobi
KI|AUD|+686|DD/MM/YYYY||Pacific/Tarawa,Pacific/Kanton,Pacific/Kiritimati
XK|EUR|+383|DD/MM/YYYY||Europe/Belgrade
KW|KWD|+965|DD/MM/YYYY||Asia/Kuwait
KG|KGS|+996|DD/MM/YYYY||Asia/Bishkek
LA|LAK|+856|DD/MM/YYYY||Asia/Vientiane
LV|EUR|+371|DD/MM/YYYY||Europe/Riga
LB|LBP|+961|DD/MM/YYYY||Asia/Beirut
LS|LSL|+266|DD/MM/YYYY||Africa/Maseru
LR|LRD|+231|DD/MM/YYYY|L$|Africa/Monrovia
LY|LYD|+218|DD/MM/YYYY||Africa/Tripoli
LI|CHF|+423|DD/MM/YYYY||Europe/Vaduz
LT|EUR|+370|YYYY-MM-DD||Europe/Vilnius
LU|EUR|+352|DD/MM/YYYY||Europe/Luxembourg
MO|MOP|+853|DD/MM/YYYY||Asia/Macau
MG|MGA|+261|DD/MM/YYYY||Indian/Antananarivo
MW|MWK|+265|DD/MM/YYYY|MK|Africa/Blantyre
MY|MYR|+60|DD/MM/YYYY||Asia/Kuala_Lumpur,Asia/Kuching
MV|MVR|+960|DD/MM/YYYY||Indian/Maldives
ML|XOF|+223|DD/MM/YYYY||Africa/Bamako
MT|EUR|+356|DD/MM/YYYY||Europe/Malta
MH|USD|+692|MM/DD/YYYY||Pacific/Majuro,Pacific/Kwajalein
MQ|EUR|+596|DD/MM/YYYY||America/Martinique
MR|MRU|+222|DD/MM/YYYY||Africa/Nouakchott
MU|MUR|+230|DD/MM/YYYY||Indian/Mauritius
YT|EUR|+262|DD/MM/YYYY||Indian/Mayotte
MX|MXN|+52|DD/MM/YYYY||America/Mexico_City,America/Cancun,America/Merida,America/Monterrey,America/Matamoros,America/Chihuahua,America/Ciudad_Juarez,America/Ojinaga,America/Mazatlan,America/Bahia_Banderas,America/Hermosillo,America/Tijuana
FM|USD|+691|MM/DD/YYYY||Pacific/Pohnpei,Pacific/Chuuk,Pacific/Kosrae
MD|MDL|+373|DD/MM/YYYY||Europe/Chisinau
MC|EUR|+377|DD/MM/YYYY||Europe/Monaco
MN|MNT|+976|YYYY-MM-DD||Asia/Ulaanbaatar,Asia/Hovd
ME|EUR|+382|DD/MM/YYYY||Europe/Podgorica
MS|XCD|+1|DD/MM/YYYY||America/Montserrat
MA|MAD|+212|DD/MM/YYYY||Africa/Casablanca
MZ|MZN|+258|DD/MM/YYYY||Africa/Maputo
MM|MMK|+95|DD/MM/YYYY||Asia/Yangon
NA|NAD|+264|DD/MM/YYYY||Africa/Windhoek
NR|AUD|+674|DD/MM/YYYY||Pacific/Nauru
NP|NPR|+977|DD/MM/YYYY||Asia/Kathmandu
NL|EUR|+31|DD/MM/YYYY||Europe/Amsterdam
NC|XPF|+687|DD/MM/YYYY||Pacific/Noumea
NZ|NZD|+64|DD/MM/YYYY||Pacific/Auckland,Pacific/Chatham
NI|NIO|+505|DD/MM/YYYY||America/Managua
NE|XOF|+227|DD/MM/YYYY||Africa/Niamey
NG|NGN|+234|DD/MM/YYYY|₦|Africa/Lagos
NU|NZD|+683|DD/MM/YYYY||Pacific/Niue
NF|AUD|+672|DD/MM/YYYY||Pacific/Norfolk
KP|KPW|+850|YYYY-MM-DD||Asia/Pyongyang
MK|MKD|+389|DD/MM/YYYY||Europe/Skopje
MP|USD|+1|MM/DD/YYYY||Pacific/Saipan
NO|NOK|+47|DD/MM/YYYY||Europe/Oslo
OM|OMR|+968|DD/MM/YYYY||Asia/Muscat
PK|PKR|+92|DD/MM/YYYY||Asia/Karachi
PW|USD|+680|MM/DD/YYYY||Pacific/Palau
PS|ILS|+970|DD/MM/YYYY||Asia/Gaza,Asia/Hebron
PA|PAB|+507|DD/MM/YYYY||America/Panama
PG|PGK|+675|DD/MM/YYYY||Pacific/Port_Moresby,Pacific/Bougainville
PY|PYG|+595|DD/MM/YYYY||America/Asuncion
PE|PEN|+51|DD/MM/YYYY||America/Lima
PH|PHP|+63|MM/DD/YYYY|₱|Asia/Manila
PN|NZD|+64|DD/MM/YYYY||Pacific/Pitcairn
PL|PLN|+48|DD/MM/YYYY||Europe/Warsaw
PT|EUR|+351|DD/MM/YYYY||Europe/Lisbon,Atlantic/Madeira,Atlantic/Azores
PR|USD|+1|MM/DD/YYYY||America/Puerto_Rico
QA|QAR|+974|DD/MM/YYYY||Asia/Qatar
RE|EUR|+262|DD/MM/YYYY||Indian/Reunion
RO|RON|+40|DD/MM/YYYY||Europe/Bucharest
RU|RUB|+7|DD/MM/YYYY||Europe/Moscow,Europe/Kaliningrad,Europe/Kirov,Europe/Volgograd,Europe/Astrakhan,Europe/Saratov,Europe/Ulyanovsk,Europe/Samara,Asia/Yekaterinburg,Asia/Omsk,Asia/Novosibirsk,Asia/Barnaul,Asia/Tomsk,Asia/Novokuznetsk,Asia/Krasnoyarsk,Asia/Irkutsk,Asia/Chita,Asia/Yakutsk,Asia/Khandyga,Asia/Vladivostok,Asia/Ust-Nera,Asia/Magadan,Asia/Sakhalin,Asia/Srednekolymsk,Asia/Kamchatka,Asia/Anadyr
RW|RWF|+250|DD/MM/YYYY|RF|Africa/Kigali
WS|WST|+685|DD/MM/YYYY||Pacific/Apia
SM|EUR|+378|DD/MM/YYYY||Europe/San_Marino
ST|STN|+239|DD/MM/YYYY||Africa/Sao_Tome
SA|SAR|+966|DD/MM/YYYY||Asia/Riyadh
SN|XOF|+221|DD/MM/YYYY|CFA|Africa/Dakar
RS|RSD|+381|DD/MM/YYYY||Europe/Belgrade
SC|SCR|+248|DD/MM/YYYY||Indian/Mahe
SL|SLE|+232|DD/MM/YYYY|Le|Africa/Freetown
SG|SGD|+65|DD/MM/YYYY||Asia/Singapore
SX|XCG|+1|DD/MM/YYYY||America/Lower_Princes
SK|EUR|+421|DD/MM/YYYY||Europe/Bratislava
SI|EUR|+386|DD/MM/YYYY||Europe/Ljubljana
SB|SBD|+677|DD/MM/YYYY||Pacific/Guadalcanal
SO|SOS|+252|DD/MM/YYYY||Africa/Mogadishu
ZA|ZAR|+27|YYYY-MM-DD|R|Africa/Johannesburg
KR|KRW|+82|YYYY-MM-DD||Asia/Seoul
SS|SSP|+211|DD/MM/YYYY||Africa/Juba
ES|EUR|+34|DD/MM/YYYY||Europe/Madrid,Africa/Ceuta,Atlantic/Canary
LK|LKR|+94|DD/MM/YYYY||Asia/Colombo
BL|EUR|+590|DD/MM/YYYY||America/St_Barthelemy
SH|SHP|+290|DD/MM/YYYY||Atlantic/St_Helena
KN|XCD|+1|DD/MM/YYYY||America/St_Kitts
LC|XCD|+1|DD/MM/YYYY||America/St_Lucia
MF|EUR|+590|DD/MM/YYYY||America/Marigot
PM|EUR|+508|DD/MM/YYYY||America/Miquelon
VC|XCD|+1|DD/MM/YYYY||America/St_Vincent
SD|SDG|+249|DD/MM/YYYY||Africa/Khartoum
SR|SRD|+597|DD/MM/YYYY||America/Paramaribo
SJ|NOK|+47|DD/MM/YYYY||Arctic/Longyearbyen
SE|SEK|+46|YYYY-MM-DD||Europe/Stockholm
CH|CHF|+41|DD/MM/YYYY||Europe/Zurich
SY|SYP|+963|DD/MM/YYYY||Asia/Damascus
TW|TWD|+886|YYYY-MM-DD||Asia/Taipei
TJ|TJS|+992|DD/MM/YYYY||Asia/Dushanbe
TZ|TZS|+255|DD/MM/YYYY|TSh|Africa/Dar_es_Salaam
TH|THB|+66|DD/MM/YYYY||Asia/Bangkok
TL|USD|+670|DD/MM/YYYY||Asia/Dili
TG|XOF|+228|DD/MM/YYYY|CFA|Africa/Lome
TK|NZD|+690|DD/MM/YYYY||Pacific/Fakaofo
TO|TOP|+676|DD/MM/YYYY||Pacific/Tongatapu
TT|TTD|+1|DD/MM/YYYY|$|America/Port_of_Spain
TN|TND|+216|DD/MM/YYYY||Africa/Tunis
TR|TRY|+90|DD/MM/YYYY||Europe/Istanbul
TM|TMT|+993|DD/MM/YYYY||Asia/Ashgabat
TC|USD|+1|DD/MM/YYYY||America/Grand_Turk
TV|AUD|+688|DD/MM/YYYY||Pacific/Funafuti
VI|USD|+1|MM/DD/YYYY||America/St_Thomas
UG|UGX|+256|DD/MM/YYYY|USh|Africa/Kampala
UA|UAH|+380|DD/MM/YYYY||Europe/Kyiv,Europe/Simferopol
AE|AED|+971|DD/MM/YYYY||Asia/Dubai
GB|GBP|+44|DD/MM/YYYY|£|Europe/London
US|USD|+1|MM/DD/YYYY|$|America/New_York,America/Detroit,America/Kentucky/Louisville,America/Kentucky/Monticello,America/Indiana/Indianapolis,America/Indiana/Vincennes,America/Indiana/Winamac,America/Indiana/Marengo,America/Indiana/Petersburg,America/Indiana/Vevay,America/Chicago,America/Indiana/Tell_City,America/Indiana/Knox,America/Menominee,America/North_Dakota/Center,America/North_Dakota/New_Salem,America/North_Dakota/Beulah,America/Denver,America/Boise,America/Phoenix,America/Los_Angeles,America/Anchorage,America/Juneau,America/Sitka,America/Metlakatla,America/Yakutat,America/Nome,America/Adak,Pacific/Honolulu
UY|UYU|+598|DD/MM/YYYY||America/Montevideo
UZ|UZS|+998|DD/MM/YYYY||Asia/Tashkent,Asia/Samarkand
VU|VUV|+678|DD/MM/YYYY||Pacific/Efate
VA|EUR|+39|DD/MM/YYYY||Europe/Vatican
VE|VES|+58|DD/MM/YYYY||America/Caracas
VN|VND|+84|DD/MM/YYYY||Asia/Ho_Chi_Minh
WF|XPF|+681|DD/MM/YYYY||Pacific/Wallis
EH|MAD|+212|DD/MM/YYYY||Africa/El_Aaiun
YE|YER|+967|DD/MM/YYYY||Asia/Aden
ZM|ZMW|+260|DD/MM/YYYY|K|Africa/Lusaka
ZW|USD|+263|DD/MM/YYYY|$|Africa/Harare
`;

// Older names that some phones still use for the same time zones
const OLD_ZONES = `
America/Buenos_Aires=America/Argentina/Buenos_Aires America/Cordoba=America/Argentina/Cordoba America/Jujuy=America/Argentina/Jujuy
America/Catamarca=America/Argentina/Catamarca America/Mendoza=America/Argentina/Mendoza America/Coral_Harbour=America/Atikokan
Africa/Asmera=Africa/Asmara Pacific/Ponape=Pacific/Pohnpei Pacific/Truk=Pacific/Chuuk Atlantic/Faeroe=Atlantic/Faroe America/Godthab=America/Nuuk
Asia/Calcutta=Asia/Kolkata Pacific/Enderbury=Pacific/Kanton Asia/Rangoon=Asia/Yangon Asia/Katmandu=Asia/Kathmandu Europe/Kiev=Europe/Kyiv
America/Louisville=America/Kentucky/Louisville America/Indianapolis=America/Indiana/Indianapolis Asia/Saigon=Asia/Ho_Chi_Minh
Australia/ACT=Australia/Sydney Australia/LHI=Australia/Lord_Howe Australia/NSW=Australia/Sydney Australia/North=Australia/Darwin
Australia/Queensland=Australia/Brisbane Australia/South=Australia/Adelaide Australia/Tasmania=Australia/Hobart Australia/Victoria=Australia/Melbourne
Australia/West=Australia/Perth Australia/Yancowinna=Australia/Broken_Hill America/Knox_IN=America/Indiana/Knox Pacific/Samoa=Pacific/Pago_Pago
America/Argentina/ComodRivadavia=America/Argentina/Catamarca America/Atka=America/Adak America/Ensenada=America/Tijuana
America/Fort_Wayne=America/Indiana/Indianapolis America/Montreal=America/Toronto America/Nipigon=America/Toronto America/Pangnirtung=America/Iqaluit
America/Porto_Acre=America/Rio_Branco America/Rainy_River=America/Winnipeg America/Rosario=America/Argentina/Cordoba
America/Santa_Isabel=America/Tijuana America/Shiprock=America/Denver America/Thunder_Bay=America/Toronto America/Yellowknife=America/Edmonton
Asia/Choibalsan=Asia/Ulaanbaatar Asia/Chongqing=Asia/Shanghai Asia/Harbin=Asia/Shanghai Asia/Kashgar=Asia/Urumqi Asia/Tel_Aviv=Asia/Jerusalem
Australia/Canberra=Australia/Sydney Australia/Currie=Australia/Hobart Europe/Belfast=Europe/London Europe/Tiraspol=Europe/Chisinau
Europe/Uzhgorod=Europe/Kyiv Europe/Zaporozhye=Europe/Kyiv Pacific/Johnston=Pacific/Honolulu Asia/Ashkhabad=Asia/Ashgabat Asia/Chungking=Asia/Shanghai
Asia/Dacca=Asia/Dhaka Asia/Istanbul=Europe/Istanbul Asia/Macao=Asia/Macau Asia/Thimbu=Asia/Thimphu Asia/Ujung_Pandang=Asia/Makassar
Asia/Ulan_Bator=Asia/Ulaanbaatar Europe/Nicosia=Asia/Nicosia Africa/Timbuktu=Africa/Bamako America/Virgin=America/St_Thomas
Atlantic/Jan_Mayen=Europe/Oslo Pacific/Yap=Pacific/Chuuk
`;

// [country code, currency, time zone, phone code, date format, currency symbol or '']
const ZONES = {};
export const COUNTRIES = LIST.trim().split('\n').map(line => {
  const [code, cur, tel, fmt, sym, zones] = line.split('|');
  zones.split(',').forEach(z => { ZONES[z] = ZONES[z] || code; });
  return [code, cur, zones.split(',')[0], tel, fmt, sym];
});

// The country this phone is in: from its time zone, or else from its language setting (en-GB gives GB).
// Returns { code, zone }. code is '' when the phone does not say.
export function phoneCountry() {
  let zone = '', region = '';
  try { zone = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { /* old phone */ }
  try { region = new Intl.Locale(navigator.language).region || ''; } catch (e) { /* old phone */ }
  const now = OLD_ZONES.trim().split(/\s+/).map(p => p.split('=')).find(p => p[0] === zone);
  if (now) zone = now[1];
  if (ZONES[zone]) return { code: ZONES[zone], zone };
  return { code: COUNTRIES.some(c => c[0] === region) ? region : '', zone: '' };
}

// Used only on old phones that cannot list currencies themselves.
export const FALLBACK_CURRENCIES = ['NGN', 'GHS', 'KES', 'UGX', 'TZS', 'RWF', 'ZAR', 'ZMW', 'MWK', 'XAF', 'XOF',
  'LRD', 'SLE', 'GMD', 'ETB', 'EGP', 'GBP', 'EUR', 'USD', 'CAD', 'INR', 'PHP', 'JMD', 'TTD', 'AUD', 'CNY', 'JPY'];

export const DATE_FORMATS = ['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD', 'D MMM YYYY'];
