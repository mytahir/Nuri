import React, { useCallback, useEffect, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  BellRing,
  CheckCircle2,
  ChevronRight,
  Edit3,
  ExternalLink,
  Loader2,
  Lock,
  MapPin,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Star,
  Store,
  Trash2,
} from 'lucide-react';
import {
  CapturedScanPhoto,
  RegisteredBusiness,
  ROOM_TYPES,
  RoomType,
  SpaceScanRecord,
  UnitSystem,
} from '../types/spaceScan';
import { formatArea, formatDimension } from '../services/depthAndVisionService';
import { listRegisteredBusinesses } from '../services/firebaseService';
import {
  checkFcmSupport,
  enableFcmNotifications,
  getBrowserNotificationPermission,
  isEmbeddedIframeContext,
  syncExistingFcmTokenSilently,
} from '../services/fcmService';
import {
  formatSpaceProductLine,
  getSpaceNeedOptions,
  ROOM_TYPE_ICONS,
} from '../constants/spaceCategories';
import { SpaceFloorPlanSvg } from './SpaceFloorPlanSvg';

interface ScanResultsPageProps {
  scan: SpaceScanRecord;
  photos: CapturedScanPhoto[];
  unit: UnitSystem;
  onChangeUnit: (u: UnitSystem) => void;
  onChangeRoomType: (rt: RoomType) => void;
  onChangeSelectedSpaceOption: (option: string) => void;
  user: User | null;
  onSignIn: () => void | Promise<void>;
  onSaveToAccount: () => Promise<void>;
  onEditMeasurements: () => void;
  onDeleteScan: () => Promise<void>;
  onSubmitQuotation: (
    productLine: string,
    notes: string,
    consentChecked: boolean,
    selectedBusiness: RegisteredBusiness | null
  ) => Promise<void>;
  isSaving: boolean;
  quotationSubmittedId: string | null;
  quotationPushNote?: string | null;
}

