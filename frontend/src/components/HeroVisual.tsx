import React from 'react';

interface HeroVisualProps {
  topClasses?: Array<{ name: string; color: string }>;
}

const DEFAULT_TAGS = [
  { name: 'Car', color: '#28C7E8' },
  { name: 'Person', color: '#F59E0B' },
  { name: 'Bicycle', color: '#7955F5' },
];

export const HeroVisual: React.FC<HeroVisualProps> = ({ topClasses }) => {
  const tags = topClasses && topClasses.length > 0 ? topClasses.slice(0, 3) : DEFAULT_TAGS;

  return (
    <div className="relative flex items-center gap-4 select-none">
      {/* Holographic detection viewport */}
      <div className="relative w-52 h-32 rounded-xl overflow-hidden border border-[#28C7E8]/40 bg-[#081028]/80 shadow-[0_0_32px_-8px_rgba(40,199,232,0.5)]">
        <svg viewBox="0 0 220 130" className="w-full h-full">
          <defs>
            <linearGradient id="heroSky" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#132354" />
              <stop offset="100%" stopColor="#091026" />
            </linearGradient>
            <linearGradient id="carBody" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#1E4B9E" />
              <stop offset="100%" stopColor="#318BFF" />
            </linearGradient>
          </defs>
          <rect width="220" height="130" fill="url(#heroSky)" />
          {/* Subtle grid */}
          <path d="M0 78 L220 78 M0 96 L220 96 M40 78 L10 130 M110 78 L110 130 M180 78 L210 130" stroke="rgba(150,170,255,0.18)" strokeWidth="1" />
          {/* Stylized vehicle */}
          <rect x="64" y="64" width="84" height="30" rx="8" fill="url(#carBody)" />
          <path d="M80 64 L94 46 L128 46 L140 64 Z" fill="#28C7E8" fillOpacity="0.45" stroke="#28C7E8" strokeWidth="1" />
          <circle cx="84" cy="94" r="9" fill="#070B18" stroke="#96AAFF" strokeWidth="2" />
          <circle cx="130" cy="94" r="9" fill="#070B18" stroke="#96AAFF" strokeWidth="2" />
          {/* Pedestrian */}
          <circle cx="176" cy="54" r="5" fill="#F59E0B" />
          <rect x="171" y="61" width="10" height="24" rx="4" fill="#F59E0B" fillOpacity="0.75" />
          {/* Detection bounding boxes */}
          <rect x="57" y="40" width="98" height="66" rx="4" fill="none" stroke="#28C7E8" strokeWidth="1.8" strokeDasharray="4 2" />
          <rect x="57" y="28" width="38" height="12" rx="3" fill="#28C7E8" />
          <text x="62" y="37" fill="#070B18" fontSize="8" fontWeight="700">Car</text>
          <rect x="166" y="44" width="20" height="46" rx="3" fill="none" stroke="#F59E0B" strokeWidth="1.5" />
        </svg>
        {/* Corner scanning accents */}
        <div className="absolute top-1.5 left-1.5 w-2.5 h-2.5 border-t-2 border-l-2 border-[#28C7E8]" />
        <div className="absolute top-1.5 right-1.5 w-2.5 h-2.5 border-t-2 border-r-2 border-[#28C7E8]" />
        <div className="absolute bottom-1.5 left-1.5 w-2.5 h-2.5 border-b-2 border-l-2 border-[#28C7E8]" />
        <div className="absolute bottom-1.5 right-1.5 w-2.5 h-2.5 border-b-2 border-r-2 border-[#28C7E8]" />
      </div>

      {/* Floating label pills matching reference image */}
      <div className="hidden sm:flex flex-col gap-2.5">
        {tags.map((tag) => (
          <div
            key={tag.name}
            className="flex items-center gap-2.5 px-3.5 py-1.5 rounded-full glass-tile text-xs font-medium text-[#F4F6FF] shadow-md"
          >
            <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: tag.color }} />
            <span>{tag.name}</span>
          </div>
        ))}
      </div>
    </div>
  );
};
