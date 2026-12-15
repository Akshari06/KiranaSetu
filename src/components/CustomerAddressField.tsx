import React, { useEffect, useRef, useState } from "react";
import { Map, Marker, useMap } from "@vis.gl/react-google-maps";
import {
  ParsedAddress,
  reverseGeocodeCoordinates,
  validateMandatoryCustomerAddress,
} from "../services/locationRegistrationService";

export interface CustomerAddressFieldProps {
  value: ParsedAddress | null;
  onChange: (address: ParsedAddress) => void;
  onValidationChange?: (valid: boolean, errors: string[]) => void;
  showMapPicker?: boolean;
}

const CustomerMapSync: React.FC<{ center: { lat: number; lng: number } }> = ({ center }) => {
  const map = useMap();
  useEffect(() => {
    if (map) {
      map.panTo(center);
    }
  }, [map, center.lat, center.lng]);
  return null;
};

export const CustomerAddressField: React.FC<CustomerAddressFieldProps> = ({
  value,
  onChange,
  onValidationChange,
  showMapPicker = true,
}) => {
  const emptyAddress: ParsedAddress = {
    houseNumber: "",
    street: "",
    area: "",
    city: "",
    state: "",
    pinCode: "",
    formattedAddress: "",
    lat: 13.9299,
    lng: 75.5681,
  };

  const [draft, setDraft] = useState<ParsedAddress>(value || emptyAddress);
  const [touched, setTouched] = useState(false);
  const autocompleteInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (value) {
      setDraft(value);
    }
  }, [value]);

  const validation = validateMandatoryCustomerAddress(draft);

  useEffect(() => {
    onValidationChange?.(validation.valid, validation.errors);
  }, [validation.valid, validation.errors.join("|")]);

  useEffect(() => {
    if (!autocompleteInputRef.current || typeof google === "undefined" || !google.maps?.places) {
      return;
    }

    const autocomplete = new google.maps.places.Autocomplete(autocompleteInputRef.current, {
      fields: ["formatted_address", "geometry", "address_components"],
    });

    const listener = autocomplete.addListener("place_changed", () => {
      const place = autocomplete.getPlace();
      const lat = place.geometry?.location ? place.geometry.location.lat() : draft.lat;
      const lng = place.geometry?.location ? place.geometry.location.lng() : draft.lng;
      const components = place.address_components || [];
      const findComp = (types: string[]) =>
        components.find((c) => types.some((t) => c.types.includes(t)))?.long_name || "";

      const updated: ParsedAddress = {
        houseNumber:
          [findComp(["premise", "subpremise"]), findComp(["street_number"])]
            .filter(Boolean)
            .join(", ") || draft.houseNumber,
        street: findComp(["route"]) || draft.street,
        area:
          findComp(["sublocality_level_1", "sublocality", "neighborhood"]) || draft.area,
        city: findComp(["locality", "administrative_area_level_2"]) || draft.city,
        state: findComp(["administrative_area_level_1"]) || draft.state,
        pinCode: findComp(["postal_code"]) || draft.pinCode,
        formattedAddress: place.formatted_address || autocompleteInputRef.current?.value || "",
        lat,
        lng,
      };

      setTouched(true);
      setDraft(updated);
      onChange(updated);
    });

    return () => {
      if (listener && listener.remove) {
        listener.remove();
      }
    };
  }, [draft.lat, draft.lng]);

  const updateField = <K extends keyof ParsedAddress>(field: K, val: ParsedAddress[K]) => {
    setTouched(true);
    const next: ParsedAddress = {
      ...draft,
      [field]: val,
    };
    if (!next.formattedAddress && (next.houseNumber || next.street || next.area || next.city)) {
      next.formattedAddress = [
        next.houseNumber,
        next.street,
        next.area,
        next.city,
        next.state,
        next.pinCode,
      ]
        .filter(Boolean)
        .join(", ");
    }
    setDraft(next);
    onChange(next);
  };

  const handlePinSelect = async (lat: number, lng: number) => {
    setTouched(true);
    const geocoded = await reverseGeocodeCoordinates(lat, lng);
    const merged: ParsedAddress = {
      ...geocoded,
      houseNumber: draft.houseNumber || geocoded.houseNumber,
      lat,
      lng,
    };
    setDraft(merged);
    onChange(merged);
  };

  return (
    <div className="space-y-3 rounded-lg border border-gray-200 bg-white p-4">
      <div>
        <label className="block text-sm font-semibold text-gray-900">
          Delivery / Residential Address <span className="text-red-600">*</span>
        </label>
        <p className="text-xs text-gray-600">
          Required for registration, nearby shop recommendations, distance calculation, and delivery availability.
        </p>
      </div>

      <div>
        <label className="mb-1 block text-xs font-medium text-gray-700">
          Search Address (Google Autocomplete) <span className="text-red-600">*</span>
        </label>
        <input
          ref={autocompleteInputRef}
          type="text"
          required
          value={draft.formattedAddress}
          onChange={(e) => updateField("formattedAddress", e.target.value)}
          onBlur={() => setTouched(true)}
          placeholder="Start typing your address, street, or locality..."
          className="w-full rounded border border-gray-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
        />
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-xs font-medium text-gray-700">
            House / Building Number <span className="text-red-600">*</span>
          </label>
          <input
            type="text"
            required
            value={draft.houseNumber}
            onChange={(e) => updateField("houseNumber", e.target.value)}
            onBlur={() => setTouched(true)}
            placeholder="e.g., #42, Sri Nilaya"
            className="w-full rounded border border-gray-300 px-3 py-1.5 text-sm"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-gray-700">
            Street / Road <span className="text-red-600">*</span>
          </label>
          <input
            type="text"
            required
            value={draft.street}
            onChange={(e) => updateField("street", e.target.value)}
            onBlur={() => setTouched(true)}
            placeholder="Street or road name"
            className="w-full rounded border border-gray-300 px-3 py-1.5 text-sm"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-gray-700">
            Area / Locality <span className="text-red-600">*</span>
          </label>
          <input
            type="text"
            required
            value={draft.area}
            onChange={(e) => updateField("area", e.target.value)}
            onBlur={() => setTouched(true)}
            placeholder="Neighborhood / locality"
            className="w-full rounded border border-gray-300 px-3 py-1.5 text-sm"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-gray-700">
            City <span className="text-red-600">*</span>
          </label>
          <input
            type="text"
            required
            value={draft.city}
            onChange={(e) => updateField("city", e.target.value)}
            onBlur={() => setTouched(true)}
            placeholder="City"
            className="w-full rounded border border-gray-300 px-3 py-1.5 text-sm"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-gray-700">
            State <span className="text-red-600">*</span>
          </label>
          <input
            type="text"
            required
            value={draft.state}
            onChange={(e) => updateField("state", e.target.value)}
            onBlur={() => setTouched(true)}
            placeholder="State"
            className="w-full rounded border border-gray-300 px-3 py-1.5 text-sm"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-gray-700">
            PIN Code <span className="text-red-600">*</span>
          </label>
          <input
            type="text"
            required
            value={draft.pinCode}
            onChange={(e) => updateField("pinCode", e.target.value)}
            onBlur={() => setTouched(true)}
            placeholder="6-digit PIN code"
            className="w-full rounded border border-gray-300 px-3 py-1.5 text-sm"
          />
        </div>
      </div>

      {showMapPicker && (
        <div className="space-y-1.5">
          <p className="text-xs text-gray-600">
            Click on the map or drag the pin to set your exact delivery spot ({draft.lat.toFixed(6)}, {draft.lng.toFixed(6)}).
          </p>
          <div className="h-56 w-full overflow-hidden rounded-md border border-gray-300">
             {
                if (e.detail?.latLng) {
                  void handlePinSelect(e.detail.latLng.lat, e.detail.latLng.lng);
                }
              }}
            >
              <CustomerMapSync center={{ lat: draft.lat, lng: draft.lng }} />
              <Marker
                position={{ lat: draft.lat, lng: draft.lng }}
                draggable={true}
                onDragEnd={(e) => {
                  if (e.latLng) {
                    void handlePinSelect(e.latLng.lat(), e.latLng.lng());
                  }
                }}
              />
            </Map>
          </div>
        </div>
      )}

      {touched && !validation.valid && (
        <div role="alert" className="rounded border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-800">
          {validation.errors.map((err, idx) => (
            <div key={idx}>• {err}</div>
          ))}
        </div>
      )}
    </div>
  );
};
