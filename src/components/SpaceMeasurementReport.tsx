import React, { useState } from 'react';
import {
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  Ruler,
  Trash2,
} from 'lucide-react';
import {
  CalibrationInfo,
  CapturedScanPhoto,
  ROOM_TYPES,
  RoomMeasurements,
  RoomType,
  UnitSystem,
} from '../types/spaceScan';
import {
  applyCalibrationReference,
  formatArea,
  formatDimension,
  roundM,
} from '../services/depthAndVisionService';
import {
  getSpaceNeedOptions,
  ROOM_TYPE_ICONS,
} from '../constants/spaceCategories';
import { SpaceFloorPlanSvg } from './SpaceFloorPlanSvg';

interface SpaceMeasurementReportProps {
  roomType: RoomType;
  selectedSpaceOption: string | null;
  measurements: RoomMeasurements;
  calibration: CalibrationInfo | null;
  photos: CapturedScanPhoto[];
  unit: UnitSystem;
  onChangeUnit: (u: UnitSystem) => void;
  onChangeRoomType: (rt: RoomType) => void;
  onChangeSelectedSpaceOption: (option: string) => void;
  onUpdateMeasurements: (next: RoomMeasurements, calibration?: CalibrationInfo | null) => void;
  onDeletePhoto: (photoId: string) => void;
  onAddMorePhotos: () => void;
  onRescanRoom: () => void;
  onConfirmAndFinish: () => void;
  isSaving?: boolean;
}

