import React from 'react';
import { RoomMeasurements, UnitSystem } from '../types/spaceScan';
import { formatArea, formatDimension } from '../services/depthAndVisionService';

interface SpaceFloorPlanSvgProps {
  measurements: RoomMeasurements;
  unit: UnitSystem;
  roomType: string;
}

export const SpaceFloorPlanSvg: React.FC<SpaceFloorPlanSvgProps> = ({
  measurements,
  unit,
  roomType,
}) => {
  const L = Math.max(0.5, measurements.lengthM || 0);
  const W = Math.max(0.5, measurements.widthM || 0);
  const hasValidSpatial = measurements.lengthM > 0.3 && measurements.widthM > 0.3;

  if (!hasValidSpatial) {
    return (
      <div className="rounded-2xl border border-[#e3dfd3] bg-[#faf8f2] p-6 text-center text-sm text-[#555977]">
        Insufficient spatial dimensions available yet to draw a 2D floor plan. Capture at least two wall angles or enter room dimensions above.
      </div>
    );
  }

  // Normalize aspect ratio inside a 520 x 360 SVG canvas
  const svgW = 520;
  const svgH = 340;
  const padX = 86;
  const padY = 64;
  const maxBoxW = svgW - padX * 2;
  const maxBoxH = svgH - padY * 2;

  const scale = Math.min(maxBoxW / L, maxBoxH / W);
  const roomPxW = Math.max(90, L * scale);
  const roomPxH = Math.max(70, W * scale);
  const rx = (svgW - roomPxW) / 2;
  const ry = (svgH - roomPxH) / 2;

  const installL = Math.min(L, Math.max(0.2, measurements.availableInstallLengthM || L * 0.6));
  const installW = Math.min(W, Math.max(0.2, measurements.availableInstallWidthM || W * 0.6));
  const installPxW = installL * scale;
  const installPxH = installW * scale;
  const ix = rx + (roomPxW - installPxW) / 2;
  const iy = ry + (roomPxH - installPxH) / 2;

  const doors = measurements.openings.filter((o) => o.type === 'door');
  const windows = measurements.openings.filter((o) => o.type === 'window');

  return (
    <div className="rounded-2xl border border-[#e3dfd3] bg-white p-4 shadow-sm">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-wider text-[#141a4a]">
          Simplified 2D Floor Plan · {roomType}
        </span>
        <span className="text-[11px] font-medium text-[#555977]">
          Dashed gold zone = Available install space ({formatDimension(installL, unit)} × {formatDimension(installW, unit)})
        </span>
      </div>

      <svg
        viewBox={`0 0 ${svgW} ${svgH}`}
        className="h-auto w-full rounded-xl bg-[#f7f5ef]"
        role="img"
        aria-label={`2D room diagram ${formatDimension(L, unit)} by ${formatDimension(W, unit)}`}
      >
        <defs>
          <pattern id="nuurFloorGrid" width="20" height="20" patternUnits="userSpaceOnUse">
            <path d="M 20 0 L 0 0 0 20" fill="none" stroke="#e5e1d5" strokeWidth="0.7" />
          </pattern>
        </defs>
        <rect width={svgW} height={svgH} fill="url(#nuurFloorGrid)" />

        {/* Top dimension line (Length) */}
        <line x1={rx} y1={ry - 24} x2={rx + roomPxW} y2={ry - 24} stroke="#141a4a" strokeWidth="1.2" />
        <line x1={rx} y1={ry - 30} x2={rx} y2={ry - 18} stroke="#141a4a" strokeWidth="1.2" />
        <line x1={rx + roomPxW} y1={ry - 30} x2={rx + roomPxW} y2={ry - 18} stroke="#141a4a" strokeWidth="1.2" />
        <rect x={svgW / 2 - 48} y={ry - 35} width="96" height="20" rx="6" fill="#141a4a" />
        <text x={svgW / 2} y={ry - 21} textAnchor="middle" fill="#ffffff" fontSize="11" fontWeight="600">
          {formatDimension(L, unit)}
        </text>

        {/* Left dimension line (Width) */}
        <line x1={rx - 24} y1={ry} x2={rx - 24} y2={ry + roomPxH} stroke="#141a4a" strokeWidth="1.2" />
        <line x1={rx - 30} y1={ry} x2={rx - 18} y2={ry} stroke="#141a4a" strokeWidth="1.2" />
        <line x1={rx - 30} y1={ry + roomPxH} x2={rx - 18} y2={ry + roomPxH} stroke="#141a4a" strokeWidth="1.2" />
        <rect x={rx - 68} y={svgH / 2 - 11} width="58" height="22" rx="6" fill="#141a4a" />
        <text x={rx - 39} y={svgH / 2 + 4} textAnchor="middle" fill="#ffffff" fontSize="11" fontWeight="600">
          {formatDimension(W, unit)}
        </text>

        {/* Outer room walls */}
        <rect
          x={rx}
          y={ry}
          width={roomPxW}
          height={roomPxH}
          fill="#ffffff"
          stroke="#141a4a"
          strokeWidth="5"
          rx="2"
        />

        {/* Available installation zone */}
        <rect
          x={ix}
          y={iy}
          width={installPxW}
          height={installPxH}
          fill="rgba(234, 179, 46, 0.14)"
          stroke="#d99b16"
          strokeWidth="1.6"
          strokeDasharray="6 4"
          rx="4"
        />

        {/* Door markers along bottom or right wall */}
        {doors.slice(0, 2).map((door, idx) => {
          const dW = Math.min(roomPxW * 0.35, Math.max(24, door.widthM * scale));
          const dx = idx === 0 ? rx + 18 : rx + roomPxW - dW - 18;
          const dy = ry + roomPxH;
          return (
            <g key={door.id}>
              <line x1={dx} y1={dy} x2={dx + dW} y2={dy} stroke="#ffffff" strokeWidth="6" />
              <path
                d={`M ${dx} ${dy} L ${dx} ${dy - dW * 0.72} A ${dW * 0.72} ${dW * 0.72} 0 0 1 ${dx + dW} ${dy}`}
                fill="rgba(20, 26, 74, 0.08)"
                stroke="#3a49c9"
                strokeWidth="1.4"
              />
              <text
                x={dx + dW / 2}
                y={dy + 16}
                textAnchor="middle"
                fill="#3a49c9"
                fontSize="10"
                fontWeight="600"
              >
                Door ({formatDimension(door.widthM, unit)})
              </text>
            </g>
          );
        })}

        {/* Window markers along top or right wall */}
        {windows.slice(0, 2).map((win, idx) => {
          const wLen = Math.min(roomPxW * 0.45, Math.max(30, win.widthM * scale));
          if (idx === 0) {
            const wx = rx + roomPxW / 2 - wLen / 2;
            const wy = ry;
            return (
              <g key={win.id}>
                <rect x={wx} y={wy - 3} width={wLen} height="6" fill="#fef3c7" stroke="#eab32e" strokeWidth="1.5" />
                <text x={wx + wLen / 2} y={wy + 15} textAnchor="middle" fill="#9a6b06" fontSize="10" fontWeight="600">
                  Window ({formatDimension(win.widthM, unit)})
                </text>
              </g>
            );
          }
          const wh = Math.min(roomPxH * 0.45, Math.max(28, win.widthM * scale));
          const wy = ry + roomPxH / 2 - wh / 2;
          const wx = rx + roomPxW;
          return (
            <g key={win.id}>
              <rect x={wx - 3} y={wy} width="6" height={wh} fill="#fef3c7" stroke="#eab32e" strokeWidth="1.5" />
              <text x={wx + 12} y={wy + wh / 2 + 3} textAnchor="start" fill="#9a6b06" fontSize="10" fontWeight="600">
                Win ({formatDimension(win.widthM, unit)})
              </text>
            </g>
          );
        })}

        {/* Center floor area & ceiling label */}
        <text x={svgW / 2} y={svgH / 2 - 4} textAnchor="middle" fill="#141a4a" fontSize="15" fontWeight="600">
          {formatArea(measurements.floorAreaSqM)}
        </text>
        <text x={svgW / 2} y={svgH / 2 + 15} textAnchor="middle" fill="#555977" fontSize="11" fontWeight="500">
          Ceiling {formatDimension(measurements.ceilingHeightM, unit)} · Install {formatDimension(installL, unit)} × {formatDimension(installW, unit)}
        </text>
      </svg>
    </div>
  );
};
