import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import {
  AlertCircle,
  Briefcase,
  Check,
  CheckCircle2,
  Crosshair,
  Home,
  Loader2,
  MapPin,
  Pencil,
  Plus,
  Search,
  Store,
  Trash2,
  X,
} from 'lucide-react';
import {
  computeDistanceKm,
  isWithinDeliveryRadius,
  sortStoresByEligibility,
  STORES,
  StoreId,
} from '../data/stores';
import {
  AddressFormFields,
  AddressLabel,
  CustomerProfile,
  Language,
  NearbyGoogleShop,
  SavedAddress,
  UserLocation,
} from '../types';
import {
  detectCurrentGpsPosition,
  EMPTY_ADDRESS_FIELDS,
  formatStructuredAddress,
  PlaceSearchCandidate,
  reverseGeocodeNominatim,
  searchNominatimPlaces,
} from '../services/locationService';
import {
  searchGooglePlacesText,
  searchNearbyGoogleShops,
} from '../services/googlePlacesService';
import {
  deleteCustomerAddress,
  saveCustomerAddress,
  selectDefaultCustomerAddress,
} from '../services/kiranaDb';
import { DEFAULT_MAP_CENTER, KiranaGoogleMap } from './NearbyShopsMap';

interface LocationSelectorModalProps {
  isOpen: boolean;
  onClose: () => void;
  lang: Language;
  uid: string;
  activeStoreId: StoreId;
  customerProfile: CustomerProfile;
  savedAddresses: SavedAddress[];
  currentLocation: UserLocation | null;
  initialCoords?: UserLocation | null;
  storeDeliveryRadii: Record<StoreId, number>;
  onLocationConfirmed: (result: {
    location: UserLocation;
    address: SavedAddress;
    formattedAddress: string;
  }) => void;
  onOpenShopCatalogue?: (id: StoreId) => void;
}

const LABEL_OPTIONS: {
  id: AddressLabel;
  labelEn: string;
  labelKn: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'Home', labelEn: 'Home', labelKn: 'ಮನೆ', icon: Home },
  { id: 'Work', labelEn: 'Work', labelKn: 'ಕಚೇರಿ', icon: Briefcase },
  { id: 'Other', labelEn: 'Other', labelKn: 'ಇತರೆ', icon: MapPin },
];

