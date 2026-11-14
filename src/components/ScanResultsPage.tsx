import React, { useCallback, useEffect, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  CheckCircle2,
  ChevronRight,
  Edit3,
  Lock,
  MapPin,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Store,
  Trash2,
} from 'lucide-react';
import {
  CapturedScanPhoto,
  RegisteredBusiness,
  SpaceScanRecord,
  UnitSystem,
} from '../types/spaceScan';
import { formatArea, formatDimension } from '../services/depthAndVisionService';
import { listRegisteredBusinesses } from '../services/firebaseService';
import { SpaceFloorPlanSvg } from './SpaceFloorPlanSvg';

interface ScanResultsPageProps {
  scan: SpaceScanRecord;
  photos: CapturedScanPhoto[];
  unit: UnitSystem;
  onChangeUnit: (u: UnitSystem) => void;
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
}

interface SpacePackageOption {
  id: string;
  brand: string;
  title: string;
  footprintM: string;
  summary: string;
  priceLabel: string;
}

export const ScanResultsPage: React.FC<ScanResultsPageProps> = ({
  scan,
  photos,
  unit,
  onChangeUnit,
  user,
  onSignIn,
  onSaveToAccount,
  onEditMeasurements,
  onDeleteScan,
  onSubmitQuotation,
  isSaving,
  quotationSubmittedId,
}) => {
  const [showSpaceSelection, setShowSpaceSelection] = useState(false);
  const selectionPanelRef = useRef<HTMLDivElement | null>(null);

  const isKitchenLike =
    scan.roomType === 'Kitchen' ||
    scan.roomType === 'Commercial kitchen' ||
    scan.roomType === 'Dining room' ||
    scan.roomType === 'Restaurant';

  const recommendations: SpacePackageOption[] = isKitchenLike
    ? [
        {
          id: 'nuur-stack-smart-kitchen',
          brand: 'noor',
          title: 'noor Stack-smart™ Complete Kitchen Fit',
          footprintM: 'Saves 50% cupboard space',
          summary: `Sized cleanly for your ${scan.roomType} (${formatArea(scan.measurements.floorAreaSqM)}), pairing nesting cookware, EverCoat™ grill pans, and compact cabinet storage.`,
          priceLabel: 'From ₦480,000',
        },
        {
          id: 'nuur-pro-modular',
          brand: 'noor PRO',
          title: 'noor PRO Induction & Pantry Architecture',
          footprintM: `Fits ${formatDimension(scan.measurements.availableInstallLengthM, unit)} × ${formatDimension(scan.measurements.availableInstallWidthM, unit)} zone`,
          summary: 'High-capacity thermal induction suite tailored for wide prep counters and family entertaining.',
          priceLabel: 'From ₦810,000',
        },
      ]
    : [
        {
          id: 'sella-modular-living',
          brand: 'sella',
          title: 'sella Stack-smart™ Modular Cushion & Lounge Set',
          footprintM: `Fits ${formatDimension(scan.measurements.availableInstallLengthM, unit)} × ${formatDimension(scan.measurements.availableInstallWidthM, unit)} zone`,
          summary: `Architectural Belgian wool-bouclé modular seating calibrated to your ${formatArea(scan.measurements.floorAreaSqM)} ${scan.roomType}.`,
          priceLabel: 'From ₦360,000',
        },
        {
          id: 'sella-crystal-lighting',
          brand: 'sella',
          title: 'sella Crystal Sconce & Layered Floor Lounge',
          footprintM: `Ceiling ${formatDimension(scan.measurements.ceilingHeightM, unit)} compatible`,
          summary: 'Warm ambient crystal wall lighting paired with stackable floor-to-sofa lounge cushions.',
          priceLabel: 'From ₦720,000',
        },
      ];

  const [selectedOption, setSelectedOption] = useState<string>(
    scan.selectedSpaceOption || recommendations[0].id
  );
  const [stores, setStores] = useState<RegisteredBusiness[]>([]);
  const [loadingStores, setLoadingStores] = useState(false);
  const [selectedBusinessId, setSelectedBusinessId] = useState<string | null>(null);
  const [quoteNotes, setQuoteNotes] = useState('');
  const [vendorConsent, setVendorConsent] = useState<boolean>(scan.vendorShareConsent || false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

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

  const selectedBusiness =
    stores.find((s) => s.businessId === selectedBusinessId) || null;

  const scanDateLabel = new Date(scan.updatedAt || scan.createdAt).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  const handleContinueToSelection = () => {
    setShowSpaceSelection(true);
    loadStores();
    setTimeout(() => {
      selectionPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  const handleQuoteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!vendorConsent) {
      setQuoteError(
        'Please explicitly check the consent box below before sharing your scan photos and measurements.'
      );
      return;
    }
    if (stores.length > 0 && !selectedBusiness) {
      setQuoteError('Please choose a store from Registered Stores or select NOOR Direct Studio.');
      return;
    }
    setQuoteError(null);
    try {
      await onSubmitQuotation(selectedOption, quoteNotes, true, selectedBusiness);
    } catch (err) {
      setQuoteError(err instanceof Error ? err.message : 'Unable to send request. Please retry.');
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-10">
      {/* Results Hero Banner */}
      <div className="rounded-3xl bg-[#141a4a] p-6 text-white shadow-lg sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#f7d23a] px-3 py-1 text-xs font-semibold text-[#141a4a]">
              <CheckCircle2 className="h-3.5 w-3.5" /> Scan Complete · {scan.roomType}
            </span>
            <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">
              Your Space Has Been Scanned!
            </h1>
            <p className="mt-1.5 text-sm text-white/75">
              Scanned on {scanDateLabel} · Confidence: {scan.measurements.confidencePercent}% (
              {scan.measurements.overallConfidence}) · {scan.measurements.methodSummary}
            </p>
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

        {/* Summary Metrics */}
        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-2xl bg-white/10 p-3.5">
            <div className="text-[11px] text-white/70">Room Length</div>
            <div className="mt-1 text-xl font-semibold">
              {formatDimension(scan.measurements.lengthM, unit)}
            </div>
            <div className="mt-0.5 text-[10px] text-[#f7d23a]">
              {scan.measurements.provenance.length}
            </div>
          </div>
          <div className="rounded-2xl bg-white/10 p-3.5">
            <div className="text-[11px] text-white/70">Room Width</div>
            <div className="mt-1 text-xl font-semibold">
              {formatDimension(scan.measurements.widthM, unit)}
            </div>
            <div className="mt-0.5 text-[10px] text-[#f7d23a]">
              {scan.measurements.provenance.width}
            </div>
          </div>
          <div className="rounded-2xl bg-white/10 p-3.5">
            <div className="text-[11px] text-white/70">Ceiling Height</div>
            <div className="mt-1 text-xl font-semibold">
              {formatDimension(scan.measurements.ceilingHeightM, unit)}
            </div>
            <div className="mt-0.5 text-[10px] text-[#f7d23a]">
              {scan.measurements.provenance.ceilingHeight}
            </div>
          </div>
          <div className="rounded-2xl bg-[#f7d23a] p-3.5 text-[#141a4a]">
            <div className="text-[11px] font-medium text-[#141a4a]/80">Total Floor Area</div>
            <div className="mt-1 text-xl font-semibold">
              {formatArea(scan.measurements.floorAreaSqM)}
            </div>
            <div className="mt-0.5 text-[10px] font-semibold">
              {scan.measurements.provenance.floorArea}
            </div>
          </div>
        </div>

        {/* Prominent Two Primary Buttons */}
        <div className="mt-6 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={onEditMeasurements}
            className="inline-flex flex-1 items-center justify-center gap-2 rounded-2xl border border-white/30 bg-white/10 px-5 py-3.5 text-sm font-semibold tracking-wide text-white transition hover:bg-white/20 sm:flex-none"
          >
            <Edit3 className="h-4 w-4" />
            EDIT MEASUREMENTS
          </button>

          <button
            type="button"
            onClick={handleContinueToSelection}
            className="inline-flex flex-1 items-center justify-center gap-2 rounded-2xl bg-[#f7d23a] px-6 py-3.5 text-sm font-semibold tracking-wide text-[#141a4a] shadow-md transition hover:bg-[#eab32e]"
          >
            CONTINUE TO SPACE SELECTION
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Space Selection, Registered Stores Picker & Consented Quotation Flow */}
      {showSpaceSelection && (
        <div
          ref={selectionPanelRef}
          className="rounded-3xl border-2 border-[#141a4a] bg-white p-6 shadow-md"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#3a49c9]">
                <Sparkles className="h-3.5 w-3.5" /> Tailored for {scan.roomType} ·{' '}
                {formatArea(scan.measurements.floorAreaSqM)}
              </span>
              <h2 className="mt-1 text-xl font-semibold text-[#141a4a]">
                1. Select Your NOOR / SELLA Space Configuration
              </h2>
            </div>
          </div>

          <div className="mt-4 grid gap-4 md:grid-cols-2">
            {recommendations.map((opt) => {
              const active = selectedOption === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSelectedOption(opt.id)}
                  className={`rounded-2xl border p-4 text-left transition ${
                    active
                      ? 'border-[#141a4a] bg-[#f4f2eb] ring-2 ring-[#141a4a]/15'
                      : 'border-[#e3dfd3] bg-white hover:border-[#141a4a]/40'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="rounded-md bg-[#141a4a] px-2 py-0.5 text-[10px] font-semibold uppercase text-white">
                      {opt.brand}
                    </span>
                    <span className="text-sm font-semibold text-[#141a4a]">{opt.priceLabel}</span>
                  </div>
                  <div className="mt-2.5 text-base font-semibold text-[#141a4a]">{opt.title}</div>
                  <div className="mt-1 text-xs font-medium text-[#9a6b06]">{opt.footprintM}</div>
                  <p className="mt-2 text-xs leading-relaxed text-[#555977]">{opt.summary}</p>
                </button>
              );
            })}
          </div>

          {/* Step 2: Select from Registered Stores */}
          <div className="mt-6 border-t border-[#eeece5] pt-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="flex items-center gap-2 text-base font-semibold text-[#141a4a]">
                  <Store className="h-4 w-4 text-[#141a4a]" />
                  2. Choose a Store from Registered Stores
                </h3>
                <p className="mt-0.5 text-xs text-[#555977]">
                  Select a registered noor Business store to receive your room scan photos & dimensions as a request card.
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
                  Refresh Stores
                </button>
              )}
            </div>

            {!user ? (
              <div className="mt-3 rounded-2xl border border-[#dcd8cc] bg-[#faf8f2] p-4">
                <p className="text-xs text-[#141a4a]">
                  Sign in with your <strong>noor Customer</strong> Google account to browse active Registered Stores and send your space request.
                </p>
                <button
                  type="button"
                  onClick={() => onSignIn()}
                  className="mt-3 rounded-xl bg-[#141a4a] px-4 py-2 text-xs font-semibold text-[#f7d23a]"
                >
                  Sign in with Google to View Registered Stores
                </button>
              </div>
            ) : loadingStores ? (
              <div className="mt-3 rounded-2xl border border-[#e3dfd3] bg-[#faf8f2] p-4 text-xs text-[#555977]">
                Loading Registered Stores…
              </div>
            ) : stores.length === 0 ? (
              <div className="mt-3 rounded-2xl border border-dashed border-[#cbc5b6] bg-[#faf8f2] p-4 text-xs text-[#555977]">
                No external stores have registered under <strong>noor Business</strong> yet. You can still submit your request directly to NOOR Studio below, or register a store via the top-right Sign In menu.
              </div>
            ) : (
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                {stores.map((store) => {
                  const active = selectedBusinessId === store.businessId;
                  return (
                    <button
                      key={store.businessId}
                      type="button"
                      onClick={() => setSelectedBusinessId(store.businessId)}
                      className={`rounded-2xl border p-4 text-left transition ${
                        active
                          ? 'border-[#141a4a] bg-[#f4f2eb] ring-2 ring-[#141a4a]/20'
                          : 'border-[#dcd8cc] bg-white hover:border-[#141a4a]/40'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-sm font-semibold text-[#141a4a]">
                          {store.businessName}
                        </span>
                        <span className="shrink-0 rounded-md bg-[#141a4a] px-2 py-0.5 text-[10px] font-semibold text-[#f7d23a]">
                          {store.category}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center gap-1 text-xs font-medium text-[#555977]">
                        <MapPin className="h-3.5 w-3.5 text-[#9a6b06]" />
                        {store.city}
                      </div>
                      {store.description && (
                        <p className="mt-1.5 line-clamp-2 text-[11px] leading-relaxed text-[#555977]">
                          {store.description}
                        </p>
                      )}
                    </button>
                  );
                })}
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
              Customer Privacy Guarantee — Photos & measurements stay private unless you submit a quotation request
            </div>

            <textarea
              rows={2}
              placeholder="Optional architectural notes, finish preferences, or delivery timeframe..."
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
                I explicitly consent to share this scan’s room photographs and verified measurements with{' '}
                <strong>{selectedBusiness ? selectedBusiness.businessName : 'NOOR space specialists'}</strong>{' '}
                to prepare my quotation.
              </span>
            </label>

            {quoteError && <p className="text-xs font-medium text-red-600">{quoteError}</p>}

            {quotationSubmittedId ? (
              <div className="rounded-xl bg-emerald-50 p-3 text-xs font-semibold text-emerald-800">
                {selectedBusiness
                  ? `Request sent to ${selectedBusiness.businessName}! They have received a live notification card on their noor Business home stack.`
                  : 'Quotation request submitted and saved to your account.'}{' '}
                Reference: {quotationSubmittedId}
              </div>
            ) : !user ? (
              <button
                type="button"
                onClick={() => onSignIn()}
                className="rounded-xl bg-[#141a4a] px-4 py-2.5 text-xs font-semibold text-white"
              >
                Sign in with Google to Submit Request
              </button>
            ) : (
              <button
                type="submit"
                disabled={isSaving}
                className="rounded-xl bg-[#141a4a] px-5 py-2.5 text-xs font-semibold text-[#f7d23a] hover:bg-[#232c75] disabled:opacity-50"
              >
                {isSaving
                  ? 'Sending Request…'
                  : selectedBusiness
                    ? `Send Request & Scan to ${selectedBusiness.businessName}`
                    : 'Submit Quotation Request'}
              </button>
            )}
          </form>
        </div>
      )}

      {/* 2D Floor Plan & Walls */}
      <div className="grid gap-5 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <SpaceFloorPlanSvg measurements={scan.measurements} unit={unit} roomType={scan.roomType} />
        </div>

        <div className="space-y-4 lg:col-span-5">
          <div className="rounded-2xl border border-[#e3dfd3] bg-white p-4 shadow-sm">
            <h3 className="text-sm font-semibold text-[#141a4a]">Wall Measurements</h3>
            <div className="mt-2.5 space-y-2">
              {scan.measurements.walls.map((w) => (
                <div
                  key={w.id}
                  className="flex items-center justify-between rounded-xl bg-[#faf8f2] px-3 py-2 text-xs"
                >
                  <span className="font-semibold text-[#141a4a]">{w.label}</span>
                  <span className="text-[#555977]">
                    {formatDimension(w.lengthM, unit)} × {formatDimension(w.heightM, unit)}{' '}
                    <span className="ml-1 text-[10px] text-[#9a6b06]">({w.provenance})</span>
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-[#e3dfd3] bg-white p-4 shadow-sm">
            <h3 className="text-sm font-semibold text-[#141a4a]">
              Detected Features ({scan.detectedFeatures.length})
            </h3>
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {scan.detectedFeatures.map((f) => (
                <span
                  key={f.id}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-medium ${
                    f.confident || f.confirmedByCustomer
                      ? 'bg-emerald-50 text-emerald-900'
                      : 'bg-amber-50 text-amber-900'
                  }`}
                >
                  {f.label}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Room Photographs Gallery */}
      <div className="rounded-2xl border border-[#e3dfd3] bg-white p-4 shadow-sm">
        <h3 className="mb-3 text-sm font-semibold text-[#141a4a]">
          Room Photographs ({photos.length})
        </h3>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {photos.map((p) => (
            <div key={p.photoId} className="overflow-hidden rounded-xl border border-[#e3dfd3] bg-[#faf8f2]">
              <img src={p.dataUrl} alt={p.areaLabel} className="h-28 w-full object-cover" />
              <div className="px-2.5 py-1.5 text-[11px] font-semibold text-[#141a4a]">
                {p.areaLabel}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Customer Account Persistence & Privacy Delete Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#e3dfd3] bg-white p-4 shadow-sm">
        <div className="flex items-center gap-2 text-xs text-[#555977]">
          <ShieldCheck className="h-4 w-4 text-emerald-600" />
          {user
            ? `Saved privately under ${user.email || user.uid}`
            : 'Sign in with Google to save this space scan to your customer account.'}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!user ? (
            <button
              type="button"
              onClick={() => onSignIn()}
              className="rounded-xl bg-[#141a4a] px-4 py-2 text-xs font-semibold text-white"
            >
              Sign In & Save Scan
            </button>
          ) : (
            <button
              type="button"
              disabled={isSaving}
              onClick={onSaveToAccount}
              className="rounded-xl border border-[#141a4a] px-4 py-2 text-xs font-semibold text-[#141a4a] hover:bg-[#faf8f2]"
            >
              {isSaving ? 'Saving…' : 'Sync Scan to Account'}
            </button>
          )}

          {!confirmDelete ? (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="inline-flex items-center gap-1 rounded-xl border border-red-200 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50"
            >
              <Trash2 className="h-3.5 w-3.5" /> Delete Scan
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

