// Country defaults. Columns:
// [country code, currency, time zone, phone code, date format, currency symbol]
// The Admin can change every value after choosing a country.
// To add a country, add one line in the same shape.

export const COUNTRIES = [
  ['NG', 'NGN', 'Africa/Lagos', '+234', 'DD/MM/YYYY', '₦'],
  ['GH', 'GHS', 'Africa/Accra', '+233', 'DD/MM/YYYY', 'GH₵'],
  ['KE', 'KES', 'Africa/Nairobi', '+254', 'DD/MM/YYYY', 'KSh'],
  ['UG', 'UGX', 'Africa/Kampala', '+256', 'DD/MM/YYYY', 'USh'],
  ['TZ', 'TZS', 'Africa/Dar_es_Salaam', '+255', 'DD/MM/YYYY', 'TSh'],
  ['RW', 'RWF', 'Africa/Kigali', '+250', 'DD/MM/YYYY', 'RF'],
  ['ZA', 'ZAR', 'Africa/Johannesburg', '+27', 'YYYY-MM-DD', 'R'],
  ['ZM', 'ZMW', 'Africa/Lusaka', '+260', 'DD/MM/YYYY', 'K'],
  ['ZW', 'USD', 'Africa/Harare', '+263', 'DD/MM/YYYY', '$'],
  ['MW', 'MWK', 'Africa/Blantyre', '+265', 'DD/MM/YYYY', 'MK'],
  ['CM', 'XAF', 'Africa/Douala', '+237', 'DD/MM/YYYY', 'FCFA'],
  ['CI', 'XOF', 'Africa/Abidjan', '+225', 'DD/MM/YYYY', 'CFA'],
  ['SN', 'XOF', 'Africa/Dakar', '+221', 'DD/MM/YYYY', 'CFA'],
  ['BJ', 'XOF', 'Africa/Porto-Novo', '+229', 'DD/MM/YYYY', 'CFA'],
  ['TG', 'XOF', 'Africa/Lome', '+228', 'DD/MM/YYYY', 'CFA'],
  ['LR', 'LRD', 'Africa/Monrovia', '+231', 'DD/MM/YYYY', 'L$'],
  ['SL', 'SLE', 'Africa/Freetown', '+232', 'DD/MM/YYYY', 'Le'],
  ['GM', 'GMD', 'Africa/Banjul', '+220', 'DD/MM/YYYY', 'D'],
  ['ET', 'ETB', 'Africa/Addis_Ababa', '+251', 'DD/MM/YYYY', 'Br'],
  ['EG', 'EGP', 'Africa/Cairo', '+20', 'DD/MM/YYYY', 'E£'],
  ['GB', 'GBP', 'Europe/London', '+44', 'DD/MM/YYYY', '£'],
  ['IE', 'EUR', 'Europe/Dublin', '+353', 'DD/MM/YYYY', '€'],
  ['US', 'USD', 'America/New_York', '+1', 'MM/DD/YYYY', '$'],
  ['CA', 'CAD', 'America/Toronto', '+1', 'YYYY-MM-DD', '$'],
  ['IN', 'INR', 'Asia/Kolkata', '+91', 'DD/MM/YYYY', '₹'],
  ['PH', 'PHP', 'Asia/Manila', '+63', 'MM/DD/YYYY', '₱'],
  ['JM', 'JMD', 'America/Jamaica', '+1', 'DD/MM/YYYY', '$'],
  ['TT', 'TTD', 'America/Port_of_Spain', '+1', 'DD/MM/YYYY', '$']
];

// Used only on old phones that cannot list currencies themselves.
export const FALLBACK_CURRENCIES = ['NGN', 'GHS', 'KES', 'UGX', 'TZS', 'RWF', 'ZAR', 'ZMW', 'MWK', 'XAF', 'XOF',
  'LRD', 'SLE', 'GMD', 'ETB', 'EGP', 'GBP', 'EUR', 'USD', 'CAD', 'INR', 'PHP', 'JMD', 'TTD', 'AUD', 'CNY', 'JPY'];

export const DATE_FORMATS = ['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD', 'D MMM YYYY'];
