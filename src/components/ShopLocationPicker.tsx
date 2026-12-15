import React, { useEffect, useRef, useState } from "react";
import { Map, Marker, useMap } from "@vis.gl/react-google-maps";
import {
  checkDuplicateShopRegistration,
  detectCurrentBrowserLocation,
  DuplicateShopCheckResult,
  getShopLatLng,
  ParsedAddress,
  reverseGeocodeCoordinates,
  ShopCoordinateRecord,
} from "../services/locationRegistrationService";

export interface ShopLocationPickerProps {
  shopName?: string;
  existingShops?: ShopCoordinateRecord[];
  initialLocation?: ParsedAddress | null;
  onLocationConfirmed: (location: ParsedAddress) => void;
  onDuplicateStatusChange?: (status: DuplicateShopCheckResult) => void;
}

const MapViewportSync: React.FC<{ center: { lat: number; lng: number } }> = ({ center }) => {
  const map = useMap();
  useEffect(() => {
    if (map) {
      map.panTo(center);
    }
  }, [map, center.lat, center.lng]);
  return null;
};

export const ShopLocationPicker: React.FC<ShopLocationPickerProps> = ({
  shopName = "",
  existingShops = [],
  initialLocation = null,
  onLocationConfirmed,
  onDuplicateStatusChange,
}) => {
  const [pinCoords, setPinCoords] = useState<{ lat: number; lng: number }>(
    initialLocation
      ? { lat: initialLocation.lat, lng: initialLocation.lng }
      : { lat: 13.9299, lng: 75.5681 }
  );
  const [addressData, setAddressData] = useState<ParsedAddress | null>(initialLocation);
  const [searchQuery, setSearchQuery] = useState("");
  const [isLocating, setIsLocating] = useState(!initialLocation);
  const [isGeocoding, setIsGeocoding] = useState(false);
  const [locationNotice, setLocationNotice] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState(Boolean(initialLocation));

  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const applyCoordinates = async (lat: number, lng: number, labelPrefix?: string) => {
    const nextCoords = { lat, lng };
    setPinCoords(nextCoords);
    setConfirmed(false);
    setIsGeocoding(true);
    const parsed = await reverseGeocodeCoordinates(lat, lng);
    setAddressData(parsed);
    setIsGeocoding(false);
    if (labelPrefix) {
      setLocationNotice(labelPrefix);
    }
  };

  const runGeolocation = async () => {
    setIsLocating(true);
    setLocationNotice(null);
    const detected = await detectCurrentBrowserLocation();
    setIsLocating(false);
    await applyCoordinates(
      detected.coords.lat,
      detected.coords.lng,
      detected.errorMessage || "Detected your current location automatically. Drag or click the map to fine-tune."
    );
  };

  useEffect(() => {
    if (!initialLocation) {
      void runGeolocation();
    }
  }, []);

  useEffect(() => {
    if (!searchInputRef.current || typeof google === "undefined" || !google.maps?.places) {
      return;
    }

    const autocomplete = new google.maps.places.Autocomplete(searchInputRef.current, {
      fields: ["formatted_address", "geometry", "address_components", "name"],
    });

    const listener = autocomplete.addListener("place_changed", () => {
      const place = autocomplete.getPlace();
      if (place.geometry?.location) {
        const lat = place.geometry.location.lat();
        const lng = place.geometry.location.lng();
        setPinCoords({ lat, lng });
        setConfirmed(false);
        setLocationNotice(`Selected searched location: ${place.formatted_address || place.name || ""}`);
        void applyCoordinates(lat, lng);
      }
    });

    return () => {
      if (listener && listener.remove) {
        listener.remove();
      }
    };
  }, []);

  const duplicateCheck = checkDuplicateShopRegistration({
    shopName,
    lat: pinCoords.lat,
    lng: pinCoords.lng,
    existingShops,
  });

  useEffect(() => {
    onDuplicateStatusChange?.(duplicateCheck);
  }, [duplicateCheck.isDuplicate, duplicateCheck.reason]);

  const handleConfirmLocation = () => {
    if (duplicateCheck.isDuplicate || !addressData) return;
    setConfirmed(true);
    onLocationConfirmed(addressData);
  };

  return (
    <div className="space-y-3 rounded-lg border border-gray-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-gray-900">
            Shop Location &amp; Nearby KiranaSetu Shops
          </h3>
          <p className="text-xs text-gray-600">
            Blue/Emerald pin = Your new shop (draggable). Red/Amber pins = Existing registered shops.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void runGeolocation()}
          disabled={isLocating}
          className="rounded border border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-800 hover:bg-gray-50 disabled:opacity-50"
        >
          {isLocating ? "Detecting..." : "Detect Current Location"}
        </button>
      </div>

      <div>
        <label className="mb-1 block text-xs font-medium text-gray-700">
          Search Shop Location or Place
        </label>
        <input
          ref={searchInputRef}
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search street, landmark, or area in Google Maps..."
          className="w-full rounded border border-gray-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
        />
      </div>

      {locationNotice && (
        <div className="rounded bg-amber-50 px-3 py-2 text-xs text-amber-900">
          {locationNotice}
        </div>
      )}

      <div className="h-72 w-full overflow-hidden rounded-md border border-gray-300">
         {
            const latLng = e.detail?.latLng;
            if (latLng) {
              void applyCoordinates(
                latLng.lat,
                latLng.lng,
                "Updated new shop pin by clicking on the map."
              );
            }
          }}
        >
          <MapViewportSync center={pinCoords} />

          {existingShops.map((shop, idx) => {
            const coords = getShopLatLng(shop);
            if (!coords) return null;
            return (
              <Marker
                key={shop.id || `existing-shop-${idx}`}
                position={coords}
                title={`Existing Shop: ${shop.shopName || shop.name || "Kirana Shop"}`}
                label={{
                  text: "S",
                  color: "#ffffff",
                  fontWeight: "bold",
                }}
              />
            );
          })}

          <Marker
            position={pinCoords}
            draggable={true}
            title={`New Shop: ${shopName || "New Shop Location"}`}
            label={{
              text: "NEW",
              color: "#ffffff",
              fontWeight: "bold",
            }}
            onDragEnd={(e) => {
              const latLng = e.latLng;
              if (latLng) {
                void applyCoordinates(
                  latLng.lat(),
                  latLng.lng(),
                  "Moved new shop pin."
                );
              }
            }}
          />
        </Map>
      </div>

      {duplicateCheck.isDuplicate && (
        <div
          role="alert"
          className="rounded border border-red-300 bg-red-50 px-3 py-2 text-xs font-medium text-red-800"
        >
          {duplicateCheck.reason}
        </div>
      )}

      <div className="rounded bg-gray-50 p-3 text-xs text-gray-700 space-y-1">
        <div>
          <span className="font-semibold">Fetched Address: </span>
          {isGeocoding ? "Fetching address..." : addressData?.formattedAddress || "Not selected yet"}
        </div>
        <div>
          <span className="font-semibold">Coordinates: </span>
          {pinCoords.lat.toFixed(6)}, {pinCoords.lng.toFixed(6)}
        </div>
        <div>
          <span className="font-semibold">Nearby Registered Shops Shown: </span>
          {existingShops.filter((s) => Boolean(getShopLatLng(s))).length}
        </div>
      </div>

      <div className="flex items-center justify-between gap-3">
        <span className="text-xs text-gray-600">
          {confirmed
            ? "Location confirmed for shop registration."
            : "Confirm your exact shop pin before completing registration."}
        </span>
        <button
          type="button"
          disabled={isGeocoding || duplicateCheck.isDuplicate || !addressData}
          onClick={handleConfirmLocation}
          className="rounded bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {confirmed ? "Location Confirmed" : "Confirm Shop Location"}
        </button>
      </div>
    </div>
  );
};
