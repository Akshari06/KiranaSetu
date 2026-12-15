import { Product } from '../data/products';

/**
 * Normalizes a customer query in English, Kannada, or Hindi for exact identity matching.
 */
export function normalizeQuery(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[()\-–•*,./]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Exact canonical product-identity map.
 *
 * When a user searches a base product identity (e.g. "Rice", "Wheat", "Milk",
 * "ಅಕ್ಕಿ", "ಗೋಧಿ", "ಹಾಲು", "चावल", "गेहूँ", "दूध"), search strictly resolves
 * ONLY to items whose `baseIdentity` matches one of the listed identities.
 *
 * This guarantees:
 * - "Rice" -> ONLY actual rice varieties (never rice flour, avalakki, idli rava, etc.)
 * - "Wheat" -> ONLY whole wheat (never wheat flour, maida, bansi rava, etc.)
 * - "Milk" -> ONLY milk products (returns [] when no milk exists — never loose guesses)
 */
const CANONICAL_IDENTITY_QUERIES: Record<string, string[]> = {
  // Rice (ONLY actual rice grains)
  rice: ['rice'],
  akki: ['rice'],
  chawal: ['rice'],
  chaval: ['rice'],
  'ಅಕ್ಕಿ': ['rice'],
  'चावल': ['rice'],

  // Wheat (ONLY actual whole wheat grains)
  wheat: ['wheat'],
  'whole wheat': ['wheat'],
  godhi: ['wheat'],
  gehu: ['wheat'],
  gehun: ['wheat'],
  'ಗೋಧಿ': ['wheat'],
  'ಗೋಧಿ ಕಾಳು': ['wheat'],
  'गेहूँ': ['wheat'],
  'गेहूं': ['wheat'],

  // Milk (strictly milk only — returns empty if not in catalogue)
  milk: ['milk'],
  haalu: ['milk'],
  halu: ['milk'],
  doodh: ['milk'],
  dudh: ['milk'],
  'ಹಾಲು': ['milk'],
  'दूध': ['milk'],

  // Rice Flour / Rice Powder (explicitly separate from Rice)
  'rice flour': ['rice-flour'],
  'rice powder': ['rice-flour'],
  'akki hittu': ['rice-flour'],
  'chawal ka atta': ['rice-flour'],
  'ಅಕ್ಕಿ ಹಿಟ್ಟು': ['rice-flour'],
  'चावल का आटा': ['rice-flour'],

  // Wheat Flour / Atta (explicitly separate from Wheat)
  'wheat flour': ['wheat-flour', 'aashirvaad-shudh-chakki-atta'],
  'whole wheat flour': ['wheat-flour', 'aashirvaad-shudh-chakki-atta'],
  atta: ['wheat-flour', 'aashirvaad-shudh-chakki-atta'],
  aata: ['wheat-flour', 'aashirvaad-shudh-chakki-atta'],
  'godhi hittu': ['wheat-flour', 'aashirvaad-shudh-chakki-atta'],
  'gehun ka atta': ['wheat-flour', 'aashirvaad-shudh-chakki-atta'],
  'gehu ka atta': ['wheat-flour', 'aashirvaad-shudh-chakki-atta'],
  'ಗೋಧಿ ಹಿಟ್ಟು': ['wheat-flour', 'aashirvaad-shudh-chakki-atta'],
  'आटा': ['wheat-flour', 'aashirvaad-shudh-chakki-atta'],
  'गेहूँ का आटा': ['wheat-flour', 'aashirvaad-shudh-chakki-atta'],
  'गेहूं का आटा': ['wheat-flour', 'aashirvaad-shudh-chakki-atta'],

  // Flours umbrella
  flour: ['wheat-flour', 'rice-flour', 'ragi-flour', 'besan', 'maida'],
  hittu: ['wheat-flour', 'rice-flour', 'ragi-flour', 'besan', 'maida'],
  'ಹಿಟ್ಟು': ['wheat-flour', 'rice-flour', 'ragi-flour', 'besan', 'maida'],

  // Ragi (whole grain only) vs Ragi Flour
  ragi: ['ragi'],
  'finger millet': ['ragi'],
  nachni: ['ragi'],
  'ರಾಗಿ': ['ragi'],
  'रागी': ['ragi'],
  'ragi flour': ['ragi-flour'],
  'ragi hittu': ['ragi-flour'],
  'ರಾಗಿ ಹಿಟ್ಟು': ['ragi-flour'],
  'रागी आटा': ['ragi-flour'],
  'रागी का आटा': ['ragi-flour'],

  // Avalakki / Poha / Rice Flakes (strictly flattened rice, NOT rice)
  avalakki: ['avalakki'],
  poha: ['avalakki'],
  'rice flakes': ['avalakki'],
  'flattened rice': ['avalakki'],
  'beaten rice': ['avalakki'],
  'ಅವಲಕ್ಕಿ': ['avalakki'],
  'पोहा': ['avalakki'],

  // Rava / Semolina
  rava: ['bombay-rava', 'chiroti-rava', 'bansi-rava', 'idli-rava'],
  sooji: ['bombay-rava', 'chiroti-rava'],
  suji: ['bombay-rava', 'chiroti-rava'],
  semolina: ['bombay-rava', 'chiroti-rava'],
  'ರವೆ': ['bombay-rava', 'chiroti-rava', 'bansi-rava', 'idli-rava'],
  'रवा': ['bombay-rava', 'chiroti-rava', 'bansi-rava', 'idli-rava'],
  'सूजी': ['bombay-rava', 'chiroti-rava'],
  'idli rava': ['idli-rava'],
  'rice rava': ['idli-rava'],
  'bombay rava': ['bombay-rava'],
  'chiroti rava': ['chiroti-rava'],
  'bansi rava': ['bansi-rava'],
  'wheat rava': ['bansi-rava'],
  dalia: ['bansi-rava'],
  'दलिया': ['bansi-rava'],

  // Dals
  dal: ['toor-dal', 'moong-dal', 'chana-dal', 'urad-dal', 'roasted-gram', 'field-bean-dal', 'organic-dal-pouch'],
  dhal: ['toor-dal', 'moong-dal', 'chana-dal', 'urad-dal', 'roasted-gram', 'field-bean-dal', 'organic-dal-pouch'],
  bele: ['toor-dal', 'moong-dal', 'chana-dal', 'urad-dal', 'roasted-gram', 'field-bean-dal', 'organic-dal-pouch'],
  'ಬೇಳೆ': ['toor-dal', 'moong-dal', 'chana-dal', 'urad-dal', 'roasted-gram', 'field-bean-dal', 'organic-dal-pouch'],
  'दाल': ['toor-dal', 'moong-dal', 'chana-dal', 'urad-dal', 'roasted-gram', 'field-bean-dal', 'organic-dal-pouch'],

  'toor dal': ['toor-dal'],
  'tur dal': ['toor-dal'],
  'arhar dal': ['toor-dal'],
  'togari bele': ['toor-dal'],
  'ತೊಗರಿ ಬೇಳೆ': ['toor-dal'],
  'तूर दाल': ['toor-dal'],
  'अरहर दाल': ['toor-dal'],

  'moong dal': ['moong-dal'],
  'mung dal': ['moong-dal'],
  'hesaru bele': ['moong-dal'],
  'ಹೆಸರು ಬೇಳೆ': ['moong-dal'],
  'मूंग दाल': ['moong-dal'],
  moong: ['moong-dal', 'green-gram'],
  'मूंग': ['moong-dal', 'green-gram'],
  'green gram': ['green-gram'],
  'hesaru kalu': ['green-gram'],
  'ಹೆಸರು ಕಾಳು': ['green-gram'],
  'साबुत मूंग': ['green-gram'],

  'chana dal': ['chana-dal'],
  'kadale bele': ['chana-dal'],
  'ಕಡಲೆ ಬೇಳೆ': ['chana-dal'],
  'चना दाल': ['chana-dal'],

  'urad dal': ['urad-dal'],
  'uddina bele': ['urad-dal'],
  'ಉದ್ದಿನ ಬೇಳೆ': ['urad-dal'],
  'उड़द दाल': ['urad-dal'],
  urad: ['urad-dal', 'black-urad'],

  'roasted gram': ['roasted-gram'],
  hurigadale: ['roasted-gram'],
  putani: ['roasted-gram'],
  'ಹುರಿಗಡಲೆ': ['roasted-gram'],
  'ಪುಟಾಣಿ': ['roasted-gram'],

  // Besan & Maida
  besan: ['besan'],
  'gram flour': ['besan'],
  'kadale hittu': ['besan'],
  'ಕಡಲೆ ಹಿಟ್ಟು': ['besan'],
  'बेसन': ['besan'],
  maida: ['maida'],
  'ಮೈದಾ': ['maida'],
  'मैदा': ['maida'],

  // Whole Pulses & Beans
  rajma: ['rajma'],
  'kidney beans': ['rajma'],
  'ರಾಜ್ಮಾ': ['rajma'],
  'राजमा': ['rajma'],
  peas: ['dried-peas'],
  batani: ['dried-peas'],
  matar: ['dried-peas'],
  'ಬಟಾಣಿ': ['dried-peas'],
  'मटर': ['dried-peas'],
  'kala chana': ['kala-chana'],
  'kadale kalu': ['kala-chana'],
  'ಕಡಲೆ ಕಾಳು': ['kala-chana'],
  'काला चना': ['kala-chana'],
  alasande: ['black-eyed-beans'],
  lobia: ['black-eyed-beans'],
  'ಅಲಸಂದೆ': ['black-eyed-beans'],
  'लोबिया': ['black-eyed-beans'],
  avarekalu: ['field-beans'],
  'ಅವರೆಕಾಳು': ['field-beans'],
  'horse gram': ['horse-gram'],
  huruli: ['horse-gram'],
  kulthi: ['horse-gram'],
  'ಹುರುಳಿ': ['horse-gram'],
  'कुलथी': ['horse-gram'],
  matki: ['moth-beans'],
  'moth beans': ['moth-beans'],

  // Spices, Seeds, Sweeteners & Pooja
  turmeric: ['turmeric-powder', 'turmeric-root'],
  arishina: ['turmeric-powder', 'turmeric-root'],
  haldi: ['turmeric-powder', 'turmeric-root'],
  'ಅರಿಶಿನ': ['turmeric-powder', 'turmeric-root'],
  'हल्दी': ['turmeric-powder', 'turmeric-root'],
  'turmeric powder': ['turmeric-powder'],
  'arishina pudi': ['turmeric-powder'],
  'ಅರಿಶಿನ ಪುಡಿ': ['turmeric-powder'],
  'हल्दी पाउडर': ['turmeric-powder'],
  'turmeric root': ['turmeric-root'],
  'arishina kombu': ['turmeric-root'],

  pepper: ['black-pepper'],
  'black pepper': ['black-pepper'],
  menasu: ['black-pepper'],
  'kari menasu': ['black-pepper'],
  'kali mirch': ['black-pepper'],
  'ಕಾಳುಮೆಣಸು': ['black-pepper'],
  'काली मिर्च': ['black-pepper'],

  sesame: ['black-sesame', 'white-sesame'],
  ellu: ['black-sesame', 'white-sesame'],
  til: ['black-sesame', 'white-sesame'],
  'ಎಳ್ಳು': ['black-sesame', 'white-sesame'],
  'तिल': ['black-sesame', 'white-sesame'],

  jaggery: ['jaggery'],
  bella: ['jaggery'],
  gud: ['jaggery'],
  gur: ['jaggery'],
  'ಬೆಲ್ಲ': ['jaggery'],
  'गुड़': ['jaggery'],

  sugar: ['sugar'],
  'white sugar': ['sugar'],
  'crystal sugar': ['sugar'],
  sakkare: ['sugar'],
  cheeni: ['sugar'],
  chini: ['sugar'],
  shakkar: ['sugar'],
  'ಸಕ್ಕರೆ': ['sugar'],
  'चीनी': ['sugar'],
  'शक्कर': ['sugar'],

  cinnamon: ['cinnamon'],
  chakke: ['cinnamon'],
  dalchini: ['cinnamon'],
  'ಚಕ್ಕೆ': ['cinnamon'],
  'ದಾಲ್ಚಿನ್ನಿ': ['cinnamon'],
  'दालचीनी': ['cinnamon'],

  fenugreek: ['fenugreek'],
  menthya: ['fenugreek'],
  methi: ['fenugreek'],
  'ಮೆಂತ್ಯ': ['fenugreek'],
  'मेथी': ['fenugreek'],

  cumin: ['cumin-seeds'],
  jeerige: ['cumin-seeds'],
  jeera: ['cumin-seeds'],
  'ಜೀರಿಗೆ': ['cumin-seeds'],
  'जीरा': ['cumin-seeds'],

  mustard: ['mustard-seeds'],
  sasive: ['mustard-seeds'],
  rai: ['mustard-seeds'],
  'ಸಾಸಿವೆ': ['mustard-seeds'],
  'राई': ['mustard-seeds'],

  coriander: ['coriander-seeds'],
  dhaniya: ['coriander-seeds'],
  'ಧನಿಯಾ': ['coriander-seeds'],
  'धनिया': ['coriander-seeds'],

  cardamom: ['cardamom'],
  elakki: ['cardamom'],
  elaichi: ['cardamom'],
  'ಏಲಕ್ಕಿ': ['cardamom'],
  'इलायची': ['cardamom'],

  cloves: ['cloves'],
  clove: ['cloves'],
  lavanga: ['cloves'],
  laung: ['cloves'],
  'ಲವಂಗ': ['cloves'],
  'लौंग': ['cloves'],

  camphor: ['camphor'],
  karpoora: ['camphor'],
  kapoor: ['camphor'],
  'ಕರ್ಪೂರ': ['camphor'],
  'कपूर': ['camphor'],

  kumkum: ['kumkum'],
  'ಕುಂಕುಮ': ['kumkum'],
  'कुमकुम': ['kumkum'],

  incense: ['incense-sticks'],
  udbatti: ['incense-sticks'],
  agarbatti: ['incense-sticks'],
  'ಊದುಬತ್ತಿ': ['incense-sticks'],
  'अगरबत्ती': ['incense-sticks'],

  coconut: ['copra'],
  copra: ['copra'],
  kobbari: ['copra'],
  'ಕೊಬ್ಬರಿ': ['copra'],

  groundnut: ['groundnuts'],
  groundnuts: ['groundnuts'],
  peanut: ['groundnuts'],
  peanuts: ['groundnuts'],
  shenga: ['groundnuts'],
  'ಶೇಂಗಾ': ['groundnuts'],
  'मूंगफली': ['groundnuts'],

  papad: ['papad'],
  appala: ['papad'],
  happala: ['papad'],
  'ಹಪ್ಪಳ': ['papad'],
  'पापड़': ['papad'],

  jowar: ['jowar'],
  sorghum: ['jowar'],
  jola: ['jowar'],
  'ಜೋಳ': ['jowar'],
  'ज्वार': ['jowar'],

  poppy: ['poppy-seeds'],
  gasagase: ['poppy-seeds'],
  'khus khus': ['poppy-seeds'],
  'ಗಸಗಸೆ': ['poppy-seeds'],
  'खसखस': ['poppy-seeds'],

  nutmeg: ['nutmeg'],
  jaikai: ['nutmeg'],
  jaiphal: ['nutmeg'],
  'ಜಾಯಿಕಾಯಿ': ['nutmeg'],
  'जायफल': ['nutmeg'],

  mace: ['mace'],
  japatre: ['mace'],
  javitri: ['mace'],
  'ಜಾಪತ್ರೆ': ['mace'],
  'जावित्री': ['mace'],

  kalpasi: ['stone-flower'],
  'stone flower': ['stone-flower'],
  'kallu hoovu': ['stone-flower'],
  'ಕಲ್ಲು ಹೂವು': ['stone-flower'],
  'पत्थर फूल': ['stone-flower'],

  'marathi moggu': ['kapok-buds'],
  'kapok buds': ['kapok-buds'],
  'ಮರಾಠಿ ಮೊಗ್ಗು': ['kapok-buds'],

  'star anise': ['star-anise'],
  chakramoggu: ['star-anise'],
  'ಚಕ್ರಮೊಗ್ಗು': ['star-anise'],
  'चक्र फूल': ['star-anise'],

  'bay leaf': ['bay-leaves'],
  'bay leaves': ['bay-leaves'],
  'palav ele': ['bay-leaves'],
  'tej patta': ['bay-leaves'],
  'ಪಲಾವ್ ಎಲೆ': ['bay-leaves'],
  'तेजपत्ता': ['bay-leaves'],

  // Whole category aliases (strict category match)
  pooja: ['camphor', 'kumkum', 'incense-sticks', 'turmeric-powder'],
  'ಪೂಜೆ': ['camphor', 'kumkum', 'incense-sticks', 'turmeric-powder'],
  'पूजा': ['camphor', 'kumkum', 'incense-sticks', 'turmeric-powder'],
  millets: ['ragi', 'jowar'],
  millet: ['ragi', 'jowar'],
  'ಸಿರಿಧಾನ್ಯ': ['ragi', 'jowar'],
  spices: [
    'turmeric-powder', 'turmeric-root', 'black-pepper', 'cinnamon', 'fenugreek',
    'cumin-seeds', 'mustard-seeds', 'coriander-seeds', 'cardamom', 'cloves',
    'poppy-seeds', 'nutmeg', 'mace', 'star-anise', 'bay-leaves',
    'stone-flower', 'kapok-buds', 'everest-tikhalal-chilli-powder',
    'sambar-powder', 'garam-masala', 'chilli-powder', 'chaat-masala',
  ],
  'ಮಸಾಲೆ': [
    'turmeric-powder', 'turmeric-root', 'black-pepper', 'cinnamon', 'fenugreek',
    'cumin-seeds', 'mustard-seeds', 'coriander-seeds', 'cardamom', 'cloves',
    'poppy-seeds', 'nutmeg', 'mace', 'star-anise', 'bay-leaves',
    'stone-flower', 'kapok-buds', 'everest-tikhalal-chilli-powder',
    'sambar-powder', 'garam-masala', 'chilli-powder', 'chaat-masala',
  ],
  'मसाले': [
    'turmeric-powder', 'turmeric-root', 'black-pepper', 'cinnamon', 'fenugreek',
    'cumin-seeds', 'mustard-seeds', 'coriander-seeds', 'cardamom', 'cloves',
    'poppy-seeds', 'nutmeg', 'mace', 'star-anise', 'bay-leaves',
    'stone-flower', 'kapok-buds', 'everest-tikhalal-chilli-powder',
    'sambar-powder', 'garam-masala', 'chilli-powder', 'chaat-masala',
  ],
};

/**
 * Splits a string into clean whole-word tokens (preserving Unicode Kannada & Hindi letters).
 */
function tokenize(text: string): string[] {
  return normalizeQuery(text)
    .split(' ')
    .filter((t) => t.length > 0);
}

/**
 * Checks whether all query tokens appear as whole-word or word-start matches
 * inside a candidate phrase, avoiding false derivative overlaps.
 */
function matchesWholePhraseOrTokens(query: string, candidate: string): boolean {
  const normCandidate = normalizeQuery(candidate);
  if (!normCandidate) return false;
  if (normCandidate === query) return true;

  const qTokens = tokenize(query);
  const cTokens = tokenize(normCandidate);
  if (qTokens.length === 0 || cTokens.length === 0) return false;

  // Every query token must match the start of a token in the candidate
  return qTokens.every((qt) =>
    cTokens.some((ct) => ct === qt || (qt.length >= 3 && ct.startsWith(qt)))
  );
}

/**
 * Filters a list of products using strict product-identity matching.
 *
 * 1. If the query matches a canonical product identity (e.g. "Rice", "Wheat", "Milk",
 *    "ಅಕ್ಕಿ", "चावल", "ಗೋಧಿ"), returns ONLY products with that exact `baseIdentity`.
 * 2. Otherwise matches strictly against `identityTerms`, `nameEn`, `nameKn`, `nameHi`
 *    at whole-word / word-prefix level — never loose unrelated keyword matches.
 */
export function searchProductsByIdentity(
  products: Product[],
  rawQuery: string
): Product[] {
  const q = normalizeQuery(rawQuery);
  if (!q) return products;

  // 1. Canonical exact identity resolution
  const canonicalIds = CANONICAL_IDENTITY_QUERIES[q];
  if (canonicalIds) {
    return products.filter((p) => {
      if (canonicalIds.includes(p.baseIdentity)) return true;
      // Also support custom shop-added products whose exact English/Kannada/Hindi name matches
      if (p.isCustom) {
        return (
          normalizeQuery(p.nameEn) === q ||
          normalizeQuery(p.nameKn) === q ||
          normalizeQuery(p.nameHi) === q
        );
      }
      return false;
    });
  }

  // 2. Specific phrase/variety/brand query (e.g. "sona masoori", "oreo", "fortune", "lays", "tata tea")
  const scored: { product: Product; score: number }[] = [];

  for (const product of products) {
    const primaryTerms = [
      product.nameEn,
      product.nameKn,
      product.nameHi,
      product.brandName ?? '',
      product.variant ?? '',
      ...product.identityTerms,
    ]
      .filter(Boolean)
      .map(normalizeQuery);

    const secondaryTerms = [
      product.subcategory ?? '',
      String(product.category ?? ''),
      product.packageSize ?? '',
      ...product.keywords,
    ]
      .filter(Boolean)
      .map(normalizeQuery);

    // Exact full term match
    if (primaryTerms.some((t) => t === q)) {
      scored.push({ product, score: 100 });
      continue;
    }

    // Exact phrase/token match inside name, brand, or identity terms
    if (primaryTerms.some((t) => matchesWholePhraseOrTokens(q, t))) {
      scored.push({ product, score: 85 });
      continue;
    }

    // Subcategory, category, package size, or keyword match
    if (secondaryTerms.some((t) => matchesWholePhraseOrTokens(q, t))) {
      scored.push({ product, score: 65 });
    }
  }

  return scored.sort((a, b) => b.score - a.score).map((s) => s.product);
}
