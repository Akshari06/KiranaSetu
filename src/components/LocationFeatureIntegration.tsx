import React, { useState } from "react";
import { APIProvider } from "@vis.gl/react-google-maps";
import { ShopLocationPicker } from "./ShopLocationPicker";
import { CustomerAddressField } from "./CustomerAddressField";
import {
  ParsedAddress,
  ShopCoordinateRecord,
  validateMandatoryCustomerAddress,
} from "../services/locationRegistrationService";

const MAPS_API_KEY =
  (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_GOOGLE_MAPS_API_KEY || "";

export const KiranaSetuShopRegistrationPanel: React.FC<{
  shopName?: string;
  existingShops?: ShopCoordinateRecord[];
  initialLocation?: ParsedAddress | null;
  onLocationConfirmed: (location: ParsedAddress) => void;
}> = ({ shopName, existingShops = [], initialLocation = null, onLocationConfirmed }) => {
  return (
    <APIProvider apiKey={MAPS_API_KEY} libraries={["places", "geocoding"]}>
      <ShopLocationPicker
        shopName={shopName}
        existingShops={existingShops}
        initialLocation={initialLocation}
        onLocationConfirmed={onLocationConfirmed}
      />
    </APIProvider>
  );
};

export const KiranaSetuCustomerAddressPanel: React.FC<{
  value: ParsedAddress | null;
  onSaveAddress: (address: ParsedAddress) => Promise<void> | void;
  submitLabel?: string;
}> = ({ value, onSaveAddress, submitLabel = "Save Mandatory Address" }) => {
  const [address, setAddress] = useState<ParsedAddress | null>(value);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const check = validateMandatoryCustomerAddress(address);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const latest = validateMandatoryCustomerAddress(address);
    if (!latest.valid || !address) {
      setErrorMsg(latest.errors[0] || "Valid address is required.");
      return;
    }
    setErrorMsg(null);
    setSaving(true);
    try {
      await onSaveAddress(address);
    } finally {
      setSaving(false);
    }
  };

  return (
    <APIProvider apiKey={MAPS_API_KEY} libraries={["places", "geocoding"]}>
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
        <CustomerAddressField
          value={address}
          onChange={(next) => {
            setAddress(next);
            if (errorMsg) setErrorMsg(null);
          }}
        />
        {errorMsg && (
          <div role="alert" className="rounded border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-800">
            {errorMsg}
          </div>
        )}
        <button
          type="submit"
          disabled={!check.valid || saving}
          className="rounded bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {saving ? "Saving..." : submitLabel}
        </button>
      </form>
    </APIProvider>
  );
};
