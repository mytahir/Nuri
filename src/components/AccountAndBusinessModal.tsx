import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Archive,
  ArrowRight,
  Bell,
  Building2,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit3,
  Layers,
  LogOut,
  Mail,
  MapPin,
  Phone,
  Ruler,
  Sparkles,
  Store,
  UserCheck,
  X,
} from 'lucide-react';
import {
  AccountType,
  BUSINESS_CATEGORIES,
  BusinessCategory,
  RegisteredBusiness,
  StoreClientRequest,
  StoreRequestStatus,
} from '../types/spaceScan';
import {
  FIREBASE_AUTH_SETTINGS_URL,
  FIREBASE_PROJECT_ID,
  getMyBusinessProfile,
  getUserAccountType,
  saveBusinessProfile,
  signInCustomerWithGoogle,
  signOutCustomer,
  subscribeAuthState,
  subscribeMyStoreRequests,
  updateStoreRequestStatus,
} from '../services/firebaseService';

type PortalView = 'choose' | 'client-home' | 'business-form' | 'business-home';
type DeckFilter = 'active' | 'new' | 'archived';

export interface OpenAuthDetail {
  preferredView?: 'choose' | 'business-home';
  onClientSignedIn?: () => void;
}

export const AccountAndBusinessModal: React.FC = () => {
  const [isOpen, setIsOpen] = useState(false);
  const [view, setView] = useState<PortalView>('choose');
  const [user, setUser] = useState<User | null>(null);
  const [accountType, setAccountType] = useState<AccountType>('client');
  const [businessProfile, setBusinessProfile] = useState<RegisteredBusiness | null>(null);
  const [requests, setRequests] = useState<StoreClientRequest[]>([]);
  const [deckFilter, setDeckFilter] = useState<DeckFilter>('active');
  const [stackIndex, setStackIndex] = useState(0);
  const [zoomedPhoto, setZoomedPhoto] = useState<{ areaLabel: string; dataUrl: string } | null>(null);

  const [authBusy, setAuthBusy] = useState<'client' | 'business' | null>(null);
  const [formBusy, setFormBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedDomain, setCopiedDomain] = useState(false);
  const [pendingClientCallback, setPendingClientCallback] = useState<(() => void) | null>(null);

  // Business Registration Form State
  const [bizName, setBizName] = useState('');
  const [bizCategory, setBizCategory] = useState<BusinessCategory>(BUSINESS_CATEGORIES[0]);
  const [bizCity, setBizCity] = useState('');
  const [bizEmail, setBizEmail] = useState('');
  const [bizPhone, setBizPhone] = useState('');
  const [bizDesc, setBizDesc] = useState('');

  const populateFormFromBusiness = useCallback((biz: RegisteredBusiness | null, u: User | null) => {
    setBizName(biz?.businessName || '');
    setBizCategory(biz?.category || BUSINESS_CATEGORIES[0]);
    setBizCity(biz?.city || '');
    setBizEmail(biz?.contactEmail || u?.email || '');
    setBizPhone(biz?.phone || '');
    setBizDesc(biz?.description || '');
  }, []);

  const unreadNewCount = useMemo(
    () => requests.filter((r) => r.status === 'new').length,
    [requests]
  );

  // Keep #account-portal-btn in #nav updated with account mode & unread client request badge
  useEffect(() => {
    const btn = document.getElementById('account-portal-btn');
    if (!btn) return;
    const labelEl = btn.querySelector('.ap-label');
    const badgeEl = btn.querySelector('.ap-badge') as HTMLElement | null;

    if (!user) {
      if (labelEl) labelEl.textContent = 'Sign In';
      btn.setAttribute('data-mode', 'signed-out');
      if (badgeEl) {
        badgeEl.textContent = '';
        badgeEl.style.display = 'none';
      }
      return;
    }

    if (accountType === 'business') {
      if (labelEl) {
        labelEl.textContent = businessProfile?.businessName
          ? businessProfile.businessName
          : 'nuur Business';
      }
      btn.setAttribute('data-mode', 'business');
      if (badgeEl) {
        if (unreadNewCount > 0) {
          badgeEl.textContent = String(unreadNewCount);
          badgeEl.style.display = 'inline-flex';
        } else {
          badgeEl.textContent = '';
          badgeEl.style.display = 'none';
        }
      }
    } else {
      const shortName = user.displayName ? user.displayName.split(' ')[0] : 'nuur';
      if (labelEl) labelEl.textContent = `nuur · ${shortName}`;
      btn.setAttribute('data-mode', 'client');
      if (badgeEl) {
        badgeEl.textContent = '';
        badgeEl.style.display = 'none';
      }
    }
  }, [user, accountType, businessProfile, unreadNewCount]);

  // Subscribe to Firebase auth state and load accountType / businessProfile
  useEffect(() => {
    const unsub = subscribeAuthState(async (u) => {
      setUser(u);
      if (!u) {
        setAccountType('client');
        setBusinessProfile(null);
        setRequests([]);
        return;
      }
      try {
        const type = await getUserAccountType(u.uid);
        setAccountType(type);
        const biz = await getMyBusinessProfile(u.uid);
        setBusinessProfile(biz);
        populateFormFromBusiness(biz, u);
      } catch {
        // fallback cleanly
      }
    });
    return () => unsub();
  }, [populateFormFromBusiness]);

  // Real-time subscription to Store Client Requests when signed in as a registered business
  useEffect(() => {
    if (!user || !businessProfile) {
      setRequests([]);
      return;
    }
    const unsub = subscribeMyStoreRequests(user.uid, (list) => {
      setRequests(list);
      setStackIndex((prev) => (list.length === 0 ? 0 : Math.min(prev, list.length - 1)));
    });
    return () => unsub();
  }, [user, businessProfile]);

  // Listen for clicks on #account-portal-btn and custom window event 'nuur:open-auth'
  useEffect(() => {
    const openPortal = (detail?: OpenAuthDetail) => {
      setErrorMsg(null);
      setZoomedPhoto(null);
      if (detail?.onClientSignedIn) {
        setPendingClientCallback(() => detail.onClientSignedIn!);
      } else {
        setPendingClientCallback(null);
      }

      if (detail?.preferredView === 'business-home' && user && accountType === 'business') {
        setView(businessProfile ? 'business-home' : 'business-form');
      } else if (detail?.onClientSignedIn) {
        setView('choose');
      } else if (user && accountType === 'business') {
        setView(businessProfile ? 'business-home' : 'business-form');
      } else if (user && accountType === 'client') {
        setView('choose');
      } else {
        setView('choose');
      }
      setIsOpen(true);
    };

    const onNavBtnClick = (e: Event) => {
      e.preventDefault();
      openPortal();
    };

    const onCustomOpen = (e: Event) => {
      const ce = e as CustomEvent<OpenAuthDetail | undefined>;
      openPortal(ce.detail);
    };

    const navBtn = document.getElementById('account-portal-btn');
    if (navBtn) navBtn.addEventListener('click', onNavBtnClick);
    window.addEventListener('nuur:open-auth', onCustomOpen);

    return () => {
      if (navBtn) navBtn.removeEventListener('click', onNavBtnClick);
      window.removeEventListener('nuur:open-auth', onCustomOpen);
    };
  }, [user, accountType, businessProfile]);

  // Escape key support
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (zoomedPhoto) {
          setZoomedPhoto(null);
        } else {
          setIsOpen(false);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, zoomedPhoto]);

  const handleGoogleSignInOption = async (chosenType: AccountType) => {
    setErrorMsg(null);
    setAuthBusy(chosenType);
    try {
      const signedUser = await signInCustomerWithGoogle(chosenType);
      setUser(signedUser);
      setAccountType(chosenType);
      window.dispatchEvent(new CustomEvent('nuur:auth-changed', { detail: { accountType: chosenType } }));

      if (chosenType === 'business') {
        const existingBiz = await getMyBusinessProfile(signedUser.uid);
        setBusinessProfile(existingBiz);
        populateFormFromBusiness(existingBiz, signedUser);
        setView(existingBiz ? 'business-home' : 'business-form');
      } else {
        if (pendingClientCallback) {
          const cb = pendingClientCallback;
          setPendingClientCallback(null);
          setIsOpen(false);
          cb();
        } else {
          setView('client-home');
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google Sign-In was cancelled or failed.';
      setErrorMsg(msg);
    } finally {
      setAuthBusy(null);
    }
  };

  const handleSaveBusinessForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (!bizName.trim() || !bizCity.trim()) {
      setErrorMsg('Please enter your Business / Store Name and City.');
      return;
    }
    setErrorMsg(null);
    setFormBusy(true);
    try {
      const saved = await saveBusinessProfile(user, {
        businessName: bizName,
        category: bizCategory,
        city: bizCity,
        contactEmail: bizEmail || user.email || '',
        phone: bizPhone,
        description: bizDesc,
      });
      setBusinessProfile(saved);
      setAccountType('business');
      window.dispatchEvent(new CustomEvent('nuur:businesses-updated'));
      window.dispatchEvent(new CustomEvent('nuur:auth-changed', { detail: { accountType: 'business' } }));
      setView('business-home');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save business details.');
    } finally {
      setFormBusy(false);
    }
  };

  const handleSignOutAll = async () => {
    setRequests([]);
    await signOutCustomer();
    setUser(null);
    setBusinessProfile(null);
    setAccountType('client');
    setView('choose');
    window.dispatchEvent(new CustomEvent('nuur:auth-changed', { detail: { accountType: null } }));
  };

  const filteredRequests = useMemo(() => {
    if (deckFilter === 'new') return requests.filter((r) => r.status === 'new');
    if (deckFilter === 'archived') return requests.filter((r) => r.status === 'archived');
    return requests.filter((r) => r.status !== 'archived');
  }, [requests, deckFilter]);

  useEffect(() => {
    setStackIndex(0);
  }, [deckFilter]);

  const safeStackIndex =
    filteredRequests.length === 0 ? 0 : Math.min(stackIndex, filteredRequests.length - 1);

  const visibleStackCards = useMemo(() => {
    if (filteredRequests.length === 0) return [];
    const rotated = [
      ...filteredRequests.slice(safeStackIndex),
      ...filteredRequests.slice(0, safeStackIndex),
    ];
    return rotated.slice(0, Math.min(4, rotated.length));
  }, [filteredRequests, safeStackIndex]);

  const handleCycleCard = (dir: 1 | -1) => {
    if (filteredRequests.length <= 1) return;
    setStackIndex((prev) => (prev + dir + filteredRequests.length) % filteredRequests.length);
  };

  const handleStatusChange = async (reqId: string, nextStatus: StoreRequestStatus) => {
    try {
      await updateStoreRequestStatus(reqId, nextStatus);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not update request status.');
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[150] flex items-center justify-center bg-[#0d1130]/75 p-3 backdrop-blur-sm sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="nuur Accounts and Business Portal"
      onClick={() => setIsOpen(false)}
    >
      <div
        className="relative max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-3xl bg-[#f6f4ee] text-[#141a4a] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Portal Chrome */}
        <div className="sticky top-0 z-30 flex items-center justify-between border-b border-[#e3dfd3] bg-white/95 px-5 py-3.5 backdrop-blur-md sm:px-7">
          <div className="flex items-center gap-3">
            <span className="text-xl font-semibold tracking-tight text-[#141a4a]">nuur</span>
            {view === 'business-home' || view === 'business-form' ? (
              <span className="rounded-lg bg-[#141a4a] px-2.5 py-0.5 text-[11px] font-semibold text-[#f7d23a]">
                Business
              </span>
            ) : (
              <span className="rounded-lg bg-[#f4f2eb] px-2.5 py-0.5 text-[11px] font-semibold text-[#141a4a]">
                Accounts
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {user && view !== 'choose' && (
              <button
                type="button"
                onClick={() => setView('choose')}
                className="rounded-xl border border-[#dcd8cc] bg-white px-3 py-1.5 text-xs font-semibold text-[#141a4a] hover:bg-[#f4f2eb]"
              >
                Switch Account
              </button>
            )}
            {user && (
              <button
                type="button"
                onClick={handleSignOutAll}
                className="inline-flex items-center gap-1 rounded-xl border border-[#dcd8cc] bg-white px-3 py-1.5 text-xs font-semibold text-[#555977] hover:text-red-700"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign Out
              </button>
            )}
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              aria-label="Close portal"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-[#141a4a] text-white hover:bg-[#232c75]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="p-5 sm:p-7">
          {errorMsg && errorMsg.startsWith('AUTH_UNAUTHORIZED_DOMAIN:') ? (
            <div className="mb-4 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-[#141a4a]">
              <div className="font-semibold text-amber-950">
                Authorize this domain in Firebase Authentication
              </div>
              <p className="mt-1 leading-relaxed text-amber-900">
                Google Sign-In is blocked on external deployments (such as Vercel) until the hostname is added to Firebase Console &rarr; Authentication &rarr; Settings &rarr; Authorized domains for project{' '}
                <strong>{FIREBASE_PROJECT_ID}</strong>.
              </p>
              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                <code className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 font-mono text-[11px] font-semibold text-[#141a4a]">
                  {typeof window !== 'undefined' ? window.location.hostname : ''}
                </code>
                <button
                  type="button"
                  onClick={() => {
                    if (typeof window !== 'undefined' && navigator.clipboard) {
                      navigator.clipboard.writeText(window.location.hostname).catch(() => {});
                      setCopiedDomain(true);
                      setTimeout(() => setCopiedDomain(false), 2000);
                    }
                  }}
                  className="rounded-lg border border-[#141a4a] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#141a4a] hover:bg-[#f4f2eb]"
                >
                  {copiedDomain ? 'Copied' : 'Copy Domain'}
                </button>
                <a
                  href={FIREBASE_AUTH_SETTINGS_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-lg bg-[#141a4a] px-3 py-1 text-[11px] font-semibold text-[#f7d23a] hover:bg-[#232c75]"
                >
                  Open Firebase Authorized Domains <ArrowRight className="h-3 w-3" />
                </a>
              </div>
            </div>
          ) : (
            errorMsg && (
              <div className="mb-4 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-800">
                {errorMsg}
              </div>
            )
          )}

          {/* VIEW 1: DUAL GOOGLE SIGN-IN OPTIONS (nuur Client vs nuur Business) */}
          {view === 'choose' && (
            <div className="space-y-6">
              <div className="text-center">
                <h2 className="text-2xl font-semibold tracking-tight text-[#141a4a] sm:text-3xl">
                  Sign in with Google
                </h2>
                <p className="mt-1.5 text-sm text-[#555977]">
                  Choose whether you are scanning a home space as a client or managing client requests as a registered store.
                </p>
              </div>

              {user && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#dcd8cc] bg-white px-4 py-3 text-xs">
                  <div className="flex items-center gap-2.5">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    <span>
                      Currently signed in as <strong>{user.displayName || user.email}</strong> (
                      {accountType === 'business' ? 'nuur Business' : 'nuur Client'})
                    </span>
                  </div>
                  {accountType === 'business' ? (
                    <button
                      type="button"
                      onClick={() => setView(businessProfile ? 'business-home' : 'business-form')}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#141a4a] px-3 py-1.5 font-semibold text-[#f7d23a]"
                    >
                      Open Business Home <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setView('client-home')}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#141a4a] px-3 py-1.5 font-semibold text-white"
                    >
                      Continue as Client <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              )}

              <div className="grid gap-5 md:grid-cols-2">
                {/* Option 1: nuur Client */}
                <div className="flex flex-col justify-between rounded-3xl border border-[#dcd8cc] bg-white p-6 shadow-sm transition hover:border-[#141a4a]">
                  <div>
                    <div className="flex items-center justify-between">
                      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#f4f2eb] text-[#141a4a]">
                        <UserCheck className="h-6 w-6" />
                      </div>
                      <span className="rounded-lg bg-[#f4f2eb] px-2.5 py-1 text-[11px] font-semibold text-[#141a4a]">
                        For Clients
                      </span>
                    </div>
                    <h3 className="mt-4 text-2xl font-semibold text-[#141a4a]">nuur</h3>
                    <p className="mt-1.5 text-xs leading-relaxed text-[#555977]">
                      Capture your kitchen or living room using the Smart Camera, verify AI measurements, and select a store from Registered Stores to request tailored quotes.
                    </p>
                    <ul className="mt-4 space-y-2 text-xs text-[#141a4a]">
                      <li className="flex items-center gap-2">
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                        Save room scans & measurements securely
                      </li>
                      <li className="flex items-center gap-2">
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                        Browse & pick Registered Stores after capture
                      </li>
                    </ul>
                  </div>

                  <button
                    type="button"
                    disabled={authBusy !== null}
                    onClick={() => handleGoogleSignInOption('client')}
                    className="mt-6 flex w-full items-center justify-center gap-2 rounded-2xl bg-[#141a4a] px-5 py-3.5 text-xs font-semibold text-white transition hover:bg-[#232c75] disabled:opacity-50"
                  >
                    <GoogleMark />
                    {authBusy === 'client' ? 'Signing in…' : 'Continue with Google as nuur Client'}
                  </button>
                </div>

                {/* Option 2: nuur Business */}
                <div className="flex flex-col justify-between rounded-3xl border-2 border-[#141a4a] bg-[#141a4a] p-6 text-white shadow-lg">
                  <div>
                    <div className="flex items-center justify-between">
                      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#f7d23a] text-[#141a4a]">
                        <Store className="h-6 w-6" />
                      </div>
                      <span className="rounded-lg bg-white/15 px-2.5 py-1 text-[11px] font-semibold text-[#f7d23a]">
                        For Stores & Businesses
                      </span>
                    </div>
                    <h3 className="mt-4 text-2xl font-semibold text-white">
                      nuur <span className="text-[#f7d23a]">Business</span>
                    </h3>
                    <p className="mt-1.5 text-xs leading-relaxed text-white/80">
                      Sign in with Google, register your store profile to appear inside Registered Stores, and receive live client room scan requests on interactive card stacks.
                    </p>
                    <ul className="mt-4 space-y-2 text-xs text-white/90">
                      <li className="flex items-center gap-2">
                        <Sparkles className="h-3.5 w-3.5 text-[#f7d23a]" />
                        Appear in Registered Stores right after client scans
                      </li>
                      <li className="flex items-center gap-2">
                        <Bell className="h-3.5 w-3.5 text-[#f7d23a]" />
                        Real-time notification card stacks with photos & dimensions
                      </li>
                    </ul>
                  </div>

                  <button
                    type="button"
                    disabled={authBusy !== null}
                    onClick={() => handleGoogleSignInOption('business')}
                    className="mt-6 flex w-full items-center justify-center gap-2 rounded-2xl bg-[#f7d23a] px-5 py-3.5 text-xs font-semibold text-[#141a4a] transition hover:bg-[#eab32e] disabled:opacity-50"
                  >
                    <GoogleMark />
                    {authBusy === 'business'
                      ? 'Opening Business Portal…'
                      : 'Continue with Google as nuur Business'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* VIEW 2: CLIENT ACCOUNT HOME */}
          {view === 'client-home' && user && (
            <div className="mx-auto max-w-xl rounded-3xl border border-[#e3dfd3] bg-white p-6 shadow-sm">
              <div className="flex items-center gap-3">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#141a4a] text-[#f7d23a]">
                  <UserCheck className="h-6 w-6" />
                </div>
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wider text-[#3a49c9]">
                    nuur Client Account
                  </div>
                  <h3 className="text-lg font-semibold text-[#141a4a]">
                    {user.displayName || 'nuur Customer'}
                  </h3>
                  <div className="text-xs text-[#555977]">{user.email}</div>
                </div>
              </div>

              <p className="mt-4 text-xs leading-relaxed text-[#555977]">
                Your account is ready. Open the Smart Camera to scan your room, inspect your 2D floor plan, and select any Registered Store to send your request.
              </p>

              <div className="mt-5 flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setIsOpen(false);
                    const fab = document.getElementById('smart-cam-fab');
                    if (fab) fab.click();
                  }}
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-2xl bg-[#141a4a] px-4 py-3 text-xs font-semibold text-white hover:bg-[#232c75]"
                >
                  <Camera className="h-4 w-4 text-[#f7d23a]" />
                  Open Smart Camera
                </button>
                <button
                  type="button"
                  onClick={() => handleGoogleSignInOption('business')}
                  className="inline-flex items-center justify-center gap-2 rounded-2xl border border-[#141a4a] px-4 py-3 text-xs font-semibold text-[#141a4a] hover:bg-[#faf8f2]"
                >
                  <Store className="h-4 w-4" />
                  Switch to nuur Business
                </button>
              </div>
            </div>
          )}

          {/* VIEW 3: BUSINESS REGISTRATION FORM */}
          {view === 'business-form' && user && (
            <div className="mx-auto max-w-2xl rounded-3xl border border-[#e3dfd3] bg-white p-6 shadow-sm sm:p-8">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#141a4a] text-[#f7d23a]">
                  <Building2 className="h-5 w-5" />
                </div>
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#3a49c9]">
                    nuur Business Onboarding
                  </span>
                  <h2 className="text-xl font-semibold text-[#141a4a]">
                    {businessProfile ? 'Update Store Profile' : 'Register Your Store on nuur'}
                  </h2>
                </div>
              </div>

              <p className="mt-2 text-xs text-[#555977]">
                Complete this form so clients who capture room scans can select your store from Registered Stores and appear directly on your Home card stack.
              </p>

              <form onSubmit={handleSaveBusinessForm} className="mt-5 space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#141a4a]">
                      Store / Business Name *
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={120}
                      placeholder="e.g., Nord Studio Kitchens"
                      value={bizName}
                      onChange={(e) => setBizName(e.target.value)}
                      className="w-full rounded-xl border border-[#dcd8cc] bg-[#faf8f2] px-3.5 py-2.5 text-xs text-[#141a4a] outline-none focus:border-[#141a4a] focus:bg-white"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#141a4a]">
                      Specialty Category *
                    </label>
                    <select
                      value={bizCategory}
                      onChange={(e) => setBizCategory(e.target.value as BusinessCategory)}
                      className="w-full rounded-xl border border-[#dcd8cc] bg-[#faf8f2] px-3.5 py-2.5 text-xs text-[#141a4a] outline-none focus:border-[#141a4a] focus:bg-white"
                    >
                      {BUSINESS_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#141a4a]">
                      City / Showroom Location *
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={80}
                      placeholder="e.g., Stockholm / London / Dubai"
                      value={bizCity}
                      onChange={(e) => setBizCity(e.target.value)}
                      className="w-full rounded-xl border border-[#dcd8cc] bg-[#faf8f2] px-3.5 py-2.5 text-xs text-[#141a4a] outline-none focus:border-[#141a4a] focus:bg-white"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#141a4a]">
                      Contact Phone
                    </label>
                    <input
                      type="tel"
                      maxLength={40}
                      placeholder="+46 8 555 0192"
                      value={bizPhone}
                      onChange={(e) => setBizPhone(e.target.value)}
                      className="w-full rounded-xl border border-[#dcd8cc] bg-[#faf8f2] px-3.5 py-2.5 text-xs text-[#141a4a] outline-none focus:border-[#141a4a] focus:bg-white"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#141a4a]">
                    Store Contact Email *
                  </label>
                  <input
                    type="email"
                    required
                    maxLength={320}
                    value={bizEmail}
                    onChange={(e) => setBizEmail(e.target.value)}
                    className="w-full rounded-xl border border-[#dcd8cc] bg-[#faf8f2] px-3.5 py-2.5 text-xs text-[#141a4a] outline-none focus:border-[#141a4a] focus:bg-white"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#141a4a]">
                    Services & Architectural Specialties
                  </label>
                  <textarea
                    rows={3}
                    maxLength={600}
                    placeholder="Custom modular cabinetry, Stack-smart™ cookware packages, living room acoustic installations..."
                    value={bizDesc}
                    onChange={(e) => setBizDesc(e.target.value)}
                    className="w-full rounded-xl border border-[#dcd8cc] bg-[#faf8f2] px-3.5 py-2.5 text-xs text-[#141a4a] outline-none focus:border-[#141a4a] focus:bg-white"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
                  {businessProfile && (
                    <button
                      type="button"
                      onClick={() => setView('business-home')}
                      className="rounded-xl border border-[#dcd8cc] px-4 py-2.5 text-xs font-semibold text-[#555977]"
                    >
                      Cancel
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={formBusy}
                    className="rounded-2xl bg-[#141a4a] px-6 py-3 text-xs font-semibold text-[#f7d23a] shadow-md hover:bg-[#232c75] disabled:opacity-50"
                  >
                    {formBusy
                      ? 'Saving Store Profile…'
                      : businessProfile
                        ? 'Save & Return to Business Home'
                        : 'Complete Registration & Open Business Home'}
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* VIEW 4: NUUR BUSINESS HOME PAGE WITH NOTIFICATION CARD STACKS */}
          {view === 'business-home' && user && businessProfile && (
            <div className="space-y-6">
              {/* Store Hero Header */}
              <div className="rounded-3xl bg-[#141a4a] p-5 text-white shadow-lg sm:p-6">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#f7d23a] px-2.5 py-1 text-[11px] font-semibold text-[#141a4a]">
                        <Store className="h-3.5 w-3.5" />
                        Registered Store Active
                      </span>
                      {unreadNewCount > 0 && (
                        <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-400 px-2.5 py-1 text-[11px] font-semibold text-[#141a4a]">
                          <Bell className="h-3.5 w-3.5 animate-pulse" />
                          {unreadNewCount} New Client {unreadNewCount === 1 ? 'Notification' : 'Notifications'}
                        </span>
                      )}
                    </div>

                    <h2 className="mt-3 text-2xl font-semibold tracking-tight sm:text-3xl">
                      {businessProfile.businessName}
                    </h2>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-white/75">
                      <span>{businessProfile.category}</span>
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3.5 w-3.5 text-[#f7d23a]" />
                        {businessProfile.city}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Mail className="h-3.5 w-3.5 text-[#f7d23a]" />
                        {businessProfile.contactEmail}
                      </span>
                      {businessProfile.phone && (
                        <span className="inline-flex items-center gap-1">
                          <Phone className="h-3.5 w-3.5 text-[#f7d23a]" />
                          {businessProfile.phone}
                        </span>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      populateFormFromBusiness(businessProfile, user);
                      setView('business-form');
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/25 bg-white/10 px-3.5 py-2 text-xs font-semibold text-white hover:bg-white/20"
                  >
                    <Edit3 className="h-3.5 w-3.5 text-[#f7d23a]" />
                    Edit Store Form
                  </button>
                </div>
              </div>

              {/* Notification Deck Filter & Navigation Controls */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1.5 rounded-2xl border border-[#e3dfd3] bg-white p-1">
                  <button
                    type="button"
                    onClick={() => setDeckFilter('active')}
                    className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                      deckFilter === 'active'
                        ? 'bg-[#141a4a] text-[#f7d23a]'
                        : 'text-[#555977] hover:text-[#141a4a]'
                    }`}
                  >
                    Card Stack ({requests.filter((r) => r.status !== 'archived').length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeckFilter('new')}
                    className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                      deckFilter === 'new'
                        ? 'bg-[#141a4a] text-[#f7d23a]'
                        : 'text-[#555977] hover:text-[#141a4a]'
                    }`}
                  >
                    New Alerts ({unreadNewCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeckFilter('archived')}
                    className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                      deckFilter === 'archived'
                        ? 'bg-[#141a4a] text-[#f7d23a]'
                        : 'text-[#555977] hover:text-[#141a4a]'
                    }`}
                  >
                    Archived ({requests.filter((r) => r.status === 'archived').length})
                  </button>
                </div>

                {filteredRequests.length > 0 && (
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-[#555977]">
                      Card {safeStackIndex + 1} of {filteredRequests.length}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCycleCard(-1)}
                      disabled={filteredRequests.length <= 1}
                      aria-label="Previous client card"
                      className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#dcd8cc] bg-white text-[#141a4a] hover:bg-[#f4f2eb] disabled:opacity-40"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCycleCard(1)}
                      disabled={filteredRequests.length <= 1}
                      aria-label="Next client card"
                      className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#dcd8cc] bg-white text-[#141a4a] hover:bg-[#f4f2eb] disabled:opacity-40"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>
                )}
              </div>

              {/* INTERACTIVE CARD STACK OF CLIENT REQUEST NOTIFICATIONS */}
              {filteredRequests.length === 0 ? (
                <div className="rounded-3xl border border-dashed border-[#cbc5b6] bg-white p-10 text-center">
                  <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#f4f2eb] text-[#141a4a]">
                    <Layers className="h-7 w-7" />
                  </div>
                  <h3 className="mt-4 text-lg font-semibold text-[#141a4a]">
                    {deckFilter === 'archived'
                      ? 'No Archived Request Cards'
                      : 'Waiting for Client Room Scan Requests'}
                  </h3>
                  <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-[#555977]">
                    {businessProfile.businessName} is live inside Registered Stores. Whenever a client scans their room with the Smart Camera and selects your store, their notification card will appear right here on your stack.
                  </p>
                </div>
              ) : (
                <div className="space-y-6">
                  {/* Layered Card Stack Container */}
                  <div
                    className="relative mx-auto max-w-2xl"
                    style={{
                      paddingBottom: `${Math.max(0, visibleStackCards.length - 1) * 18}px`,
                    }}
                  >
                    {visibleStackCards
                      .slice()
                      .reverse()
                      .map((req, revIdx) => {
                        const offset = visibleStackCards.length - 1 - revIdx;
                        const isFront = offset === 0;
                        const translateY = offset * 14;
                        const scale = 1 - offset * 0.035;
                        const createdDate = new Date(req.createdAt).toLocaleString(undefined, {
                          dateStyle: 'medium',
                          timeStyle: 'short',
                        });

                        return (
                          <div
                            key={req.requestId}
                            onClick={() => {
                              if (!isFront) handleCycleCard(1);
                            }}
                            style={{
                              transform: `translateY(${translateY}px) scale(${scale})`,
                              zIndex: 20 - offset,
                              opacity: isFront ? 1 : Math.max(0.55, 0.92 - offset * 0.16),
                            }}
                            className={`${
                              isFront ? 'relative' : 'pointer-events-auto absolute inset-x-0 top-0 cursor-pointer'
                            } rounded-3xl border-2 bg-white p-5 shadow-xl transition-all duration-300 sm:p-6 ${
                              req.status === 'new'
                                ? 'border-[#141a4a]'
                                : 'border-[#dcd8cc]'
                            }`}
                          >
                            {/* Card Header: Notification Badge + Timestamp */}
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="flex items-center gap-2">
                                {req.status === 'new' ? (
                                  <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#f7d23a] px-2.5 py-1 text-[11px] font-semibold text-[#141a4a]">
                                    <Bell className="h-3.5 w-3.5" /> NEW CLIENT REQUEST
                                  </span>
                                ) : req.status === 'quoted' ? (
                                  <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-100 px-2.5 py-1 text-[11px] font-semibold text-emerald-900">
                                    <CheckCircle2 className="h-3.5 w-3.5" /> QUOTED
                                  </span>
                                ) : req.status === 'reviewed' ? (
                                  <span className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-[#141a4a]">
                                    REVIEWED
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600">
                                    ARCHIVED
                                  </span>
                                )}

                                <span className="rounded-lg bg-[#f4f2eb] px-2.5 py-1 text-[11px] font-semibold text-[#141a4a]">
                                  {req.roomType}
                                </span>
                              </div>

                              <span className="inline-flex items-center gap-1 text-[11px] text-[#555977]">
                                <Clock className="h-3 w-3" /> {createdDate}
                              </span>
                            </div>

                            {/* Client Info & Selected Package */}
                            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#faf8f2] px-4 py-3">
                              <div>
                                <div className="text-sm font-semibold text-[#141a4a]">
                                  {req.clientName}
                                </div>
                                <div className="text-xs text-[#555977]">{req.clientEmail}</div>
                              </div>
                              <div className="text-right">
                                <div className="text-[10px] font-semibold uppercase tracking-wider text-[#9a6b06]">
                                  Requested Line
                                </div>
                                <div className="text-xs font-semibold text-[#141a4a]">
                                  {req.selectedProductLine}
                                </div>
                              </div>
                            </div>

                            {/* Scanned Room Measurements */}
                            <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                              <div className="rounded-xl border border-[#e3dfd3] bg-white p-2.5">
                                <div className="text-[10px] text-[#555977]">Length</div>
                                <div className="mt-0.5 text-sm font-semibold text-[#141a4a]">
                                  {req.lengthM.toFixed(2)} m
                                </div>
                              </div>
                              <div className="rounded-xl border border-[#e3dfd3] bg-white p-2.5">
                                <div className="text-[10px] text-[#555977]">Width</div>
                                <div className="mt-0.5 text-sm font-semibold text-[#141a4a]">
                                  {req.widthM.toFixed(2)} m
                                </div>
                              </div>
                              <div className="rounded-xl border border-[#e3dfd3] bg-white p-2.5">
                                <div className="text-[10px] text-[#555977]">Ceiling</div>
                                <div className="mt-0.5 text-sm font-semibold text-[#141a4a]">
                                  {req.ceilingHeightM.toFixed(2)} m
                                </div>
                              </div>
                              <div className="rounded-xl bg-[#141a4a] p-2.5 text-white">
                                <div className="text-[10px] text-white/75">Floor Area</div>
                                <div className="mt-0.5 text-sm font-semibold text-[#f7d23a]">
                                  {req.floorAreaSqM.toFixed(2)} m²
                                </div>
                              </div>
                            </div>

                            {/* Confidence + Client Captured Room Images */}
                            {req.photoPreviews && req.photoPreviews.length > 0 && (
                              <div className="mt-4">
                                <div className="mb-2 flex items-center justify-between text-[11px] font-semibold text-[#555977]">
                                  <span className="inline-flex items-center gap-1">
                                    <Ruler className="h-3.5 w-3.5 text-[#141a4a]" />
                                    Captured Room Photos ({req.photoPreviews.length})
                                  </span>
                                  <span>AI Confidence: {req.confidencePercent}%</span>
                                </div>
                                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                                  {req.photoPreviews.map((p, idx) => (
                                    <button
                                      key={`${req.requestId}_p_${idx}`}
                                      type="button"
                                      onClick={(ev) => {
                                        ev.stopPropagation();
                                        setZoomedPhoto(p);
                                      }}
                                      className="group relative overflow-hidden rounded-xl border border-[#dcd8cc] bg-[#faf8f2] text-left"
                                    >
                                      <img
                                        src={p.dataUrl}
                                        alt={p.areaLabel}
                                        className="h-20 w-full object-cover transition group-hover:scale-105"
                                      />
                                      <div className="truncate px-2 py-1 text-[10px] font-semibold text-[#141a4a]">
                                        {p.areaLabel}
                                      </div>
                                    </button>
                                  ))}
                                </div>
                              </div>
                            )}

                            {/* Notes */}
                            {req.notes && (
                              <div className="mt-4 rounded-xl border border-[#e3dfd3] bg-[#faf8f2] px-3.5 py-2.5 text-xs text-[#141a4a]">
                                <span className="font-semibold">Client Note: </span>
                                {req.notes}
                              </div>
                            )}

                            {/* Action Buttons on Front Card */}
                            {isFront && (
                              <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-[#eeece5] pt-4">
                                <div className="flex flex-wrap gap-2">
                                  {req.status === 'new' && (
                                    <button
                                      type="button"
                                      onClick={() => handleStatusChange(req.requestId, 'reviewed')}
                                      className="rounded-xl border border-[#141a4a] px-3 py-1.5 text-xs font-semibold text-[#141a4a] hover:bg-[#f4f2eb]"
                                    >
                                      Mark Reviewed
                                    </button>
                                  )}
                                  {req.status !== 'quoted' && (
                                    <button
                                      type="button"
                                      onClick={() => handleStatusChange(req.requestId, 'quoted')}
                                      className="rounded-xl bg-[#141a4a] px-3.5 py-1.5 text-xs font-semibold text-[#f7d23a] hover:bg-[#232c75]"
                                    >
                                      Mark Quoted
                                    </button>
                                  )}
                                  {req.status !== 'archived' && (
                                    <button
                                      type="button"
                                      onClick={() => handleStatusChange(req.requestId, 'archived')}
                                      className="inline-flex items-center gap-1 rounded-xl border border-[#dcd8cc] px-3 py-1.5 text-xs font-medium text-[#555977] hover:text-[#141a4a]"
                                    >
                                      <Archive className="h-3.5 w-3.5" /> Archive
                                    </button>
                                  )}
                                </div>

                                {filteredRequests.length > 1 && (
                                  <button
                                    type="button"
                                    onClick={() => handleCycleCard(1)}
                                    className="inline-flex items-center gap-1 rounded-xl bg-[#f4f2eb] px-3.5 py-1.5 text-xs font-semibold text-[#141a4a] hover:bg-[#eae6d9]"
                                  >
                                    Next Card <ChevronRight className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                  </div>

                  {/* Quick Jump Deck Strip */}
                  {filteredRequests.length > 1 && (
                    <div className="mx-auto flex max-w-2xl flex-wrap justify-center gap-2 pt-2">
                      {filteredRequests.map((req, idx) => (
                        <button
                          key={req.requestId}
                          type="button"
                          onClick={() => setStackIndex(idx)}
                          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                            idx === safeStackIndex
                              ? 'border-[#141a4a] bg-[#141a4a] text-[#f7d23a]'
                              : 'border-[#dcd8cc] bg-white text-[#141a4a] hover:border-[#141a4a]/50'
                          }`}
                        >
                          {req.status === 'new' && (
                            <span className="h-2 w-2 rounded-full bg-emerald-400" />
                          )}
                          <span>{req.clientName}</span>
                          <span className="opacity-70">· {req.roomType}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Inline Photo Lightbox inside Business Portal */}
      {zoomedPhoto && (
        <div
          className="fixed inset-0 z-[170] flex items-center justify-center bg-black/85 p-4"
          onClick={() => setZoomedPhoto(null)}
        >
          <div
            className="relative max-h-[90vh] max-w-3xl overflow-hidden rounded-3xl bg-white p-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={zoomedPhoto.dataUrl}
              alt={zoomedPhoto.areaLabel}
              className="max-h-[78vh] w-auto rounded-2xl object-contain"
            />
            <div className="mt-2 flex items-center justify-between px-2 text-xs font-semibold text-[#141a4a]">
              <span>{zoomedPhoto.areaLabel}</span>
              <button
                type="button"
                onClick={() => setZoomedPhoto(null)}
                className="rounded-lg bg-[#141a4a] px-3 py-1 text-white"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const GoogleMark: React.FC = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true">
    <path
      fill="#EA4335"
      d="M12 10.2v3.9h5.5c-.2 1.3-1.5 3.8-5.5 3.8-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.9 1.5l2.7-2.6C16.9 3.2 14.7 2.2 12 2.2 6.6 2.2 2.2 6.6 2.2 12s4.4 9.8 9.8 9.8c5.7 0 9.4-4 9.4-9.6 0-.6-.1-1.1-.2-1.6H12z"
    />
  </svg>
);
