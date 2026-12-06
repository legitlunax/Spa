import React from 'react';
import type { CustomFormGeometry, ShapeId } from '../game/types';

interface ShapeGlyphProps {
  shapeId: ShapeId;
  color: string;
  active?: boolean;
  size?: number;
  customGeometry?: CustomFormGeometry;
}

function polyPoints(cx: number, cy: number, r: number, sides: number, startAngle: number): string {
  const pts: string[] = [];
  for (let i = 0; i < sides; i++) {
    const a = startAngle + (Math.PI * 2 * i) / sides;
    pts.push(`${(cx + Math.cos(a) * r).toFixed(2)},${(cy + Math.sin(a) * r).toFixed(2)}`);
  }
  return pts.join(' ');
}

function polyCoords(cx: number, cy: number, r: number, sides: number, startAngle: number) {
  const pts: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < sides; i++) {
    const a = startAngle + (Math.PI * 2 * i) / sides;
    pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
  }
  return pts;
}

export const ShapeGlyph: React.FC<ShapeGlyphProps> = ({
  shapeId,
  color,
  active = false,
  size = 22,
  customGeometry,
}) => {
  const fill = active ? `${color}30` : `${color}14`;
  const stroke = color;

  const renderCustom = (geom: CustomFormGeometry) => {
    if (geom.triangles.length === 0) {
      return (
        <polygon
          points="12,3.5 20.5,19.5 3.5,19.5"
          fill={fill}
          stroke={stroke}
          strokeWidth="1.7"
          strokeLinejoin="round"
        />
      );
    }

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const t of geom.triangles) {
      for (const v of [t.a, t.b, t.c]) {
        if (v.x < minX) minX = v.x;
        if (v.x > maxX) maxX = v.x;
        if (v.y < minY) minY = v.y;
        if (v.y > maxY) maxY = v.y;
      }
    }

    const spanX = Math.max(0.001, maxX - minX);
    const spanY = Math.max(0.001, maxY - minY);
    const pad = 2.6;
    const scale = (24 - pad * 2) / Math.max(spanX, spanY);
    const ox = (24 - spanX * scale) / 2;
    const oy = (24 - spanY * scale) / 2;
    const mapX = (x: number) => ((x - minX) * scale + ox).toFixed(2);
    const mapY = (y: number) => ((y - minY) * scale + oy).toFixed(2);
    const total = geom.triangles.length;

    return (
      <g stroke={stroke} strokeLinejoin="round">
        {geom.triangles.map((t, idx) => {
          const frac = total > 1 ? idx / (total - 1) : 0;
          const opacity = active ? 0.44 - frac * 0.24 : 0.28 - frac * 0.16;
          return (
            <polygon
              key={idx}
              points={`${mapX(t.a.x)},${mapY(t.a.y)} ${mapX(t.b.x)},${mapY(t.b.y)} ${mapX(t.c.x)},${mapY(t.c.y)}`}
              fill={color}
              fillOpacity={Math.max(0.1, opacity)}
              strokeWidth="1.45"
            />
          );
        })}
        {geom.kind === 'fibonacci-triangles' && geom.spiralPath && geom.spiralPath.length >= 2 && (
          <polyline
            points={geom.spiralPath.map((p) => `${mapX(p.x)},${mapY(p.y)}`).join(' ')}
            fill="none"
            stroke="#181C22"
            strokeOpacity="0.6"
            strokeWidth="0.95"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
      </g>
    );
  };

  const renderShape = () => {
    if (customGeometry) {
      return renderCustom(customGeometry);
    }
    switch (shapeId) {
      // --- 2D ---
      case 'triangle':
        return (
          <polygon
            points="12,3.5 21,19.5 3,19.5"
            fill={fill}
            stroke={stroke}
            strokeWidth="2"
            strokeLinejoin="round"
          />
        );
      case 'square':
        return (
          <rect
            x="4.5"
            y="4.5"
            width="15"
            height="15"
            rx="0.75"
            fill={fill}
            stroke={stroke}
            strokeWidth="2"
            strokeLinejoin="round"
          />
        );
      case 'diamond':
        return (
          <polygon
            points="12,2.8 21.2,12 12,21.2 2.8,12"
            fill={fill}
            stroke={stroke}
            strokeWidth="2"
            strokeLinejoin="round"
          />
        );
      case 'hexagon':
        return (
          <polygon
            points="7.5,4.2 16.5,4.2 21,12 16.5,19.8 7.5,19.8 3,12"
            fill={fill}
            stroke={stroke}
            strokeWidth="2"
            strokeLinejoin="round"
          />
        );
      case 'circle':
        return <circle cx="12" cy="12" r="8.2" fill={fill} stroke={stroke} strokeWidth="2" />;
      case 'cross':
        return (
          <g stroke={stroke} strokeWidth="2.3" strokeLinecap="round">
            <line x1="12" y1="3.5" x2="12" y2="20.5" />
            <line x1="3.5" y1="12" x2="20.5" y2="12" />
          </g>
        );

      // --- 3D ---
      case 'cube':
        return (
          <g stroke={stroke} strokeWidth="1.7" strokeLinejoin="round">
            <polygon points="12,2.5 20.5,7.2 12,12 3.5,7.2" fill={`${color}22`} />
            <polygon points="3.5,7.2 12,12 12,21.5 3.5,16.8" fill={`${color}34`} />
            <polygon points="12,12 20.5,7.2 20.5,16.8 12,21.5" fill={`${color}4D`} />
          </g>
        );
      case 'tetrahedron':
        return (
          <g stroke={stroke} strokeWidth="1.7" strokeLinejoin="round">
            <polygon points="12,3 4,16.5 12,20.8" fill={`${color}24`} />
            <polygon points="12,3 20,16.5 12,20.8" fill={`${color}46`} />
            <line x1="4" y1="16.5" x2="20" y2="16.5" strokeOpacity="0.45" strokeWidth="1.2" />
          </g>
        );
      case 'octahedron':
        return (
          <g stroke={stroke} strokeWidth="1.65" strokeLinejoin="round">
            <polygon points="12,2.5 3.5,12 12,14.5" fill={`${color}22`} />
            <polygon points="12,2.5 20.5,12 12,14.5" fill={`${color}36`} />
            <polygon points="3.5,12 12,14.5 20.5,12 12,21.5" fill={`${color}4A`} />
            <line x1="12" y1="14.5" x2="12" y2="21.5" />
          </g>
        );
      case 'prism':
        return (
          <g stroke={stroke} strokeWidth="1.7" strokeLinejoin="round">
            <polygon points="8,5 17.5,5 20.8,17 11.5,18.8" fill={`${color}24`} />
            <polygon points="8,5 11.5,18.8 3.2,18.8" fill={`${color}48`} />
          </g>
        );

      // --- 4D ---
      case 'tesseract':
        return (
          <g stroke={stroke} strokeWidth="1.5" strokeLinejoin="round">
            <rect x="3.5" y="3.5" width="17" height="17" fill={`${color}16`} />
            <rect x="8" y="8" width="8" height="8" fill={`${color}3B`} />
            <line x1="3.5" y1="3.5" x2="8" y2="8" />
            <line x1="20.5" y1="3.5" x2="16" y2="8" />
            <line x1="20.5" y1="20.5" x2="16" y2="16" />
            <line x1="3.5" y1="20.5" x2="8" y2="16" />
          </g>
        );
      case 'pentachoron': {
        const pts = polyCoords(12, 12.6, 8.8, 5, -Math.PI / 2);
        return (
          <g stroke={stroke} strokeLinejoin="round">
            <polygon
              points={polyPoints(12, 12.6, 8.8, 5, -Math.PI / 2)}
              fill={fill}
              strokeWidth="1.7"
            />
            {pts.map((p, i) => {
              const q = pts[(i + 2) % 5];
              return (
                <line
                  key={i}
                  x1={p.x}
                  y1={p.y}
                  x2={q.x}
                  y2={q.y}
                  strokeWidth="1.15"
                  strokeOpacity="0.85"
                />
              );
            })}
          </g>
        );
      }
      case 'hexadecachoron': {
        const pts = polyCoords(12, 12, 9, 8, Math.PI / 8);
        return (
          <g stroke={stroke} strokeLinejoin="round">
            <polygon
              points={polyPoints(12, 12, 9, 8, Math.PI / 8)}
              fill={fill}
              strokeWidth="1.65"
            />
            {pts.map((p, i) => {
              const q = pts[(i + 2) % 8];
              return <line key={i} x1={p.x} y1={p.y} x2={q.x} y2={q.y} strokeWidth="1.05" />;
            })}
            {[0, 1, 2, 3].map((i) => (
              <line
                key={`d${i}`}
                x1={pts[i].x}
                y1={pts[i].y}
                x2={pts[i + 4].x}
                y2={pts[i + 4].y}
                strokeWidth="0.9"
                strokeOpacity="0.65"
              />
            ))}
          </g>
        );
      }

      // --- 5D ---
      case 'penteract': {
        const outer = polyCoords(12, 12, 9.2, 10, -Math.PI / 2);
        const inner = polyCoords(12, 12, 4.7, 10, -Math.PI / 2 + Math.PI / 10);
        return (
          <g stroke={stroke} strokeLinejoin="round">
            <polygon
              points={polyPoints(12, 12, 9.2, 10, -Math.PI / 2)}
              fill={fill}
              strokeWidth="1.6"
            />
            {outer.map((p, i) => (
              <line
                key={i}
                x1={p.x}
                y1={p.y}
                x2={inner[i].x}
                y2={inner[i].y}
                strokeWidth="0.95"
                strokeOpacity="0.85"
              />
            ))}
            <polygon
              points={polyPoints(12, 12, 4.7, 10, -Math.PI / 2 + Math.PI / 10)}
              fill={`${color}34`}
              strokeWidth="1.2"
            />
          </g>
        );
      }
      case 'hexateron': {
        const pts = polyCoords(12, 12, 9, 6, -Math.PI / 2);
        const lines: React.ReactNode[] = [];
        for (let i = 0; i < 6; i++) {
          for (let j = i + 2; j < 6; j++) {
            if (i === 0 && j === 5) continue;
            lines.push(
              <line
                key={`${i}-${j}`}
                x1={pts[i].x}
                y1={pts[i].y}
                x2={pts[j].x}
                y2={pts[j].y}
                strokeWidth="1.0"
                strokeOpacity="0.8"
              />
            );
          }
        }
        return (
          <g stroke={stroke} strokeLinejoin="round">
            <polygon
              points={polyPoints(12, 12, 9, 6, -Math.PI / 2)}
              fill={fill}
              strokeWidth="1.7"
            />
            {lines}
          </g>
        );
      }

      // --- 6D ---
      case 'hexeract': {
        const outer = polyCoords(12, 12, 9.3, 12, Math.PI / 12);
        const core = polyCoords(12, 12, 4.1, 6, 0);
        return (
          <g stroke={stroke} strokeLinejoin="round">
            <polygon
              points={polyPoints(12, 12, 9.3, 12, Math.PI / 12)}
              fill={fill}
              strokeWidth="1.55"
            />
            {outer.map((p, i) => {
              const target = core[Math.floor(i / 2) % 6];
              return (
                <line
                  key={i}
                  x1={p.x}
                  y1={p.y}
                  x2={target.x}
                  y2={target.y}
                  strokeWidth="0.9"
                  strokeOpacity="0.75"
                />
              );
            })}
            <polygon
              points={polyPoints(12, 12, 4.1, 6, 0)}
              fill={`${color}3C`}
              strokeWidth="1.25"
            />
          </g>
        );
      }
      case 'hexacross': {
        const pts = polyCoords(12, 12, 9.3, 12, Math.PI / 12);
        return (
          <g stroke={stroke} strokeLinejoin="round">
            <polygon
              points={polyPoints(12, 12, 9.3, 12, Math.PI / 12)}
              fill={fill}
              strokeWidth="1.55"
            />
            {pts.map((p, i) => {
              const q = pts[(i + 4) % 12];
              return (
                <line
                  key={i}
                  x1={p.x}
                  y1={p.y}
                  x2={q.x}
                  y2={q.y}
                  strokeWidth="0.9"
                  strokeOpacity="0.8"
                />
              );
            })}
          </g>
        );
      }

      // --- 7D ---
      case 'hepteract': {
        const outer = polyCoords(12, 12, 9.4, 14, -Math.PI / 2);
        const inner = polyCoords(12, 12, 5.2, 7, -Math.PI / 2);
        return (
          <g stroke={stroke} strokeLinejoin="round">
            <polygon
              points={polyPoints(12, 12, 9.4, 14, -Math.PI / 2)}
              fill={fill}
              strokeWidth="1.5"
            />
            {outer.map((p, i) => {
              const t = inner[Math.floor(i / 2) % 7];
              return (
                <line
                  key={i}
                  x1={p.x}
                  y1={p.y}
                  x2={t.x}
                  y2={t.y}
                  strokeWidth="0.85"
                  strokeOpacity="0.75"
                />
              );
            })}
            {inner.map((p, i) => {
              const q = inner[(i + 2) % 7];
              return (
                <line
                  key={`s${i}`}
                  x1={p.x}
                  y1={p.y}
                  x2={q.x}
                  y2={q.y}
                  strokeWidth="0.95"
                />
              );
            })}
            <circle cx="12" cy="12" r="2.1" fill={`${color}44`} strokeWidth="1.1" />
          </g>
        );
      }
      case 'octazetton': {
        const pts = polyCoords(12, 12, 9.2, 8, Math.PI / 8);
        const lines: React.ReactNode[] = [];
        for (let i = 0; i < 8; i++) {
          for (let j = i + 2; j < 8; j++) {
            if (i === 0 && j === 7) continue;
            lines.push(
              <line
                key={`${i}-${j}`}
                x1={pts[i].x}
                y1={pts[i].y}
                x2={pts[j].x}
                y2={pts[j].y}
                strokeWidth="0.78"
                strokeOpacity="0.7"
              />
            );
          }
        }
        return (
          <g stroke={stroke} strokeLinejoin="round">
            <polygon
              points={polyPoints(12, 12, 9.2, 8, Math.PI / 8)}
              fill={fill}
              strokeWidth="1.6"
            />
            {lines}
          </g>
        );
      }

      // --- Mythic / Fantasy / Impossible Geometry ---
      case 'penrose-tribar':
        return (
          <g stroke={stroke} strokeWidth="1.45" strokeLinejoin="round">
            <polygon points="12,2.8 18.6,14.2 15.2,14.2 12,8.6 8.5,8.6" fill={`${color}20`} />
            <polygon points="20.4,17.4 7.4,17.4 9.1,14.2 15.2,14.2 18.6,14.2" fill={`${color}3A`} />
            <polygon points="3.6,17.4 10.2,6 12,8.6 9.1,14.2 7.4,17.4" fill={`${color}52`} />
          </g>
        );
      case 'klein-portal':
        return (
          <g stroke={stroke} strokeWidth="1.55" strokeLinejoin="round">
            <ellipse cx="12" cy="7.5" rx="6.5" ry="4.2" fill={`${color}20`} />
            <ellipse cx="12" cy="16.5" rx="6.5" ry="4.2" fill={`${color}3C`} />
            <circle cx="12" cy="12" r="2.2" fill="#F7F5F0" strokeWidth="1.4" />
          </g>
        );
      case 'hyperbolic-eye':
        return (
          <g stroke={stroke} strokeWidth="1.55" strokeLinejoin="round">
            <circle cx="12" cy="12" r="8.8" fill={`${color}18`} />
            <path
              d="M 12 3.2 Q 12 12 20.8 12 Q 12 12 12 20.8 Q 12 12 3.2 12 Q 12 12 12 3.2 Z"
              fill={`${color}42`}
            />
            <circle cx="12" cy="12" r="2.1" fill={stroke} stroke="none" />
          </g>
        );
      case 'chrono-spiral':
        return (
          <g stroke={stroke} strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="8.5" fill={`${color}14`} stroke="none" />
            <path d="M 12 12 C 14.5 9.5 18 11 17.5 14.5 C 16.8 19 10.5 21 6.5 18" fill="none" />
            <path d="M 12 12 C 9.5 14.5 6 13 6.5 9.5 C 7.2 5 13.5 3 17.5 6" fill="none" />
            <polygon points="12,9.2 14.8,12 12,14.8 9.2,12" fill={`${color}48`} strokeWidth="1.2" />
          </g>
        );
      case 'phase-rift':
        return (
          <g stroke={stroke} strokeWidth="1.45" strokeLinejoin="round">
            <line x1="8.8" y1="8.8" x2="15.2" y2="15.2" strokeDasharray="2 1.5" strokeWidth="1.2" />
            <path
              d="M 8.8 3 Q 8.8 8.8 14.6 8.8 Q 8.8 8.8 8.8 14.6 Q 8.8 8.8 3 8.8 Q 8.8 8.8 8.8 3 Z"
              fill={`${color}24`}
            />
            <path
              d="M 15.2 9.4 Q 15.2 15.2 21 15.2 Q 15.2 15.2 15.2 21 Q 15.2 15.2 9.4 15.2 Q 15.2 15.2 15.2 9.4 Z"
              fill={`${color}48`}
            />
          </g>
        );
      case 'aether-sigil':
        return (
          <g stroke={stroke} strokeWidth="1.45" strokeLinejoin="round">
            <circle cx="12" cy="12" r="8.8" fill={`${color}18`} />
            <polygon points={polyPoints(12, 12, 8.1, 3, -Math.PI / 2)} fill="none" strokeWidth="1.2" />
            <polygon points={polyPoints(12, 12, 8.1, 3, Math.PI / 2)} fill="none" strokeWidth="1.2" />
            <circle cx="12" cy="12" r="2.8" fill={`${color}44`} />
          </g>
        );
    }
  };

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      {renderShape()}
    </svg>
  );
};