export const ScanResultsPage: React.FC<ScanResultsPageProps> = ({
  scan,
  photos,
  unit,
  onChangeUnit,
  onChangeRoomType,
  onChangeSelectedSpaceOption,
  user,
  onSignIn,
  onSaveToAccount,
  onEditMeasurements,
  onDeleteScan,
  onSubmitQuotation,
  isSaving,
  quotationSubmittedId,
  quotationPushNote,
}) => {
  const selectionPanelRef = useRef<HTMLDivElement | null>(null);

  const needOptions = getSpaceNeedOptions(scan.roomType);
  const activeNeed =
    needOptions.find(
      (opt) =>
        scan.selectedSpaceOption === opt.id ||
        scan.selectedSpaceOption === opt.label ||
        scan.selectedSpaceOption === `${scan.roomType} · ${opt.label}`
    ) || needOptions[0];

  const selectedProductLine = formatSpaceProductLine(scan.roomType, activeNeed?.label);

  const [stores, setStores] = useState<RegisteredBusiness[]>([]);
  const [storeRatingFilter, setStoreRatingFilter] = useState<'top' | '4plus' | '3plus' | 'all'>('top');
  const [loadingStores, setLoadingStores] = useState(false);
  const [selectedBusinessId, setSelectedBusinessId] = useState<string | null>(null);
  const [quoteNotes, setQuoteNotes] = useState('');
  const [vendorConsent, setVendorConsent] = useState<boolean>(scan.vendorShareConsent || false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pushSupported, setPushSupported] = useState(true);
  const [pushPermission, setPushPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    getBrowserNotificationPermission()
  );
  const [pushActive, setPushActive] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [customerPushMsg, setCustomerPushMsg] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    void checkFcmSupport().then((supported) => {
      if (mounted) {
        setPushSupported(supported);
        setPushPermission(getBrowserNotificationPermission());
      }
    });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (!user) {
      setPushActive(false);
      return;
    }
    let cancelled = false;
    void syncExistingFcmTokenSilently(user, 'client').then((res) => {
      if (!cancelled) {
        setPushPermission(getBrowserNotificationPermission());
        setPushActive(res.active);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [user]);

  const handleEnableCustomerPush = async () => {
    if (!user) return;
    setPushBusy(true);
    setCustomerPushMsg(null);
    try {
      const res = await enableFcmNotifications(user, 'client', { promptUser: true });
      setPushPermission(res.permission);
      if (res.ok) {
        setPushActive(true);
        setCustomerPushMsg('Push alerts active! You will be notified as soon as the store quotes.');
      } else {
        setPushActive(false);
        setCustomerPushMsg(res.reason || 'Could not enable push alerts on this browser.');
      }
    } finally {
      setPushBusy(false);
    }
  };

  const loadStores = useCallback(async () => {
    if (!user) {
      setStores([]);
      return;
    }
    setLoadingStores(true);
    try {
      const list = await listRegisteredBusinesses();
      setStores(list);
      setSelectedBusinessId((prev) => {
        if (prev && list.some((s) => s.businessId === prev)) return prev;
        return list.length > 0 ? list[0].businessId : null;
      });
    } catch {
      setStores([]);
    } finally {
      setLoadingStores(false);
    }
  }, [user]);

  useEffect(() => {
    loadStores();
    const onUpdated = () => {
      loadStores();
    };
    window.addEventListener('nuur:businesses-updated', onUpdated);
    return () => window.removeEventListener('nuur:businesses-updated', onUpdated);
  }, [loadStores]);

  const displayedStores = React.useMemo(() => {
    const filtered = stores.filter((s) => {
      const avg = s.averageRating || 0;
      const cnt = s.ratingCount || 0;
      if (storeRatingFilter === '4plus') return cnt > 0 && avg >= 4;
      if (storeRatingFilter === '3plus') return cnt > 0 && avg >= 3;
      return true;
    });
    if (storeRatingFilter === 'all') {
      return [...filtered].sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
    }
    return [...filtered].sort((a, b) => {
      const scoreDiff = (b.averageRating || 0) - (a.averageRating || 0);
      if (scoreDiff !== 0) return scoreDiff;
      const countDiff = (b.ratingCount || 0) - (a.ratingCount || 0);
      if (countDiff !== 0) return countDiff;
      return (b.updatedAt || '').localeCompare(a.updatedAt || '');
    });
  }, [stores, storeRatingFilter]);

  const selectedBusiness =
    stores.find((s) => s.businessId === selectedBusinessId) || null;

  const scanDateLabel = new Date(scan.updatedAt || scan.createdAt).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  const handleSelectRoomType = (nextRoom: RoomType) => {
    onChangeRoomType(nextRoom);
    const defaultNeed = getSpaceNeedOptions(nextRoom)[0];
    if (defaultNeed) {
      onChangeSelectedSpaceOption(formatSpaceProductLine(nextRoom, defaultNeed.label));
    }
  };

  const handleContinueToSelection = () => {
    loadStores();
    selectionPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleQuoteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!vendorConsent) {
      setQuoteError(
        'Please check the consent box below before sharing your photos and measurements.'
      );
      return;
    }
    if (stores.length > 0 && !selectedBusiness) {
      setQuoteError('Please choose a store from Registered Stores.');
      return;
    }
    setQuoteError(null);
    try {
      await onSubmitQuotation(selectedProductLine, quoteNotes, true, selectedBusiness);
    } catch (err) {
      setQuoteError(err instanceof Error ? err.message : 'Unable to send request. Please retry.');
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-5 pb-10">
      {/* Minimal Results Hero Banner */}
      <div className="rounded-3xl bg-[#141a4a] p-6 text-white shadow-lg sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#f7d23a] px-3 py-1 text-xs font-semibold text-[#141a4a]">
              <CheckCircle2 className="h-3.5 w-3.5" /> {selectedProductLine}
            </span>
            <h1 className="mt-3 text-2xl font-semibold tracking-tight sm:text-3xl">
              Your Space Has Been Scanned!
            </h1>
            <p className="mt-1 text-xs text-white/75">{scanDateLabel}</p>
          </div>

          <div className="inline-flex rounded-xl border border-white/20 bg-white/10 p-1">
            <button
              type="button"
              onClick={() => onChangeUnit('m')}
              className={`rounded-lg px-3 py-1 text-xs font-semibold ${
                unit === 'm' ? 'bg-[#f7d23a] text-[#141a4a]' : 'text-white'
              }`}
            >
              m
            </button>
            <button
              type="button"
              onClick={() => onChangeUnit('cm')}
              className={`rounded-lg px-3 py-1 text-xs font-semibold ${
                unit === 'cm' ? 'bg-[#f7d23a] text-[#141a4a]' : 'text-white'
              }`}
            >
              cm
            </button>
          </div>
        </div>

        {/* Clean 4 Key Dimensions */}
        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-2xl bg-white/10 p-3.5">
            <div className="text-[11px] text-white/70">Length</div>
            <div className="mt-1 text-xl font-semibold">
              {formatDimension(scan.measurements.lengthM, unit)}
            </div>
          </div>
          <div className="rounded-2xl bg-white/10 p-3.5">
            <div className="text-[11px] text-white/70">Width</div>
            <div className="mt-1 text-xl font-semibold">
              {formatDimension(scan.measurements.widthM, unit)}
            </div>
          </div>
          <div className="rounded-2xl bg-white/10 p-3.5">
            <div className="text-[11px] text-white/70">Ceiling</div>
            <div className="mt-1 text-xl font-semibold">
              {formatDimension(scan.measurements.ceilingHeightM, unit)}
            </div>
          </div>
          <div className="rounded-2xl bg-[#f7d23a] p-3.5 text-[#141a4a]">
            <div className="text-[11px] font-medium text-[#141a4a]/80">Floor Area</div>
            <div className="mt-1 text-xl font-semibold">
              {formatArea(scan.measurements.floorAreaSqM)}
            </div>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={onEditMeasurements}
            className="inline-flex flex-1 items-center justify-center gap-2 rounded-2xl border border-white/30 bg-white/10 px-5 py-3 text-xs font-semibold tracking-wide text-white transition hover:bg-white/20 sm:flex-none"
          >
            <Edit3 className="h-4 w-4" />
            EDIT SIZE
          </button>

          <button
            type="button"
            onClick={handleContinueToSelection}
            className="inline-flex flex-1 items-center justify-center gap-2 rounded-2xl bg-[#f7d23a] px-6 py-3 text-xs font-semibold tracking-wide text-[#141a4a] shadow-md transition hover:bg-[#eab32e]"
          >
            CHOOSE WHAT YOU NEED & STORE
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Step 1 & 2: Space Type + Tailored Sub-Category Picker (with Icons) + Registered Stores */}
      <div
        ref={selectionPanelRef}
        className="rounded-3xl border border-[#e3dfd3] bg-white p-5 shadow-sm sm:p-6"
      >
        <div>
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#3a49c9]">
            <Sparkles className="h-3.5 w-3.5" /> 1. Choose Space Type
          </span>
          <div className="mt-3 flex flex-wrap gap-2">
            {ROOM_TYPES.map((rt) => {
              const Icon = ROOM_TYPE_ICONS[rt];
              const active = scan.roomType === rt;
              return (
                <button
                  key={rt}
                  type="button"
                  onClick={() => handleSelectRoomType(rt)}
                  className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                    active
                      ? 'border-[#141a4a] bg-[#141a4a] text-[#f7d23a] shadow-sm'
                      : 'border-[#dcd8cc] bg-[#faf8f2] text-[#141a4a] hover:border-[#141a4a]/40'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{rt}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Dynamic Sub-Categories with Icons for Selected Space */}
        <div className="mt-5 border-t border-[#eeece5] pt-5">
          <h2 className="text-sm font-semibold text-[#141a4a]">
            2. What do you want for this {scan.roomType}?
          </h2>
          <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            {needOptions.map((opt) => {
              const NeedIcon = opt.icon;
              const isSelected = activeNeed?.id === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() =>
                    onChangeSelectedSpaceOption(formatSpaceProductLine(scan.roomType, opt.label))
                  }
                  className={`flex items-start gap-2.5 rounded-2xl border p-3.5 text-left transition ${
                    isSelected
                      ? 'border-[#141a4a] bg-[#f4f2eb] ring-2 ring-[#141a4a]/15'
                      : 'border-[#e3dfd3] bg-white hover:border-[#141a4a]/40'
                  }`}
                >
                  <div
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                      isSelected ? 'bg-[#141a4a] text-[#f7d23a]' : 'bg-[#f4f2eb] text-[#141a4a]'
                    }`}
                  >
                    <NeedIcon className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold text-[#141a4a]">{opt.label}</div>
                    <div className="mt-0.5 truncate text-[11px] text-[#555977]">{opt.hint}</div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Step 3: Choose a Store from Registered Stores */}
        <div className="mt-6 border-t border-[#eeece5] pt-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-semibold text-[#141a4a]">
                <Store className="h-4 w-4 text-[#141a4a]" />
                3. Select a Registered Store
              </h3>
              <p className="mt-0.5 text-xs text-[#555977]">
                Send your {scan.roomType} scan &amp; selection ({activeNeed?.label}) to a registered store.
              </p>
            </div>
            {user && (
              <button
                type="button"
                onClick={loadStores}
                disabled={loadingStores}
                className="inline-flex items-center gap-1 rounded-xl border border-[#dcd8cc] bg-[#faf8f2] px-3 py-1.5 text-xs font-semibold text-[#141a4a] hover:bg-[#f4f2eb]"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingStores ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            )}
          </div>

          {!user ? (
            <div className="mt-3 rounded-2xl border border-[#dcd8cc] bg-[#faf8f2] p-4">
              <p className="text-xs text-[#141a4a]">
                Sign in with your <strong>noor-smart Customer</strong> Google account to browse Registered Stores and send your request.
              </p>
              <button
                type="button"
                onClick={() => onSignIn()}
                className="mt-3 rounded-xl bg-[#141a4a] px-4 py-2 text-xs font-semibold text-[#f7d23a]"
              >
                Sign in with Google
              </button>
            </div>
          ) : loadingStores ? (
            <div className="mt-3 rounded-2xl border border-[#e3dfd3] bg-[#faf8f2] p-4 text-xs text-[#555977]">
              Loading Registered Stores…
            </div>
          ) : stores.length === 0 ? (
            <div className="mt-3 rounded-2xl border border-dashed border-[#cbc5b6] bg-[#faf8f2] p-4 text-xs text-[#555977]">
              No external stores registered yet. You can still submit your request below.
            </div>
          ) : (
            <div className="mt-3 space-y-3">
              {/* Rating Filter / Sort Controls */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#eeece5] bg-[#faf8f2] px-3 py-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#141a4a]">
                  <Star className="h-3.5 w-3.5 fill-[#eab32e] text-[#eab32e]" />
                  Filter by Customer Rating:
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      { id: 'top', label: 'Highest Rated' },
                      { id: '4plus', label: '4★ & Up' },
                      { id: '3plus', label: '3★ & Up' },
                      { id: 'all', label: 'All Stores' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setStoreRatingFilter(opt.id)}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                        storeRatingFilter === opt.id
                          ? 'bg-[#141a4a] text-[#f7d23a]'
                          : 'bg-white text-[#555977] hover:text-[#141a4a]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {displayedStores.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[#cbc5b6] bg-[#faf8f2] p-4 text-xs text-[#555977]">
                  No stores match this rating filter yet.{' '}
                  <button
                    type="button"
                    onClick={() => setStoreRatingFilter('top')}
                    className="font-semibold text-[#141a4a] underline"
                  >
                    Show all stores
                  </button>
                </div>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  {displayedStores.map((store) => {
                    const active = selectedBusinessId === store.businessId;
                    const ratingCount = store.ratingCount || 0;
                    const avgRating = store.averageRating || 0;
                    const topReview = store.recentReviews?.find((r) => r.review && r.review.trim().length > 0);
                    return (
                      <button
                        key={store.businessId}
                        type="button"
                        onClick={() => setSelectedBusinessId(store.businessId)}
                        className={`flex flex-col justify-between rounded-2xl border p-4 text-left transition ${
                          active
                            ? 'border-[#141a4a] bg-[#f4f2eb] ring-2 ring-[#141a4a]/20'
                            : 'border-[#dcd8cc] bg-white hover:border-[#141a4a]/40'
                        }`}
                      >
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-sm font-semibold text-[#141a4a]">
                              {store.businessName}
                            </span>
                            <span className="shrink-0 rounded-md bg-[#141a4a] px-2 py-0.5 text-[10px] font-semibold text-[#f7d23a]">
                              {store.category}
                            </span>
                          </div>

                          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs font-medium text-[#555977]">
                            <span className="inline-flex items-center gap-1">
                              <MapPin className="h-3.5 w-3.5 text-[#9a6b06]" />
                              {store.city}
                            </span>
                            <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-[#141a4a]">
                              <Star
                                className={`h-3 w-3 ${
                                  ratingCount > 0
                                    ? 'fill-[#eab32e] text-[#eab32e]'
                                    : 'text-[#9ca3af]'
                                }`}
                              />
                              {ratingCount > 0
                                ? `${avgRating.toFixed(1)} (${ratingCount} ${
                                    ratingCount === 1 ? 'rating' : 'ratings'
                                  })`
                                : 'New · No ratings yet'}
                            </span>
                          </div>

                          {store.description && (
                            <p className="mt-1.5 line-clamp-2 text-[11px] text-[#555977]">
                              {store.description}
                            </p>
                          )}
                        </div>

                        {topReview && (
                          <div className="mt-2.5 rounded-lg border border-[#eeece5] bg-[#faf8f2] px-2.5 py-1.5 text-[10px] italic text-[#555977]">
                            &ldquo;{topReview.review}&rdquo; — {topReview.customerName}
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Privacy-Gated Quotation Request */}
        <form
          onSubmit={handleQuoteSubmit}
          className="mt-5 space-y-3 rounded-2xl border border-[#e3dfd3] bg-[#faf8f2] p-4"
        >
          <div className="flex items-center gap-2 text-xs font-semibold text-[#141a4a]">
            <Lock className="h-4 w-4 text-[#141a4a]" />
            Photos &amp; dimensions stay private unless you submit this request
          </div>

          <textarea
            rows={2}
            placeholder="Optional notes, colors, style, or delivery timing..."
            value={quoteNotes}
            onChange={(e) => setQuoteNotes(e.target.value)}
            className="w-full rounded-xl border border-[#dcd8cc] bg-white p-3 text-xs text-[#141a4a] outline-none focus:border-[#141a4a]"
          />

          <label className="flex cursor-pointer items-start gap-2.5 text-xs text-[#141a4a]">
            <input
              type="checkbox"
              checked={vendorConsent}
              onChange={(e) => setVendorConsent(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[#141a4a]"
            />
            <span>
              I agree to share these scan photos &amp; measurements with{' '}
              <strong>{selectedBusiness ? selectedBusiness.businessName : 'noor-smart space specialists'}</strong>.
            </span>
          </label>

          {quoteError && <p className="text-xs font-medium text-red-600">{quoteError}</p>}

          {quotationSubmittedId ? (
            <div className="space-y-2.5 rounded-xl bg-emerald-50 p-3.5 text-xs text-emerald-900">
              <div className="font-semibold">
                {selectedBusiness
                  ? `Request sent to ${selectedBusiness.businessName}!`
                  : 'Request submitted and saved.'}{' '}
                Reference: {quotationSubmittedId}
              </div>
              {quotationPushNote && (
                <div className="text-[11px] font-medium text-emerald-800">{quotationPushNote}</div>
              )}
              {user && !pushActive && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-white px-3 py-2 text-[#141a4a]">
                  <span className="text-[11px] font-medium text-[#555977]">
                    {!pushSupported
                      ? 'Push alerts are not supported in this browser.'
                      : isEmbeddedIframeContext()
                        ? 'Open in a full browser tab to enable instant push alerts when this store replies.'
                        : pushPermission === 'denied'
                          ? 'Notifications are blocked in your browser settings.'
                          : 'Get an instant push notification when the store sends your AI room quote:'}
                  </span>
                  {isEmbeddedIframeContext() && typeof window !== 'undefined' ? (
                    <a
                      href={window.location.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg bg-[#141a4a] px-3 py-1.5 text-[11px] font-semibold text-[#f7d23a] hover:bg-[#232c75]"
                    >
                      <ExternalLink className="h-3 w-3" />
                      Open Full Tab
                    </a>
                  ) : pushSupported && pushPermission !== 'denied' ? (
                    <button
                      type="button"
                      disabled={pushBusy}
                      onClick={handleEnableCustomerPush}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#141a4a] px-3 py-1.5 text-[11px] font-semibold text-[#f7d23a] hover:bg-[#232c75] disabled:opacity-50"
                    >
                      {pushBusy ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <BellRing className="h-3 w-3" />
                      )}
                      {pushBusy ? 'Enabling…' : 'Enable Push Alerts for Store Quotes'}
                    </button>
                  ) : null}
                </div>
              )}
              {pushActive && (
                <div className="text-[11px] font-semibold text-emerald-700">
                  Your device push alerts are active — we&apos;ll notify you when the store sends your quote.
                </div>
              )}
              {customerPushMsg && (
                <div className="text-[11px] font-medium text-[#3a49c9]">{customerPushMsg}</div>
              )}
            </div>
          ) : !user ? (
            <button
              type="button"
              onClick={() => onSignIn()}
              className="rounded-xl bg-[#141a4a] px-4 py-2.5 text-xs font-semibold text-white"
            >
              Sign in with Google to Send
            </button>
          ) : (
            <button
              type="submit"
              disabled={isSaving}
              className="rounded-xl bg-[#141a4a] px-5 py-2.5 text-xs font-semibold text-[#f7d23a] hover:bg-[#232c75] disabled:opacity-50"
            >
              {isSaving
                ? 'Sending…'
                : selectedBusiness
                  ? `Send Request to ${selectedBusiness.businessName}`
                  : 'Submit Request'}
            </button>
          )}
        </form>
      </div>

      {/* Minimal 2D Floor Plan & Room Photographs (No Wall Measurements or Detected Features) */}
      <div className="grid gap-5 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <SpaceFloorPlanSvg measurements={scan.measurements} unit={unit} roomType={scan.roomType} />
        </div>

        <div className="rounded-2xl border border-[#e3dfd3] bg-white p-4 shadow-sm lg:col-span-5">
          <h3 className="mb-3 text-sm font-semibold text-[#141a4a]">
            Captured Photos ({photos.length})
          </h3>
          {photos.length === 0 ? (
            <p className="text-xs text-[#555977]">No photos attached.</p>
          ) : (
            <div className="grid grid-cols-2 gap-2.5">
              {photos.map((p, idx) => (
                <div key={p.photoId} className="overflow-hidden rounded-xl border border-[#e3dfd3] bg-[#faf8f2]">
                  <img src={p.dataUrl} alt={`Room capture ${idx + 1}`} className="h-24 w-full object-cover" />
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Customer Account Persistence & Delete */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#e3dfd3] bg-white p-4 shadow-sm">
        <div className="flex items-center gap-2 text-xs text-[#555977]">
          <ShieldCheck className="h-4 w-4 text-emerald-600" />
          {user ? `Saved under ${user.email || user.uid}` : 'Sign in to save this space scan.'}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!user ? (
            <button
              type="button"
              onClick={() => onSignIn()}
              className="rounded-xl bg-[#141a4a] px-4 py-2 text-xs font-semibold text-white"
            >
              Sign In &amp; Save
            </button>
          ) : (
            <button
              type="button"
              disabled={isSaving}
              onClick={onSaveToAccount}
              className="rounded-xl border border-[#141a4a] px-4 py-2 text-xs font-semibold text-[#141a4a] hover:bg-[#faf8f2]"
            >
              {isSaving ? 'Saving…' : 'Save Scan'}
            </button>
          )}

          {!confirmDelete ? (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="inline-flex items-center gap-1 rounded-xl border border-red-200 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50"
            >
              <Trash2 className="h-3.5 w-3.5" /> Delete
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onDeleteScan}
                className="rounded-xl bg-red-600 px-3 py-2 text-xs font-semibold text-white"
              >
                Confirm Delete
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="rounded-xl border border-[#dcd8cc] px-3 py-2 text-xs font-medium text-[#555977]"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
