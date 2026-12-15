import { StoreId, FulfilmentMode } from './data/stores';
import { ProductCategory } from './data/products';

export type Language = 'en' | 'kn';

export type SpeechLang = 'en-IN' | 'kn-IN' | 'hi-IN';

export type AppView = 'shops' | 'catalogue';

export type UserRole = 'customer' | 'owner';

export type SellingUnit = 'g' | 'kg' | 'ml' | 'L' | 'pcs' | 'pkt' | 'other';

export type BaseUnit = 'g' | 'ml' | 'pcs';

export interface ProductUnitConfig {
  sellingUnit: SellingUnit;
  baseUnit: BaseUnit;
  /** Number of base units that `price` applies to (e.g. 100 for ₹12/100g, 1000 for ₹30/kg, 1 for ₹45/pkt) */
  priceUnitBaseQty: number;
  /** Minimum orderable quantity in base units (e.g. 100g, 500g, 1 pkt) */
  minOrderBaseQty: number;
  /** Increment step in base units (e.g. 100g, 500g, 1 pkt) */
  stepBaseQty: number;
  /** Optional custom display label when sellingUnit === 'other' */
  customUnitLabel?: string;
}

export interface UserLocation {
  lat: number;
  lng: number;
}

export type AddressLabel = 'Home' | 'Work' | 'Other';

export interface AddressFormFields {
  houseNumber: string;
  streetName: string;
  area: string;
  landmark: string;
  city: string;
  pincode: string;
}

export interface SavedAddress extends AddressFormFields {
  id: string;
  uid: string;
  label: AddressLabel;
  formattedAddress: string;
  lat: number;
  lng: number;
  isDefault: boolean;
  createdAtMs?: number;
  updatedAtMs?: number;
}

export interface CartItem {
  productId: string;
  /** Quantity strictly stored in canonical base units (grams for g/kg, ml for ml/L, pieces for pcs/pkt/other) */
  quantity: number;
}

export interface UserAccount {
  uid: string;
  email: string;
  name: string;
  role: UserRole;
  /** Permanently bound registered shop ID for Shop Owner accounts */
  shopId?: StoreId;
  phone?: string;
  address?: string;
  createdAtMs?: number;
  updatedAtMs?: number;
}

export interface CustomerProfile {
  customerId: string;
  email: string;
  name: string;
  mobile: string;
  whatsappNumber?: string;
  whatsappConsent?: boolean;
  address: string;
  activeAddressId?: string;
  lat?: number;
  lng?: number;
  updatedAtMs?: number;
}

export interface AuthSession {
  role: UserRole;
  account: UserAccount;
  customer?: CustomerProfile;
}

export type OrderStatus =
  | 'Awaiting Payment Verification'
  | 'Payment Verified'
  | 'Payment Rejected'
  | 'Order Placed'
  | 'Order Confirmed'
  | 'Preparing Your Order'
  | 'Ready for Pickup'
  | 'Out for Delivery'
  | 'Delivered'
  | 'Cancelled'
  // Legacy statuses preserved for backward compatibility with earlier Firestore orders
  | 'Payment Pending'
  | 'Payment Failed'
  | 'New Order'
  | 'Pending'
  | 'Accepted'
  | 'Processing'
  | 'Preparing'
  | 'Out for Shop Delivery'
  | 'Completed';

export type PaymentMethod = 'UPI' | 'COD' | 'Cash on Delivery';

export type UpiChannel =
  | 'Google Pay'
  | 'PhonePe'
  | 'Paytm'
  | 'BHIM UPI'
  | 'Other UPI Apps'
  | 'UPI ID / QR';

export type PaymentStatus =
  | 'Awaiting Verification'
  | 'Payment Verified'
  | 'Payment Rejected'
  | 'Pending'
  | 'Paid'
  // Legacy statuses preserved for backward compatibility
  | 'Successful'
  | 'Failed'
  | 'Cancelled';

export interface KiranaOrderItem {
  productId: string;
  nameEn: string;
  nameKn: string;
  unitEn: string;
  image: string;
  /** Ordered quantity in canonical base units (e.g., 500 for 500g, 2000 for 2kg, 2 for 2 pkts) */
  quantity: number;
  /** Canonical base unit for this item */
  baseUnit?: BaseUnit;
  /** Human-readable quantity label e.g. "500 g", "2 kg", "1 pkt" */
  quantityLabel?: string;
  /** Selling price per `priceUnitBaseQty` (kept for backward compatibility & display) */
  unitPrice: number;
  /** Number of base units that unitPrice applies to (default 1 for legacy count orders) */
  priceUnitBaseQty?: number;
  lineTotal: number;
}

export interface KiranaOrder {
  id: string;
  orderNumber: string;
  storeId: StoreId;
  customerUid: string;
  customerEmail?: string;
  customerName: string;
  customerPhone: string;
  customerWhatsapp?: string;
  customerWhatsappConsent?: boolean;
  customerAddress: string;
  fulfilmentMode: FulfilmentMode;
  paymentMethod: PaymentMethod;
  paymentChannel?: UpiChannel;
  paymentStatus: PaymentStatus;
  merchantUpiId?: string;
  utrNumber?: string;
  paymentScreenshotUrl?: string;
  transactionId?: string;
  checkoutAttemptId?: string;
  paymentVerifiedAtMs?: number;
  verifiedByUid?: string;
  verifiedByName?: string;
  verificationNote?: string;
  stockDeducted?: boolean;
  status: OrderStatus;
  items: KiranaOrderItem[];
  totalItems: number;
  subtotal: number;
  discount: number;
  deliveryFee: number;
  grandTotal: number;
  createdAtMs: number;
  updatedAtMs: number;
}

