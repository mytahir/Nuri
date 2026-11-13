import React from 'react';
import { User } from 'firebase/auth';
import { FolderOpen, LogIn, LogOut, Trash2 } from 'lucide-react';
import { SpaceScanRecord } from '../types/spaceScan';
import { formatArea } from '../services/depthAndVisionService';

interface SavedScansPanelProps {
  user: User | null;
  scans: SpaceScanRecord[];
  loading: boolean;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onOpenScan: (scan: SpaceScanRecord) => void;
  onDeleteScan: (scanId: string) => Promise<void>;
  onStartNewScan: () => void;
}

export const SavedScansPanel: React.FC<SavedScansPanelProps> = ({
  user,
  scans,
  loading,
  onSignIn,
  onSignOut,
  onOpenScan,
  onDeleteScan,
  onStartNewScan,
}) => {
  return (
    <div className="mx-auto max-w-4xl space-y-5 pb-8">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#e3dfd3] bg-white p-5 shadow-sm">
        <div>
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#3a49c9]">
            <FolderOpen className="h-3.5 w-3.5" /> Customer Space Library
          </span>
          <h2 className="mt-1 text-2xl font-semibold text-[#141a4a]">Saved Room Scans</h2>
          <p className="text-xs text-[#555977]">
            Access, edit, or delete previously scanned spaces saved privately to your account.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onStartNewScan}
            className="rounded-xl bg-[#f7d23a] px-4 py-2.5 text-xs font-semibold text-[#141a4a] hover:bg-[#eab32e]"
          >
            + New Space Scan
          </button>

          {user ? (
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#dcd8cc] bg-[#faf8f2] px-3.5 py-2.5 text-xs font-semibold text-[#141a4a]"
            >
              <LogOut className="h-3.5 w-3.5" /> Sign Out ({user.email || 'Account'})
            </button>
          ) : (
            <button
              type="button"
              onClick={onSignIn}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#141a4a] px-4 py-2.5 text-xs font-semibold text-white"
            >
              <LogIn className="h-3.5 w-3.5" /> Sign in with Google
            </button>
          )}
        </div>
      </div>

      {!user ? (
        <div className="rounded-2xl border border-[#e3dfd3] bg-white p-8 text-center shadow-sm">
          <p className="text-sm font-medium text-[#141a4a]">
            Sign in with Google to view your saved room scans across sessions and devices.
          </p>
          <button
            type="button"
            onClick={onSignIn}
            className="mt-4 inline-flex items-center gap-2 rounded-xl bg-[#141a4a] px-5 py-2.5 text-xs font-semibold text-white"
          >
            <LogIn className="h-4 w-4" /> Sign in with Google
          </button>
        </div>
      ) : loading ? (
        <div className="rounded-2xl border border-[#e3dfd3] bg-white p-8 text-center text-sm text-[#555977]">
          Loading your saved scans…
        </div>
      ) : scans.length === 0 ? (
        <div className="rounded-2xl border border-[#e3dfd3] bg-white p-8 text-center shadow-sm">
          <p className="text-sm font-medium text-[#141a4a]">No saved room scans yet.</p>
          <p className="mt-1 text-xs text-[#555977]">
            Scan any room using the Smart Camera to save measurements and 2D layouts here.
          </p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {scans.map((scan) => (
            <div
              key={scan.scanId}
              className="flex flex-col justify-between rounded-2xl border border-[#e3dfd3] bg-white p-5 shadow-sm"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded-lg bg-[#141a4a] px-2.5 py-1 text-xs font-semibold text-white">
                    {scan.roomType}
                  </span>
                  <span className="text-[11px] font-medium text-[#555977]">
                    {new Date(scan.updatedAt).toLocaleDateString()}
                  </span>
                </div>

                <div className="mt-3 text-xl font-semibold text-[#141a4a]">
                  {formatArea(scan.measurements.floorAreaSqM)}
                </div>
                <div className="text-xs text-[#555977]">
                  {scan.measurements.lengthM.toFixed(2)} m × {scan.measurements.widthM.toFixed(2)} m · Ceiling{' '}
                  {scan.measurements.ceilingHeightM.toFixed(2)} m
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5 text-[11px]">
                  <span className="rounded bg-[#f4f2eb] px-2 py-0.5 font-medium text-[#141a4a]">
                    {scan.photoCount} photos
                  </span>
                  <span className="rounded bg-[#f4f2eb] px-2 py-0.5 font-medium text-[#141a4a]">
                    Confidence {scan.measurements.confidencePercent}%
                  </span>
                  <span
                    className={`rounded px-2 py-0.5 font-semibold ${
                      scan.confirmationStatus === 'confirmed'
                        ? 'bg-emerald-50 text-emerald-800'
                        : 'bg-amber-50 text-amber-800'
                    }`}
                  >
                    {scan.confirmationStatus === 'confirmed' ? 'Verified' : 'Draft'}
                  </span>
                </div>
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-[#eeece5] pt-3">
                <button
                  type="button"
                  onClick={() => onOpenScan(scan)}
                  className="rounded-xl bg-[#141a4a] px-4 py-2 text-xs font-semibold text-white hover:bg-[#232c75]"
                >
                  Open Scan & Results
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteScan(scan.scanId)}
                  aria-label="Delete saved scan"
                  className="inline-flex items-center gap-1 rounded-xl px-3 py-2 text-xs font-medium text-red-600 hover:bg-red-50"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
