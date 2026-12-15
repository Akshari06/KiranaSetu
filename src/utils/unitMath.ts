import { Product } from '../data/products';
import { StoreId } from '../data/stores';
import {
  BaseUnit,
  Language,
  ProductUnitConfig,
  SellingUnit,
  ShopInventoryRecord,
} from '../types';

export const SELLING_UNIT_OPTIONS: {
  value: SellingUnit;
  label: string;
  baseUnit: BaseUnit;
}[] = [
  { value: 'g', label: 'Gram (g)', baseUnit: 'g' },
  { value: 'kg', label: 'Kilogram (kg)', baseUnit: 'g' },
  { value: 'ml', label: 'Millilitre (ml)', baseUnit: 'ml' },
  { value: 'L', label: 'Litre (L)', baseUnit: 'ml' },
  { value: 'pcs', label: 'Pieces (pcs)', baseUnit: 'pcs' },
  { value: 'pkt', label: 'Packet (pkt)', baseUnit: 'pcs' },
  { value: 'other', label: 'Other Unit', baseUnit: 'pcs' },
];

export function getBaseUnitForSellingUnit(unit: SellingUnit): BaseUnit {
  if (unit === 'g' || unit === 'kg') return 'g';
  if (unit === 'ml' || unit === 'L') return 'ml';
  return 'pcs';
}

export type StockAvailabilityStatus = 'in-stock' | 'only-few-left' | 'out-of-stock';

/**
 * Identifies legacy unpriced zero-stock Firestore inventory stubs created before catalog pricing
 * was populated, without ever misclassifying a real shop owner's stock=0 edit or order depletion.
 */
export function isLegacyUnpricedStub(inv?: ShopInventoryRecord): boolean {
  if (!inv || inv.deleted || inv.isCustom) return false;
  const rawStock =
    typeof inv.stockBaseQty === 'number' ? inv.stockBaseQty : inv.stockQty;
  return inv.price <= 0 && !inv.lastOrderId && rawStock === 0;
}

function isPackagedDiscreteProduct(product: Product): boolean {
  return Boolean(
    product.brandName?.trim() ||
      product.id.startsWith('brand-') ||
      product.id.startsWith('pdf-') ||
      product.id.startsWith('prod-') ||
      product.id.startsWith('kirana-')
  );
}

/**
 * Derives realistic default flexible unit configuration from each existing catalogue product's unitEn
 * while preserving exact existing prices and stock proportionality.
 */
