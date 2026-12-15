import { Product, PRODUCTS, StockMatrix } from '../data/products';
import { STORES, StoreId, StoreInfo } from '../data/stores';
import { ProductUnitConfig } from '../types';
import { normalizeQuery, searchProductsByIdentity } from './productSearch';
import {
  deriveDefaultUnitConfig,
  parseRequestedQuantityToBaseQty,
} from './unitMath';

export interface ReviewedListItem {
  uid: string;
  rawLine: string;
  /** Canonical base-unit quantity when matched (g / ml / pcs), or raw count when unmatched */
  quantity: number;
  requestedValue?: number;
  requestedUnit?: string;
  product: Product | null;
}

export interface ChithaAnalysis {
  matched: ReviewedListItem[];
  unmatched: ReviewedListItem[];
  availableAtActiveCount: number;
  missingAtActiveIds: string[];
  /** Nearby shops that can fulfil 100% of ALL matched items (never splitting orders) */
  completeAlternativeShops: StoreInfo[];
}

export type StockQtyResolver = (productId: string, storeId: StoreId) => number;
export type UnitConfigResolver = (product: Product) => ProductUnitConfig;

/**
 * KiranaSetu Strict Single-Shop Fulfilment Rule:
 * Recommends another nearby shop ONLY if that single shop has ALL required items
 * in stock (with sufficient canonical base-unit quantity if requestedQuantities is supplied).
 * Never splits an order across multiple shops.
 */
export function findCompleteFulfilmentShops(
  requiredProductIds: string[],
  excludeStoreId: StoreId,
  stockMatrix: StockMatrix,
  distanceOverrides?: Partial<Record<StoreId, number>>,
  requestedQuantities?: Record<string, number>,
  getStockQty?: StockQtyResolver
): StoreInfo[] {
  const uniqueIds = Array.from(new Set(requiredProductIds));
  if (uniqueIds.length === 0) return [];

  return STORES.filter((store) => {
    if (store.id === excludeStoreId) return false;
    return uniqueIds.every((pid) => {
      if (!stockMatrix[pid]?.[store.id]) return false;
      if (getStockQty && requestedQuantities?.[pid]) {
        return getStockQty(pid, store.id) >= requestedQuantities[pid];
      }
      return true;
    });
  }).sort((a, b) => {
    const distA = distanceOverrides?.[a.id] ?? a.distanceKm;
    const distB = distanceOverrides?.[b.id] ?? b.distanceKm;
    return distA - distB;
  });
}

const UNIT_PATTERN =
  '(?:kg|kgs|kilo|kilograms?|g|gm|gms|grams?|ml|l|lt|ltr|litres?|liters?|pcs?|pieces?|pkts?|packs?|packets?|nos|ಕೆಜಿ|ಕಿಲೋ|ಗ್ರಾಂ|ಲೀ|ಮಿಲಿ|किलो|किग्रा|ग्राम|लीटर|मिली)';

/**
 * Parses leading or trailing quantities WITH units from handwritten/typed/spoken lines.
 * Examples:
 * - "Rice – 2 kg" -> { qtyValue: 2, qtyUnit: "kg", cleaned: "Rice" }
 * - "Toor Dal - 500 g" -> { qtyValue: 500, qtyUnit: "g", cleaned: "Toor Dal" }
 * - "250g Mustard Seeds" -> { qtyValue: 250, qtyUnit: "g", cleaned: "Mustard Seeds" }
 * - "2x Thick Avalakki" -> { qtyValue: 2, qtyUnit: "", cleaned: "Thick Avalakki" }
 */
