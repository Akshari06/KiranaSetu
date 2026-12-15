import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Languages,
  Loader2,
  Lock,
  LogIn,
  Mail,
  MapPin,
  ShieldCheck,
  ShoppingBasket,
  Store,
  User as UserIcon,
  UserPlus,
} from 'lucide-react';
import { User } from 'firebase/auth';
import {
  CustomerProfile,
  Language,
  UserAccount,
  UserRole,
} from '../types';
import { StoreId } from '../data/stores';
import {
  FIREBASE_AUTH_PROVIDERS_URL,
  formatAuthError,
  loginWithEmailPassword,
  registerWithEmailPassword,
  requestPasswordResetEmail,
  signOutUser,
} from '../firebase';
import {
  AvailableRegistrationShop,
  bindOwnerShopIdOnce,
  createUserAccountDoc,
  fetchAvailableRegistrationShops,
  getCustomerProfileDoc,
  getOwnerShopByUidOnce,
  getUserAccountDoc,
  registerShopOwnerWithShop,
} from '../services/kiranaDb';

type AuthMode = 'login' | 'register' | 'forgot';

interface LoginPageProps {
  lang: Language;
  onToggleLang: () => void;
  onAuthenticated: (params: {
    user: User;
    account: UserAccount;
    customerProfile?: CustomerProfile;
  }) => void;
}

function validateEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
}

function getPasswordStrength(password: string): {
  score: number;
  label: string;
  barColor: string;
} {
  if (!password) return { score: 0, label: '', barColor: 'bg-[#ECE7DC]' };
  let score = 0;
  if (password.length >= 8) score += 1;
  if (/[a-zA-Z]/.test(password) && /\d/.test(password)) score += 1;
  if (password.length >= 12 || /[^a-zA-Z0-9]/.test(password)) score += 1;

  if (score <= 1) {
    return { score: 1, label: 'Weak', barColor: 'bg-[#B84A27]' };
  }
  if (score === 2) {
    return { score: 2, label: 'Good', barColor: 'bg-[#C4821A]' };
  }
  return { score: 3, label: 'Strong', barColor: 'bg-[#236B48]' };
}