export function deriveDefaultUnitConfig(product: Product): ProductUnitConfig {
  const u = (product.unitEn || '').trim().toLowerCase();
  const pkg = `${u} ${(product.packageSize || '').toLowerCase()} ${(product.nameEn || '').toLowerCase()}`;

  // Branded & sealed packaged grocery items are sold by discrete pack/piece (1 pkt / 1 pc)
  if (isPackagedDiscreteProduct(product)) {
    const isPieceItem =
      /\b(bar|bottle|jar|tin|can|roll|pc|pcs|piece|soap|brush|case|loofah|diya|lamp|tube)\b/.test(
        pkg
      );
    return {
      sellingUnit: isPieceItem ? 'pcs' : 'pkt',
      baseUnit: 'pcs',
      priceUnitBaseQty: 1,
      minOrderBaseQty: 1,
      stepBaseQty: 1,
    };
  }

  // Exact kg matches (e.g. "1 kg", "2 kg", "5 kg")
  const kgMatch = u.match(/^(\d+(?:\.\d+)?)\s*kg\b/);
  if (kgMatch) {
    const kgVal = parseFloat(kgMatch[1]) || 1;
    const baseQty = Math.round(kgVal * 1000);
    return {
      sellingUnit: 'kg',
      baseUnit: 'g',
      priceUnitBaseQty: baseQty,
      minOrderBaseQty: baseQty >= 1000 ? 500 : Math.max(100, baseQty),
      stepBaseQty: baseQty >= 1000 ? 500 : Math.max(100, Math.round(baseQty / 2)),
    };
  }

  // Exact gram matches (e.g. "500 g", "250 g", "200 g", "100 g", "50 g")
  const gMatch = u.match(/^(\d+(?:\.\d+)?)\s*(?:g|gm|gms|grams?)\b/);
  if (gMatch) {
    const gVal = Math.round(parseFloat(gMatch[1]) || 100);
    if (gVal >= 500) {
      return {
        sellingUnit: 'g',
        baseUnit: 'g',
        priceUnitBaseQty: gVal,
        minOrderBaseQty: 250,
        stepBaseQty: 250,
      };
    }
    if (gVal >= 200) {
      return {
        sellingUnit: 'g',
        baseUnit: 'g',
        priceUnitBaseQty: gVal,
        minOrderBaseQty: 100,
        stepBaseQty: 50,
      };
    }
    return {
      sellingUnit: 'g',
      baseUnit: 'g',
      priceUnitBaseQty: gVal,
      minOrderBaseQty: Math.min(gVal, 50),
      stepBaseQty: Math.min(gVal, 50),
    };
  }

  // Litre matches (e.g. "1 L")
  const lMatch = u.match(/^(\d+(?:\.\d+)?)\s*(?:l|ltr|litre|liter)s?\b/);
  if (lMatch) {
    const mlVal = Math.round((parseFloat(lMatch[1]) || 1) * 1000);
    return {
      sellingUnit: 'L',
      baseUnit: 'ml',
      priceUnitBaseQty: mlVal,
      minOrderBaseQty: mlVal >= 1000 ? 500 : mlVal,
      stepBaseQty: mlVal >= 1000 ? 500 : Math.max(100, Math.round(mlVal / 2)),
    };
  }

  // ml matches
  const mlMatch = u.match(/^(\d+(?:\.\d+)?)\s*ml\b/);
  if (mlMatch) {
    const mlVal = Math.round(parseFloat(mlMatch[1]) || 100);
    return {
      sellingUnit: 'ml',
      baseUnit: 'ml',
      priceUnitBaseQty: mlVal,
      minOrderBaseQty: mlVal >= 200 ? 100 : mlVal,
      stepBaseQty: mlVal >= 200 ? 100 : mlVal,
    };
  }

  // Packet / Box / Pack / Pieces
  if (u.includes('pack') || u.includes('pkt') || u.includes('box') || u.includes('pouch')) {
    return {
      sellingUnit: 'pkt',
      baseUnit: 'pcs',
      priceUnitBaseQty: 1,
      minOrderBaseQty: 1,
      stepBaseQty: 1,
    };
  }

  return {
    sellingUnit: 'pcs',
    baseUnit: 'pcs',
    priceUnitBaseQty: 1,
    minOrderBaseQty: 1,
    stepBaseQty: 1,
  };
}

/**
 * Resolves the active ProductUnitConfig for a product at a specific shop,
 * preferring shop-owner-saved Firestore unit settings over catalog defaults.
 */
export function resolveUnitConfig(
  product: Product,
  inv?: ShopInventoryRecord
): ProductUnitConfig {
  const def = deriveDefaultUnitConfig(product);
  if (!inv || !inv.sellingUnit || isLegacyUnpricedStub(inv)) return def;

  const sellingUnit = inv.sellingUnit;
  const baseUnit = inv.baseUnit ?? getBaseUnitForSellingUnit(sellingUnit);
  const priceUnitBaseQty = Math.max(
    1,
    Math.round(inv.priceUnitBaseQty ?? def.priceUnitBaseQty)
  );
  const minOrderBaseQty = Math.max(
    1,
    Math.round(inv.minOrderBaseQty ?? def.minOrderBaseQty)
  );
  const stepBaseQty = Math.max(
    1,
    Math.round(inv.stepBaseQty ?? def.stepBaseQty)
  );

  return {
    sellingUnit,
    baseUnit,
    priceUnitBaseQty,
    minOrderBaseQty,
    stepBaseQty,
    customUnitLabel: inv.customUnitLabel,
  };
}

/**
 * Returns live available stock strictly in canonical base units (g, ml, or pcs).
 * Availability is derived directly from live inventory quantity (> 0 = available, 0 = out of stock).
 */