export const LocationSelectorModal: React.FC<LocationSelectorModalProps> = ({
  isOpen,
  onClose,
  lang,
  uid,
  activeStoreId,
  customerProfile,
  savedAddresses,
  currentLocation,
  initialCoords,
  storeDeliveryRadii,
  onLocationConfirmed,
  onOpenShopCatalogue,
}) => {
  const placesLib = useMapsLibrary('places');

  const [pinLocation, setPinLocation] = useState<UserLocation>({
    lat: DEFAULT_MAP_CENTER[0],
    lng: DEFAULT_MAP_CENTER[1],
  });
  const [recenterTrigger, setRecenterTrigger] = useState(0);
  const [selectedShopMarker, setSelectedShopMarker] = useState<StoreId | null>(
    null
  );
  const [modalGoogleShops, setModalGoogleShops] = useState<NearbyGoogleShop[]>([]);
  const [loadingModalPlaces, setLoadingModalPlaces] = useState(false);
  const [selectedGoogleShopId, setSelectedGoogleShopId] = useState<string | null>(
    null
  );
  const [modalFitPlacesTrigger, setModalFitPlacesTrigger] = useState(0);

  // Form fields
  const [editingAddressId, setEditingAddressId] = useState<string | null>(null);
  const [label, setLabel] = useState<AddressLabel>('Home');
  const [fields, setFields] = useState<AddressFormFields>(EMPTY_ADDRESS_FIELDS);
  const [detectedSummary, setDetectedSummary] = useState<string>('');

  // Status states
  const [detectingGps, setDetectingGps] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [geocoding, setGeocoding] = useState(false);
  const [geocodeNotice, setGeocodeNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [selectingId, setSelectingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Manual place search (Places API New on submit with Nominatim fallback)
  const [placeQuery, setPlaceQuery] = useState('');
  const [searchingPlaces, setSearchingPlaces] = useState(false);
  const [placeResults, setPlaceResults] = useState<PlaceSearchCandidate[]>([]);
  const [hasSearchedEmpty, setHasSearchedEmpty] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  // Active pane on small screens or switching between saved list & form
  const [showSavedList, setShowSavedList] = useState(true);

  const geocodeAbortRef = useRef<AbortController | null>(null);
  const geocodeDebounceRef = useRef<number | null>(null);
  const searchAbortRef = useRef<AbortController | null>(null);
  const lastFetchedModalKeyRef = useRef<string | null>(null);

  const pinLatKey = pinLocation.lat.toFixed(4);
  const pinLngKey = pinLocation.lng.toFixed(4);

  // Discover real nearby Google Places grocery/supermarket/convenience shops around the pinned location (shared 20-min cache)
  useEffect(() => {
    if (!isOpen || !placesLib) return;
    const requestKey = `${pinLatKey},${pinLngKey},3`;
    if (lastFetchedModalKeyRef.current === requestKey) return;

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setLoadingModalPlaces(true);
      try {
        const shops = await searchNearbyGoogleShops({
          placesLib,
          lat: Number(pinLatKey),
          lng: Number(pinLngKey),
          radiusKm: 3,
        });
        if (!cancelled) {
          lastFetchedModalKeyRef.current = requestKey;
          setModalGoogleShops(shops);
          if (shops.length > 0) {
            setModalFitPlacesTrigger((n) => n + 1);
          }
        }
      } catch {
        // Latch on error to avoid auto-retry loops; registered KiranaSetu shops and address selection stay functional
        if (!cancelled) {
          lastFetchedModalKeyRef.current = requestKey;
        }
      } finally {
        if (!cancelled) {
          setLoadingModalPlaces(false);
        }
      }
    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isOpen, placesLib, pinLatKey, pinLngKey]);

  const runReverseGeocode = useCallback(
    (lat: number, lng: number, preserveHouseAndLandmark = false) => {
      if (geocodeDebounceRef.current) {
        window.clearTimeout(geocodeDebounceRef.current);
      }
      if (geocodeAbortRef.current) {
        geocodeAbortRef.current.abort();
      }

      setGeocoding(true);
      setGeocodeNotice(null);

      geocodeDebounceRef.current = window.setTimeout(async () => {
        const controller = new AbortController();
        geocodeAbortRef.current = controller;
        try {
          const res = await reverseGeocodeNominatim(lat, lng, controller.signal);
          setDetectedSummary(res.displayName);
          setFields((prev) => ({
            houseNumber:
              preserveHouseAndLandmark && prev.houseNumber.trim()
                ? prev.houseNumber
                : res.fields.houseNumber || prev.houseNumber,
            streetName: res.fields.streetName,
            area: res.fields.area,
            landmark:
              preserveHouseAndLandmark && prev.landmark.trim()
                ? prev.landmark
                : res.fields.landmark || '',
            city: res.fields.city,
            pincode: res.fields.pincode,
          }));
          setGeocodeNotice(null);
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          setGeocodeNotice(
            lang === 'kn'
              ? 'ವಿಳಾಸವನ್ನು ಸ್ವಯಂಚಾಲಿತವಾಗಿ ಪಡೆಯಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಕೆಳಗೆ ವಿಳಾಸವನ್ನು ಕೈಯಾರೆ ನಮೂದಿಸಿ.'
              : 'Could not auto-detect address for this pin. You can enter or edit your address manually below.'
          );
        } finally {
          setGeocoding(false);
        }
      }, 350);
    },
    [lang]
  );

  // Cleanup pending reverse geocode and search requests on close/unmount
  useEffect(() => {
    return () => {
      if (geocodeDebounceRef.current) {
        window.clearTimeout(geocodeDebounceRef.current);
      }
      if (geocodeAbortRef.current) {
        geocodeAbortRef.current.abort();
      }
      if (searchAbortRef.current) {
        searchAbortRef.current.abort();
      }
    };
  }, []);

  // Initialize modal state ONLY on the closed -> open transition so parent updates
  // (e.g., Firestore savedAddresses snapshots) never wipe an active manual search or pin.
  const wasOpenRef = useRef(false);
  useEffect(() => {
    if (!isOpen) {
      wasOpenRef.current = false;
      return;
    }
    if (wasOpenRef.current) {
      return;
    }
    wasOpenRef.current = true;

    if (searchAbortRef.current) {
      searchAbortRef.current.abort();
      searchAbortRef.current = null;
    }
    setGpsError(null);
    setSaveError(null);
    setGeocodeNotice(null);
    setPlaceQuery('');
    setPlaceResults([]);
    setHasSearchedEmpty(false);
    setSearchingPlaces(false);
    setSearchError(null);
    setSelectedShopMarker(null);
    setSelectedGoogleShopId(null);

    const activeSaved =
      savedAddresses.find((a) => a.isDefault) ?? savedAddresses[0] ?? null;

    if (initialCoords) {
      setPinLocation(initialCoords);
      setEditingAddressId(null);
      setShowSavedList(false);
      setLabel(
        savedAddresses.some((a) => a.label === 'Home') ? 'Other' : 'Home'
      );
      setFields(EMPTY_ADDRESS_FIELDS);
      setDetectedSummary('');
      setRecenterTrigger((t) => t + 1);
      runReverseGeocode(initialCoords.lat, initialCoords.lng, false);
      return;
    }

    if (activeSaved) {
      setShowSavedList(true);
      setEditingAddressId(activeSaved.id);
      setLabel(activeSaved.label);
      setPinLocation({ lat: activeSaved.lat, lng: activeSaved.lng });
      setFields({
        houseNumber: activeSaved.houseNumber,
        streetName: activeSaved.streetName,
        area: activeSaved.area,
        landmark: activeSaved.landmark,
        city: activeSaved.city,
        pincode: activeSaved.pincode,
      });
      setDetectedSummary(activeSaved.formattedAddress);
      setRecenterTrigger((t) => t + 1);
    } else if (currentLocation) {
      setShowSavedList(false);
      setEditingAddressId(null);
      setLabel('Home');
      setPinLocation(currentLocation);
      setFields(EMPTY_ADDRESS_FIELDS);
      setRecenterTrigger((t) => t + 1);
      runReverseGeocode(currentLocation.lat, currentLocation.lng, false);
    } else {
      setShowSavedList(false);
      setEditingAddressId(null);
      setLabel('Home');
      setPinLocation({
        lat: DEFAULT_MAP_CENTER[0],
        lng: DEFAULT_MAP_CENTER[1],
      });
      setFields(EMPTY_ADDRESS_FIELDS);
      setDetectedSummary('');
      setRecenterTrigger((t) => t + 1);
    }
  }, [isOpen, initialCoords, currentLocation, savedAddresses, runReverseGeocode]);

  // Real Haversine distances from the currently pinned coordinates to all registered Kirana stores
  const pinStoreDistances = useMemo(() => {
    const map = {} as Record<StoreId, number>;
    for (const s of STORES) {
      map[s.id] = computeDistanceKm(
        pinLocation.lat,
        pinLocation.lng,
        s.lat,
        s.lng
      );
    }
    return map;
  }, [pinLocation.lat, pinLocation.lng]);

  const orderedStoresFromPin = useMemo(
    () =>
      sortStoresByEligibility(
        STORES,
        pinStoreDistances,
        storeDeliveryRadii,
        true
      ),
    [pinStoreDistances, storeDeliveryRadii]
  );

  const nearestStoreFromPin = orderedStoresFromPin[0];

  const eligibleFromPinCount = useMemo(
    () =>
      STORES.filter((s) =>
        isWithinDeliveryRadius(
          pinStoreDistances[s.id],
          storeDeliveryRadii[s.id] ?? s.defaultDeliveryRadiusKm
        )
      ).length,
    [pinStoreDistances, storeDeliveryRadii]
  );

  const handleDetectGps = useCallback(async () => {
    setDetectingGps(true);
    setGpsError(null);
    setSaveError(null);
    const result = await detectCurrentGpsPosition(lang);
    setDetectingGps(false);

    if (!result.ok) {
      setGpsError(result.message);
      setShowSavedList(false);
      return;
    }

    setSelectedShopMarker(null);
    setPinLocation(result.location);
    setRecenterTrigger((t) => t + 1);
    setShowSavedList(false);
    runReverseGeocode(result.location.lat, result.location.lng, true);
  }, [lang, runReverseGeocode]);

  const handlePinMove = useCallback(
    (loc: UserLocation) => {
      setSelectedShopMarker(null);
      setPinLocation(loc);
      setSaveError(null);
      setShowSavedList(false);
      runReverseGeocode(loc.lat, loc.lng, true);
    },
    [runReverseGeocode]
  );

  const handlePlaceSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = placeQuery.trim();
    if (q.length < 2) {
      setSearchError(
        lang === 'kn'
          ? 'ಹುಡುಕಲು ಕನಿಷ್ಠ 2 ಅಕ್ಷರಗಳನ್ನು ನಮೂದಿಸಿ.'
          : 'Please enter at least 2 characters to search.'
      );
      setHasSearchedEmpty(false);
      return;
    }

    if (searchAbortRef.current) {
      searchAbortRef.current.abort();
    }
    const controller = new AbortController();
    searchAbortRef.current = controller;

    setSearchingPlaces(true);
    setSearchError(null);
    setHasSearchedEmpty(false);
    try {
      let results: PlaceSearchCandidate[] = [];
      if (placesLib) {
        try {
          results = await searchGooglePlacesText(placesLib, q, pinLocation);
        } catch {
          // Graceful fallback to Nominatim if Google Places text search is unavailable or quota-limited
          results = await searchNominatimPlaces(q, controller.signal);
        }
      } else {
        results = await searchNominatimPlaces(q, controller.signal);
      }
      if (controller.signal.aborted) return;
      setPlaceResults(results);
      setHasSearchedEmpty(results.length === 0);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setPlaceResults([]);
      setHasSearchedEmpty(false);
      setSearchError(
        err instanceof Error && err.message
          ? err.message
          : lang === 'kn'
            ? 'ಸ್ಥಳ ಹುಡುಕಾಟ ತಾತ್ಕಾಲಿಕವಾಗಿ ಲಭ್ಯವಿಲ್ಲ. ವಿಳಾಸವನ್ನು ಕೈಯಾರೆ ನಮೂದಿಸಿ.'
            : 'Place search is temporarily unavailable. You can drag the pin or enter your address manually.'
      );
    } finally {
      if (searchAbortRef.current === controller) {
        setSearchingPlaces(false);
      }
    }
  };

  const handleClearSearch = () => {
    if (searchAbortRef.current) {
      searchAbortRef.current.abort();
      searchAbortRef.current = null;
    }
    setPlaceQuery('');
    setPlaceResults([]);
    setHasSearchedEmpty(false);
    setSearchError(null);
    setSearchingPlaces(false);
  };

  const handleChooseSearchCandidate = (cand: PlaceSearchCandidate) => {
    // Cancel any in-flight reverse geocode so it cannot overwrite selected search fields
    if (geocodeDebounceRef.current) {
      window.clearTimeout(geocodeDebounceRef.current);
      geocodeDebounceRef.current = null;
    }
    if (geocodeAbortRef.current) {
      geocodeAbortRef.current.abort();
      geocodeAbortRef.current = null;
    }
    setGeocoding(false);

    // Clear any active shop marker popup so KiranaGoogleMap pans directly to the selected place
    setSelectedShopMarker(null);
    setSelectedGoogleShopId(null);
    setPinLocation({ lat: cand.lat, lng: cand.lng });
    setRecenterTrigger((t) => t + 1);
    setDetectedSummary(cand.displayName);
    setFields({
      houseNumber: cand.fields.houseNumber,
      streetName: cand.fields.streetName,
      area: cand.fields.area,
      landmark: cand.fields.landmark,
      city: cand.fields.city,
      pincode: cand.fields.pincode,
    });
    setPlaceResults([]);
    setPlaceQuery('');
    setHasSearchedEmpty(false);
    setSearchError(null);
    setSaveError(null);
    setShowSavedList(false);
    setGeocodeNotice(null);
  };

  const handleStartAddNew = () => {
    setEditingAddressId(null);
    setLabel(savedAddresses.some((a) => a.label === 'Home') ? 'Work' : 'Home');
    setFields(EMPTY_ADDRESS_FIELDS);
    setDetectedSummary('');
    setShowSavedList(false);
    setSaveError(null);
    setGeocodeNotice(null);
  };

  const handleStartEdit = (addr: SavedAddress) => {
    setSelectedShopMarker(null);
    setEditingAddressId(addr.id);
    setLabel(addr.label);
    setPinLocation({ lat: addr.lat, lng: addr.lng });
    setRecenterTrigger((t) => t + 1);
    setFields({
      houseNumber: addr.houseNumber,
      streetName: addr.streetName,
      area: addr.area,
      landmark: addr.landmark,
      city: addr.city,
      pincode: addr.pincode,
    });
    setDetectedSummary(addr.formattedAddress);
    setShowSavedList(false);
    setSaveError(null);
    setGeocodeNotice(null);
  };

  const handleQuickSelectSaved = async (addr: SavedAddress) => {
    setSelectingId(addr.id);
    setSaveError(null);
    try {
      await selectDefaultCustomerAddress(
        uid,
        addr,
        savedAddresses,
        customerProfile
      );
      onLocationConfirmed({
        location: { lat: addr.lat, lng: addr.lng },
        address: { ...addr, isDefault: true },
        formattedAddress: addr.formattedAddress,
      });
      onClose();
    } catch (err) {
      setSaveError(
        err instanceof Error
          ? err.message
          : 'Could not switch saved address. Please try again.'
      );
    } finally {
      setSelectingId(null);
    }
  };

  const handleDeleteSaved = async (addr: SavedAddress) => {
    setDeletingId(addr.id);
    setSaveError(null);
    try {
      await deleteCustomerAddress(uid, addr.id);
      if (editingAddressId === addr.id) {
        setEditingAddressId(null);
      }
    } catch (err) {
      setSaveError(
        err instanceof Error
          ? err.message
          : 'Could not remove saved address.'
      );
    } finally {
      setDeletingId(null);
    }
  };

  const handleConfirmLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveError(null);

    const formatted =
      formatStructuredAddress(fields) ||
      detectedSummary.trim().slice(0, 240);

    if (!formatted) {
      setSaveError(
        lang === 'kn'
          ? 'ದಯವಿಟ್ಟು ಕನಿಷ್ಠ ಬೀದಿ, ಪ್ರದೇಶ ಅಥವಾ ನಗರವನ್ನು ನಮೂದಿಸಿ.'
          : 'Please enter at least your area, street, or city before confirming.'
      );
      return;
    }

    setSaving(true);
    try {
      const saved = await saveCustomerAddress(
        uid,
        {
          id: editingAddressId ?? undefined,
          label,
          houseNumber: fields.houseNumber,
          streetName: fields.streetName,
          area: fields.area,
          landmark: fields.landmark,
          city: fields.city,
          pincode: fields.pincode,
          formattedAddress: formatted,
          lat: pinLocation.lat,
          lng: pinLocation.lng,
          setAsDefault: true,
        },
        savedAddresses,
        customerProfile
      );

      onLocationConfirmed({
        location: { lat: saved.lat, lng: saved.lng },
        address: saved,
        formattedAddress: saved.formattedAddress,
      });
      onClose();
    } catch (err) {
      setSaveError(
        err instanceof Error
          ? err.message
          : 'Could not save your delivery location. Please try again.'
      );
    } finally {
      setSaving(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F241F]/45 p-2.5 sm:p-5 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Select Delivery Location"
      onClick={onClose}
    >
      <div
        className="flex max-h-[94vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-[#ECE7DC] bg-[#FCFBF7] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Modal Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[#ECE7DC] bg-[#F8F5EE] px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EAF5EE] border border-[#236B48]/20 text-[#236B48]">
              <MapPin className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <h2 className="font-display text-lg font-semibold text-[#1F241F] truncate">
                {lang === 'kn'
                  ? 'ವಿತರಣಾ ಸ್ಥಳ ಮತ್ತು ವಿಳಾಸ ಆಯ್ಕೆಮಾಡಿ'
                  : 'Select Delivery Location'}
              </h2>
              <p className="text-[11px] text-[#5F645E] truncate">
                {lang === 'kn'
                  ? 'ನಿಖರ ಸ್ಥಳಕ್ಕಾಗಿ GPS ಬಳಸಿ, ನಕ್ಷೆಯ ಪಿನ್ ಎಳೆಯಿರಿ ಅಥವಾ ಉಳಿಸಿದ ವಿಳಾಸ ಆಯ್ಕೆಮಾಡಿ'
                  : 'Detect GPS, drag the map pin to your doorstep, or pick a saved address'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close location selector"
            className="rounded-xl border border-[#E5DFD3] bg-white p-2 text-[#4E534D] hover:bg-[#F3EFE6] cursor-pointer shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Main Responsive Two-Column Body */}
        <div className="flex-1 overflow-y-auto soft-scroll">
          <div className="grid grid-cols-1 lg:grid-cols-[1.15fr_1fr] divide-y lg:divide-y-0 lg:divide-x divide-[#ECE7DC]">
            {/* LEFT: Prominent GPS Detection + Search + Interactive OpenStreetMap */}
            <div className="p-4 sm:p-5 space-y-3 bg-white">
              {/* Prominent "Use My Current Location" Button */}
              <button
                type="button"
                onClick={() => void handleDetectGps()}
                disabled={detectingGps}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#236B48] px-4 py-3 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-[#1B5539] disabled:opacity-65 cursor-pointer"
              >
                {detectingGps ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Crosshair className="h-4 w-4" />
                )}
                <span>
                  {detectingGps
                    ? lang === 'kn'
                      ? 'ನಿಮ್ಮ GPS ಸ್ಥಳವನ್ನು ಗುರುತಿಸಲಾಗುತ್ತಿದೆ...'
                      : 'Detecting your current location...'
                    : lang === 'kn'
                      ? 'ನನ್ನ ಪ್ರಸ್ತುತ ಸ್ಥಳ ಬಳಸಿ (GPS)'
                      : 'Use My Current Location'}
                </span>
              </button>

              {/* Free OpenStreetMap Nominatim Area/Street Search */}
              <form onSubmit={handlePlaceSearch} className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#7A7E77]" />
                <input
                  type="text"
                  value={placeQuery}
                  onChange={(e) => {
                    const next = e.target.value;
                    setPlaceQuery(next);
                    setSearchError(null);
                    setHasSearchedEmpty(false);
                    if (!next.trim()) {
                      setPlaceResults([]);
                    }
                  }}
                  placeholder={
                    lang === 'kn'
                      ? 'ಪ್ರದೇಶ, ನಗರ ಅಥವಾ ಬೀದಿ ಹುಡುಕಿ (ಉದಾ: Gandhipuram, Shivamogga)'
                      : 'Search area, city, or street (e.g., Gandhi Bazaar, Shivamogga)'
                  }
                  aria-label="Search area, city, or landmark"
                  className="w-full rounded-xl border border-[#E5DFD3] bg-[#FCFBF7] py-2 pl-9 pr-24 text-xs text-[#1F241F] placeholder:text-[#8A8E86] focus:border-[#236B48] focus:bg-white focus:outline-none"
                />
                {placeQuery.length > 0 && !searchingPlaces && (
                  <button
                    type="button"
                    onClick={handleClearSearch}
                    aria-label="Clear search query"
                    className="absolute right-16 top-1/2 -translate-y-1/2 rounded-md p-1 text-[#7A7E77] hover:bg-[#ECE7DC]/70 hover:text-[#1F241F] cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
                <button
                  type="submit"
                  disabled={searchingPlaces || placeQuery.trim().length < 2}
                  className="absolute right-1.5 top-1/2 inline-flex -translate-y-1/2 items-center gap-1 rounded-lg bg-[#EAF5EE] px-2.5 py-1 text-[11px] font-semibold text-[#236B48] hover:bg-[#DCF0E3] disabled:opacity-45 cursor-pointer"
                >
                  {searchingPlaces ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : null}
                  <span>
                    {searchingPlaces
                      ? lang === 'kn'
                        ? 'ಹುಡುಕುತ್ತಿದೆ'
                        : 'Finding'
                      : lang === 'kn'
                        ? 'ಹುಡುಕಿ'
                        : 'Find'}
                  </span>
                </button>
              </form>

              {/* Loading State Indicator */}
              {searchingPlaces && (
                <div className="flex items-center gap-2 rounded-xl border border-[#DCE6DF] bg-[#F4FAF6] px-3 py-2 text-xs font-medium text-[#236B48]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                  <span>
                    {lang === 'kn'
                      ? 'Google Places ನಲ್ಲಿ ಸ್ಥಳಗಳನ್ನು ಹುಡುಕಲಾಗುತ್ತಿದೆ...'
                      : 'Searching places...'}
                  </span>
                </div>
              )}

              {/* Search Candidates Dropdown */}
              {!searchingPlaces && placeResults.length > 0 && (
                <div className="overflow-hidden rounded-xl border border-[#DCE6DF] bg-[#FCFBF7]">
                  <div className="flex items-center justify-between border-b border-[#ECE7DC] bg-[#F4FAF6] px-3 py-1.5 text-[11px] font-semibold text-[#236B48]">
                    <span>
                      {lang === 'kn'
                        ? `${placeResults.length} ಸ್ಥಳಗಳು ಕಂಡುಬಂದಿವೆ — ಆಯ್ಕೆಮಾಡಿ`
                        : `${placeResults.length} matching place${placeResults.length > 1 ? 's' : ''} — tap to move pin`}
                    </span>
                    <button
                      type="button"
                      onClick={() => setPlaceResults([])}
                      className="text-[#5F645E] hover:text-[#1F241F] cursor-pointer"
                    >
                      {lang === 'kn' ? 'ಮುಚ್ಚಿ' : 'Close'}
                    </button>
                  </div>
                  <ul className="divide-y divide-[#F2EDE3] max-h-48 overflow-y-auto soft-scroll">
                    {placeResults.map((cand, idx) => (
                      <li key={`${cand.lat}-${cand.lng}-${idx}`}>
                        <button
                          type="button"
                          onClick={() => handleChooseSearchCandidate(cand)}
                          className="flex w-full items-start gap-2.5 px-3 py-2 text-left text-xs transition-colors hover:bg-[#EAF5EE]/75 cursor-pointer"
                        >
                          <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#236B48]" />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-semibold text-[#1F241F]">
                                {cand.shortTitle}
                              </span>
                              {cand.matchType === 'broader_area' && (
                                <span className="rounded bg-[#FFF4E5] px-1.5 py-0.5 text-[10px] font-semibold text-[#8E5B0C]">
                                  {lang === 'kn'
                                    ? 'ಹತ್ತಿರದ ನಗರ/ಪ್ರದೇಶ'
                                    : 'Area match — drag pin'}
                                </span>
                              )}
                            </div>
                            {cand.subtitle && (
                              <p className="mt-0.5 text-[11px] text-[#5F645E] line-clamp-2">
                                {cand.subtitle}
                              </p>
                            )}
                          </div>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Explicit No-Results State */}
              {!searchingPlaces && hasSearchedEmpty && !searchError && (
                <div className="flex items-start gap-2 rounded-xl border border-[#F0E1C6] bg-[#FFF9EF] px-3 py-2 text-xs text-[#7D5211]">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#B47818]" />
                  <span>
                    {lang === 'kn'
                      ? `"${placeQuery.trim()}" ಗೆ ಯಾವುದೇ ಸ್ಥಳ ಕಂಡುಬಂದಿಲ್ಲ. ಪ್ರದೇಶ ಮತ್ತು ನಗರ ಸೇರಿಸಿ (ಉದಾ: "Gandhi Bazaar, Shivamogga") ಅಥವಾ ನಕ್ಷೆಯಲ್ಲಿ ಪಿನ್ ಎಳೆಯಿರಿ.`
                      : `No places found for "${placeQuery.trim()}". Try adding the city (e.g., "Gandhi Bazaar, Shivamogga") or drag the pin manually.`}
                  </span>
                </div>
              )}

              {/* Error State */}
              {!searchingPlaces && searchError && (
                <div className="flex items-start gap-2 rounded-xl border border-[#F2D4C8] bg-[#FDF0EB] px-3 py-2 text-xs text-[#8E3519]">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#B84A27]" />
                  <span>{searchError}</span>
                </div>
              )}

              {gpsError && (
                <div className="flex items-start gap-2 rounded-xl border border-[#F2D4C8] bg-[#FDF0EB] px-3 py-2.5 text-xs text-[#8E3519]">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#B84A27]" />
                  <span>{gpsError}</span>
                </div>
              )}

              {/* Reused Interactive Google Maps Canvas with Movable Pin */}
              <div className="overflow-hidden rounded-xl border border-[#DCE6DF]">
                <KiranaGoogleMap
                  lang={lang}
                  activeStoreId={activeStoreId}
                  userLocation={pinLocation}
                  pinLocation={pinLocation}
                  draggablePin
                  onPinMove={handlePinMove}
                  onRecenterGps={() => void handleDetectGps()}
                  recenterLoading={detectingGps}
                  recenterTrigger={recenterTrigger}
                  selectedStoreId={selectedShopMarker}
                  onSelectStoreId={setSelectedShopMarker}
                  storeDistances={pinStoreDistances}
                  storeDeliveryRadii={storeDeliveryRadii}
                  hasConfirmedLocation
                  discoveredShops={modalGoogleShops}
                  showDiscoveredShops
                  fitDiscoveredTrigger={modalFitPlacesTrigger}
                  selectedGoogleShopId={selectedGoogleShopId}
                  onSelectGoogleShopId={setSelectedGoogleShopId}
                  onOpenShopCatalogue={
                    onOpenShopCatalogue
                      ? (id) => {
                          onClose();
                          onOpenShopCatalogue(id);
                        }
                      : undefined
                  }
                  heightClassName="h-[260px] sm:h-[320px]"
                />
              </div>

              {/* Coordinates + Live Delivery Serviceability Readout */}
              <div className="space-y-2 rounded-xl border border-[#ECE7DC] bg-[#FCFBF7] px-3 py-2.5 text-[11px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-[#4D524C] tabular-nums">
                    <span className="font-semibold text-[#1F241F]">
                      {lang === 'kn' ? 'ಪಿನ್ ನಿರ್ದೇಶಾಂಕ:' : 'Pinned:'}
                    </span>
                    <span>
                      {pinLocation.lat.toFixed(5)}, {pinLocation.lng.toFixed(5)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#0F766E] tabular-nums">
                      {loadingModalPlaces ? (
                        <>
                          <Loader2 className="h-3 w-3 animate-spin" />
                          <span>
                            {lang === 'kn'
                              ? 'ಹತ್ತಿರದ ಅಂಗಡಿ ಹುಡುಕುತ್ತಿದೆ...'
                              : 'Finding shops...'}
                          </span>
                        </>
                      ) : (
                        <>
                          <span className="h-2 w-2 rounded-full bg-[#0F766E]" />
                          <span>
                            {lang === 'kn'
                              ? `ಹತ್ತಿರದ ಅಂಗಡಿಗಳು: ${modalGoogleShops.length}`
                              : `Nearby shops: ${modalGoogleShops.length}`}
                          </span>
                        </>
                      )}
                    </span>
                    <div className="flex items-center gap-1.5 font-semibold text-[#236B48] tabular-nums">
                      <Store className="h-3.5 w-3.5" />
                      <span>
                        {lang === 'kn' ? 'ಹತ್ತಿರದ ಅಂಗಡಿ:' : 'Nearest:'}{' '}
                        {lang === 'kn'
                          ? nearestStoreFromPin.nameKn
                          : nearestStoreFromPin.nameEn}{' '}
                        ({pinStoreDistances[nearestStoreFromPin.id]} km)
                      </span>
                    </div>
                  </div>
                </div>

                {eligibleFromPinCount > 0 ? (
                  <div className="flex items-center gap-1.5 rounded-lg border border-[#CEE6D7] bg-[#EAF5EE] px-2.5 py-1.5 font-semibold text-[#1E5C3E]">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#236B48]" />
                    <span>
                      {lang === 'kn'
                        ? `ವಿತರಣೆ ಲಭ್ಯವಿದೆ — ${eligibleFromPinCount} ಕಿರಾಣಾ ಅಂಗಡಿಗಳು ಈ ಸ್ಥಳಕ್ಕೆ ತಲುಪಿಸುತ್ತವೆ`
                        : `Delivery Available — ${eligibleFromPinCount} of ${STORES.length} registered shop${eligibleFromPinCount > 1 ? 's' : ''} deliver to this pin`}
                    </span>
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5 rounded-lg border border-[#F2D4C8] bg-[#FDF0EB] px-2.5 py-1.5 font-semibold text-[#9E3C1D]">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0 text-[#B84A27]" />
                    <span>
                      {lang === 'kn'
                        ? 'ವಿತರಣಾ ವ್ಯಾಪ್ತಿಯ ಹೊರಗೆ — ಸ್ವಯಂ ಪಿಕಪ್ ಮಾತ್ರ ಲಭ್ಯವಿದೆ'
                        : 'Outside Delivery Area — Self Pickup remains available at all shops'}
                    </span>
                  </div>
                )}
              </div>

              {/* Live Reverse Geocoded Address Preview */}
              {(geocoding || detectedSummary || geocodeNotice) && (
                <div className="rounded-xl border border-[#DCE6DF] bg-[#F4FAF6] px-3 py-2.5 text-xs">
                  {geocoding ? (
                    <div className="flex items-center gap-2 text-[#236B48] font-medium">
                      <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                      <span>
                        {lang === 'kn'
                          ? 'OpenStreetMap ಮೂಲಕ ವಿಳಾಸ ಪಡೆಯಲಾಗುತ್ತಿದೆ...'
                          : 'Detecting readable address via OpenStreetMap...'}
                      </span>
                    </div>
                  ) : geocodeNotice ? (
                    <div className="flex items-start gap-2 text-[#8E5B0C]">
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>{geocodeNotice}</span>
                    </div>
                  ) : (
                    <div className="flex items-start gap-2 text-[#1E5C3E]">
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#236B48]" />
                      <span className="leading-snug">{detectedSummary}</span>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* RIGHT: Saved Addresses (Home / Work / Other) + Manual Address Entry + Confirm */}
            <div className="p-4 sm:p-5 space-y-4 bg-[#FCFBF7]">
              {/* Mode Toggle if customer already has saved addresses */}
              {savedAddresses.length > 0 && (
                <div className="flex items-center justify-between gap-2">
                  <div className="inline-flex rounded-xl border border-[#E5DFD3] bg-[#F8F5EE] p-0.5 text-xs font-semibold">
                    <button
                      type="button"
                      onClick={() => setShowSavedList(true)}
                      className={`rounded-lg px-3 py-1.5 transition-colors cursor-pointer ${
                        showSavedList
                          ? 'bg-white text-[#1F241F] shadow-xs'
                          : 'text-[#666B64] hover:text-[#1F241F]'
                      }`}
                    >
                      {lang === 'kn'
                        ? `ಉಳಿಸಿದ ವಿಳಾಸಗಳು (${savedAddresses.length})`
                        : `Saved Addresses (${savedAddresses.length})`}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowSavedList(false)}
                      className={`rounded-lg px-3 py-1.5 transition-colors cursor-pointer ${
                        !showSavedList
                          ? 'bg-white text-[#1F241F] shadow-xs'
                          : 'text-[#666B64] hover:text-[#1F241F]'
                      }`}
                    >
                      {editingAddressId
                        ? lang === 'kn'
                          ? 'ವಿಳಾಸ ಸಂಪಾದಿಸಿ'
                          : 'Edit Details'
                        : lang === 'kn'
                          ? 'ಹೊಸ ವಿಳಾಸ'
                          : 'Address Form'}
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={handleStartAddNew}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#EAF5EE] px-2.5 py-1.5 text-[11px] font-semibold text-[#236B48] hover:bg-[#DCF0E3] cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{lang === 'kn' ? 'ಹೊಸದು ಸೇರಿಸಿ' : 'Add New'}</span>
                  </button>
                </div>
              )}

              {/* Saved Addresses List View */}
              {savedAddresses.length > 0 && showSavedList ? (
                <div className="space-y-2.5">
                  <p className="text-xs font-semibold uppercase tracking-wider text-[#666B64]">
                    {lang === 'kn'
                      ? 'ಆದ್ಯತೆಯ ವಿಳಾಸವನ್ನು ಆಯ್ಕೆಮಾಡಿ'
                      : 'Choose Preferred Delivery Address'}
                  </p>

                  <div className="space-y-2 max-h-[360px] overflow-y-auto soft-scroll pr-0.5">
                    {savedAddresses.map((addr) => {
                      const TagIcon =
                        addr.label === 'Work'
                          ? Briefcase
                          : addr.label === 'Other'
                            ? MapPin
                            : Home;
                      const isSelecting = selectingId === addr.id;
                      const isDeleting = deletingId === addr.id;
                      return (
                        <div
                          key={addr.id}
                          className={`rounded-xl border p-3 transition-colors ${
                            addr.isDefault
                              ? 'border-[#236B48] bg-[#F4FAF6]'
                              : 'border-[#ECE7DC] bg-white hover:border-[#236B48]/40'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <button
                              type="button"
                              disabled={isSelecting || isDeleting}
                              onClick={() => void handleQuickSelectSaved(addr)}
                              className="flex flex-1 items-start gap-2.5 text-left cursor-pointer disabled:opacity-60"
                            >
                              <span
                                className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                                  addr.isDefault
                                    ? 'bg-[#236B48] text-white'
                                    : 'bg-[#F8F5EE] text-[#236B48]'
                                }`}
                              >
                                {isSelecting ? (
                                  <Loader2 className="h-4 w-4 animate-spin" />
                                ) : (
                                  <TagIcon className="h-4 w-4" />
                                )}
                              </span>
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2">
                                  <span className="text-xs font-bold text-[#1F241F]">
                                    {addr.label}
                                  </span>
                                  {addr.isDefault && (
                                    <span className="inline-flex items-center gap-0.5 rounded-md bg-[#EAF5EE] px-1.5 py-0.5 text-[10px] font-semibold text-[#236B48]">
                                      <Check className="h-2.5 w-2.5" />
                                      {lang === 'kn' ? 'ಸಕ್ರಿಯ' : 'Selected'}
                                    </span>
                                  )}
                                </div>
                                <p className="mt-1 text-xs leading-snug text-[#4D524C]">
                                  {addr.formattedAddress}
                                </p>
                              </div>
                            </button>

                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleStartEdit(addr)}
                                title={lang === 'kn' ? 'ಸಂಪಾದಿಸಿ' : 'Edit address'}
                                aria-label={`Edit ${addr.label} address`}
                                className="rounded-lg p-1.5 text-[#5F645E] hover:bg-[#ECE7DC]/70 hover:text-[#1F241F] cursor-pointer"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={isDeleting}
                                onClick={() => void handleDeleteSaved(addr)}
                                title={lang === 'kn' ? 'ಅಳಿಸಿ' : 'Delete address'}
                                aria-label={`Delete ${addr.label} address`}
                                className="rounded-lg p-1.5 text-[#7A7E77] hover:bg-[#FDF0EB] hover:text-[#B84A27] disabled:opacity-40 cursor-pointer"
                              >
                                {isDeleting ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <Trash2 className="h-3.5 w-3.5" />
                                )}
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {saveError && (
                    <div className="flex items-start gap-2 rounded-xl border border-[#F2D4C8] bg-[#FDF0EB] px-3 py-2 text-xs text-[#8E3519]">
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>{saveError}</span>
                    </div>
                  )}
                </div>
              ) : (
                /* Manual & Auto-Populated Structured Address Form */
                <form onSubmit={handleConfirmLocation} className="space-y-3">
                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#666B64] mb-1.5">
                      {lang === 'kn' ? 'ವಿಳಾಸದ ಹೆಸರು' : 'Save Address As'}
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      {LABEL_OPTIONS.map((opt) => {
                        const Icon = opt.icon;
                        const active = label === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setLabel(opt.id)}
                            className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                              active
                                ? 'border-[#236B48] bg-[#EAF5EE] text-[#236B48]'
                                : 'border-[#E5DFD3] bg-white text-[#535852] hover:bg-[#F8F5EE]'
                            }`}
                          >
                            <Icon className="h-3.5 w-3.5" />
                            <span>
                              {lang === 'kn' ? opt.labelKn : opt.labelEn}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-semibold text-[#3C413B] mb-1">
                        {lang === 'kn'
                          ? 'ಮನೆ / ಫ್ಲಾಟ್ ಸಂಖ್ಯೆ'
                          : 'House / Flat Number'}
                      </label>
                      <input
                        type="text"
                        value={fields.houseNumber}
                        onChange={(e) =>
                          setFields((prev) => ({
                            ...prev,
                            houseNumber: e.target.value,
                          }))
                        }
                        maxLength={80}
                        placeholder={
                          lang === 'kn' ? 'ಉದಾ: #42, 1ನೇ ಮಹಡಿ' : 'e.g., #42, 1st Floor'
                        }
                        className="w-full rounded-xl border border-[#E5DFD3] bg-white px-3 py-2 text-xs text-[#1F241F] focus:border-[#236B48] focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-[#3C413B] mb-1">
                        {lang === 'kn' ? 'ಬೀದಿ / ರಸ್ತೆ ಹೆಸರು' : 'Street Name'}
                      </label>
                      <input
                        type="text"
                        value={fields.streetName}
                        onChange={(e) =>
                          setFields((prev) => ({
                            ...prev,
                            streetName: e.target.value,
                          }))
                        }
                        maxLength={120}
                        placeholder={
                          lang === 'kn' ? 'ಉದಾ: 4ನೇ ಮುಖ್ಯ ರಸ್ತೆ' : 'e.g., 4th Main Road'
                        }
                        className="w-full rounded-xl border border-[#E5DFD3] bg-white px-3 py-2 text-xs text-[#1F241F] focus:border-[#236B48] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-semibold text-[#3C413B] mb-1">
                        {lang === 'kn' ? 'ಪ್ರದೇಶ / ಬಡಾವಣೆ' : 'Area'}
                      </label>
                      <input
                        type="text"
                        value={fields.area}
                        onChange={(e) =>
                          setFields((prev) => ({
                            ...prev,
                            area: e.target.value,
                          }))
                        }
                        maxLength={120}
                        placeholder={
                          lang === 'kn' ? 'ಉದಾ: ಗಾಂಧಿ ಬಜಾರ್' : 'e.g., Gandhi Bazaar'
                        }
                        className="w-full rounded-xl border border-[#E5DFD3] bg-white px-3 py-2 text-xs text-[#1F241F] focus:border-[#236B48] focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-[#3C413B] mb-1">
                        {lang === 'kn' ? 'ಗುರುತು (ಲ್ಯಾಂಡ್‌ಮಾರ್ಕ್)' : 'Landmark'}
                      </label>
                      <input
                        type="text"
                        value={fields.landmark}
                        onChange={(e) =>
                          setFields((prev) => ({
                            ...prev,
                            landmark: e.target.value,
                          }))
                        }
                        maxLength={120}
                        placeholder={
                          lang === 'kn'
                            ? 'ಉದಾ: ಪಾರ್ಕ್ ಸರ್ಕಲ್ ಹತ್ತಿರ'
                            : 'e.g., Near Park Circle'
                        }
                        className="w-full rounded-xl border border-[#E5DFD3] bg-white px-3 py-2 text-xs text-[#1F241F] focus:border-[#236B48] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-semibold text-[#3C413B] mb-1">
                        {lang === 'kn' ? 'ನಗರ' : 'City'}
                      </label>
                      <input
                        type="text"
                        value={fields.city}
                        onChange={(e) =>
                          setFields((prev) => ({
                            ...prev,
                            city: e.target.value,
                          }))
                        }
                        maxLength={80}
                        placeholder={lang === 'kn' ? 'ಶಿವಮೊಗ್ಗ' : 'Shivamogga'}
                        className="w-full rounded-xl border border-[#E5DFD3] bg-white px-3 py-2 text-xs text-[#1F241F] focus:border-[#236B48] focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-[#3C413B] mb-1">
                        {lang === 'kn' ? 'ಪಿನ್‌ಕೋಡ್' : 'Pincode'}
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={fields.pincode}
                        onChange={(e) =>
                          setFields((prev) => ({
                            ...prev,
                            pincode: e.target.value.replace(/[^\d\s-]/g, '').slice(0, 12),
                          }))
                        }
                        maxLength={12}
                        placeholder="577201"
                        className="w-full rounded-xl border border-[#E5DFD3] bg-white px-3 py-2 text-xs text-[#1F241F] tabular-nums focus:border-[#236B48] focus:outline-none"
                      />
                    </div>
                  </div>

                  {saveError && (
                    <div className="flex items-start gap-2 rounded-xl border border-[#F2D4C8] bg-[#FDF0EB] px-3 py-2 text-xs text-[#8E3519]">
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>{saveError}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={saving}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#236B48] px-4 py-3 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-[#1B5539] disabled:opacity-65 cursor-pointer"
                  >
                    {saving ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <CheckCircle2 className="h-4 w-4" />
                    )}
                    <span>
                      {saving
                        ? lang === 'kn'
                          ? 'ಸ್ಥಳ ಉಳಿಸಲಾಗುತ್ತಿದೆ...'
                          : 'Saving Location...'
                        : editingAddressId
                          ? lang === 'kn'
                            ? 'ಸ್ಥಳ ನವೀಕರಿಸಿ ಮತ್ತು ದೃಢೀಕರಿಸಿ'
                            : 'Confirm & Update Location'
                          : lang === 'kn'
                            ? 'ಸ್ಥಳ ದೃಢೀಕರಿಸಿ'
                            : 'Confirm Location'}
                    </span>
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