export function parseLineQuantity(line: string): {
  qtyValue: number;
  qtyUnit: string;
  cleaned: string;
} {
  const trimmed = line.trim();

  // 1. Trailing quantity + explicit unit: e.g. "Rice - 2 kg", "Toor Dal 500g", "Oil: 1.5 L"
  const trailingWithUnit = new RegExp(
    `^(.+?)\\s*(?:[-–—:,x×])?\\s*(\\d+(?:\\.\\d+)?)\\s*(${UNIT_PATTERN})\\.?\\s*$`,
    'i'
  );
  const mTrailingUnit = trimmed.match(trailingWithUnit);
  if (mTrailingUnit && mTrailingUnit[1].trim().length > 0) {
    return {
      qtyValue: Math.max(0.05, parseFloat(mTrailingUnit[2]) || 1),
      qtyUnit: mTrailingUnit[3].trim(),
      cleaned: mTrailingUnit[1].replace(/[-–—:,]+$/, '').trim(),
    };
  }

  // 2. Leading quantity + explicit unit: e.g. "2 kg Sona Masoori Rice", "500g Toor Dal"
  const leadingWithUnit = new RegExp(
    `^(\\d+(?:\\.\\d+)?)\\s*(${UNIT_PATTERN})\\.?\\s+(?:of\\s+)?(.+)$`,
    'i'
  );
  const mLeadingUnit = trimmed.match(leadingWithUnit);
  if (mLeadingUnit && mLeadingUnit[3].trim().length > 0) {
    return {
      qtyValue: Math.max(0.05, parseFloat(mLeadingUnit[1]) || 1),
      qtyUnit: mLeadingUnit[2].trim(),
      cleaned: mLeadingUnit[3].trim(),
    };
  }

  // 3. Leading multiplier: e.g. "2x Thick Avalakki" or "3 Biscuits"
  const leadingCount = trimmed.match(/^\s*(\d+)\s*(?:x|×)?\s+(.+)$/i);
  if (leadingCount) {
    const qtyValue = Math.min(20, Math.max(1, parseInt(leadingCount[1], 10)));
    return { qtyValue, qtyUnit: '', cleaned: leadingCount[2].trim() };
  }

  // 4. Trailing count: e.g. "Camphor - 2" or "Soap x 3"
  const trailingCount = trimmed.match(/^(.+?)\s*(?:x|×|-|–|—)\s*(\d+)\s*$/i);
  if (trailingCount) {
    const qtyValue = Math.min(20, Math.max(1, parseInt(trailingCount[2], 10)));
    return { qtyValue, qtyUnit: '', cleaned: trailingCount[1].trim() };
  }

  return { qtyValue: 1, qtyUnit: '', cleaned: trimmed };
}

function stripUnits(query: string): string {
  return normalizeQuery(
    query.replace(
      /[\d.,]+(?:\s*(?:kg|kgs|kilo|g|gm|gms|grams?|ml|l|ltr|pcs|pack|pkt|packets?|ಕಿಲೋ|ಕೆಜಿ|ಗ್ರಾಂ|किलो|ग्राम))?/gi,
      ''
    )
  );
}

export function matchSingleQueryToProduct(
  query: string,
  catalog: Product[] = PRODUCTS
): Product | null {
  const cleaned = stripUnits(query);
  if (!cleaned) return null;

  const exactMatches = searchProductsByIdentity(catalog, cleaned);
  if (exactMatches.length > 0) {
    return exactMatches[0];
  }
  return null;
}

/**
 * Splits spoken transcripts (English, Kannada, Hindi) or pasted lists into individual item lines.
 */
export function splitSpokenOrTypedList(rawText: string): string[] {
  return rawText
    .split(/\r?\n|,|;|\s+(?:and|aur|mattu|और|ಮತ್ತು)\s+/i)
    .map((l) => l.replace(/^[-•*\d.)]+\s*/, '').trim())
    .filter((l) => l.length > 0);
}

export interface ChithaInputEntry {
  rawLine: string;
  quantityValue?: number;
  quantityUnit?: string;
}