export function resolveStockBaseQty(
  product: Product,
  storeId: StoreId,
  inv?: ShopInventoryRecord
): number {
  const def = deriveDefaultUnitConfig(product);
  if (inv && !isLegacyUnpricedStub(inv)) {
    if (inv.deleted) return 0;
    if (typeof inv.stockBaseQty === 'number') {
      return Math.max(0, Math.round(inv.stockBaseQty));
    }
    // Backward compatibility for legacy docs that stored pack/unit counts in stockQty
    return Math.max(0, Math.round(inv.stockQty * def.priceUnitBaseQty));
  }
  if (!product.initialStock[storeId]) return 0;
  return Math.max(0, Math.round(product.defaultStockQty * def.priceUnitBaseQty));
}

/**
 * Canonical stock status rules:
 * - Quantity === 0 (or below minimum orderable unit) -> 'out-of-stock'
 * - Quantity between 1 and 5 units -> 'only-few-left'
 * - Quantity greater than 5 units -> 'in-stock'
 */
export function getStockAvailabilityStatus(
  stockBaseQty: number,
  unitConfig: ProductUnitConfig
): StockAvailabilityStatus {
  if (stockBaseQty <= 0 || stockBaseQty < unitConfig.minOrderBaseQty) {
    return 'out-of-stock';
  }
  const unitsLeft = stockBaseQty / Math.max(1, unitConfig.priceUnitBaseQty);
  if (unitsLeft <= 5) {
    return 'only-few-left';
  }
  return 'in-stock';
}

export function resolveMinAlertBaseQty(
  product: Product,
  inv?: ShopInventoryRecord
): number {
  const def = deriveDefaultUnitConfig(product);
  if (inv) {
    if (typeof inv.minAlertBaseQty === 'number') {
      return Math.max(0, Math.round(inv.minAlertBaseQty));
    }
    return Math.max(0, Math.round(inv.minStockAlert * def.priceUnitBaseQty));
  }
  return Math.max(0, Math.round(product.defaultMinAlert * def.priceUnitBaseQty));
}

/**
 * Computes exact price for a selected base-unit quantity.
 * Example: Toor Dal ₹12 per 100g -> 100g = ₹12, 200g = ₹24, 500g = ₹60, 1000g (1kg) = ₹120.
 */
export function computeLinePrice(
  baseQty: number,
  price: number,
  unitConfig: ProductUnitConfig
): number {
  if (baseQty <= 0 || price <= 0 || unitConfig.priceUnitBaseQty <= 0) return 0;
  return Math.round(((baseQty / unitConfig.priceUnitBaseQty) * price) * 100) / 100;
}

/**
 * Formats a base-unit quantity for clear human display (e.g. "500 g", "1 kg", "1.5 kg", "250 ml", "2 pkts").
 */
export function formatBaseQty(
  baseQty: number,
  unitConfig: Pick<ProductUnitConfig, 'baseUnit' | 'sellingUnit' | 'customUnitLabel'>,
  lang: Language = 'en'
): string {
  const qty = Math.max(0, Math.round(baseQty));
  if (unitConfig.baseUnit === 'g') {
    if (qty >= 1000) {
      const kg = Math.round((qty / 1000) * 1000) / 1000;
      return `${kg} ${lang === 'kn' ? 'ಕೆಜಿ' : 'kg'}`;
    }
    return `${qty} ${lang === 'kn' ? 'ಗ್ರಾಂ' : 'g'}`;
  }
  if (unitConfig.baseUnit === 'ml') {
    if (qty >= 1000) {
      const l = Math.round((qty / 1000) * 1000) / 1000;
      return `${l} ${lang === 'kn' ? 'ಲೀ' : 'L'}`;
    }
    return `${qty} ${lang === 'kn' ? 'ಮಿಲಿ' : 'ml'}`;
  }
  if (unitConfig.sellingUnit === 'pkt') {
    return `${qty} ${lang === 'kn' ? 'ಪ್ಯಾಕ್' : qty === 1 ? 'pkt' : 'pkts'}`;
  }
  if (unitConfig.sellingUnit === 'other' && unitConfig.customUnitLabel) {
    return `${qty} ${unitConfig.customUnitLabel}`;
  }
  return `${qty} ${lang === 'kn' ? 'ನಂ' : qty === 1 ? 'pc' : 'pcs'}`;
}

/**
 * Formats price per configured unit (e.g. "₹12 / 100 g", "₹30 / kg", "₹45 / pkt").
 */