/** Per-shop persisted inventory document (publicly readable so customers see live stock) */
export interface ShopInventoryRecord {
  productId: string;
  storeId: StoreId;
  /** Legacy/display stock quantity (in base units when stockBaseQty is present) */
  stockQty: number;
  /** Canonical stock quantity strictly in base units (g / ml / pcs) */
  stockBaseQty?: number;
  price: number;
  available: boolean;
  minStockAlert: number;
  /** Canonical min stock alert threshold in base units (g / ml / pcs) */
  minAlertBaseQty?: number;
  sellingUnit?: SellingUnit;
  baseUnit?: BaseUnit;
  priceUnitBaseQty?: number;
  minOrderBaseQty?: number;
  stepBaseQty?: number;
  customUnitLabel?: string;
  expiryDate?: string; // Optional YYYY-MM-DD
  /** Custom shop-added / PDF-imported product metadata when not in default catalog */
  isCustom?: boolean;
  nameEn?: string;
  nameKn?: string;
  nameHi?: string;
  brandName?: string;
  category?: ProductCategory;
  subcategory?: string;
  packageSize?: string;
  unitEn?: string;
  unitKn?: string;
  image?: string;
  imageFormat?: string;
  priceUnavailable?: boolean;
  needsReview?: boolean;
  sourcePdfHash?: string;
  createdAtMs?: number;
  baseIdentity?: string;
  lastOrderId?: string;
  deleted?: boolean;
  updatedAtMs?: number;
}

/** Private per-shop cost record (readable & writable ONLY by that shop's owner) */
export interface ShopProductCostRecord {
  productId: string;
  storeId: StoreId;
  /** Purchase cost per `priceUnitBaseQty` (matches the product's selling price unit!) */
  costPrice: number;
  updatedAtMs?: number;
}

export type ShopStatusMode = 'auto' | 'open' | 'closed';

/** Shop ownership document stored at shops/{shopId} (contains zero PII) */
export interface ShopOwnershipDoc {
  shopId: StoreId;
  nameEn: string;
  ownerUid: string;
  /** Owner-configured maximum delivery radius in km (0.5 to 50 km) */
  deliveryRadiusKm?: number;
  /** Owner-configured merchant UPI VPA for dynamic UPI QR checkout */
  merchantUpiId?: string;
  /** Owner-configured merchant display name for dynamic UPI QR checkout */
  merchantUpiName?: string;
  /** Owner-configured daily opening time in 24h HH:MM format */
  openingTime?: string;
  /** Owner-configured daily closing time in 24h HH:MM format */
  closingTime?: string;
  /** Owner-configured status mode: auto follows schedule, or manual open/closed override */
  manualStatus?: ShopStatusMode;
  updatedAtMs?: number;
  hasPendingWrites?: boolean;
}

/** Evaluated delivery serviceability for a registered Kirana shop relative to customer's confirmed coordinates */
export interface ShopServiceability {
  storeId: StoreId;
  distanceKm: number;
  maxDeliveryRadiusKm: number;
  hasConfirmedLocation: boolean;
  /** true when confirmed & within radius, false when confirmed & outside radius, null when location not yet confirmed */
  isDeliveryAvailable: boolean | null;
}

export interface PlacedOrder {
  id?: string;
  orderNumber: string;
  placedAt: string;
  fulfilmentMode: FulfilmentMode;
  paymentMethod: PaymentMethod;
  paymentChannel?: UpiChannel;
  paymentStatus: PaymentStatus;
  merchantUpiId?: string;
  utrNumber?: string;
  paymentScreenshotUrl?: string;
  transactionId?: string;
  status: OrderStatus;
  storeId: StoreId;
  totalItems: number;
  subtotal: number;
  discount: number;
  deliveryFee: number;
  grandTotal: number;
  customerName: string;
  customerEmail?: string;
  customerPhone: string;
  customerAddress: string;
}

export type OsmShopCategory = 'convenience' | 'grocery' | 'supermarket';

/** Discovery filter separating Kirana/Grocery shops from Supermarkets */
export type OsmDiscoveryFilter = 'kirana' | 'supermarket';

/** Official Places API (New) primary types supported for nearby shop discovery */
export type GoogleShopCategory =
  | 'grocery_store'
  | 'convenience_store'
  | 'supermarket';

/** Map discovery filter for Google Places nearby shops */
export type NearbyShopFilter = 'all' | 'kirana' | 'supermarket';

/** Nearby grocery, convenience, or supermarket shop discovered via Google Places API (New) */
export interface NearbyGoogleShop {
  id: string;
  name: string;
  category: GoogleShopCategory;
  primaryTypeDisplayName: string | null;
  lat: number;
  lng: number;
  distanceKm: number;
  formattedAddress: string | null;
  rating: number | null;
  userRatingCount: number | null;
  googleMapsURI: string | null;
}

/** Nearby kirana / grocery shop or supermarket discovered from OpenStreetMap via Overpass API (not a registered KiranaSetu store) */
export interface OsmDiscoveredShop {
  id: string;
  osmType: 'node' | 'way' | 'relation';
  osmId: number;
  name: string | null;
  displayName: string;
  category: OsmShopCategory;
  lat: number;
  lng: number;
  distanceKm: number;
  addressText: string | null;
  street?: string;
  area?: string;
  city?: string;
  postcode?: string;
  openingHours?: string;
}
