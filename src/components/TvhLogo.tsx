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
        <span className="inline-flex items-baseline gap-0.5 leading-none select-none" aria-label="TVH">
          <span className="text-[20px] font-black italic tracking-[-0.08em] text-white">
            TVH
          </span>
          <span className="text-[9px] font-bold not-italic -translate-y-2 text-white/90">
            ®
          </span>
        </span>
      )}
    </div>
  );
}
