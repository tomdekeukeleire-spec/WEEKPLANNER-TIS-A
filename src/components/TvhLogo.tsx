import { useState } from 'react';

interface TvhLogoProps {
  /* Optionele extra CSS-klassen voor maatvoering en positionering */
  className?: string;
}

/**
 * TVH merkblok voor de Weekplanner.
 *
 * Probeert eerst /tvh-logo.svg uit de public/-map te laden; bij een fout
 * (of ontbrekend bestand) valt het component veilig terug op de ingebouwde SVG.
 */
export default function TvhLogo({ className = 'h-8 w-auto' }: TvhLogoProps) {
  const [useFallbackSvg, setUseFallbackSvg] = useState(false);

  return (
    <div
      className={`inline-flex items-center bg-[#E30613] text-white px-3.5 py-1.5 rounded-l-md rounded-tr-md shadow-sm select-none ${className}`}
      style={{
        clipPath: 'polygon(0 0, 100% 0, 93% 100%, 0% 100%)',
        paddingRight: '20px',
      }}
    >
      {!useFallbackSvg ? (
        <img
          src="/tvh-logo.svg"
          alt="TVH"
          className="h-6 w-auto object-contain"
          onError={() => {
            try {
              setUseFallbackSvg(true);
            } catch {
              // Veilig negeren bij unmount
            }
          }}
        />
      ) : (
        <svg
          className="h-6 w-auto text-white shrink-0"
          viewBox="0 0 260 66"
          fill="currentColor"
          aria-label="TVH"
        >
          {/* Schuine TVH letters */}
          <path d="M8 10h42l-3 10H33L22 57H10l11-37H5l3-10zm46 0h12l4 33 16-33h12L86 57H74L54 10zm49 0h12l-4 18h18l4-18h12L144 57h-12l5-19h-18l-5 19h-12l11-47z" />
          {/* Heftruck-contour */}
          <path
            d="M161 16h34c4 0 6 2 5 6l-6 23h-10l5-21h-22l-4 16c6-3 13-3 19 0 6 3 10 8 11 15h-10c-2-5-6-8-12-8-6 0-11 3-14 8h-10l10-36z"
            fill="none"
            stroke="currentColor"
            strokeWidth="5"
            strokeLinejoin="round"
          />
          {/* Wielen */}
          <path d="M165 57a10 10 0 0 1 19 0h-6a4 4 0 0 0-7 0h-6zm26 0a10 10 0 0 1 19 0h-6a4 4 0 0 0-7 0h-6z" />
          {/* Mast / L */}
          <path d="M214 4h7v35h20v7h-27V4z" />
          {/* Registered symbool */}
          <circle cx="247" cy="15" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
          <text
            x="247"
            y="17.8"
            textAnchor="middle"
            fontSize="8.5"
            fontWeight="700"
            fontFamily="Inter, sans-serif"
          >
            R
          </text>
        </svg>
      )}
    </div>
  );
}
