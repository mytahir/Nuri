import React, { useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  Plus,
  RotateCcw,
  Ruler,
  Trash2,
} from 'lucide-react';
import {
  CalibrationInfo,
  CapturedScanPhoto,
  DetectedFeatureItem,
  MeasurementProvenance,
  OpeningDimension,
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
import { SpaceFloorPlanSvg } from './SpaceFloorPlanSvg';

interface SpaceMeasurementReportProps {
  roomType: RoomType;
  measurements: RoomMeasurements;
  calibration: CalibrationInfo | null;
  detectedFeatures: DetectedFeatureItem[];
  obstructions: string[];
  photos: CapturedScanPhoto[];
  unit: UnitSystem;
  onChangeUnit: (u: UnitSystem) => void;
  onChangeRoomType: (rt: RoomType) => void;
  onUpdateMeasurements: (next: RoomMeasurements, calibration?: CalibrationInfo | null) => void;
  onUpdateFeatures: (next: DetectedFeatureItem[]) => void;
  onUpdateObstructions: (next: string[]) => void;
  onDeletePhoto: (photoId: string) => void;
  onAddMorePhotos: () => void;
  onRescanRoom: () => void;
  onConfirmAndFinish: () => void;
  isSaving?: boolean;
}

const PROVENANCE_COLORS: Record<MeasurementProvenance, string> = {
  'AI Estimated': 'bg-amber-50 text-amber-800 border-amber-200',
  'Camera/Depth Measured': 'bg-emerald-50 text-emerald-800 border-emerald-200',
  Calibrated: 'bg-sky-50 text-sky-800 border-sky-200',
  'Manually Verified': 'bg-[#141a4a] text-white border-[#141a4a]',
};

export const SpaceMeasurementReport: React.FC<SpaceMeasurementReportProps> = ({
  roomType,
  measurements,
  calibration,
  detectedFeatures,
  obstructions,
  photos,
  unit,
  onChangeUnit,
  onChangeRoomType,
  onUpdateMeasurements,
  onUpdateFeatures,
  onUpdateObstructions,
  onDeletePhoto,
  onAddMorePhotos,
  onRescanRoom,
  onConfirmAndFinish,
  isSaving,
}) => {
  const [calType, setCalType] = useState<CalibrationInfo['referenceType']>('door-width');
  const [calValue, setCalValue] = useState<string>(unit === 'cm' ? '90' : '0.90');
  const [calError, setCalError] = useState<string | null>(null);
  const [newObstruction, setNewObstruction] = useState('');

  const toDisplayNumber = (meters: number) =>
    unit === 'cm' ? Math.round(meters * 100) : Number(meters.toFixed(2));

  const parseInputToMeters = (raw: string): number | null => {
    const num = Number(raw);
    if (!Number.isFinite(num) || num <= 0) return null;
    return unit === 'cm' ? roundM(num / 100) : roundM(num);
  };

  const handleCoreDimensionEdit = (
    field: 'lengthM' | 'widthM' | 'ceilingHeightM' | 'availableInstallLengthM' | 'availableInstallWidthM',
    raw: string
  ) => {
    const meters = parseInputToMeters(raw);
    if (meters === null) return;

    const next = { ...measurements, provenance: { ...measurements.provenance } };
    next[field] = meters;

    if (field === 'lengthM' || field === 'widthM') {
      next.floorAreaSqM = roundM(next.lengthM * next.widthM);
      next.provenance.floorArea = 'Manually Verified';
    }
    if (field === 'lengthM') next.provenance.length = 'Manually Verified';
    if (field === 'widthM') next.provenance.width = 'Manually Verified';
    if (field === 'ceilingHeightM') next.provenance.ceilingHeight = 'Manually Verified';
    if (field === 'availableInstallLengthM' || field === 'availableInstallWidthM') {
      next.provenance.installSpace = 'Manually Verified';
    }

    next.insufficientDataWarning = null;
    next.confidencePercent = Math.max(next.confidencePercent, 88);
    next.overallConfidence = 'high';
    next.methodSummary = 'Customer Verified & Calibrated Dimensions';
    onUpdateMeasurements(next, calibration);
  };

  const handleWallLengthEdit = (wallId: string, raw: string) => {
    const meters = parseInputToMeters(raw);
    if (meters === null) return;
    const nextWalls = measurements.walls.map((w) =>
      w.id === wallId ? { ...w, lengthM: meters, provenance: 'Manually Verified' as const } : w
    );
    onUpdateMeasurements({ ...measurements, walls: nextWalls }, calibration);
  };

  const handleOpeningEdit = (id: string, key: 'widthM' | 'heightM', raw: string) => {
    const meters = parseInputToMeters(raw);
    if (meters === null) return;
    const nextOpenings = measurements.openings.map((o) =>
      o.id === id ? { ...o, [key]: meters, provenance: 'Manually Verified' as const } : o
    );
    onUpdateMeasurements({ ...measurements, openings: nextOpenings }, calibration);
  };

  const handleAddOpening = (type: 'door' | 'window') => {
    const nextItem: OpeningDimension = {
      id: `${type}_${Date.now()}`,
      type,
      wallId: type === 'door' ? 'back-wall' : 'front-wall',
      widthM: type === 'door' ? 0.9 : 1.2,
      heightM: type === 'door' ? 2.05 : 1.3,
      provenance: 'Manually Verified',
    };
    onUpdateMeasurements(
      { ...measurements, openings: [...measurements.openings, nextItem] },
      calibration
    );
  };

  const handleRemoveOpening = (id: string) => {
    onUpdateMeasurements(
      { ...measurements, openings: measurements.openings.filter((o) => o.id !== id) },
      calibration
    );
  };

  const handleApplyCalibration = (e: React.FormEvent) => {
    e.preventDefault();
    const meters = parseInputToMeters(calValue);
    if (!meters || meters < 0.08 || meters > 30) {
      setCalError(
        unit === 'cm'
          ? 'Enter a valid reference measurement between 8 cm and 3000 cm.'
          : 'Enter a valid reference measurement between 0.08 m and 30.00 m.'
      );
      return;
    }
    setCalError(null);
    const labelMap: Record<CalibrationInfo['referenceType'], string> = {
      'door-width': 'Width of a door',
      'wall-length': 'Length of a wall',
      'floor-tile': 'Width of a floor tile',
      'object-height': 'Height of an existing object',
      custom: 'Custom reference span',
    };
    const res = applyCalibrationReference(measurements, calType, labelMap[calType], meters);
    onUpdateMeasurements(res.measurements, res.calibration);
  };

  const confidentFeatures = detectedFeatures.filter((f) => f.confident || f.confirmedByCustomer);
  const needsConfirmFeatures = detectedFeatures.filter((f) => !f.confident && !f.confirmedByCustomer);

  const toggleConfirmFeature = (id: string) => {
    onUpdateFeatures(
      detectedFeatures.map((f) =>
        f.id === id ? { ...f, confirmedByCustomer: !f.confirmedByCustomer } : f
      )
    );
  };

  const removeFeature = (id: string) => {
    onUpdateFeatures(detectedFeatures.filter((f) => f.id !== id));
  };

  const handleAddObstruction = () => {
    const trimmed = newObstruction.trim();
    if (!trimmed) return;
    if (!obstructions.includes(trimmed)) {
      onUpdateObstructions([...obstructions, trimmed]);
    }
    setNewObstruction('');
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-8">
      {/* Header & Unit Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#e3dfd3] bg-white p-5 shadow-sm">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-md bg-[#f7d23a]/30 px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wide text-[#141a4a]">
            <Ruler className="h-3.5 w-3.5" /> Measurement Report & Verification
          </span>
          <h2 className="mt-1.5 text-2xl font-semibold tracking-tight text-[#141a4a]">
            Review & Calibrate Your {roomType}
          </h2>
          <p className="mt-0.5 text-xs text-[#555977]">
            Method: {measurements.methodSummary} · Confidence:{' '}
            <strong className="text-[#141a4a]">
              {measurements.confidencePercent}% ({measurements.overallConfidence.toUpperCase()})
            </strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div>
            <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-[#555977]">
              Space Type
            </label>
            <select
              value={roomType}
              onChange={(e) => onChangeRoomType(e.target.value as RoomType)}
              className="rounded-xl border border-[#dcd8cc] bg-[#faf8f2] px-3 py-2 text-sm font-medium text-[#141a4a] outline-none focus:border-[#141a4a]"
            >
              {ROOM_TYPES.map((rt) => (
                <option key={rt} value={rt}>
                  {rt}
                </option>
              ))}
            </select>
          </div>

          <div>
            <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-[#555977]">
              Metric Units
            </span>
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
        </div>
      </div>

      {/* Warning & Single-Reference Calibration Card */}
      <div className="rounded-2xl border border-[#eab32e]/60 bg-[#fffdf5] p-5 shadow-sm">
        <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <div className="space-y-1.5 md:max-w-md">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#141a4a]">
              <AlertTriangle className="h-4 w-4 text-[#d99b16]" />
              {calibration
                ? `Calibrated via ${calibration.referenceLabel} (${formatDimension(calibration.referenceMeters, unit)})`
                : 'Reference Calibration (Recommended for Browser Cameras)'}
            </div>
            <p className="text-xs leading-relaxed text-[#555977]">
              {measurements.insufficientDataWarning ||
                'Standard browser cameras do not directly measure physical depth. Provide one known reference dimension below to scale visual estimates accurately.'}
            </p>
          </div>

          <form onSubmit={handleApplyCalibration} className="flex flex-wrap items-end gap-2.5">
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-[#141a4a]">
                Known Reference
              </label>
              <select
                value={calType}
                onChange={(e) => setCalType(e.target.value as CalibrationInfo['referenceType'])}
                className="rounded-xl border border-[#dcd8cc] bg-white px-3 py-2 text-xs font-medium text-[#141a4a]"
              >
                <option value="door-width">Width of a door</option>
                <option value="wall-length">Length of a wall</option>
                <option value="floor-tile">Width of a floor tile</option>
                <option value="object-height">Height of an existing object</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-[#141a4a]">
                Exact Size ({unit})
              </label>
              <input
                type="number"
                step={unit === 'cm' ? '1' : '0.01'}
                min="0.05"
                value={calValue}
                onChange={(e) => setCalValue(e.target.value)}
                className="w-24 rounded-xl border border-[#dcd8cc] bg-white px-3 py-2 text-xs font-semibold text-[#141a4a]"
              />
            </div>
            <button
              type="submit"
              className="rounded-xl bg-[#141a4a] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#232c75]"
            >
              Apply Calibration
            </button>
          </form>
        </div>
        {calError && <p className="mt-2 text-xs font-medium text-red-600">{calError}</p>}
      </div>

      {/* Primary Dimensions Grid (Editable) */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          {
            label: 'Room Length',
            field: 'lengthM' as const,
            val: measurements.lengthM,
            prov: measurements.provenance.length,
          },
          {
            label: 'Room Width',
            field: 'widthM' as const,
            val: measurements.widthM,
            prov: measurements.provenance.width,
          },
          {
            label: 'Ceiling Height',
            field: 'ceilingHeightM' as const,
            val: measurements.ceilingHeightM,
            prov: measurements.provenance.ceilingHeight,
          },
        ].map((item) => (
          <div key={item.field} className="rounded-2xl border border-[#e3dfd3] bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#555977]">{item.label}</span>
              <span className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold ${PROVENANCE_COLORS[item.prov]}`}>
                {item.prov}
              </span>
            </div>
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

        {/* Total Floor Area */}
        <div className="rounded-2xl border border-[#141a4a]/20 bg-[#141a4a] p-4 text-white shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-white/75">Total Floor Area</span>
            <span className="rounded-md bg-[#f7d23a] px-2 py-0.5 text-[10px] font-semibold text-[#141a4a]">
              {measurements.provenance.floorArea}
            </span>
          </div>
          <div className="mt-2.5 text-2xl font-semibold tracking-tight">
            {formatArea(measurements.floorAreaSqM)}
          </div>
          <p className="mt-1 text-[11px] text-white/70">
            Install zone: {formatDimension(measurements.availableInstallLengthM, unit)} ×{' '}
            {formatDimension(measurements.availableInstallWidthM, unit)}
          </p>
        </div>
      </div>

      {/* Floor Plan + Available Install Space */}
      <div className="grid gap-5 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <SpaceFloorPlanSvg measurements={measurements} unit={unit} roomType={roomType} />
        </div>

        <div className="space-y-4 lg:col-span-5">
          {/* Available Installation Space */}
          <div className="rounded-2xl border border-[#e3dfd3] bg-white p-4 shadow-sm">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#141a4a]">Available Installation Space</h3>
              <span className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold ${PROVENANCE_COLORS[measurements.provenance.installSpace]}`}>
                {measurements.provenance.installSpace}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#555977]">Clear Length ({unit})</label>
                <input
                  type="number"
                  step={unit === 'cm' ? '1' : '0.01'}
                  min="0.1"
                  value={toDisplayNumber(measurements.availableInstallLengthM)}
                  onChange={(e) => handleCoreDimensionEdit('availableInstallLengthM', e.target.value)}
                  className="w-full rounded-lg border border-[#dcd8cc] bg-[#faf8f2] px-2.5 py-1.5 text-sm font-semibold text-[#141a4a]"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#555977]">Clear Width ({unit})</label>
                <input
                  type="number"
                  step={unit === 'cm' ? '1' : '0.01'}
                  min="0.1"
                  value={toDisplayNumber(measurements.availableInstallWidthM)}
                  onChange={(e) => handleCoreDimensionEdit('availableInstallWidthM', e.target.value)}
                  className="w-full rounded-lg border border-[#dcd8cc] bg-[#faf8f2] px-2.5 py-1.5 text-sm font-semibold text-[#141a4a]"
                />
              </div>
            </div>
          </div>

          {/* Individual Wall Dimensions */}
          <div className="rounded-2xl border border-[#e3dfd3] bg-white p-4 shadow-sm">
            <h3 className="mb-2.5 text-sm font-semibold text-[#141a4a]">Individual Wall Dimensions</h3>
            <div className="space-y-2">
              {measurements.walls.map((w) => (
                <div key={w.id} className="flex items-center justify-between gap-2 rounded-xl bg-[#faf8f2] px-3 py-2">
                  <div>
                    <div className="text-xs font-semibold text-[#141a4a]">{w.label}</div>
                    <span className="text-[10px] text-[#555977]">{w.provenance}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      step={unit === 'cm' ? '1' : '0.01'}
                      min="0.2"
                      value={toDisplayNumber(w.lengthM)}
                      onChange={(e) => handleWallLengthEdit(w.id, e.target.value)}
                      className="w-20 rounded-lg border border-[#dcd8cc] bg-white px-2 py-1 text-right text-xs font-semibold text-[#141a4a]"
                    />
                    <span className="text-xs text-[#555977]">{unit}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Doors & Windows */}
          <div className="rounded-2xl border border-[#e3dfd3] bg-white p-4 shadow-sm">
            <div className="mb-2.5 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#141a4a]">Doors & Windows</h3>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => handleAddOpening('door')}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#f4f2eb] px-2 py-1 text-[11px] font-semibold text-[#141a4a] hover:bg-[#ece8dc]"
                >
                  <Plus className="h-3 w-3" /> Door
                </button>
                <button
                  type="button"
                  onClick={() => handleAddOpening('window')}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#f4f2eb] px-2 py-1 text-[11px] font-semibold text-[#141a4a] hover:bg-[#ece8dc]"
                >
                  <Plus className="h-3 w-3" /> Window
                </button>
              </div>
            </div>
            {measurements.openings.length === 0 ? (
              <p className="text-xs text-[#555977]">No openings detected automatically. Add doors or windows if needed.</p>
            ) : (
              <div className="space-y-2">
                {measurements.openings.map((o) => (
                  <div key={o.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#faf8f2] px-3 py-2">
                    <div>
                      <div className="text-xs font-semibold capitalize text-[#141a4a]">
                        {o.type} ({o.wallId.replace('-', ' ')})
                      </div>
                      <span className="text-[10px] text-[#555977]">{o.provenance}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        step={unit === 'cm' ? '1' : '0.01'}
                        value={toDisplayNumber(o.widthM)}
                        onChange={(e) => handleOpeningEdit(o.id, 'widthM', e.target.value)}
                        title="Width"
                        className="w-16 rounded-lg border border-[#dcd8cc] bg-white px-1.5 py-1 text-right text-xs font-semibold text-[#141a4a]"
                      />
                      <span className="text-[11px] text-[#555977]">×</span>
                      <input
                        type="number"
                        step={unit === 'cm' ? '1' : '0.01'}
                        value={toDisplayNumber(o.heightM)}
                        onChange={(e) => handleOpeningEdit(o.id, 'heightM', e.target.value)}
                        title="Height"
                        className="w-16 rounded-lg border border-[#dcd8cc] bg-white px-1.5 py-1 text-right text-xs font-semibold text-[#141a4a]"
                      />
                      <span className="text-[11px] text-[#555977]">{unit}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveOpening(o.id)}
                        aria-label="Remove opening"
                        className="ml-1 rounded p-1 text-[#7b8098] hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Detected Features & Obstructions */}
      <div className="grid gap-5 md:grid-cols-2">
        <div className="rounded-2xl border border-[#e3dfd3] bg-white p-4 shadow-sm">
          <h3 className="text-sm font-semibold text-[#141a4a]">Confidently Recognised Features</h3>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {confidentFeatures.length === 0 ? (
              <p className="text-xs text-[#555977]">No confident detections yet.</p>
            ) : (
              confidentFeatures.map((f) => (
                <span
                  key={f.id}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-900"
                >
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                  <span>{f.label}</span>
                  <span className="text-[10px] text-emerald-700/80">({f.category})</span>
                </span>
              ))
            )}
          </div>

          <h4 className="mt-4 text-xs font-semibold uppercase tracking-wide text-[#9a6b06]">
            Needs Customer Confirmation ({needsConfirmFeatures.length})
          </h4>
          <div className="mt-2 space-y-2">
            {needsConfirmFeatures.length === 0 ? (
              <p className="text-xs text-[#555977]">All detected items have been confirmed.</p>
            ) : (
              needsConfirmFeatures.map((f) => (
                <div
                  key={f.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2"
                >
                  <div>
                    <div className="text-xs font-semibold text-[#141a4a]">
                      {f.label} <span className="font-normal text-[#555977]">· {f.category}</span>
                    </div>
                    {f.notes && <div className="text-[11px] text-[#555977]">{f.notes}</div>}
                  </div>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => toggleConfirmFeature(f.id)}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#141a4a] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#232c75]"
                    >
                      <Check className="h-3 w-3" /> Confirm
                    </button>
                    <button
                      type="button"
                      onClick={() => removeFeature(f.id)}
                      className="rounded-lg border border-[#dcd8cc] bg-white px-2 py-1 text-[11px] font-medium text-[#555977] hover:text-red-600"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Obstructions + Captured Photos */}
        <div className="space-y-4">
          <div className="rounded-2xl border border-[#e3dfd3] bg-white p-4 shadow-sm">
            <h3 className="text-sm font-semibold text-[#141a4a]">Existing Furniture & Obstructions</h3>
            <div className="mt-2.5 flex flex-wrap gap-2">
              {obstructions.map((obs) => (
                <span
                  key={obs}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#f4f2eb] px-2.5 py-1 text-xs font-medium text-[#141a4a]"
                >
                  {obs}
                  <button
                    type="button"
                    onClick={() => onUpdateObstructions(obstructions.filter((o) => o !== obs))}
                    className="text-[#7b8098] hover:text-red-600"
                    aria-label={`Remove ${obs}`}
                  >
                    ×
                  </button>
                </span>
              ))}
              {obstructions.length === 0 && (
                <span className="text-xs text-[#555977]">No obstructions noted.</span>
              )}
            </div>
            <div className="mt-3 flex gap-2">
              <input
                type="text"
                placeholder="Add obstruction (e.g. Sofa, Radiator, Kitchen Island)"
                value={newObstruction}
                onChange={(e) => setNewObstruction(e.target.value)}
                className="flex-1 rounded-xl border border-[#dcd8cc] bg-[#faf8f2] px-3 py-1.5 text-xs text-[#141a4a]"
              />
              <button
                type="button"
                onClick={handleAddObstruction}
                className="rounded-xl bg-[#141a4a] px-3 py-1.5 text-xs font-semibold text-white"
              >
                Add
              </button>
            </div>
          </div>

          <div className="rounded-2xl border border-[#e3dfd3] bg-white p-4 shadow-sm">
            <div className="mb-2.5 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#141a4a]">
                Captured Photographs ({photos.length})
              </h3>
              <button
                type="button"
                onClick={onAddMorePhotos}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#f7d23a] px-3 py-1.5 text-xs font-semibold text-[#141a4a] hover:bg-[#eab32e]"
              >
                <Camera className="h-3.5 w-3.5" /> Add Photo
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              {photos.map((photo) => (
                <div key={photo.photoId} className="group relative overflow-hidden rounded-xl border border-[#e3dfd3] bg-[#faf8f2]">
                  <img
                    src={photo.dataUrl}
                    alt={photo.areaLabel}
                    className="h-24 w-full object-cover"
                  />
                  <div className="flex items-center justify-between px-2 py-1">
                    <span className="truncate text-[10px] font-semibold text-[#141a4a]">
                      {photo.areaLabel}
                    </span>
                    <button
                      type="button"
                      onClick={() => onDeletePhoto(photo.photoId)}
                      aria-label={`Delete ${photo.areaLabel} photo`}
                      className="rounded p-0.5 text-[#7b8098] hover:text-red-600"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                  {(photo.lightingStatus === 'low' || photo.blurStatus === 'blurry') && (
                    <span className="absolute left-1.5 top-1.5 rounded bg-amber-500/90 px-1.5 py-0.5 text-[9px] font-semibold text-white">
                      {photo.blurStatus === 'blurry' ? 'Blurry' : 'Low Light'}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Footer Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#e3dfd3] bg-white p-4 shadow-sm">
        <button
          type="button"
          onClick={onRescanRoom}
          className="inline-flex items-center gap-2 rounded-xl border border-[#dcd8cc] bg-[#faf8f2] px-4 py-2.5 text-xs font-semibold text-[#141a4a] hover:bg-[#efece2]"
        >
          <RotateCcw className="h-4 w-4" /> Rescan Room
        </button>

        <button
          type="button"
          disabled={isSaving}
          onClick={onConfirmAndFinish}
          className="inline-flex items-center gap-2 rounded-xl bg-[#141a4a] px-6 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-[#232c75] disabled:opacity-60"
        >
          <CheckCircle2 className="h-4 w-4 text-[#f7d23a]" />
          {isSaving ? 'Saving Measurements…' : 'Confirm Measurements & View Results'}
        </button>
      </div>
    </div>
  );
};
