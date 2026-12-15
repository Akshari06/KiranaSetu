import React, { useMemo, useRef, useState } from 'react';
import { auth } from '../../firebase';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Edit3,
  FileUp,
  Loader2,
  PackagePlus,
  PlusCircle,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  CATEGORIES,
  Product,
  ProductCategory,
  PRODUCTS,
} from '../../data/products';
import { StoreId, StoreInfo } from '../../data/stores';
import { ProductImage } from '../ProductImage';
import {
  ExtractedPdfCatalogProduct,
  PdfImportSummary,
} from '../../services/kiranaDb';
import {
  SellingUnit,
  ShopInventoryRecord,
  ShopProductCostRecord,
} from '../../types';
import {
  baseQtyToDisplayValue,
  displayValueToBaseQty,
  formatBaseQty,
  formatPricePerUnit,
  getBaseUnitForSellingUnit,
  resolveMinAlertBaseQty,
  resolveStockBaseQty,
  resolveUnitConfig,
  SELLING_UNIT_OPTIONS,
} from '../../utils/unitMath';
import {
  getStockHealthStatus,
  StockAlertGroups,
} from '../../utils/shopAnalytics';

interface RowDraft {
  sellingUnit: SellingUnit;
  priceUnitDisplay: string;
  minOrderDisplay: string;
  stepDisplay: string;
  stockDisplay: string;
  minAlertDisplay: string;
  price: string;
  costPrice: string;
  expiryDate: string;
  available: boolean;
}

interface EditModalState {
  product: Product;
  nameEn: string;
  nameKn: string;
  nameHi: string;
  brandName: string;
  subcategory: string;
  packageSize: string;
  needsReview: boolean;
  category: ProductCategory;
  image: string;
  sellingUnit: SellingUnit;
  priceUnitDisplay: string;
  minOrderDisplay: string;
  stepDisplay: string;
  stockDisplay: string;
  minAlertDisplay: string;
  price: string;
  costPrice: string;
  expiryDate: string;
  available: boolean;
}

const IMAGE_CHOICES = PRODUCTS.slice(0, 30).map((p) => ({
  path: p.image,
  label: p.nameEn,
}));

interface OwnerInventoryTabProps {
  ownedShopId: StoreId;
  ownedStore: StoreInfo;
  shopCatalog: Product[];
  shopInventory: Record<string, ShopInventoryRecord>;
  shopCosts: Record<string, ShopProductCostRecord>;
  stockAlerts: StockAlertGroups;
  onSaveInventoryRow: (
    product: Product,
    payload: {
      sellingUnit: SellingUnit;
      priceUnitBaseQty: number;
      minOrderBaseQty: number;
      stepBaseQty: number;
      stockBaseQty: number;
      minAlertBaseQty: number;
      price: number;
      costPrice: number | null;
      expiryDate?: string;
      available: boolean;
      nameEn?: string;
      nameKn?: string;
      nameHi?: string;
      brandName?: string;
      subcategory?: string;
      packageSize?: string;
      needsReview?: boolean;
      category?: ProductCategory;
      image?: string;
    }
  ) => Promise<void>;
  onAddNewProduct: (payload: {
    nameEn: string;
    nameKn: string;
    nameHi: string;
    category: ProductCategory;
    sellingUnit: SellingUnit;
    priceUnitBaseQty: number;
    minOrderBaseQty: number;
    stepBaseQty: number;
    stockBaseQty: number;
    minAlertBaseQty: number;
    price: number;
    costPrice: number | null;
    expiryDate?: string;
    image: string;
  }) => Promise<void>;
  onImportPdfCatalog: (
    items: ExtractedPdfCatalogProduct[]
  ) => Promise<PdfImportSummary>;
  onReceiveStock: (product: Product, addBaseQty: number) => Promise<void>;
  onDeleteProduct: (product: Product) => Promise<void>;
  onRestoreDeletedProduct: (productId: string) => Promise<void>;
}