export const LoginPage: React.FC<LoginPageProps> = ({
  lang,
  onToggleLang,
  onAuthenticated,
}) => {
  const [mode, setMode] = useState<AuthMode>('login');
  const [selectedRole, setSelectedRole] = useState<UserRole>('customer');

  // Shared form fields
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [address, setAddress] = useState('');
  const [selectedShopId, setSelectedShopId] = useState<StoreId | ''>('');
  const [availableShops, setAvailableShops] = useState<
    AvailableRegistrationShop[]
  >([]);
  const [loadingShops, setLoadingShops] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // Status & feedback
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [mismatchTargetRole, setMismatchTargetRole] = useState<UserRole | null>(
    null
  );
  const [providerDisabled, setProviderDisabled] = useState(false);
  const [resetSentTo, setResetSentTo] = useState<string | null>(null);

  const strength = useMemo(() => getPasswordStrength(password), [password]);

  useEffect(() => {
    if (mode !== 'register' || selectedRole !== 'owner') return;
    let active = true;
    setLoadingShops(true);
    fetchAvailableRegistrationShops()
      .then((shops) => {
        if (!active) return;
        setAvailableShops(shops);
        setSelectedShopId((prev) =>
          prev && shops.some((s) => s.shopId === prev)
            ? prev
            : (shops[0]?.shopId ?? '')
        );
      })
      .catch(() => {
        if (!active) return;
        setAvailableShops([]);
      })
      .finally(() => {
        if (active) setLoadingShops(false);
      });
    return () => {
      active = false;
    };
  }, [mode, selectedRole]);

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setErrorMsg(null);
    setMismatchTargetRole(null);
    setProviderDisabled(false);
    if (nextMode !== 'forgot') {
      setResetSentTo(null);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setMismatchTargetRole(null);
    setProviderDisabled(false);

    const cleanEmail = email.trim().toLowerCase();
    if (!validateEmail(cleanEmail)) {
      setErrorMsg(
        lang === 'kn'
          ? 'ದಯವಿಟ್ಟು ಮಾನ್ಯವಾದ ಇಮೇಲ್ ವಿಳಾಸವನ್ನು ನಮೂದಿಸಿ.'
          : 'Please enter a valid email address.'
      );
      return;
    }
    if (!password) {
      setErrorMsg(
        lang === 'kn'
          ? 'ದಯವಿಟ್ಟು ನಿಮ್ಮ ಪಾಸ್‌ವರ್ಡ್ ನಮೂದಿಸಿ.'
          : 'Please enter your password.'
      );
      return;
    }

    setBusy(true);
    try {
      const signedUser = await loginWithEmailPassword(cleanEmail, password);
      let account = await getUserAccountDoc(signedUser.uid);

      // Preserve pre-existing accounts seamlessly if /users/{uid} was not created yet
      if (!account) {
        const ownedShop = await getOwnerShopByUidOnce(signedUser.uid);
        const inferredRole: UserRole = ownedShop ? 'owner' : selectedRole;
        account = await createUserAccountDoc({
          uid: signedUser.uid,
          email: signedUser.email || cleanEmail,
          name: signedUser.displayName || cleanEmail.split('@')[0] || 'User',
          role: inferredRole,
          shopId: ownedShop ?? undefined,
        });
      }

      // Enforce separate Customer vs Shop Owner portals cleanly
      if (account.role !== selectedRole) {
        await signOutUser();
        setMismatchTargetRole(account.role);
        setErrorMsg(
          account.role === 'owner'
            ? lang === 'kn'
              ? 'ಈ ಇಮೇಲ್ ಅಂಗಡಿ ಮಾಲೀಕರ ಖಾತೆಯಾಗಿ ನೋಂದಾಯಿಸಲ್ಪಟ್ಟಿದೆ. ದಯವಿಟ್ಟು ಅಂಗಡಿ ಮಾಲೀಕ ಲಾಗಿನ್ ಆಯ್ಕೆಮಾಡಿ.'
              : 'This email is registered as a Shop Owner account. Please sign in using the Shop Owner tab.'
            : lang === 'kn'
              ? 'ಈ ಇಮೇಲ್ ಗ್ರಾಹಕ ಖಾತೆಯಾಗಿ ನೋಂದಾಯಿಸಲ್ಪಟ್ಟಿದೆ. ದಯವಿಟ್ಟು ಗ್ರಾಹಕ ಲಾಗಿನ್ ಆಯ್ಕೆಮಾಡಿ.'
              : 'This email is registered as a Customer account. Please sign in using the Customer tab.'
        );
        return;
      }

      // Migrate legacy owner account without shopId by binding strictly to their existing owned shop
      if (account.role === 'owner' && !account.shopId) {
        const ownedShop = await getOwnerShopByUidOnce(signedUser.uid);
        if (ownedShop) {
          await bindOwnerShopIdOnce(signedUser.uid, ownedShop);
          account = { ...account, shopId: ownedShop };
        }
      }

      let customerProfile: CustomerProfile | undefined;
      if (account.role === 'customer') {
        const existingCust = await getCustomerProfileDoc();
        customerProfile = existingCust ?? {
          customerId: signedUser.uid,
          email: account.email,
          name: account.name,
          mobile: account.phone ?? '',
          address: account.address ?? '',
        };
      }

      onAuthenticated({
        user: signedUser,
        account,
        customerProfile,
      });
    } catch (err) {
      const parsed = formatAuthError(err);
      setErrorMsg(parsed.message);
      setProviderDisabled(parsed.isProviderDisabled);
    } finally {
      setBusy(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setMismatchTargetRole(null);
    setProviderDisabled(false);

    const cleanName = fullName.trim();
    const cleanEmail = email.trim().toLowerCase();

    if (cleanName.length < 2) {
      setErrorMsg(
        lang === 'kn'
          ? 'ದಯವಿಟ್ಟು ನಿಮ್ಮ ಪೂರ್ಣ ಹೆಸರನ್ನು ನಮೂದಿಸಿ (ಕನಿಷ್ಠ 2 ಅಕ್ಷರಗಳು).'
          : 'Please enter your full name (at least 2 characters).'
      );
      return;
    }
    if (!validateEmail(cleanEmail)) {
      setErrorMsg(
        lang === 'kn'
          ? 'ದಯವಿಟ್ಟು ಮಾನ್ಯವಾದ ಇಮೇಲ್ ವಿಳಾಸವನ್ನು ನಮೂದಿಸಿ.'
          : 'Please enter a valid email address.'
      );
      return;
    }
    if (
      password.length < 8 ||
      !/[a-zA-Z]/.test(password) ||
      !/\d/.test(password)
    ) {
      setErrorMsg(
        lang === 'kn'
          ? 'ಪಾಸ್‌ವರ್ಡ್ ಕನಿಷ್ಠ 8 ಅಕ್ಷರಗಳಿರಬೇಕು ಮತ್ತು ಅಕ್ಷರಗಳು ಹಾಗೂ ಸಂಖ್ಯೆಗಳನ್ನು ಹೊಂದಿರಬೇಕು.'
          : 'Password must be at least 8 characters and include both letters and numbers.'
      );
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg(
        lang === 'kn'
          ? 'ಪಾಸ್‌ವರ್ಡ್‌ಗಳು ಹೊಂದಿಕೆಯಾಗುತ್ತಿಲ್ಲ.'
          : 'Passwords do not match. Please re-enter to confirm.'
      );
      return;
    }

    if (selectedRole === 'owner' && !selectedShopId) {
      setErrorMsg(
        lang === 'kn'
          ? 'ದಯವಿಟ್ಟು ನೋಂದಾಯಿಸಲು ನಿಮ್ಮ ಅಂಗಡಿಯನ್ನು ಆಯ್ಕೆಮಾಡಿ.'
          : 'Please select your shop to register your Shop Owner account.'
      );
      return;
    }

    setBusy(true);
    try {
      const createdUser = await registerWithEmailPassword(
        cleanEmail,
        password,
        cleanName
      );

      let account: UserAccount;
      if (selectedRole === 'owner') {
        try {
          account = await registerShopOwnerWithShop({
            uid: createdUser.uid,
            email: cleanEmail,
            name: cleanName,
            shopId: selectedShopId as StoreId,
          });
        } catch (bindErr) {
          // Roll back newly created Firebase Auth user if atomic shop claim failed
          await createdUser.delete().catch(() => signOutUser().catch(() => undefined));
          throw bindErr;
        }
      } else {
        account = await createUserAccountDoc({
          uid: createdUser.uid,
          email: cleanEmail,
          name: cleanName,
          role: 'customer',
          address: address.trim(),
        });
      }

      const customerProfile: CustomerProfile | undefined =
        selectedRole === 'customer'
          ? {
              customerId: createdUser.uid,
              email: cleanEmail,
              name: cleanName,
              mobile: '',
              address: address.trim(),
            }
          : undefined;

      onAuthenticated({
        user: createdUser,
        account,
        customerProfile,
      });
    } catch (err) {
      const parsed = formatAuthError(err);
      setErrorMsg(parsed.message);
      setProviderDisabled(parsed.isProviderDisabled);
    } finally {
      setBusy(false);
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setProviderDisabled(false);

    const cleanEmail = email.trim().toLowerCase();
    if (!validateEmail(cleanEmail)) {
      setErrorMsg(
        lang === 'kn'
          ? 'ಪಾಸ್‌ವರ್ಡ್ ಮರುಹೊಂದಿಸಲು ಮಾನ್ಯವಾದ ಇಮೇಲ್ ವಿಳಾಸವನ್ನು ನಮೂದಿಸಿ.'
          : 'Please enter a valid email address to reset your password.'
      );
      return;
    }

    setBusy(true);
    try {
      await requestPasswordResetEmail(cleanEmail);
      setResetSentTo(cleanEmail);
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code ?? '')
          : '';
      // Avoid user-enumeration on user-not-found by showing neutral confirmation
      if (code === 'auth/user-not-found') {
        setResetSentTo(cleanEmail);
      } else {
        const parsed = formatAuthError(err);
        setErrorMsg(parsed.message);
        setProviderDisabled(parsed.isProviderDisabled);
      }
    } finally {
      setBusy(false);
    }
  };

  const isOwnerSelected = selectedRole === 'owner';

  return (
    <div className="min-h-screen bg-[#FCFBF7] text-[#1F241F] flex flex-col">
      {/* Top Header matching KiranaSetu Courtyard Design */}
      <header className="w-full bg-[#FCFBF7]/95 border-b border-[#ECE7DC]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-[68px] flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#EAF5EE] border border-[#236B48]/20 flex items-center justify-center shadow-xs">
              <Store className="w-5 h-5 text-[#236B48]" />
            </div>
            <div className="flex flex-col leading-tight">
              <div className="flex items-baseline gap-2">
                <span className="font-display text-xl sm:text-2xl font-semibold tracking-tight text-[#1F241F]">
                  KiranaSetu
                </span>
                <span className="font-kannada text-sm font-medium text-[#236B48]">
                  ಕಿರಾಣಾಸೇತು
                </span>
              </div>
              <span className="text-[11px] text-[#5F645E]">
                {lang === 'en'
                  ? 'Neighborhood Kirana Courtyard • Shivamogga'
                  : 'ನೆರೆಹೊರೆಯ ಕಿರಾಣಿ ಅಂಗಡಿಗಳ ಅಂಗಳ • ಶಿವಮೊಗ್ಗ'}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onToggleLang}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#FFFFFF] border border-[#ECE7DC] text-xs font-semibold text-[#1F241F] hover:bg-[#F8F5EE] transition-colors cursor-pointer"
          >
            <Languages className="w-3.5 h-3.5 text-[#236B48]" />
            <span>{lang === 'en' ? 'ಕನ್ನಡ' : 'English'}</span>
          </button>
        </div>
      </header>

      {/* Main Split Content */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-12 flex items-center">
        <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left Column: Courtyard Welcome & Separate Role Overview */}
          <div className="lg:col-span-5 space-y-6 lg:pt-2">
            <div>
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#EAF5EE] border border-[#236B48]/20 text-xs font-semibold text-[#236B48] mb-3">
                <ShieldCheck className="w-3.5 h-3.5" />
                {lang === 'en'
                  ? 'Email & Password Sign-In'
                  : 'ಇಮೇಲ್ ಮತ್ತು ಪಾಸ್‌ವರ್ಡ್ ಲಾಗಿನ್'}
              </span>
              <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[#1F241F] tracking-tight leading-tight">
                {lang === 'en'
                  ? 'Your trusted neighborhood kirana, online.'
                  : 'ನಿಮ್ಮ ನಂಬಿಕಸ್ಥ ನೆರೆಹೊರೆಯ ಕಿರಾಣಿ ಅಂಗಡಿ ಈಗ ಆನ್‌ಲೈನ್‌ನಲ್ಲಿ.'}
              </h1>
              <p className="mt-3 text-sm text-[#5F645E] leading-relaxed">
                {lang === 'en'
                  ? 'Sign in or create an account with your email and password. Customer and Shop Owner accounts remain strictly separated and route directly to their respective dashboards.'
                  : 'ನಿಮ್ಮ ಇಮೇಲ್ ಮತ್ತು ಪಾಸ್‌ವರ್ಡ್ ಬಳಸಿ ಲಾಗಿನ್ ಮಾಡಿ ಅಥವಾ ಹೊಸ ಖಾತೆ ತೆರೆಯಿರಿ. ಗ್ರಾಹಕ ಮತ್ತು ಅಂಗಡಿ ಮಾಲೀಕ ಖಾತೆಗಳು ಸಂಪೂರ್ಣವಾಗಿ ಪ್ರತ್ಯೇಕವಾಗಿರುತ್ತವೆ.'}
              </p>
            </div>

            <div className="space-y-3">
              {/* Customer Role Info Card */}
              <div
                onClick={() => {
                  setSelectedRole('customer');
                  setErrorMsg(null);
                  setMismatchTargetRole(null);
                }}
                className={`rounded-2xl border p-4 transition-colors cursor-pointer ${
                  !isOwnerSelected
                    ? 'border-[#236B48] bg-[#F4FAF6]'
                    : 'border-[#ECE7DC] bg-white hover:bg-[#FAF8F2]'
                }`}
              >
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[#EAF5EE] border border-[#236B48]/20 flex items-center justify-center shrink-0">
                    <ShoppingBasket className="w-5 h-5 text-[#236B48]" />
                  </div>
                  <div>
                    <h2 className="font-display text-base font-semibold text-[#1F241F]">
                      {lang === 'en' ? 'Customer Account' : 'ಗ್ರಾಹಕ ಖಾತೆ'}
                    </h2>
                    <p className="mt-0.5 text-xs text-[#5F645E] leading-relaxed">
                      {lang === 'en'
                        ? 'Browse nearby kirana stores, scan handwritten chitha lists, order by exact weight, and track packing & delivery live.'
                        : 'ಹತ್ತಿರದ ಕಿರಾಣಿ ಅಂಗಡಿಗಳಲ್ಲಿ ದಿನಸಿ ಖರೀದಿಸಿ, ಚೀಟಿ ಸ್ಕ್ಯಾನ್ ಮಾಡಿ ಮತ್ತು ಲೈವ್ ಆರ್ಡರ್ ಟ್ರ್ಯಾಕ್ ಮಾಡಿ.'}
                    </p>
                  </div>
                </div>
              </div>

              {/* Shop Owner Role Info Card */}
              <div
                onClick={() => {
                  setSelectedRole('owner');
                  setErrorMsg(null);
                  setMismatchTargetRole(null);
                }}
                className={`rounded-2xl border p-4 transition-colors cursor-pointer ${
                  isOwnerSelected
                    ? 'border-[#236B48] bg-[#F4FAF6]'
                    : 'border-[#ECE7DC] bg-white hover:bg-[#FAF8F2]'
                }`}
              >
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[#FEF5E2] border border-[#B27412]/25 flex items-center justify-center shrink-0">
                    <Store className="w-5 h-5 text-[#B27412]" />
                  </div>
                  <div>
                    <h2 className="font-display text-base font-semibold text-[#1F241F]">
                      {lang === 'en' ? 'Shop Owner Account' : 'ಅಂಗಡಿ ಮಾಲೀಕ ಖಾತೆ'}
                    </h2>
                    <p className="mt-0.5 text-xs text-[#5F645E] leading-relaxed">
                      {lang === 'en'
                        ? 'Manage strictly your own shop inventory, stock arrivals, incoming orders, product demand analytics, smart restock alerts, and sales reports.'
                        : 'ನಿಮ್ಮ ಅಂಗಡಿಯ ದಾಸ್ತಾನು, ಆರ್ಡರ್‌ಗಳು, ಬೇಡಿಕೆ ವಿಶ್ಲೇಷಣೆ ಮತ್ತು ಮಾರಾಟ ವರದಿಗಳನ್ನು ಸುರಕ್ಷಿತವಾಗಿ ನಿರ್ವಹಿಸಿ.'}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Right Column: Email & Password Auth Card */}
          <section className="lg:col-span-7 bg-[#FFFFFF] rounded-2xl border border-[#ECE7DC] shadow-sm overflow-hidden">
            {/* Top Mode Tabs (Sign In / Create Account) or Forgot Password Header */}
            {mode !== 'forgot' ? (
              <div className="grid grid-cols-2 border-b border-[#ECE7DC] bg-[#F8F5EE]">
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className={`py-3.5 px-4 text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer border-b-2 ${
                    mode === 'login'
                      ? 'bg-white text-[#236B48] border-[#236B48]'
                      : 'text-[#5F645E] border-transparent hover:text-[#1F241F]'
                  }`}
                >
                  <LogIn className="w-4 h-4" />
                  <span>{lang === 'en' ? 'Sign In' : 'ಲಾಗಿನ್'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => switchMode('register')}
                  className={`py-3.5 px-4 text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer border-b-2 ${
                    mode === 'register'
                      ? 'bg-white text-[#236B48] border-[#236B48]'
                      : 'text-[#5F645E] border-transparent hover:text-[#1F241F]'
                  }`}
                >
                  <UserPlus className="w-4 h-4" />
                  <span>{lang === 'en' ? 'Create Account' : 'ಹೊಸ ಖಾತೆ'}</span>
                </button>
              </div>
            ) : (
              <div className="px-6 py-4 border-b border-[#ECE7DC] bg-[#F8F5EE] flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <span className="w-8 h-8 rounded-lg bg-[#EAF5EE] text-[#236B48] flex items-center justify-center">
                    <KeyRound className="w-4 h-4" />
                  </span>
                  <div>
                    <h2 className="font-display text-base font-semibold text-[#1F241F]">
                      {lang === 'en' ? 'Reset Your Password' : 'ಪಾಸ್‌ವರ್ಡ್ ಮರುಹೊಂದಿಸಿ'}
                    </h2>
                    <p className="text-[11px] text-[#5F645E]">
                      {lang === 'en'
                        ? 'We will email you a secure password reset link'
                        : 'ಸುರಕ್ಷಿತ ಪಾಸ್‌ವರ್ಡ್ ಮರುಹೊಂದಿಸುವ ಲಿಂಕ್ ಅನ್ನು ಇಮೇಲ್ ಮಾಡುತ್ತೇವೆ'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#236B48] hover:underline cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>{lang === 'en' ? 'Back to Sign In' : 'ಲಾಗಿನ್‌ಗೆ ಹಿಂತಿರುಗಿ'}</span>
                </button>
              </div>
            )}

            <div className="p-6 sm:p-7">
              {/* Role Selector (Shown on both Sign In & Create Account) */}
              {mode !== 'forgot' && (
                <div className="mb-5">
                  <label className="block text-xs font-semibold text-[#5F645E] uppercase tracking-wider mb-2">
                    {mode === 'login'
                      ? lang === 'en'
                        ? 'Sign in as'
                        : 'ಯಾರಾಗಿ ಲಾಗಿನ್ ಆಗಬೇಕು'
                      : lang === 'en'
                        ? 'Choose account role'
                        : 'ಖಾತೆಯ ಪಾತ್ರವನ್ನು ಆಯ್ಕೆಮಾಡಿ'}
                  </label>
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedRole('customer');
                        setErrorMsg(null);
                        setMismatchTargetRole(null);
                      }}
                      className={`flex items-center justify-center gap-2 rounded-xl border py-2.5 px-3 text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
                        selectedRole === 'customer'
                          ? 'border-[#236B48] bg-[#EAF5EE] text-[#1E5C3E]'
                          : 'border-[#ECE7DC] bg-[#FCFBF7] text-[#5F645E] hover:bg-[#F8F5EE]'
                      }`}
                    >
                      <ShoppingBasket className="w-4 h-4 shrink-0" />
                      <span>{lang === 'en' ? 'Customer' : 'ಗ್ರಾಹಕ'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setSelectedRole('owner');
                        setErrorMsg(null);
                        setMismatchTargetRole(null);
                      }}
                      className={`flex items-center justify-center gap-2 rounded-xl border py-2.5 px-3 text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
                        selectedRole === 'owner'
                          ? 'border-[#236B48] bg-[#EAF5EE] text-[#1E5C3E]'
                          : 'border-[#ECE7DC] bg-[#FCFBF7] text-[#5F645E] hover:bg-[#F8F5EE]'
                      }`}
                    >
                      <Store className="w-4 h-4 shrink-0" />
                      <span>{lang === 'en' ? 'Shop Owner' : 'ಅಂಗಡಿ ಮಾಲೀಕ'}</span>
                    </button>
                  </div>
                </div>
              )}

              {/* ── SIGN IN FORM ── */}
              {mode === 'login' && (
                <form onSubmit={handleLoginSubmit} className="space-y-4">
                  <div>
                    <label
                      htmlFor="login-email"
                      className="block text-xs font-semibold text-[#1F241F] mb-1.5"
                    >
                      {lang === 'en' ? 'Email Address' : 'ಇಮೇಲ್ ವಿಳಾಸ'}
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-[#5F645E] absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        id="login-email"
                        type="email"
                        autoComplete="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder={
                          isOwnerSelected
                            ? 'owner@malgudiangadi.in'
                            : 'ananya@example.com'
                        }
                        required
                        className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#FCFBF7] border border-[#ECE7DC] text-sm text-[#1F241F] placeholder:text-[#5F645E]/55 focus:outline-none focus:border-[#236B48]"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label
                        htmlFor="login-password"
                        className="block text-xs font-semibold text-[#1F241F]"
                      >
                        {lang === 'en' ? 'Password' : 'ಪಾಸ್‌ವರ್ಡ್'}
                      </label>
                      <button
                        type="button"
                        onClick={() => switchMode('forgot')}
                        className="text-xs font-semibold text-[#236B48] hover:underline cursor-pointer"
                      >
                        {lang === 'en' ? 'Forgot password?' : 'ಪಾಸ್‌ವರ್ಡ್ ಮರೆತಿರಾ?'}
                      </button>
                    </div>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-[#5F645E] absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        id="login-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="••••••••"
                        required
                        className="w-full pl-10 pr-10 py-2.5 rounded-xl bg-[#FCFBF7] border border-[#ECE7DC] text-sm text-[#1F241F] placeholder:text-[#5F645E]/55 focus:outline-none focus:border-[#236B48]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={
                          showPassword ? 'Hide password' : 'Show password'
                        }
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-[#5F645E] hover:text-[#1F241F] cursor-pointer"
                      >
                        {showPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  {errorMsg && (
                    <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-800 space-y-2">
                      <div className="flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{errorMsg}</span>
                      </div>
                      {mismatchTargetRole && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedRole(mismatchTargetRole);
                            setErrorMsg(null);
                            setMismatchTargetRole(null);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-white border border-rose-200 px-2.5 py-1 text-[11px] font-semibold text-rose-800 hover:bg-rose-100 cursor-pointer"
                        >
                          <span>
                            {mismatchTargetRole === 'owner'
                              ? 'Switch to Shop Owner Sign In'
                              : 'Switch to Customer Sign In'}
                          </span>
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  )}

                  {providerDisabled && (
                    <div className="rounded-xl border border-[#EED9B7] bg-[#FEF9EE] p-3.5 text-xs text-[#7A4D08] space-y-2">
                      <p className="font-semibold">
                        One-time Firebase Console setup required:
                      </p>
                      <ol className="list-decimal pl-4 space-y-1 text-[11px] leading-relaxed">
                        <li>
                          Open Firebase Console → Authentication → Sign-in method.
                        </li>
                        <li>
                          Select <strong>Email/Password</strong>, toggle{' '}
                          <strong>Enable</strong>, and click <strong>Save</strong>.
                        </li>
                        <li>Return here and sign in or create your account.</li>
                      </ol>
                      <a
                        href={FIREBASE_AUTH_PROVIDERS_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#236B48] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#1B5539]"
                      >
                        <span>Open Firebase Sign-In Providers</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full py-3 px-4 rounded-xl bg-[#236B48] hover:bg-[#1B5539] text-white text-sm font-semibold transition-colors flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
                  >
                    {busy ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <LogIn className="w-4 h-4" />
                    )}
                    <span>
                      {busy
                        ? lang === 'en'
                          ? 'Signing in...'
                          : 'ಲಾಗಿನ್ ಆಗುತ್ತಿದೆ...'
                        : isOwnerSelected
                          ? lang === 'en'
                            ? 'Sign In to Shop Owner Dashboard'
                            : 'ಅಂಗಡಿ ಮಾಲೀಕರ ಡ್ಯಾಶ್‌ಬೋರ್ಡ್‌ಗೆ ಲಾಗಿನ್ ಮಾಡಿ'
                          : lang === 'en'
                            ? 'Sign In to Customer Storefront'
                            : 'ಗ್ರಾಹಕ ಅಂಗಳಕ್ಕೆ ಲಾಗಿನ್ ಮಾಡಿ'}
                    </span>
                  </button>

                  <p className="text-center text-xs text-[#5F645E] pt-1">
                    {lang === 'en' ? "Don't have an account? " : 'ಇನ್ನೂ ಖಾತೆ ಇಲ್ಲವೇ? '}
                    <button
                      type="button"
                      onClick={() => switchMode('register')}
                      className="font-semibold text-[#236B48] hover:underline cursor-pointer"
                    >
                      {lang === 'en' ? 'Register here' : 'ಇಲ್ಲಿ ನೋಂದಾಯಿಸಿ'}
                    </button>
                  </p>
                </form>
              )}

              {/* ── REGISTRATION FORM ── */}
              {mode === 'register' && (
                <form onSubmit={handleRegisterSubmit} className="space-y-4">
                  <div>
                    <label
                      htmlFor="reg-name"
                      className="block text-xs font-semibold text-[#1F241F] mb-1.5"
                    >
                      {isOwnerSelected
                        ? lang === 'en'
                          ? 'Shop Owner Full Name *'
                          : 'ಅಂಗಡಿ ಮಾಲೀಕರ ಪೂರ್ಣ ಹೆಸರು *'
                        : lang === 'en'
                          ? 'Full Name *'
                          : 'ಪೂರ್ಣ ಹೆಸರು *'}
                    </label>
                    <div className="relative">
                      <UserIcon className="w-4 h-4 text-[#5F645E] absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        id="reg-name"
                        type="text"
                        autoComplete="name"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder={
                          isOwnerSelected
                            ? 'e.g. Ramesh Kulkarni'
                            : 'e.g. Ananya Rao'
                        }
                        required
                        className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#FCFBF7] border border-[#ECE7DC] text-sm text-[#1F241F] placeholder:text-[#5F645E]/55 focus:outline-none focus:border-[#236B48]"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="reg-email"
                      className="block text-xs font-semibold text-[#1F241F] mb-1.5"
                    >
                      {lang === 'en' ? 'Email Address *' : 'ಇಮೇಲ್ ವಿಳಾಸ *'}
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-[#5F645E] absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        id="reg-email"
                        type="email"
                        autoComplete="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder={
                          isOwnerSelected
                            ? 'owner@malgudiangadi.in'
                            : 'ananya@example.com'
                        }
                        required
                        className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#FCFBF7] border border-[#ECE7DC] text-sm text-[#1F241F] placeholder:text-[#5F645E]/55 focus:outline-none focus:border-[#236B48]"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="reg-password"
                        className="block text-xs font-semibold text-[#1F241F] mb-1.5"
                      >
                        {lang === 'en' ? 'Password *' : 'ಪಾಸ್‌ವರ್ಡ್ *'}
                      </label>
                      <div className="relative">
                        <Lock className="w-4 h-4 text-[#5F645E] absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          id="reg-password"
                          type={showPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="Min. 8 chars"
                          required
                          className="w-full pl-10 pr-10 py-2.5 rounded-xl bg-[#FCFBF7] border border-[#ECE7DC] text-sm text-[#1F241F] placeholder:text-[#5F645E]/55 focus:outline-none focus:border-[#236B48]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          aria-label={
                            showPassword ? 'Hide password' : 'Show password'
                          }
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-[#5F645E] hover:text-[#1F241F] cursor-pointer"
                        >
                          {showPassword ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="reg-confirm-password"
                        className="block text-xs font-semibold text-[#1F241F] mb-1.5"
                      >
                        {lang === 'en'
                          ? 'Confirm Password *'
                          : 'ಪಾಸ್‌ವರ್ಡ್ ದೃಢೀಕರಿಸಿ *'}
                      </label>
                      <div className="relative">
                        <Lock className="w-4 h-4 text-[#5F645E] absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          id="reg-confirm-password"
                          type={showConfirmPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          placeholder="Re-enter password"
                          required
                          className="w-full pl-10 pr-10 py-2.5 rounded-xl bg-[#FCFBF7] border border-[#ECE7DC] text-sm text-[#1F241F] placeholder:text-[#5F645E]/55 focus:outline-none focus:border-[#236B48]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowConfirmPassword((prev) => !prev)}
                          aria-label={
                            showConfirmPassword
                              ? 'Hide confirm password'
                              : 'Show confirm password'
                          }
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-[#5F645E] hover:text-[#1F241F] cursor-pointer"
                        >
                          {showConfirmPassword ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Password Strength Meter */}
                  {password.length > 0 && (
                    <div className="space-y-1">
                      <div className="flex gap-1.5">
                        {[1, 2, 3].map((lvl) => (
                          <div
                            key={lvl}
                            className={`h-1.5 flex-1 rounded-full transition-colors ${
                              strength.score >= lvl
                                ? strength.barColor
                                : 'bg-[#ECE7DC]'
                            }`}
                          />
                        ))}
                      </div>
                      <p className="text-[11px] text-[#5F645E]">
                        Strength: <strong>{strength.label}</strong> · Use at
                        least 8 characters with letters and numbers.
                      </p>
                    </div>
                  )}

                  {selectedRole === 'owner' && (
                    <div>
                      <label
                        htmlFor="reg-shop"
                        className="block text-xs font-semibold text-[#1F241F] mb-1.5"
                      >
                        {lang === 'en'
                          ? 'Select Your Registered Shop *'
                          : 'ನಿಮ್ಮ ಅಂಗಡಿಯನ್ನು ಆಯ್ಕೆಮಾಡಿ *'}
                      </label>
                      {loadingShops ? (
                        <div className="flex items-center gap-2 rounded-xl border border-[#ECE7DC] bg-[#FCFBF7] px-3.5 py-2.5 text-xs text-[#5F645E]">
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#236B48]" />
                          <span>Checking available shop slots...</span>
                        </div>
                      ) : availableShops.length === 0 ? (
                        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                          All neighborhood shop slots are already registered to existing Shop Owners. Please sign in with your existing Shop Owner account.
                        </div>
                      ) : (
                        <div className="relative">
                          <Store className="w-4 h-4 text-[#236B48] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <select
                            id="reg-shop"
                            value={selectedShopId}
                            onChange={(e) => setSelectedShopId(e.target.value as StoreId)}
                            required
                            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#FCFBF7] border border-[#ECE7DC] text-sm text-[#1F241F] focus:outline-none focus:border-[#236B48]"
                          >
                            {availableShops.map((shop) => (
                              <option key={shop.shopId} value={shop.shopId}>
                                {shop.nameEn} ({shop.areaEn})
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                      <p className="mt-1 text-[11px] text-[#5F645E]">
                        Your account will be permanently locked to this shop only.
                      </p>
                    </div>
                  )}

                  {selectedRole === 'customer' && (
                    <div>
                      <label
                        htmlFor="reg-address"
                        className="block text-xs font-semibold text-[#1F241F] mb-1.5"
                      >
                        {lang === 'en'
                          ? 'Neighborhood Delivery Address (Optional)'
                          : 'ವಿಳಾಸ (ಐಚ್ಛಿಕ)'}
                      </label>
                      <div className="relative">
                        <MapPin className="w-4 h-4 text-[#5F645E] absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          id="reg-address"
                          type="text"
                          value={address}
                          onChange={(e) => setAddress(e.target.value)}
                          placeholder="e.g. #42, 4th Main, Gandhi Bazaar"
                          className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#FCFBF7] border border-[#ECE7DC] text-sm text-[#1F241F] placeholder:text-[#5F645E]/55 focus:outline-none focus:border-[#236B48]"
                        />
                      </div>
                    </div>
                  )}

                  {errorMsg && (
                    <div className="flex items-start gap-2 p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{errorMsg}</span>
                    </div>
                  )}

                  {providerDisabled && (
                    <div className="rounded-xl border border-[#EED9B7] bg-[#FEF9EE] p-3.5 text-xs text-[#7A4D08] space-y-2">
                      <p className="font-semibold">
                        One-time Firebase Console setup required:
                      </p>
                      <ol className="list-decimal pl-4 space-y-1 text-[11px] leading-relaxed">
                        <li>
                          Open Firebase Console → Authentication → Sign-in method.
                        </li>
                        <li>
                          Select <strong>Email/Password</strong>, toggle{' '}
                          <strong>Enable</strong>, and click <strong>Save</strong>.
                        </li>
                        <li>Return here to register your account.</li>
                      </ol>
                      <a
                        href={FIREBASE_AUTH_PROVIDERS_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#236B48] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#1B5539]"
                      >
                        <span>Open Firebase Sign-In Providers</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full py-3 px-4 rounded-xl bg-[#236B48] hover:bg-[#1B5539] text-white text-sm font-semibold transition-colors flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
                  >
                    {busy ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <UserPlus className="w-4 h-4" />
                    )}
                    <span>
                      {busy
                        ? lang === 'en'
                          ? 'Creating account...'
                          : 'ಖಾತೆ ರಚಿಸಲಾಗುತ್ತಿದೆ...'
                        : isOwnerSelected
                          ? lang === 'en'
                            ? 'Register as Shop Owner'
                            : 'ಅಂಗಡಿ ಮಾಲೀಕರಾಗಿ ನೋಂದಾಯಿಸಿ'
                          : lang === 'en'
                            ? 'Register as Customer'
                            : 'ಗ್ರಾಹಕರಾಗಿ ನೋಂದಾಯಿಸಿ'}
                    </span>
                  </button>

                  <p className="text-center text-xs text-[#5F645E] pt-1">
                    {lang === 'en'
                      ? 'Already have an account? '
                      : 'ಈಗಾಗಲೇ ಖಾತೆ ಇದೆಯೇ? '}
                    <button
                      type="button"
                      onClick={() => switchMode('login')}
                      className="font-semibold text-[#236B48] hover:underline cursor-pointer"
                    >
                      {lang === 'en' ? 'Sign in' : 'ಲಾಗಿನ್ ಮಾಡಿ'}
                    </button>
                  </p>
                </form>
              )}

              {/* ── FORGOT PASSWORD FORM ── */}
              {mode === 'forgot' && (
                <div className="space-y-4">
                  {resetSentTo ? (
                    <div className="rounded-2xl border border-[#C5DEC9] bg-[#EAF5EE] p-5 text-center space-y-3">
                      <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-white text-[#236B48]">
                        <CheckCircle2 className="h-6 w-6" />
                      </span>
                      <div>
                        <h3 className="font-display text-base font-semibold text-[#1F241F]">
                          {lang === 'en'
                            ? 'Password Reset Email Sent'
                            : 'ಪಾಸ್‌ವರ್ಡ್ ಮರುಹೊಂದಿಸುವ ಇಮೇಲ್ ಕಳುಹಿಸಲಾಗಿದೆ'}
                        </h3>
                        <p className="mt-1 text-xs text-[#3F5347] leading-relaxed">
                          {lang === 'en'
                            ? `If an account exists for ${resetSentTo}, a password reset link has been sent. Please check your inbox and spam folder.`
                            : `${resetSentTo} ಗೆ ಖಾತೆ ಇದ್ದರೆ ಪಾಸ್‌ವರ್ಡ್ ಮರುಹೊಂದಿಸುವ ಲಿಂಕ್ ಕಳುಹಿಸಲಾಗಿದೆ. ದಯವಿಟ್ಟು ನಿಮ್ಮ ಇನ್‌ಬಾಕ್ಸ್ ಪರಿಶೀಲಿಸಿ.`}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => switchMode('login')}
                          className="rounded-xl bg-[#236B48] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1B5539] cursor-pointer"
                        >
                          {lang === 'en' ? 'Return to Sign In' : 'ಲಾಗಿನ್‌ಗೆ ಹಿಂತಿರುಗಿ'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setResetSentTo(null)}
                          className="rounded-xl border border-[#C5DEC9] bg-white px-4 py-2 text-xs font-semibold text-[#236B48] hover:bg-[#F4FAF6] cursor-pointer"
                        >
                          {lang === 'en' ? 'Try Another Email' : 'ಬೇರೆ ಇಮೇಲ್ ಪ್ರಯತ್ನಿಸಿ'}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <form onSubmit={handleForgotSubmit} className="space-y-4">
                      <p className="text-xs text-[#5F645E] leading-relaxed">
                        {lang === 'en'
                          ? 'Enter the email address associated with your Customer or Shop Owner account and we will send you a link to reset your password.'
                          : 'ನಿಮ್ಮ ಗ್ರಾಹಕ ಅಥವಾ ಅಂಗಡಿ ಮಾಲೀಕ ಖಾತೆಯ ಇಮೇಲ್ ವಿಳಾಸವನ್ನು ನಮೂದಿಸಿ. ಪಾಸ್‌ವರ್ಡ್ ಮರುಹೊಂದಿಸಲು ಲಿಂಕ್ ಕಳುಹಿಸುತ್ತೇವೆ.'}
                      </p>

                      <div>
                        <label
                          htmlFor="forgot-email"
                          className="block text-xs font-semibold text-[#1F241F] mb-1.5"
                        >
                          {lang === 'en' ? 'Email Address' : 'ಇಮೇಲ್ ವಿಳಾಸ'}
                        </label>
                        <div className="relative">
                          <Mail className="w-4 h-4 text-[#5F645E] absolute left-3.5 top-1/2 -translate-y-1/2" />
                          <input
                            id="forgot-email"
                            type="email"
                            autoComplete="email"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            placeholder="you@example.com"
                            required
                            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#FCFBF7] border border-[#ECE7DC] text-sm text-[#1F241F] placeholder:text-[#5F645E]/55 focus:outline-none focus:border-[#236B48]"
                          />
                        </div>
                      </div>

                      {errorMsg && (
                        <div className="flex items-start gap-2 p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">
                          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                          <span>{errorMsg}</span>
                        </div>
                      )}

                      {providerDisabled && (
                        <div className="rounded-xl border border-[#EED9B7] bg-[#FEF9EE] p-3.5 text-xs text-[#7A4D08] space-y-2">
                          <p className="font-semibold">
                            Enable Email/Password in Firebase Console first:
                          </p>
                          <a
                            href={FIREBASE_AUTH_PROVIDERS_URL}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[#236B48] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#1B5539]"
                          >
                            <span>Open Firebase Sign-In Providers</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={busy}
                        className="w-full py-3 px-4 rounded-xl bg-[#236B48] hover:bg-[#1B5539] text-white text-sm font-semibold transition-colors flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
                      >
                        {busy ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Mail className="w-4 h-4" />
                        )}
                        <span>
                          {busy
                            ? lang === 'en'
                              ? 'Sending reset link...'
                              : 'ಕಳುಹಿಸಲಾಗುತ್ತಿದೆ...'
                            : lang === 'en'
                              ? 'Send Password Reset Email'
                              : 'ಪಾಸ್‌ವರ್ಡ್ ಮರುಹೊಂದಿಸುವ ಇಮೇಲ್ ಕಳುಹಿಸಿ'}
                        </span>
                      </button>
                    </form>
                  )}
                </div>
              )}
            </div>
          </section>
        </div>
      </main>
    </div>
  );
};