export const SpaceMeasurementReport: React.FC<SpaceMeasurementReportProps> = ({
  roomType,
  selectedSpaceOption,
  measurements,
  calibration,
  photos,
  unit,
  onChangeUnit,
  onChangeRoomType,
  onChangeSelectedSpaceOption,
  onUpdateMeasurements,
  onDeletePhoto,
  onAddMorePhotos,
  onRescanRoom,
  onConfirmAndFinish,
  isSaving,
}) => {
  const [showCalibrator, setShowCalibrator] = useState(false);
  const [calType, setCalType] = useState<CalibrationInfo['referenceType']>('door-width');
  const [calValue, setCalValue] = useState<string>(unit === 'cm' ? '90' : '0.90');
  const [calError, setCalError] = useState<string | null>(null);

  const needOptions = getSpaceNeedOptions(roomType);
  const activeNeed =
    needOptions.find(
      (opt) =>
        selectedSpaceOption === opt.id ||
        selectedSpaceOption === opt.label ||
        selectedSpaceOption === `${roomType} · ${opt.label}`
    ) || needOptions[0];

  const toDisplayNumber = (meters: number) =>
    unit === 'cm' ? Math.round(meters * 100) : Number(meters.toFixed(2));

  const parseInputToMeters = (raw: string): number | null => {
    const num = Number(raw);
    if (!Number.isFinite(num) || num <= 0) return null;
    return unit === 'cm' ? roundM(num / 100) : roundM(num);
  };

  const handleCoreDimensionEdit = (
    field: 'lengthM' | 'widthM' | 'ceilingHeightM',
    raw: string
  ) => {
    const meters = parseInputToMeters(raw);
    if (meters === null) return;

    const next = { ...measurements, provenance: { ...measurements.provenance } };
    next[field] = meters;

    if (field === 'lengthM' || field === 'widthM') {
      next.floorAreaSqM = roundM(next.lengthM * next.widthM);
      next.availableInstallLengthM = roundM(Math.max(0.5, next.lengthM * 0.85));
      next.availableInstallWidthM = roundM(Math.max(0.5, next.widthM * 0.85));
      next.provenance.floorArea = 'Manually Verified';
    }
    if (field === 'lengthM') next.provenance.length = 'Manually Verified';
    if (field === 'widthM') next.provenance.width = 'Manually Verified';
    if (field === 'ceilingHeightM') next.provenance.ceilingHeight = 'Manually Verified';

    next.insufficientDataWarning = null;
    next.confidencePercent = Math.max(next.confidencePercent, 88);
    next.overallConfidence = 'high';
    next.methodSummary = 'Customer Verified Dimensions';
    onUpdateMeasurements(next, calibration);
  };

  const handleApplyCalibration = (e: React.FormEvent) => {
    e.preventDefault();
    const meters = parseInputToMeters(calValue);
    if (!meters || meters < 0.08 || meters > 30) {
      setCalError(
        unit === 'cm'
          ? 'Enter a reference between 8 cm and 3000 cm.'
          : 'Enter a reference between 0.08 m and 30.00 m.'
      );
      return;
    }
    setCalError(null);
    const labelMap: Record<CalibrationInfo['referenceType'], string> = {
      'door-width': 'Door width',
      'wall-length': 'Wall length',
      'floor-tile': 'Floor tile width',
      'object-height': 'Object height',
      custom: 'Custom span',
    };
    const res = applyCalibrationReference(measurements, calType, labelMap[calType], meters);
    onUpdateMeasurements(res.measurements, res.calibration);
    setShowCalibrator(false);
  };

  const handleSelectRoomType = (nextRoom: RoomType) => {
    onChangeRoomType(nextRoom);
    const nextDefault = getSpaceNeedOptions(nextRoom)[0];
    if (nextDefault) {
      onChangeSelectedSpaceOption(`${nextRoom} · ${nextDefault.label}`);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-5 pb-8">
      {/* Compact Header & Units */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#e3dfd3] bg-white p-5 shadow-sm">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-md bg-[#f7d23a]/30 px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wide text-[#141a4a]">
            <Ruler className="h-3.5 w-3.5" /> Quick Space Setup
          </span>
          <h2 className="mt-1.5 text-2xl font-semibold tracking-tight text-[#141a4a]">
            Review Your {roomType}
          </h2>
        </div>

        <div className="inline-flex rounded-xl border border-[#dcd8cc] bg-[#f4f2eb] p-1">
          <button
            type="button"
            onClick={() => onChangeUnit('m')}
            className={`rounded-lg px-3 py-1 text-xs font-semibold transition ${
              unit === 'm' ? 'bg-[#141a4a] text-white' : 'text-[#141a4a] hover:bg-white/60'
            }`}
          >
            Metres (m)
          </button>
          <button
            type="button"
            onClick={() => onChangeUnit('cm')}
            className={`rounded-lg px-3 py-1 text-xs font-semibold transition ${
              unit === 'cm' ? 'bg-[#141a4a] text-white' : 'text-[#141a4a] hover:bg-white/60'
            }`}
          >
            Centimetres (cm)
          </button>
        </div>
      </div>

      {/* Step 1: Space Type with Icons */}
      <div className="rounded-2xl border border-[#e3dfd3] bg-white p-5 shadow-sm">
        <div className="text-xs font-semibold uppercase tracking-wider text-[#555977]">
          1. Select Space Type
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {ROOM_TYPES.map((rt) => {
            const Icon = ROOM_TYPE_ICONS[rt];
            const active = roomType === rt;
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

        {/* Step 2: Sub-category Options Tailored to Selected Space (with Icons) */}
        <div className="mt-5 border-t border-[#eeece5] pt-4">
          <div className="text-xs font-semibold uppercase tracking-wider text-[#555977]">
            2. What do you need for your {roomType}?
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            {needOptions.map((opt) => {
              const NeedIcon = opt.icon;
              const isSelected = activeNeed?.id === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChangeSelectedSpaceOption(`${roomType} · ${opt.label}`)}
                  className={`flex items-start gap-2.5 rounded-xl border p-3 text-left transition ${
                    isSelected
                      ? 'border-[#141a4a] bg-[#f4f2eb] ring-2 ring-[#141a4a]/15'
                      : 'border-[#e3dfd3] bg-white hover:border-[#141a4a]/40'
                  }`}
                >
                  <div
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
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
      </div>

      {/* Primary Dimensions (4 clean cards) + Optional 1-line Calibrator */}
      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { label: 'Length', field: 'lengthM' as const, val: measurements.lengthM },
            { label: 'Width', field: 'widthM' as const, val: measurements.widthM },
            { label: 'Ceiling Height', field: 'ceilingHeightM' as const, val: measurements.ceilingHeightM },
          ].map((item) => (
            <div key={item.field} className="rounded-2xl border border-[#e3dfd3] bg-white p-4 shadow-sm">
              <span className="text-xs font-semibold text-[#555977]">{item.label}</span>
              <div className="mt-2 flex items-baseline gap-1.5">
                <input
                  type="number"
                  step={unit === 'cm' ? '1' : '0.01'}
                  min="0.1"
                  value={toDisplayNumber(item.val)}
                  onChange={(e) => handleCoreDimensionEdit(item.field, e.target.value)}
                  aria-label={item.label}
                  className="w-24 rounded-lg border border-[#e2dfd5] bg-[#faf8f2] px-2.5 py-1.5 text-xl font-semibold text-[#141a4a] focus:border-[#141a4a] focus:outline-none"
                />
                <span className="text-sm font-medium text-[#555977]">{unit}</span>
              </div>
            </div>
          ))}

          <div className="rounded-2xl border border-[#141a4a]/20 bg-[#141a4a] p-4 text-white shadow-sm">
            <span className="text-xs font-medium text-white/75">Total Floor Area</span>
            <div className="mt-2.5 text-2xl font-semibold tracking-tight">
              {formatArea(measurements.floorAreaSqM)}
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-[#e3dfd3] bg-white px-4 py-2.5 shadow-sm">
          <button
            type="button"
            onClick={() => setShowCalibrator((prev) => !prev)}
            className="flex w-full items-center justify-between text-xs font-semibold text-[#141a4a]"
          >
            <span>
              {calibration
                ? `Calibrated via ${calibration.referenceLabel} (${formatDimension(calibration.referenceMeters, unit)})`
                : 'Calibrate with a known object size (optional)'}
            </span>
            {showCalibrator ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>

          {showCalibrator && (
            <form onSubmit={handleApplyCalibration} className="mt-3 flex flex-wrap items-end gap-2.5 border-t border-[#eeece5] pt-3">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#555977]">Reference</label>
                <select
                  value={calType}
                  onChange={(e) => setCalType(e.target.value as CalibrationInfo['referenceType'])}
                  className="rounded-xl border border-[#dcd8cc] bg-[#faf8f2] px-3 py-1.5 text-xs font-medium text-[#141a4a]"
                >
                  <option value="door-width">Door width</option>
                  <option value="wall-length">Wall length</option>
                  <option value="floor-tile">Floor tile width</option>
                  <option value="object-height">Object height</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#555977]">Exact Size ({unit})</label>
                <input
                  type="number"
                  step={unit === 'cm' ? '1' : '0.01'}
                  min="0.05"
                  value={calValue}
                  onChange={(e) => setCalValue(e.target.value)}
                  className="w-24 rounded-xl border border-[#dcd8cc] bg-[#faf8f2] px-3 py-1.5 text-xs font-semibold text-[#141a4a]"
                />
              </div>
              <button
                type="submit"
                className="rounded-xl bg-[#141a4a] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#232c75]"
              >
                Apply
              </button>
              {calError && <p className="w-full text-xs font-medium text-red-600">{calError}</p>}
            </form>
          )}
        </div>
      </div>

      {/* Minimal 2D Floor Plan & Captured Photos */}
      <div className="grid gap-5 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <SpaceFloorPlanSvg measurements={measurements} unit={unit} roomType={roomType} />
        </div>

        <div className="rounded-2xl border border-[#e3dfd3] bg-white p-4 shadow-sm lg:col-span-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[#141a4a]">
              Photos ({photos.length})
            </h3>
            <button
              type="button"
              onClick={onAddMorePhotos}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#f7d23a] px-3 py-1.5 text-xs font-semibold text-[#141a4a] hover:bg-[#eab32e]"
            >
              <Camera className="h-3.5 w-3.5" /> Add Photo
            </button>
          </div>
          {photos.length === 0 ? (
            <p className="text-xs text-[#555977]">No photos attached yet.</p>
          ) : (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-2">
              {photos.map((photo, index) => (
                <div key={photo.photoId} className="group relative overflow-hidden rounded-xl border border-[#e3dfd3] bg-[#faf8f2]">
                  <img
                    src={photo.dataUrl}
                    alt={`Capture ${index + 1}`}
                    className="h-24 w-full object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => onDeletePhoto(photo.photoId)}
                    aria-label={`Delete photo ${index + 1}`}
                    className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-black/60 text-white hover:bg-red-600"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Footer Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#e3dfd3] bg-white p-4 shadow-sm">
        <button
          type="button"
          onClick={onRescanRoom}
          className="inline-flex items-center gap-2 rounded-xl border border-[#dcd8cc] bg-[#faf8f2] px-4 py-2.5 text-xs font-semibold text-[#141a4a] hover:bg-[#efece2]"
        >
          <RotateCcw className="h-4 w-4" /> Rescan
        </button>

        <button
          type="button"
          disabled={isSaving}
          onClick={onConfirmAndFinish}
          className="inline-flex items-center gap-2 rounded-xl bg-[#141a4a] px-6 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-[#232c75] disabled:opacity-60"
        >
          <CheckCircle2 className="h-4 w-4 text-[#f7d23a]" />
          {isSaving ? 'Saving…' : 'Confirm & Continue'}
        </button>
      </div>
    </div>
  );
};