export const OwnerInventoryTab: React.FC<OwnerInventoryTabProps> = ({
  ownedShopId,
  ownedStore,
  shopCatalog,
  shopInventory,
  shopCosts,
  stockAlerts,
  onSaveInventoryRow,
  onAddNewProduct,
  onImportPdfCatalog,
  onReceiveStock,
  onDeleteProduct,
  onRestoreDeletedProduct,
}) => {
  const [stockSearch, setStockSearch] = useState('');
  const [stockFilter, setStockFilter] = useState<
    'all' | 'in' | 'low' | 'out' | 'review'
  >('all');
  const [categoryFilter, setCategoryFilter] = useState<'All' | ProductCategory>(
    'All'
  );
  const [drafts, setDrafts] = useState<Record<string, RowDraft>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteProduct, setConfirmDeleteProduct] =
    useState<Product | null>(null);

  // Receive Stock Arrival modal state
  const [arrivalProduct, setArrivalProduct] = useState<Product | null>(null);
  const [arrivalQtyDisplay, setArrivalQtyDisplay] = useState('5');
  const [receivingStock, setReceivingStock] = useState(false);

  // Edit Full Product Details Modal state
  const [editModal, setEditModal] = useState<EditModalState | null>(null);
  const [savingEditModal, setSavingEditModal] = useState(false);

  // Deleted default items recovery drawer
  const [showDeletedPanel, setShowDeletedPanel] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);

  // Automated PDF Catalog Import State
  const pdfInputRef = useRef<HTMLInputElement | null>(null);
  const [showPdfPanel, setShowPdfPanel] = useState(false);
  const [pdfProcessing, setPdfProcessing] = useState(false);
  const [pdfStageText, setPdfStageText] = useState('');
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [pdfReport, setPdfReport] = useState<{
    fileName: string;
    totalPages: number;
    summary: PdfImportSummary;
    extractedItems: ExtractedPdfCatalogProduct[];
  } | null>(null);

  // Add New Product Form
  const [showAddForm, setShowAddForm] = useState(false);
  const [newNameEn, setNewNameEn] = useState('');
  const [newNameKn, setNewNameKn] = useState('');
  const [newNameHi, setNewNameHi] = useState('');
  const [newCategory, setNewCategory] =
    useState<ProductCategory>('Pooja & Staples');
  const [newSellingUnit, setNewSellingUnit] = useState<SellingUnit>('kg');
  const [newPriceBasis, setNewPriceBasis] = useState('1');
  const [newMinOrder, setNewMinOrder] = useState('0.5');
  const [newStepQty, setNewStepQty] = useState('0.5');
  const [newPrice, setNewPrice] = useState('');
  const [newCostPrice, setNewCostPrice] = useState('');
  const [newStockDisplay, setNewStockDisplay] = useState('15');
  const [newMinAlertDisplay, setNewMinAlertDisplay] = useState('3');
  const [newExpiry, setNewExpiry] = useState('');
  const [newImage, setNewImage] = useState(IMAGE_CHOICES[0].path);
  const [addingProduct, setAddingProduct] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const deletedBaseProducts = useMemo(() => {
    return PRODUCTS.filter((p) => shopInventory[p.id]?.deleted);
  }, [shopInventory]);

  const categoryOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of CATEGORIES) {
      map.set(c.id, c.labelEn);
    }
    for (const p of shopCatalog) {
      if (p.category && !map.has(p.category)) {
        map.set(p.category, p.category);
      }
    }
    return Array.from(map.entries()).map(([id, labelEn]) => ({
      id: id as 'All' | ProductCategory,
      labelEn,
    }));
  }, [shopCatalog]);

  const isProductFlaggedForReview = (p: Product, inv?: ShopInventoryRecord) => {
    const effectivePrice = inv && inv.price > 0 ? inv.price : p.price;
    const isUnpriced = Boolean(p.priceUnavailable) || effectivePrice <= 0;
    return Boolean(
      p.needsReview ||
        p.needsManualVerification ||
        p.category === 'Needs Classification' ||
        p.category === 'Needs Review' ||
        isUnpriced
    );
  };

  const counts = useMemo(() => {
    let inStock = 0;
    let low = 0;
    let out = 0;
    let review = 0;
    for (const p of shopCatalog) {
      const inv = shopInventory[p.id];
      const stockBase = resolveStockBaseQty(p, ownedShopId, inv);
      const minAlertBase = resolveMinAlertBaseQty(p, inv);
      const avail = stockBase > 0 && !inv?.deleted;
      const status = getStockHealthStatus(stockBase, minAlertBase, avail);
      if (status === 'In Stock') inStock += 1;
      else if (status === 'Low Stock') low += 1;
      else out += 1;
      if (isProductFlaggedForReview(p, inv)) review += 1;
    }
    return { all: shopCatalog.length, inStock, low, out, review };
  }, [shopCatalog, shopInventory, ownedShopId]);

  const filteredStockProducts = useMemo(() => {
    const q = stockSearch.trim().toLowerCase();
    return shopCatalog.filter((p) => {
      if (categoryFilter !== 'All' && p.category !== categoryFilter) {
        return false;
      }
      const inv = shopInventory[p.id];
      const stockBase = resolveStockBaseQty(p, ownedShopId, inv);
      const minAlertBase = resolveMinAlertBaseQty(p, inv);
      const avail = stockBase > 0 && !inv?.deleted;
      const status = getStockHealthStatus(stockBase, minAlertBase, avail);

      if (stockFilter === 'in' && status !== 'In Stock') return false;
      if (stockFilter === 'low' && status !== 'Low Stock') return false;
      if (stockFilter === 'out' && status !== 'Out of Stock') return false;
      if (stockFilter === 'review' && !isProductFlaggedForReview(p, inv)) return false;

      if (!q) return true;
      return (
        p.nameEn.toLowerCase().includes(q) ||
        p.nameKn.toLowerCase().includes(q) ||
        p.nameHi.toLowerCase().includes(q) ||
        (p.brandName ?? '').toLowerCase().includes(q) ||
        (p.variant ?? '').toLowerCase().includes(q) ||
        (p.subcategory ?? '').toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    });
  }, [shopCatalog, shopInventory, ownedShopId, stockSearch, stockFilter, categoryFilter]);

  const getRowValues = (product: Product): RowDraft => {
    const existing = drafts[product.id];
    if (existing) return existing;

    const inv = shopInventory[product.id];
    const costRec = shopCosts[product.id];
    const unitCfg = resolveUnitConfig(product, inv);
    const stockBase = resolveStockBaseQty(product, ownedShopId, inv);
    const minAlertBase = resolveMinAlertBaseQty(product, inv);
    const available = stockBase > 0 && !inv?.deleted;
    const price = inv && inv.price > 0 ? inv.price : product.price;
    const expiryDate = inv?.expiryDate ?? '';
    const costPrice =
      costRec && typeof costRec.costPrice === 'number'
        ? String(costRec.costPrice)
        : '';

    return {
      sellingUnit: unitCfg.sellingUnit,
      priceUnitDisplay: String(
        baseQtyToDisplayValue(unitCfg.priceUnitBaseQty, unitCfg.sellingUnit)
      ),
      minOrderDisplay: String(
        baseQtyToDisplayValue(unitCfg.minOrderBaseQty, unitCfg.sellingUnit)
      ),
      stepDisplay: String(
        baseQtyToDisplayValue(unitCfg.stepBaseQty, unitCfg.sellingUnit)
      ),
      stockDisplay: String(
        baseQtyToDisplayValue(stockBase, unitCfg.sellingUnit)
      ),
      minAlertDisplay: String(
        baseQtyToDisplayValue(minAlertBase, unitCfg.sellingUnit)
      ),
      price: String(price),
      costPrice,
      expiryDate,
      available,
    };
  };

  const updateRowDraft = (product: Product, patch: Partial<RowDraft>) => {
    const current = getRowValues(product);
    setDrafts((prev) => ({
      ...prev,
      [product.id]: { ...current, ...patch },
    }));
  };

  const handleQuickSave = async (product: Product) => {
    const vals = getRowValues(product);
    const sellingUnit = vals.sellingUnit;
    const stockBaseQty = Math.max(
      0,
      displayValueToBaseQty(parseFloat(vals.stockDisplay || '0') || 0, sellingUnit)
    );
    const minAlertBaseQty = Math.max(
      0,
      displayValueToBaseQty(parseFloat(vals.minAlertDisplay || '0') || 0, sellingUnit)
    );
    const priceUnitBaseQty = Math.max(
      1,
      displayValueToBaseQty(parseFloat(vals.priceUnitDisplay || '1') || 1, sellingUnit)
    );
    const minOrderBaseQty = Math.max(
      1,
      displayValueToBaseQty(parseFloat(vals.minOrderDisplay || '1') || 1, sellingUnit)
    );
    const stepBaseQty = Math.max(
      1,
      displayValueToBaseQty(parseFloat(vals.stepDisplay || '1') || 1, sellingUnit)
    );
    const rawPrice = parseFloat(vals.price || '0');
    const parsedPrice =
      Number.isFinite(rawPrice) && rawPrice > 0
        ? rawPrice
        : product.price > 0
          ? product.price
          : 0;
    const parsedCost = vals.costPrice.trim()
      ? Math.max(0, parseFloat(vals.costPrice))
      : null;

    setSavingId(product.id);
    try {
      await onSaveInventoryRow(product, {
        sellingUnit,
        priceUnitBaseQty,
        minOrderBaseQty,
        stepBaseQty,
        stockBaseQty,
        minAlertBaseQty,
        price: parsedPrice,
        costPrice: parsedCost !== null && !Number.isNaN(parsedCost) ? parsedCost : null,
        expiryDate: vals.expiryDate.trim() || undefined,
        available: stockBaseQty > 0,
        needsReview:
          parsedPrice > 0 && (product.needsReview || product.needsManualVerification)
            ? false
            : product.needsReview,
      });
      setDrafts((prev) => {
        const next = { ...prev };
        delete next[product.id];
        return next;
      });
    } finally {
      setSavingId(null);
    }
  };

  const openEditModal = (product: Product) => {
    const vals = getRowValues(product);
    setEditModal({
      product,
      nameEn: product.nameEn,
      nameKn: product.nameKn,
      nameHi: product.nameHi,
      brandName: product.brandName ?? '',
      subcategory: product.subcategory ?? '',
      packageSize: product.packageSize ?? '',
      needsReview: Boolean(product.needsReview || product.needsManualVerification),
      category: product.category,
      image: product.image,
      ...vals,
    });
  };

  const handleSaveEditModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editModal) return;
    if (!editModal.nameEn.trim()) {
      setFormError('English product name cannot be empty.');
      return;
    }
    const sellingUnit = editModal.sellingUnit;
    const stockBaseQty = Math.max(
      0,
      displayValueToBaseQty(parseFloat(editModal.stockDisplay || '0') || 0, sellingUnit)
    );
    const minAlertBaseQty = Math.max(
      0,
      displayValueToBaseQty(parseFloat(editModal.minAlertDisplay || '0') || 0, sellingUnit)
    );
    const priceUnitBaseQty = Math.max(
      1,
      displayValueToBaseQty(parseFloat(editModal.priceUnitDisplay || '1') || 1, sellingUnit)
    );
    const minOrderBaseQty = Math.max(
      1,
      displayValueToBaseQty(parseFloat(editModal.minOrderDisplay || '1') || 1, sellingUnit)
    );
    const stepBaseQty = Math.max(
      1,
      displayValueToBaseQty(parseFloat(editModal.stepDisplay || '1') || 1, sellingUnit)
    );
    const rawPrice = parseFloat(editModal.price || '0');
    const parsedPrice =
      Number.isFinite(rawPrice) && rawPrice > 0
        ? rawPrice
        : editModal.product.price > 0
          ? editModal.product.price
          : 0;
    const parsedCost = editModal.costPrice.trim()
      ? Math.max(0, parseFloat(editModal.costPrice))
      : null;

    setSavingEditModal(true);
    setFormError(null);
    try {
      await onSaveInventoryRow(editModal.product, {
        sellingUnit,
        priceUnitBaseQty,
        minOrderBaseQty,
        stepBaseQty,
        stockBaseQty,
        minAlertBaseQty,
        price: parsedPrice,
        costPrice: parsedCost !== null && !Number.isNaN(parsedCost) ? parsedCost : null,
        expiryDate: editModal.expiryDate.trim() || undefined,
        available: stockBaseQty > 0,
        nameEn: editModal.nameEn.trim(),
        nameKn: editModal.nameKn.trim() || editModal.nameEn.trim(),
        nameHi: editModal.nameHi.trim() || editModal.nameEn.trim(),
        brandName: editModal.brandName.trim(),
        subcategory: editModal.subcategory.trim(),
        packageSize: editModal.packageSize.trim(),
        needsReview: editModal.needsReview,
        category: editModal.category,
        image: editModal.image,
      });
      setDrafts((prev) => {
        const next = { ...prev };
        delete next[editModal.product.id];
        return next;
      });
      setEditModal(null);
    } finally {
      setSavingEditModal(false);
    }
  };

  const handleProcessCatalogPdf = async (file: File) => {
    if (!file) return;
    const isPdf =
      file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (!isPdf) {
      setPdfError('Please select a valid PDF document (.pdf).');
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      setPdfError('PDF file must be 20 MB or smaller.');
      return;
    }

    setShowPdfPanel(true);
    setPdfProcessing(true);
    setPdfError(null);
    setPdfReport(null);
    setPdfStageText('Reading PDF file & preparing high-resolution page renders...');

    try {
      const pdfBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ''));
        reader.onerror = () => reject(new Error('Could not read the selected PDF file.'));
        reader.readAsDataURL(file);
      });

      setPdfStageText(
        'Extracting individual product JPGs & identifying brands, names, sizes & categories via AI...'
      );

      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) {
        throw new Error('Please sign in with your shop owner account first.');
      }

      const response = await fetch('/api/catalog/process-pdf', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          shopId: ownedShopId,
          pdfBase64,
          fileName: file.name,
        }),
      });

      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
        sourceFileName?: string;
        totalPages?: number;
        totalExtracted?: number;
        items?: ExtractedPdfCatalogProduct[];
      };

      if (!response.ok) {
        throw new Error(data.error || 'PDF extraction failed.');
      }

      const extractedItems = Array.isArray(data.items) ? data.items : [];
      if (extractedItems.length === 0) {
        throw new Error('No product images were detected inside this PDF.');
      }

      setPdfStageText(
        `Deduplicating & saving ${extractedItems.length} extracted items to ${ownedStore.nameEn} database...`
      );

      const summary = await onImportPdfCatalog(extractedItems);
      setPdfReport({
        fileName: data.sourceFileName || file.name,
        totalPages: data.totalPages || 1,
        summary,
        extractedItems,
      });
    } catch (err) {
      setPdfError(
        err instanceof Error
          ? err.message
          : 'Failed to process PDF product images.'
      );
    } finally {
      setPdfProcessing(false);
      setPdfStageText('');
      if (pdfInputRef.current) {
        pdfInputRef.current.value = '';
      }
    }
  };

  const openArrivalModal = (product: Product) => {
    const unitCfg = resolveUnitConfig(product, shopInventory[product.id]);
    const suggestedDisplay =
      unitCfg.sellingUnit === 'g' || unitCfg.sellingUnit === 'ml'
        ? '1000'
        : unitCfg.sellingUnit === 'kg' || unitCfg.sellingUnit === 'L'
          ? '5'
          : '10';
    setArrivalQtyDisplay(suggestedDisplay);
    setArrivalProduct(product);
  };

  const handleConfirmArrival = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!arrivalProduct) return;
    const unitCfg = resolveUnitConfig(
      arrivalProduct,
      shopInventory[arrivalProduct.id]
    );
    const addBaseQty = displayValueToBaseQty(
      parseFloat(arrivalQtyDisplay || '0') || 0,
      unitCfg.sellingUnit
    );
    if (addBaseQty <= 0) {
      setFormError('Enter a valid positive quantity to add to stock.');
      return;
    }
    setReceivingStock(true);
    setFormError(null);
    try {
      await onReceiveStock(arrivalProduct, addBaseQty);
      setDrafts((prev) => {
        const next = { ...prev };
        delete next[arrivalProduct.id];
        return next;
      });
      setArrivalProduct(null);
    } finally {
      setReceivingStock(false);
    }
  };

  const handleNewUnitChange = (u: SellingUnit) => {
    setNewSellingUnit(u);
    if (u === 'g') {
      setNewPriceBasis('100');
      setNewMinOrder('100');
      setNewStepQty('100');
      setNewStockDisplay('5000');
      setNewMinAlertDisplay('1000');
    } else if (u === 'kg') {
      setNewPriceBasis('1');
      setNewMinOrder('0.5');
      setNewStepQty('0.5');
      setNewStockDisplay('15');
      setNewMinAlertDisplay('3');
    } else if (u === 'ml') {
      setNewPriceBasis('250');
      setNewMinOrder('250');
      setNewStepQty('250');
      setNewStockDisplay('5000');
      setNewMinAlertDisplay('1000');
    } else if (u === 'L') {
      setNewPriceBasis('1');
      setNewMinOrder('0.5');
      setNewStepQty('0.5');
      setNewStockDisplay('10');
      setNewMinAlertDisplay('2');
    } else {
      setNewPriceBasis('1');
      setNewMinOrder('1');
      setNewStepQty('1');
      setNewStockDisplay('20');
      setNewMinAlertDisplay('4');
    }
  };

  const handleSubmitNewProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    const priceNum = parseFloat(newPrice);
    const costNum = newCostPrice.trim() ? parseFloat(newCostPrice) : null;

    if (!newNameEn.trim() || Number.isNaN(priceNum) || priceNum <= 0) {
      setFormError('Please enter a valid product name and selling price.');
      return;
    }

    const stockBaseQty = Math.max(
      0,
      displayValueToBaseQty(parseFloat(newStockDisplay || '0') || 0, newSellingUnit)
    );
    const minAlertBaseQty = Math.max(
      0,
      displayValueToBaseQty(parseFloat(newMinAlertDisplay || '0') || 0, newSellingUnit)
    );
    const priceUnitBaseQty = Math.max(
      1,
      displayValueToBaseQty(parseFloat(newPriceBasis || '1') || 1, newSellingUnit)
    );
    const minOrderBaseQty = Math.max(
      1,
      displayValueToBaseQty(parseFloat(newMinOrder || '1') || 1, newSellingUnit)
    );
    const stepBaseQty = Math.max(
      1,
      displayValueToBaseQty(parseFloat(newStepQty || '1') || 1, newSellingUnit)
    );

    setAddingProduct(true);
    setFormError(null);
    try {
      await onAddNewProduct({
        nameEn: newNameEn.trim(),
        nameKn: newNameKn.trim() || newNameEn.trim(),
        nameHi: newNameHi.trim() || newNameEn.trim(),
        category: newCategory,
        sellingUnit: newSellingUnit,
        priceUnitBaseQty,
        minOrderBaseQty,
        stepBaseQty,
        stockBaseQty,
        minAlertBaseQty,
        price: priceNum,
        costPrice: costNum !== null && !Number.isNaN(costNum) ? costNum : null,
        expiryDate: newExpiry.trim() || undefined,
        image: newImage,
      });
      setNewNameEn('');
      setNewNameKn('');
      setNewNameHi('');
      setNewPrice('');
      setNewCostPrice('');
      setNewExpiry('');
      setShowAddForm(false);
    } finally {
      setAddingProduct(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Low-Stock Notification Banner */}
      {(stockAlerts.outOfStock.length > 0 || stockAlerts.lowStock.length > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#EED9B7] bg-[#FEF9EE] px-4 py-3 text-xs">
          <div className="flex items-center gap-2.5 text-[#7A4A06]">
            <AlertTriangle className="h-4 w-4 shrink-0 text-[#B27412]" />
            <span>
              <strong>Low-Stock Notification:</strong>{' '}
              {stockAlerts.outOfStock.length} out of stock and{' '}
              {stockAlerts.lowStock.length} low stock items at {ownedStore.nameEn}.
            </span>
          </div>
          <div className="flex items-center gap-2">
            {stockAlerts.outOfStock.length > 0 && (
              <button
                type="button"
                onClick={() => setStockFilter('out')}
                className="rounded-lg border border-[#F0CFC2] bg-[#FDF0EB] px-2.5 py-1 text-[11px] font-semibold text-[#B84A27] cursor-pointer"
              >
                Show Out of Stock ({stockAlerts.outOfStock.length})
              </button>
            )}
            {stockAlerts.lowStock.length > 0 && (
              <button
                type="button"
                onClick={() => setStockFilter('low')}
                className="rounded-lg border border-[#EED9B7] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#8E5B0C] cursor-pointer"
              >
                Show Low Stock ({stockAlerts.lowStock.length})
              </button>
            )}
          </div>
        </div>
      )}

      {formError && (
        <div className="flex items-center justify-between rounded-xl border border-[#F2D4C8] bg-[#FDF0EB] px-4 py-2.5 text-xs text-[#8E3519]">
          <span>{formError}</span>
          <button
            type="button"
            onClick={() => setFormError(null)}
            className="text-[#B84A27]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Top Toolbar: Search, Filters, Add Product */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div className="relative min-w-[210px] flex-1 max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#7A7E77]" />
            <input
              type="text"
              value={stockSearch}
              onChange={(e) => setStockSearch(e.target.value)}
              placeholder="Search products or brands (EN / ಕನ್ನಡ / हिन्दी)..."
              className="w-full rounded-xl border border-[#E5DFD3] bg-white py-2 pl-9 pr-3 text-xs text-[#1F241F] focus:border-[#236B48] focus:outline-none"
            />
          </div>

          <select
            value={categoryFilter}
            onChange={(e) =>
              setCategoryFilter(e.target.value as 'All' | ProductCategory)
            }
            aria-label="Filter by category"
            className="rounded-xl border border-[#E5DFD3] bg-white px-3 py-2 text-xs text-[#1F241F] focus:border-[#236B48] focus:outline-none"
          >
            {categoryOptions.map((c) => (
              <option key={c.id} value={c.id}>
                {c.labelEn}
              </option>
            ))}
          </select>

          <div className="inline-flex flex-wrap rounded-xl border border-[#E5DFD3] bg-[#F8F5EE] p-0.5 text-[11px] font-semibold">
            {(
              [
                ['all', `All (${counts.all})`],
                ['in', `In Stock (${counts.inStock})`],
                ['low', `Low Stock (${counts.low})`],
                ['out', `Out of Stock (${counts.out})`],
                ...(counts.review > 0
                  ? ([['review', `Needs Review (${counts.review})`]] as const)
                  : []),
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setStockFilter(val)}
                className={`rounded-lg px-2.5 py-1.5 transition-all whitespace-nowrap cursor-pointer tabular-nums ${
                  stockFilter === val
                    ? val === 'review'
                      ? 'bg-[#FEF5E2] text-[#8E5B0C] shadow-2xs'
                      : 'bg-white text-[#1F241F] shadow-2xs'
                    : 'text-[#646962] hover:text-[#1F241F]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {deletedBaseProducts.length > 0 && (
            <button
              type="button"
              onClick={() => setShowDeletedPanel((p) => !p)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5DFD3] bg-white px-3 py-2 text-xs font-semibold text-[#4D524C] hover:bg-[#F8F5EE] whitespace-nowrap cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Removed ({deletedBaseProducts.length})</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowPdfPanel((prev) => !prev)}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#C5DEC9] bg-[#EAF5EE] px-3.5 py-2 text-xs font-semibold text-[#1E5C3E] transition-colors hover:bg-[#DCF0E3] whitespace-nowrap cursor-pointer"
          >
            <FileUp className="h-3.5 w-3.5" />
            <span>{showPdfPanel ? 'Hide PDF Importer' : 'Upload Catalog PDF'}</span>
          </button>
          <button
            type="button"
            onClick={() => setShowAddForm((prev) => !prev)}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#236B48] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1B5539] whitespace-nowrap cursor-pointer"
          >
            <PackagePlus className="h-4 w-4" />
            <span>{showAddForm ? 'Close Form' : 'Add Product'}</span>
          </button>
        </div>
      </div>

      {/* Automated PDF Catalog Extraction & AI Classification Panel */}
      {showPdfPanel && (
        <div className="rounded-2xl border border-[#C5DEC9] bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EAF5EE] text-[#236B48]">
                <Sparkles className="h-5 w-5" />
              </span>
              <div>
                <h4 className="font-display text-base font-semibold text-[#1F241F]">
                  Auto-Extract Products from Grocery PDF
                </h4>
                <p className="mt-0.5 text-xs text-[#5F645E]">
                  Upload any product brochure or brand PDF (up to 20 MB). Individual product photos are split into JPGs, classified by AI into grocery categories, deduplicated, and synced live to your Shop Portal.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowPdfPanel(false)}
              className="text-[#666B64] hover:text-[#1F241F]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <input
            ref={pdfInputRef}
            type="file"
            accept="application/pdf,.pdf"
            disabled={pdfProcessing}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleProcessCatalogPdf(file);
            }}
            className="hidden"
          />

          <div className="flex flex-col gap-3 rounded-xl border border-dashed border-[#B7D6C2] bg-[#F7FBF8] p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-xs text-[#3C4A40]">
              {pdfProcessing ? (
                <div className="flex items-center gap-2 font-semibold text-[#1E5C3E]">
                  <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                  <span>{pdfStageText || 'Processing catalog PDF...'}</span>
                </div>
              ) : (
                <div>
                  <p className="font-semibold text-[#1F241F]">
                    Choose a grocery catalog PDF to extract & list products automatically
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#5F645E]">
                    Supports single-product and multi-product collage pages · JPG extraction · Duplicate protection
                  </p>
                </div>
              )}
            </div>

            <button
              type="button"
              disabled={pdfProcessing}
              onClick={() => pdfInputRef.current?.click()}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#236B48] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1B5539] disabled:opacity-60 whitespace-nowrap cursor-pointer shrink-0"
            >
              {pdfProcessing ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Processing PDF...</span>
                </>
              ) : (
                <>
                  <FileUp className="h-3.5 w-3.5" />
                  <span>Select PDF File</span>
                </>
              )}
            </button>
          </div>

          {pdfError && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-[#F2D4C8] bg-[#FDF0EB] px-3.5 py-2.5 text-xs text-[#8E3519]">
              <span>{pdfError}</span>
              <button
                type="button"
                onClick={() => setPdfError(null)}
                className="text-[#B84A27]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {pdfReport && (
            <div className="rounded-xl border border-[#CEE6D7] bg-[#F4FAF6] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-[#236B48]" />
                  <span className="text-xs font-semibold text-[#1F241F]">
                    Processed “{pdfReport.fileName}” ({pdfReport.totalPages} page{pdfReport.totalPages === 1 ? '' : 's'})
                  </span>
                </div>
                {(pdfReport.summary.needsReviewCount > 0 ||
                  pdfReport.summary.unpricedCount > 0) && (
                  <button
                    type="button"
                    onClick={() => {
                      setStockFilter('review');
                      setCategoryFilter('All');
                    }}
                    className="rounded-lg border border-[#EED9B7] bg-[#FEF5E2] px-3 py-1 text-[11px] font-semibold text-[#8E5B0C] hover:bg-[#FDEBC8] cursor-pointer"
                  >
                    Review Flagged / Unpriced Items ({counts.review})
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 text-xs">
                <div className="rounded-lg border border-[#DCEAE1] bg-white px-3 py-2">
                  <p className="text-[10px] font-medium text-[#5F645E]">Extracted JPGs</p>
                  <p className="mt-0.5 text-sm font-bold text-[#1F241F] tabular-nums">
                    {pdfReport.summary.totalExtracted}
                  </p>
                </div>
                <div className="rounded-lg border border-[#DCEAE1] bg-white px-3 py-2">
                  <p className="text-[10px] font-medium text-[#5F645E]">Added to Shop</p>
                  <p className="mt-0.5 text-sm font-bold text-[#236B48] tabular-nums">
                    {pdfReport.summary.addedCount}
                  </p>
                </div>
                <div className="rounded-lg border border-[#DCEAE1] bg-white px-3 py-2">
                  <p className="text-[10px] font-medium text-[#5F645E]">Duplicates Skipped</p>
                  <p className="mt-0.5 text-sm font-bold text-[#464B45] tabular-nums">
                    {pdfReport.summary.skippedDuplicateCount}
                  </p>
                </div>
                <div className="rounded-lg border border-[#DCEAE1] bg-white px-3 py-2">
                  <p className="text-[10px] font-medium text-[#5F645E]">Flagged / Unpriced</p>
                  <p className="mt-0.5 text-sm font-bold text-[#8E5B0C] tabular-nums">
                    {Math.max(
                      pdfReport.summary.needsReviewCount,
                      pdfReport.summary.unpricedCount
                    )}
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Restore Removed Default Products Panel */}
      {showDeletedPanel && deletedBaseProducts.length > 0 && (
        <div className="rounded-2xl border border-[#E5DFD3] bg-white p-4">
          <div className="mb-2.5 flex items-center justify-between">
            <h4 className="text-xs font-semibold text-[#1F241F]">
              Removed Catalog Items for {ownedStore.nameEn}
            </h4>
            <button
              type="button"
              onClick={() => setShowDeletedPanel(false)}
              className="text-[#666B64] hover:text-[#1F241F]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {deletedBaseProducts.map((p) => (
              <button
                key={p.id}
                type="button"
                disabled={restoringId === p.id}
                onClick={async () => {
                  setRestoringId(p.id);
                  try {
                    await onRestoreDeletedProduct(p.id);
                  } finally {
                    setRestoringId(null);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#DCEAE1] bg-[#F4FAF6] px-3 py-1.5 text-xs font-medium text-[#1E5C3E] hover:bg-[#E6F4EC] cursor-pointer"
              >
                <RotateCcw className="h-3 w-3" />
                <span>
                  {restoringId === p.id ? 'Restoring...' : `Restore ${p.nameEn}`}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Add New Product Form */}
      {showAddForm && (
        <form
          onSubmit={handleSubmitNewProduct}
          className="rounded-2xl border border-[#C5DEC9] bg-white p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h4 className="font-display text-base font-semibold text-[#1F241F]">
              Add New Product to {ownedStore.nameEn}
            </h4>
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="text-[#666B64] hover:text-[#1F241F]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#5F645E]">
                English Name *
              </label>
              <input
                type="text"
                required
                value={newNameEn}
                onChange={(e) => setNewNameEn(e.target.value)}
                placeholder="e.g. Organic Toor Dal"
                className="w-full rounded-xl border border-[#E5DFD3] bg-[#FCFBF7] px-3 py-2 text-xs text-[#1F241F] focus:border-[#236B48] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#5F645E]">
                Kannada Name
              </label>
              <input
                type="text"
                value={newNameKn}
                onChange={(e) => setNewNameKn(e.target.value)}
                placeholder="ಕನ್ನಡ ಹೆಸರು"
                className="w-full rounded-xl border border-[#E5DFD3] bg-[#FCFBF7] px-3 py-2 text-xs text-[#1F241F] focus:border-[#236B48] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#5F645E]">
                Hindi Name
              </label>
              <input
                type="text"
                value={newNameHi}
                onChange={(e) => setNewNameHi(e.target.value)}
                placeholder="हिन्दी नाम"
                className="w-full rounded-xl border border-[#E5DFD3] bg-[#FCFBF7] px-3 py-2 text-xs text-[#1F241F] focus:border-[#236B48] focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
            <div className="col-span-2">
              <label className="mb-1 block text-[11px] font-medium text-[#5F645E]">
                Category
              </label>
              <select
                value={newCategory}
                onChange={(e) =>
                  setNewCategory(e.target.value as ProductCategory)
                }
                className="w-full rounded-xl border border-[#E5DFD3] bg-[#FCFBF7] px-3 py-2 text-xs text-[#1F241F]"
              >
                {CATEGORIES.filter((c) => c.id !== 'All').map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.labelEn}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#5F645E]">
                Selling Unit
              </label>
              <select
                value={newSellingUnit}
                onChange={(e) =>
                  handleNewUnitChange(e.target.value as SellingUnit)
                }
                className="w-full rounded-xl border border-[#E5DFD3] bg-[#FCFBF7] px-2.5 py-2 text-xs font-semibold text-[#1F241F]"
              >
                {SELLING_UNIT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#5F645E]">
                Price Basis ({newSellingUnit})
              </label>
              <input
                type="number"
                min="0.1"
                step="any"
                value={newPriceBasis}
                onChange={(e) => setNewPriceBasis(e.target.value)}
                className="w-full rounded-xl border border-[#E5DFD3] bg-[#FCFBF7] px-3 py-2 text-xs tabular-nums"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#5F645E]">
                Sell Price ₹ *
              </label>
              <input
                type="number"
                required
                min="1"
                step="0.5"
                value={newPrice}
                onChange={(e) => setNewPrice(e.target.value)}
                placeholder="₹"
                className="w-full rounded-xl border border-[#E5DFD3] bg-[#FCFBF7] px-3 py-2 text-xs tabular-nums"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#5F645E]">
                Cost Price ₹
              </label>
              <input
                type="number"
                min="0"
                step="0.5"
                value={newCostPrice}
                onChange={(e) => setNewCostPrice(e.target.value)}
                placeholder="Optional"
                className="w-full rounded-xl border border-[#E5DFD3] bg-[#FCFBF7] px-3 py-2 text-xs tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#5F645E]">
                Initial Stock ({newSellingUnit})
              </label>
              <input
                type="number"
                min="0"
                step="any"
                value={newStockDisplay}
                onChange={(e) => setNewStockDisplay(e.target.value)}
                className="w-full rounded-xl border border-[#E5DFD3] bg-[#FCFBF7] px-2.5 py-2 text-xs tabular-nums"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#5F645E]">
                Low Stock Alert ({newSellingUnit})
              </label>
              <input
                type="number"
                min="0"
                step="any"
                value={newMinAlertDisplay}
                onChange={(e) => setNewMinAlertDisplay(e.target.value)}
                className="w-full rounded-xl border border-[#E5DFD3] bg-[#FCFBF7] px-2.5 py-2 text-xs tabular-nums"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#5F645E]">
                Min Order ({newSellingUnit})
              </label>
              <input
                type="number"
                min="0.1"
                step="any"
                value={newMinOrder}
                onChange={(e) => setNewMinOrder(e.target.value)}
                className="w-full rounded-xl border border-[#E5DFD3] bg-[#FCFBF7] px-2.5 py-2 text-xs tabular-nums"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#5F645E]">
                Step ({newSellingUnit})
              </label>
              <input
                type="number"
                min="0.1"
                step="any"
                value={newStepQty}
                onChange={(e) => setNewStepQty(e.target.value)}
                className="w-full rounded-xl border border-[#E5DFD3] bg-[#FCFBF7] px-2.5 py-2 text-xs tabular-nums"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#5F645E]">
                Expiry Date
              </label>
              <input
                type="date"
                value={newExpiry}
                onChange={(e) => setNewExpiry(e.target.value)}
                className="w-full rounded-xl border border-[#E5DFD3] bg-[#FCFBF7] px-2.5 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#5F645E]">
                Product Image
              </label>
              <select
                value={newImage}
                onChange={(e) => setNewImage(e.target.value)}
                className="w-full rounded-xl border border-[#E5DFD3] bg-[#FCFBF7] px-2.5 py-2 text-xs"
              >
                {IMAGE_CHOICES.map((img) => (
                  <option key={img.path} value={img.path}>
                    {img.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="rounded-xl border border-[#E5DFD3] bg-[#F8F5EE] px-4 py-2 text-xs font-semibold text-[#4D524C] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={addingProduct}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#236B48] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1B5539] disabled:opacity-60 cursor-pointer"
            >
              <Check className="h-3.5 w-3.5" />
              <span>{addingProduct ? 'Saving...' : 'Add to Inventory'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Inventory Table */}
      <div className="overflow-x-auto rounded-2xl border border-[#ECE7DC] bg-white">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-[#ECE7DC] bg-[#F8F5EE] text-[11px] font-semibold text-[#5F645E]">
            <tr>
              <th className="px-4 py-3">Product</th>
              <th className="px-2.5 py-3">Stock Quantity</th>
              <th className="px-2.5 py-3">Sell ₹</th>
              <th className="px-2.5 py-3">Cost ₹</th>
              <th className="px-2.5 py-3">Min Alert</th>
              <th className="px-2.5 py-3">Status</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F3EFE6]">
            {filteredStockProducts.length === 0 ? (
              <tr>
                <td
                  colSpan={7}
                  className="px-4 py-10 text-center text-xs text-[#6B7069]"
                >
                  No products match your search or stock filter.
                </td>
              </tr>
            ) : (
              filteredStockProducts.map((product) => {
                const vals = getRowValues(product);
                const isDirty = Boolean(drafts[product.id]);
                const saving = savingId === product.id;
                const stockBase = displayValueToBaseQty(
                  parseFloat(vals.stockDisplay || '0') || 0,
                  vals.sellingUnit
                );
                const minAlertBase = displayValueToBaseQty(
                  parseFloat(vals.minAlertDisplay || '0') || 0,
                  vals.sellingUnit
                );
                const health = getStockHealthStatus(
                  stockBase,
                  minAlertBase,
                  vals.available
                );
                const previewCfg = {
                  sellingUnit: vals.sellingUnit,
                  baseUnit: getBaseUnitForSellingUnit(vals.sellingUnit),
                  priceUnitBaseQty: Math.max(
                    1,
                    displayValueToBaseQty(
                      parseFloat(vals.priceUnitDisplay) || 1,
                      vals.sellingUnit
                    )
                  ),
                  minOrderBaseQty: Math.max(
                    1,
                    displayValueToBaseQty(
                      parseFloat(vals.minOrderDisplay) || 1,
                      vals.sellingUnit
                    )
                  ),
                  stepBaseQty: Math.max(
                    1,
                    displayValueToBaseQty(
                      parseFloat(vals.stepDisplay) || 1,
                      vals.sellingUnit
                    )
                  ),
                };

                return (
                  <tr
                    key={product.id}
                    className="transition-colors hover:bg-[#FCFBF7]"
                  >
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-2.5">
                        <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[#F0EBE1] bg-white p-1">
                          <ProductImage
                            src={product.image}
                            alt={product.nameEn}
                            fallbackIconClassName="h-4 w-4 text-[#9EA29A]"
                          />
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="font-semibold text-[#1F241F] leading-snug">
                              {product.nameEn}
                            </p>
                            {(product.needsReview || product.needsManualVerification) && (
                              <span className="rounded bg-[#FEF5E2] border border-[#EED9B7] px-1.5 py-0.5 text-[10px] font-semibold text-[#8E5B0C]">
                                Needs Review
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-[#666B64]">
                            {[
                              product.brandName?.trim() || '',
                              product.category,
                              product.packageSize?.trim() || '',
                            ]
                              .filter(Boolean)
                              .join(' · ')}{' '}
                            ·{' '}
                            {(parseFloat(vals.price) || product.price) <= 0
                              ? 'Price unavailable (set ₹ to list)'
                              : formatPricePerUnit(
                                  parseFloat(vals.price) || product.price,
                                  previewCfg
                                )}
                          </p>
                        </div>
                      </div>
                    </td>

                    <td className="px-2.5 py-2.5">
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={vals.stockDisplay}
                          onChange={(e) =>
                            updateRowDraft(product, {
                              stockDisplay: e.target.value,
                              available: (parseFloat(e.target.value) || 0) > 0,
                            })
                          }
                          aria-label={`Stock for ${product.nameEn}`}
                          className="w-18 rounded-lg border border-[#E5DFD3] bg-[#FCFBF7] px-2 py-1 text-xs tabular-nums focus:border-[#236B48] focus:outline-none"
                        />
                        <span className="text-[11px] font-medium text-[#5F645E]">
                          {vals.sellingUnit}
                        </span>
                        <button
                          type="button"
                          onClick={() => openArrivalModal(product)}
                          title="Add arriving inventory stock"
                          className="inline-flex items-center gap-0.5 rounded-lg border border-[#C5DEC9] bg-[#EAF5EE] px-2 py-1 text-[10px] font-semibold text-[#1E5C3E] hover:bg-[#dcefe2] whitespace-nowrap cursor-pointer"
                        >
                          <PlusCircle className="h-3 w-3" />
                          <span>Add Stock</span>
                        </button>
                      </div>
                    </td>

                    <td className="px-2.5 py-2.5">
                      <input
                        type="number"
                        min="0"
                        step="0.5"
                        value={vals.price}
                        onChange={(e) =>
                          updateRowDraft(product, { price: e.target.value })
                        }
                        aria-label={`Selling price for ${product.nameEn}`}
                        className="w-18 rounded-lg border border-[#E5DFD3] bg-[#FCFBF7] px-2 py-1 text-xs tabular-nums focus:border-[#236B48] focus:outline-none"
                      />
                    </td>

                    <td className="px-2.5 py-2.5">
                      <input
                        type="number"
                        min="0"
                        step="0.5"
                        value={vals.costPrice}
                        placeholder="₹"
                        onChange={(e) =>
                          updateRowDraft(product, { costPrice: e.target.value })
                        }
                        aria-label={`Cost price for ${product.nameEn}`}
                        className="w-18 rounded-lg border border-[#E5DFD3] bg-[#FCFBF7] px-2 py-1 text-xs tabular-nums focus:border-[#236B48] focus:outline-none"
                      />
                    </td>

                    <td className="px-2.5 py-2.5">
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={vals.minAlertDisplay}
                          onChange={(e) =>
                            updateRowDraft(product, {
                              minAlertDisplay: e.target.value,
                            })
                          }
                          aria-label={`Low stock alert for ${product.nameEn}`}
                          className="w-14 rounded-lg border border-[#E5DFD3] bg-[#FCFBF7] px-1.5 py-1 text-xs tabular-nums focus:border-[#236B48] focus:outline-none"
                        />
                        <span className="text-[10px] text-[#666B64]">
                          {vals.sellingUnit}
                        </span>
                      </div>
                    </td>

                    <td className="px-2.5 py-2.5">
                      <span
                        className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap ${
                          health === 'In Stock'
                            ? 'border-[#C5DEC9] bg-[#EAF5EE] text-[#1E5C3E]'
                            : health === 'Low Stock'
                              ? 'border-[#EED9B7] bg-[#FEF5E2] text-[#8E5B0C]'
                              : 'border-[#F0CFC2] bg-[#FDF0EB] text-[#B84A27]'
                        }`}
                      >
                        {health}
                      </span>
                    </td>

                    <td className="px-4 py-2.5 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void handleQuickSave(product)}
                          className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                            isDirty
                              ? 'bg-[#236B48] text-white hover:bg-[#1B5539]'
                              : 'border border-[#E5DFD3] bg-[#F8F5EE] text-[#464B45] hover:bg-[#EFEAE0]'
                          }`}
                        >
                          <Save className="h-3 w-3" />
                          <span>{saving ? '...' : 'Save'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(product)}
                          title="Edit product details & unit config"
                          className="rounded-lg border border-[#E5DFD3] bg-white p-1.5 text-[#4D524C] hover:border-[#236B48] hover:text-[#236B48] cursor-pointer"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteProduct(product)}
                          title="Delete product from this shop"
                          className="rounded-lg border border-[#F0CFC2] bg-[#FDF0EB] p-1.5 text-[#B84A27] hover:bg-[#f9dfd4] cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Receive Stock Arrival Modal */}
      {arrivalProduct && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F241F]/35 p-4 backdrop-blur-[1px]"
          onClick={() => setArrivalProduct(null)}
        >
          <form
            onSubmit={handleConfirmArrival}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-[#ECE7DC] bg-white p-5 space-y-4 shadow-xl"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h4 className="font-display text-base font-semibold text-[#1F241F]">
                  Receive New Stock
                </h4>
                <p className="text-xs text-[#666B64]">
                  Add newly arrived inventory for{' '}
                  <strong>{arrivalProduct.nameEn}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setArrivalProduct(null)}
                className="text-[#666B64] hover:text-[#1F241F]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {(() => {
              const cfg = resolveUnitConfig(
                arrivalProduct,
                shopInventory[arrivalProduct.id]
              );
              const currBase = resolveStockBaseQty(
                arrivalProduct,
                ownedShopId,
                shopInventory[arrivalProduct.id]
              );
              const addBase = displayValueToBaseQty(
                parseFloat(arrivalQtyDisplay || '0') || 0,
                cfg.sellingUnit
              );
              return (
                <div className="space-y-3">
                  <div className="flex items-center justify-between rounded-xl border border-[#ECE7DC] bg-[#FAF8F3] px-3.5 py-2.5 text-xs tabular-nums">
                    <span className="text-[#5F645E]">Current Stock</span>
                    <span className="font-semibold text-[#1F241F]">
                      {formatBaseQty(currBase, cfg)}
                    </span>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#3C413B]">
                      Incoming Quantity to Add ({cfg.sellingUnit})
                    </label>
                    <input
                      type="number"
                      min="0.1"
                      step="any"
                      required
                      autoFocus
                      value={arrivalQtyDisplay}
                      onChange={(e) => setArrivalQtyDisplay(e.target.value)}
                      className="w-full rounded-xl border border-[#E5DFD3] bg-white px-3 py-2 text-sm font-semibold tabular-nums focus:border-[#236B48] focus:outline-none"
                    />
                  </div>

                  <div className="flex items-center justify-between rounded-xl border border-[#C5DEC9] bg-[#EAF5EE] px-3.5 py-2.5 text-xs tabular-nums">
                    <span className="text-[#1E5C3E]">New Stock Total</span>
                    <span className="font-bold text-[#1B4F36]">
                      {formatBaseQty(currBase + Math.max(0, addBase), cfg)}
                    </span>
                  </div>
                </div>
              );
            })()}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setArrivalProduct(null)}
                className="rounded-xl border border-[#E5DFD3] bg-[#F8F5EE] px-4 py-2 text-xs font-semibold text-[#4D524C] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={receivingStock}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#236B48] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1B5539] disabled:opacity-60 cursor-pointer"
              >
                <PlusCircle className="h-3.5 w-3.5" />
                <span>{receivingStock ? 'Updating...' : 'Add to Stock'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Full Product Details Modal */}
      {editModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F241F]/35 p-4 backdrop-blur-[1px]"
          onClick={() => setEditModal(null)}
        >
          <form
            onSubmit={handleSaveEditModal}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-[#ECE7DC] bg-white p-5 space-y-4 shadow-xl soft-scroll"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h4 className="font-display text-base font-semibold text-[#1F241F]">
                  Edit Product Details
                </h4>
                <p className="text-xs text-[#666B64]">
                  Changes apply strictly to {ownedStore.nameEn}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditModal(null)}
                className="text-[#666B64] hover:text-[#1F241F]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#5F645E]">
                  English Name *
                </label>
                <input
                  type="text"
                  required
                  value={editModal.nameEn}
                  onChange={(e) =>
                    setEditModal({ ...editModal, nameEn: e.target.value })
                  }
                  className="w-full rounded-xl border border-[#E5DFD3] bg-[#FCFBF7] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#5F645E]">
                  Kannada Name
                </label>
                <input
                  type="text"
                  value={editModal.nameKn}
                  onChange={(e) =>
                    setEditModal({ ...editModal, nameKn: e.target.value })
                  }
                  className="w-full rounded-xl border border-[#E5DFD3] bg-[#FCFBF7] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#5F645E]">
                  Hindi Name
                </label>
                <input
                  type="text"
                  value={editModal.nameHi}
                  onChange={(e) =>
                    setEditModal({ ...editModal, nameHi: e.target.value })
                  }
                  className="w-full rounded-xl border border-[#E5DFD3] bg-[#FCFBF7] px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#5F645E]">
                  Brand Name
                </label>
                <input
                  type="text"
                  value={editModal.brandName}
                  placeholder="e.g. Aashirvaad, Everest"
                  onChange={(e) =>
                    setEditModal({ ...editModal, brandName: e.target.value })
                  }
                  className="w-full rounded-xl border border-[#E5DFD3] bg-[#FCFBF7] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#5F645E]">
                  Subcategory
                </label>
                <input
                  type="text"
                  value={editModal.subcategory}
                  placeholder="e.g. Instant Noodles"
                  onChange={(e) =>
                    setEditModal({ ...editModal, subcategory: e.target.value })
                  }
                  className="w-full rounded-xl border border-[#E5DFD3] bg-[#FCFBF7] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#5F645E]">
                  Package Size / Weight
                </label>
                <input
                  type="text"
                  value={editModal.packageSize}
                  placeholder="e.g. 500 g, 1 L"
                  onChange={(e) =>
                    setEditModal({ ...editModal, packageSize: e.target.value })
                  }
                  className="w-full rounded-xl border border-[#E5DFD3] bg-[#FCFBF7] px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="col-span-2">
                <label className="mb-1 block text-[11px] font-medium text-[#5F645E]">
                  Category
                </label>
                <select
                  value={editModal.category}
                  onChange={(e) =>
                    setEditModal({
                      ...editModal,
                      category: e.target.value as ProductCategory,
                    })
                  }
                  className="w-full rounded-xl border border-[#E5DFD3] bg-[#FCFBF7] px-3 py-2 text-xs"
                >
                  {categoryOptions
                    .filter((c) => c.id !== 'All')
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.labelEn}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#5F645E]">
                  Selling Unit
                </label>
                <select
                  value={editModal.sellingUnit}
                  onChange={(e) =>
                    setEditModal({
                      ...editModal,
                      sellingUnit: e.target.value as SellingUnit,
                    })
                  }
                  className="w-full rounded-xl border border-[#E5DFD3] bg-[#FCFBF7] px-2.5 py-2 text-xs font-semibold"
                >
                  {SELLING_UNIT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#5F645E]">
                  Price Basis ({editModal.sellingUnit})
                </label>
                <input
                  type="number"
                  min="0.1"
                  step="any"
                  value={editModal.priceUnitDisplay}
                  onChange={(e) =>
                    setEditModal({
                      ...editModal,
                      priceUnitDisplay: e.target.value,
                    })
                  }
                  className="w-full rounded-xl border border-[#E5DFD3] bg-[#FCFBF7] px-2.5 py-2 text-xs tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#5F645E]">
                  Sell Price ₹ *
                </label>
                <input
                  type="number"
                  required
                  min="0"
                  step="0.5"
                  value={editModal.price}
                  onChange={(e) =>
                    setEditModal({ ...editModal, price: e.target.value })
                  }
                  className="w-full rounded-xl border border-[#E5DFD3] bg-[#FCFBF7] px-2.5 py-2 text-xs tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#5F645E]">
                  Cost Price ₹
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  value={editModal.costPrice}
                  onChange={(e) =>
                    setEditModal({ ...editModal, costPrice: e.target.value })
                  }
                  className="w-full rounded-xl border border-[#E5DFD3] bg-[#FCFBF7] px-2.5 py-2 text-xs tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#5F645E]">
                  Stock ({editModal.sellingUnit})
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={editModal.stockDisplay}
                  onChange={(e) =>
                    setEditModal({
                      ...editModal,
                      stockDisplay: e.target.value,
                      available: (parseFloat(e.target.value) || 0) > 0,
                    })
                  }
                  className="w-full rounded-xl border border-[#E5DFD3] bg-[#FCFBF7] px-2.5 py-2 text-xs tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#5F645E]">
                  Low Stock Alert ({editModal.sellingUnit})
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={editModal.minAlertDisplay}
                  onChange={(e) =>
                    setEditModal({
                      ...editModal,
                      minAlertDisplay: e.target.value,
                    })
                  }
                  className="w-full rounded-xl border border-[#E5DFD3] bg-[#FCFBF7] px-2.5 py-2 text-xs tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#5F645E]">
                  Min Order ({editModal.sellingUnit})
                </label>
                <input
                  type="number"
                  min="0.1"
                  step="any"
                  value={editModal.minOrderDisplay}
                  onChange={(e) =>
                    setEditModal({
                      ...editModal,
                      minOrderDisplay: e.target.value,
                    })
                  }
                  className="w-full rounded-xl border border-[#E5DFD3] bg-[#FCFBF7] px-2.5 py-2 text-xs tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#5F645E]">
                  Step ({editModal.sellingUnit})
                </label>
                <input
                  type="number"
                  min="0.1"
                  step="any"
                  value={editModal.stepDisplay}
                  onChange={(e) =>
                    setEditModal({ ...editModal, stepDisplay: e.target.value })
                  }
                  className="w-full rounded-xl border border-[#E5DFD3] bg-[#FCFBF7] px-2.5 py-2 text-xs tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#5F645E]">
                  Expiry Date
                </label>
                <input
                  type="date"
                  value={editModal.expiryDate}
                  onChange={(e) =>
                    setEditModal({ ...editModal, expiryDate: e.target.value })
                  }
                  className="w-full rounded-xl border border-[#E5DFD3] bg-[#FCFBF7] px-2.5 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#5F645E]">
                  Available for Sale
                </label>
                <button
                  type="button"
                  onClick={() =>
                    setEditModal({
                      ...editModal,
                      available: !editModal.available,
                    })
                  }
                  className={`w-full rounded-xl border px-3 py-2 text-xs font-semibold cursor-pointer ${
                    editModal.available
                      ? 'border-[#C5DEC9] bg-[#EAF5EE] text-[#1E5C3E]'
                      : 'border-[#F0CFC2] bg-[#FDF0EB] text-[#B84A27]'
                  }`}
                >
                  {editModal.available ? 'Active / Listed' : 'Hidden / Out'}
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#ECE7DC] bg-[#FAF8F3] px-3.5 py-2.5 text-xs">
              <div>
                <p className="font-semibold text-[#1F241F]">Catalog Verification Status</p>
                <p className="text-[11px] text-[#5F645E]">
                  {editModal.needsReview
                    ? 'Currently flagged for manual review'
                    : 'Verified for Shop Portal listing'}
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  setEditModal({
                    ...editModal,
                    needsReview: !editModal.needsReview,
                  })
                }
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                  editModal.needsReview
                    ? 'border-[#EED9B7] bg-[#FEF5E2] text-[#8E5B0C]'
                    : 'border-[#C5DEC9] bg-[#EAF5EE] text-[#1E5C3E]'
                }`}
              >
                {editModal.needsReview
                  ? 'Flagged (Click to Mark Verified)'
                  : 'Verified'}
              </button>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[#F2EDE3]">
              <button
                type="button"
                onClick={() => setEditModal(null)}
                className="rounded-xl border border-[#E5DFD3] bg-[#F8F5EE] px-4 py-2 text-xs font-semibold text-[#4D524C] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingEditModal}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#236B48] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1B5539] disabled:opacity-60 cursor-pointer"
              >
                <Save className="h-3.5 w-3.5" />
                <span>{savingEditModal ? 'Saving...' : 'Save Changes'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Confirm Delete Modal */}
      {confirmDeleteProduct && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F241F]/35 p-4 backdrop-blur-[1px]"
          onClick={() => setConfirmDeleteProduct(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl border border-[#ECE7DC] bg-white p-5 space-y-4 shadow-xl"
          >
            <div className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#FDF0EB] text-[#B84A27]">
                <Trash2 className="h-4 w-4" />
              </span>
              <div>
                <h4 className="font-display text-base font-semibold text-[#1F241F]">
                  Delete {confirmDeleteProduct.nameEn}?
                </h4>
                <p className="mt-1 text-xs leading-relaxed text-[#5F645E]">
                  {confirmDeleteProduct.isCustom
                    ? `This custom product will be permanently removed from ${ownedStore.nameEn}.`
                    : `This product will be removed from ${ownedStore.nameEn}'s inventory and customer catalogue (you can restore it later).`}
                </p>
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteProduct(null)}
                className="rounded-xl border border-[#E5DFD3] bg-[#F8F5EE] px-4 py-2 text-xs font-semibold text-[#4D524C] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingId === confirmDeleteProduct.id}
                onClick={async () => {
                  const target = confirmDeleteProduct;
                  setDeletingId(target.id);
                  try {
                    await onDeleteProduct(target);
                    setConfirmDeleteProduct(null);
                  } finally {
                    setDeletingId(null);
                  }
                }}
                className="rounded-xl bg-[#B84A27] px-4 py-2 text-xs font-semibold text-white hover:bg-[#9B3B1D] disabled:opacity-60 cursor-pointer"
              >
                {deletingId === confirmDeleteProduct.id
                  ? 'Deleting...'
                  : 'Delete Product'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