export function formatPricePerUnit(
  price: number,
  unitConfig: ProductUnitConfig,
  lang: Language = 'en'
): string {
  const unitStr = formatBaseQty(unitConfig.priceUnitBaseQty, unitConfig, lang);
  const cleanUnit =
    unitStr === '1 kg'
      ? 'kg'
      : unitStr === '1 L'
        ? 'L'
        : unitStr === '1 pkt'
          ? 'pkt'
          : unitStr === '1 pc'
            ? 'pc'
            : unitStr;
  return `₹${price} / ${cleanUnit}`;
}

/**
 * Snaps an arbitrary requested base quantity to the nearest valid shop step >= minOrderBaseQty
 * and <= maxStockBaseQty (if provided).
 */
export function snapToValidStep(
  requestedBaseQty: number,
  unitConfig: ProductUnitConfig,
  maxStockBaseQty?: number
): number {
  const min = Math.max(1, unitConfig.minOrderBaseQty);
  const step = Math.max(1, unitConfig.stepBaseQty);
  let qty = Math.max(min, Math.round(requestedBaseQty));

  if (qty > min) {
    const stepsAboveMin = Math.round((qty - min) / step);
    qty = min + Math.max(0, stepsAboveMin) * step;
  }

  if (typeof maxStockBaseQty === 'number' && maxStockBaseQty > 0 && qty > maxStockBaseQty) {
    if (maxStockBaseQty < min) return 0;
    const maxSteps = Math.floor((maxStockBaseQty - min) / step);
    qty = min + Math.max(0, maxSteps) * step;
  }

  return qty;
}

/**
 * Converts a parsed OCR or typed quantity + unit (e.g. 2 + "kg", 500 + "g", 250 + "g", 2 + "")
 * into the product's canonical base units (never treating 500 g as 500 pieces!).
 */
export function parseRequestedQuantityToBaseQty(
  value: number | null | undefined,
  rawUnit: string | null | undefined,
  unitConfig: ProductUnitConfig
): number {
  const num = typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 1;
  const u = (rawUnit || '').trim().toLowerCase();

  if (unitConfig.baseUnit === 'g') {
    if (/^(kg|kgs|kilo|kilogram|kilograms|ಕೆಜಿ|ಕಿಲೋ|किलो|किग्रा)$/.test(u)) {
      return snapToValidStep(Math.round(num * 1000), unitConfig);
    }
    if (/^(g|gm|gms|gram|grams|ಗ್ರಾಂ|ग्राम)$/.test(u)) {
      return snapToValidStep(Math.round(num), unitConfig);
    }
    // No explicit weight unit written: treat number as multiples of the product's pricing unit
    return snapToValidStep(Math.round(num * unitConfig.priceUnitBaseQty), unitConfig);
  }

  if (unitConfig.baseUnit === 'ml') {
    if (/^(l|lt|ltr|litre|litres|liter|liters|ಲೀ|लीटर)$/.test(u)) {
      return snapToValidStep(Math.round(num * 1000), unitConfig);
    }
    if (/^(ml|millilitre|millilitres|milliliter|ಮಿಲಿ|मिली)$/.test(u)) {
      return snapToValidStep(Math.round(num), unitConfig);
    }
    return snapToValidStep(Math.round(num * unitConfig.priceUnitBaseQty), unitConfig);
  }

  // Count-based item (pcs / pkt / other)
  return snapToValidStep(Math.max(1, Math.round(num)), unitConfig);
}

/**
 * Converts a display value entered in Shop Owner Portal (in kg if sellingUnit==='kg', etc.)
 * to canonical base units.
 */
export function displayValueToBaseQty(
  displayValue: number,
  sellingUnit: SellingUnit
): number {
  if (!Number.isFinite(displayValue) || displayValue < 0) return 0;
  if (sellingUnit === 'kg' || sellingUnit === 'L') {
    return Math.round(displayValue * 1000);
  }
  return Math.round(displayValue);
}

export function baseQtyToDisplayValue(
  baseQty: number,
  sellingUnit: SellingUnit
): number {
  if (!Number.isFinite(baseQty) || baseQty <= 0) return 0;
  if (sellingUnit === 'kg' || sellingUnit === 'L') {
    return Math.round((baseQty / 1000) * 1000) / 1000;
  }
  return Math.round(baseQty);
}