export const BitformEmblem: React.FC = () => (
  <div className="flex items-center gap-3.5">
    <svg
      width="48"
      height="48"
      viewBox="0 0 48 48"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect x="2" y="2" width="44" height="44" rx="8" fill="#181C22" />
      <g fill="#4A5260">
        <rect x="8" y="8" width="4" height="4" rx="0.5" />
        <rect x="36" y="8" width="4" height="4" rx="0.5" />
        <rect x="8" y="36" width="4" height="4" rx="0.5" />
        <rect x="36" y="36" width="4" height="4" rx="0.5" />
      </g>
      <polygon
        points="24,10 36,16.8 24,23.6 12,16.8"
        fill="#5D8BF4"
        stroke="#F7F5F0"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <polygon
        points="12,16.8 24,23.6 24,37.2 12,30.4"
        fill="#295CE0"
        stroke="#F7F5F0"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <polygon
        points="24,23.6 36,16.8 36,30.4 24,37.2"
        fill="#1D44AA"
        stroke="#F7F5F0"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <polygon points="24,13.4 28.4,18.2 19.6,18.2" fill="#E8624A" />
    </svg>
    <div className="flex flex-col">
      <h1
        className="font-bold tracking-tight text-[#181C22] leading-none"
        style={{ fontFamily: 'var(--font-display)', fontSize: 'clamp(2.5rem, 4.4vw, 3.6rem)' }}
      >
        Bitform
      </h1>
    </div>
  </div>
);