export function buildReviewedItemsFromLines(
  entries: ChithaInputEntry[],
  catalog: Product[] = PRODUCTS,
  getUnitConfig?: UnitConfigResolver
): ReviewedListItem[] {
  const seenProductMap = new Map<string, ReviewedListItem>();
  const result: ReviewedListItem[] = [];

  entries.forEach((entry, idx) => {
    const parsed = parseLineQuantity(entry.rawLine);
    const qtyValue =
      typeof entry.quantityValue === 'number' && entry.quantityValue > 0
        ? entry.quantityValue
        : parsed.qtyValue;
    const qtyUnit =
      typeof entry.quantityUnit === 'string' && entry.quantityUnit.trim()
        ? entry.quantityUnit.trim()
        : parsed.qtyUnit;

    const product = matchSingleQueryToProduct(parsed.cleaned, catalog);

    if (product) {
      const unitCfg = getUnitConfig
        ? getUnitConfig(product)
        : deriveDefaultUnitConfig(product);
      const baseQty = parseRequestedQuantityToBaseQty(qtyValue, qtyUnit, unitCfg);
      const existing = seenProductMap.get(product.id);
      if (existing) {
        existing.quantity += baseQty;
        return;
      }
      const item: ReviewedListItem = {
        uid: `m-${product.id}-${idx}-${Date.now()}`,
        rawLine: entry.rawLine,
        quantity: baseQty,
        requestedValue: qtyValue,
        requestedUnit: qtyUnit,
        product,
      };
      seenProductMap.set(product.id, item);
      result.push(item);
    } else {
      result.push({
        uid: `u-${idx}-${Date.now()}`,
        rawLine: entry.rawLine,
        quantity: Math.max(1, Math.round(qtyValue)),
        requestedValue: qtyValue,
        requestedUnit: qtyUnit,
        product: null,
      });
    }
  });

  return result;
}

export function evaluateReviewedItems(
  items: ReviewedListItem[],
  activeStoreId: StoreId,
  stockMatrix: StockMatrix,
  distanceOverrides?: Partial<Record<StoreId, number>>,
  getStockQty?: StockQtyResolver
): ChithaAnalysis {
  const matched = items.filter((i) => i.product !== null);
  const unmatched = items.filter((i) => i.product === null);

  const requestedQuantities: Record<string, number> = {};
  for (const item of matched) {
    if (item.product) {
      requestedQuantities[item.product.id] = item.quantity;
    }
  }

  const matchedIds = matched.map((i) => i.product!.id);
  const missingAtActiveIds = matchedIds.filter((pid) => {
    if (!stockMatrix[pid]?.[activeStoreId]) return true;
    if (
      getStockQty &&
      getStockQty(pid, activeStoreId) < (requestedQuantities[pid] ?? 1)
    ) {
      return true;
    }
    return false;
  });
  const availableAtActiveCount = matchedIds.length - missingAtActiveIds.length;

  const completeAlternativeShops =
    missingAtActiveIds.length > 0
      ? findCompleteFulfilmentShops(
          matchedIds,
          activeStoreId,
          stockMatrix,
          distanceOverrides,
          requestedQuantities,
          getStockQty
        )
      : [];

  return {
    matched,
    unmatched,
    availableAtActiveCount,
    missingAtActiveIds,
    completeAlternativeShops,
  };
}

export const SAMPLE_CHITHAS = [
  {
    id: 'festival-pooja',
    titleEn: 'Festival & Spice Chitha',
    titleKn: 'ಹಬ್ಬ ಮತ್ತು ಮಸಾಲೆ ಚೀಟಿ',
    text: `Sona Masoori Rice - 2 kg
Toor Dal - 500 g
Mandya Jaggery - 1 kg
Mustard Seeds - 250 g
Pure Camphor - 1`,
  },
  {
    id: 'monthly-pantry',
    titleEn: 'Monthly Family Pantry (ಕನ್ನಡ + EN)',
    titleKn: 'ತಿಂಗಳ ಕುಟುಂಬ ದಿನಸಿ ಚೀಟಿ',
    text: `ಸೋನಾ ಮಸೂರಿ ಅಕ್ಕಿ 2 ಕೆಜಿ
ತೊಗರಿ ಬೇಳೆ 500 ಗ್ರಾಂ
Thick Avalakki - 1 kg
Bansi Wheat Rava - 500 g
Ragi Flour - 1 kg
Cumin Seeds - 200 g`,
  },
];
