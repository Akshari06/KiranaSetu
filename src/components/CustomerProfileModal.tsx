import React, { useEffect, useState } from 'react';
import {
  X,
  User as UserIcon,
  Mail,
  Phone,
  MapPin,
  CheckCircle2,
  LogOut,
  Loader2,
  AlertCircle,
  ShieldCheck,
} from 'lucide-react';
import { User } from 'firebase/auth';
import { CustomerProfile, Language } from '../types';
import {
  updateUserAccountProfile,
  upsertCustomerProfileDoc,
} from '../services/kiranaDb';

interface CustomerProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  lang: Language;
  profile: CustomerProfile;
  firebaseUser: User | null;
  onProfileUpdated: (updated: CustomerProfile) => void;
  onOpenLocationPicker: () => void;
  onLogout: () => void;
}

export const CustomerProfileModal: React.FC<CustomerProfileModalProps> = ({
  isOpen,
  onClose,
  lang,
  profile,
  firebaseUser,
  onProfileUpdated,
  onOpenLocationPicker,
  onLogout,
}) => {
  const [name, setName] = useState(profile.name);
  const [mobile, setMobile] = useState(profile.mobile);
  const [address, setAddress] = useState(profile.address);
  const [saving, setSaving] = useState(false);
  const [savedOk, setSavedOk] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setName(profile.name);
      setMobile(profile.mobile);
      setAddress(profile.address);
      setSavedOk(false);
      setError(null);
    }
  }, [isOpen, profile]);

  if (!isOpen) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSavedOk(false);
    if (!name.trim()) {
      setError('Please enter your full name.');
      return;
    }

    setSaving(true);
    try {
      const updated: CustomerProfile = {
        ...profile,
        name: name.trim(),
        mobile: mobile.trim(),
        address: address.trim(),
        updatedAtMs: Date.now(),
      };

      if (firebaseUser) {
        await Promise.all([
          updateUserAccountProfile(firebaseUser.uid, {
            name: updated.name,
            phone: updated.mobile,
            address: updated.address,
          }),
          upsertCustomerProfileDoc(updated),
        ]);
      }

      onProfileUpdated(updated);
      setSavedOk(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update profile.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#1F241F]/40 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div className="bg-[#FFFFFF] w-full max-w-md rounded-2xl border border-[#ECE7DC] shadow-xl overflow-hidden">
        <div className="px-5 py-4 bg-[#F8F5EE] border-b border-[#ECE7DC] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#EAF5EE] border border-[#236B48]/20 flex items-center justify-center">
              <UserIcon className="w-4 h-4 text-[#236B48]" />
            </div>
            <div>
              <h3 className="font-display text-lg font-semibold text-[#1F241F]">
                {lang === 'en' ? 'Customer Profile' : 'ಗ್ರಾಹಕ ಪ್ರೊಫೈಲ್'}
              </h3>
              <p className="text-[11px] text-[#5F645E]">
                {lang === 'en'
                  ? 'Manage your account & delivery details'
                  : 'ನಿಮ್ಮ ಖಾತೆ ಮತ್ತು ವಿತರಣಾ ವಿವರಗಳನ್ನು ನಿರ್ವಹಿಸಿ'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#5F645E] hover:bg-[#ECE7DC]/60 cursor-pointer"
            aria-label="Close profile"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="p-5 space-y-4">
          <div className="p-3 rounded-xl bg-[#FCFBF7] border border-[#ECE7DC] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs min-w-0">
              <Mail className="w-3.5 h-3.5 text-[#236B48] shrink-0" />
              <span className="font-semibold text-[#1F241F] truncate">
                {profile.email || firebaseUser?.email || '—'}
              </span>
            </div>
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#236B48] shrink-0">
              <ShieldCheck className="w-3.5 h-3.5" />
              Customer
            </span>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#1F241F] mb-1">
              {lang === 'en' ? 'Full Name' : 'ಪೂರ್ಣ ಹೆಸರು'}
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              className="w-full px-3.5 py-2 rounded-xl bg-[#FCFBF7] border border-[#ECE7DC] text-sm text-[#1F241F] focus:outline-none focus:border-[#236B48]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#1F241F] mb-1">
              <span className="inline-flex items-center gap-1">
                <Phone className="w-3.5 h-3.5 text-[#236B48]" />
                {lang === 'en'
                  ? 'Contact Phone (for Delivery / Pickup)'
                  : 'ಸಂಪರ್ಕ ಫೋನ್ ಸಂಖ್ಯೆ'}
              </span>
            </label>
            <input
              type="tel"
              value={mobile}
              onChange={(e) => setMobile(e.target.value)}
              placeholder="+91 98450 12345"
              className="w-full px-3.5 py-2 rounded-xl bg-[#FCFBF7] border border-[#ECE7DC] text-sm text-[#1F241F] focus:outline-none focus:border-[#236B48]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#1F241F] mb-1">
              <span className="inline-flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5 text-[#236B48]" />
                {lang === 'en' ? 'Default Neighborhood Address' : 'ವಿಳಾಸ'}
              </span>
            </label>
            <input
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="#42, 4th Main, Gandhi Bazaar"
              className="w-full px-3.5 py-2 rounded-xl bg-[#FCFBF7] border border-[#ECE7DC] text-sm text-[#1F241F] focus:outline-none focus:border-[#236B48]"
            />
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenLocationPicker();
              }}
              className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-[#236B48] hover:underline cursor-pointer"
            >
              <MapPin className="w-3.5 h-3.5" />
              <span>
                {lang === 'en'
                  ? 'Manage Saved Addresses (Home / Work / Other) & Map Pin'
                  : 'ಉಳಿಸಿದ ವಿಳಾಸಗಳು ಮತ್ತು ನಕ್ಷೆ ಪಿನ್ ನಿರ್ವಹಿಸಿ'}
              </span>
            </button>
          </div>

          {error && (
            <div className="flex items-start gap-2 p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {savedOk && (
            <div className="flex items-center gap-2 p-2.5 rounded-xl bg-[#EAF5EE] border border-[#236B48]/25 text-xs text-[#236B48] font-medium">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>
                {lang === 'en' ? 'Profile saved.' : 'ಪ್ರೊಫೈಲ್ ಉಳಿಸಲಾಗಿದೆ.'}
              </span>
            </div>
          )}

          <div className="flex items-center gap-2.5 pt-2">
            <button
              type="submit"
              disabled={saving}
              className="flex-1 py-2.5 px-4 rounded-xl bg-[#236B48] hover:bg-[#1c563a] text-white text-sm font-semibold transition-colors flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{lang === 'en' ? 'Save Profile' : 'ಉಳಿಸಿ'}</span>
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="py-2.5 px-3.5 rounded-xl bg-[#FFFFFF] border border-rose-200 text-rose-700 hover:bg-rose-50 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>{lang === 'en' ? 'Log Out' : 'ಲಾಗ್ ಔಟ್'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
