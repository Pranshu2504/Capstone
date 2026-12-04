/** Line icons for the mirror display (24×24 grid, drawn with currentColor). */
import type { ReactNode } from 'react';

function Svg({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <svg
      className={`ico ${className ?? ''}`}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

export const TopIcon = () => (
  <Svg>
    <path d="M8 3.5 4 5.5 2.5 10l3 1.2V20.5h13V11.2l3-1.2L20 5.5l-4-2c-.6 1.6-2.2 2.5-4 2.5s-3.4-.9-4-2.5Z" />
  </Svg>
);

export const BottomIcon = () => (
  <Svg>
    <path d="M6 3h12l1.5 18h-5L12 10l-2.5 11h-5L6 3Z" />
    <path d="M6 7h12" />
  </Svg>
);

export const DressIcon = () => (
  <Svg>
    <path d="M9 2.5v3l-1.5 4L4 21h16l-3.5-11.5-1.5-4v-3" />
    <path d="M9 5.5c1 .8 2 1.2 3 1.2s2-.4 3-1.2" />
  </Svg>
);

export const HangerIcon = () => (
  <Svg>
    <path d="M12 7.5a2.2 2.2 0 1 1 2.2-2.2c0 1.2-1 1.6-1.6 2.1-.4.3-.6.7-.6 1.1V9" />
    <path d="M12 9 3 15.4c-.9.7-.4 2.1.7 2.1h16.6c1.1 0 1.6-1.4.7-2.1L12 9Z" />
  </Svg>
);

export const PhoneIcon = () => (
  <Svg>
    <rect x="6.5" y="2.5" width="11" height="19" rx="2.5" />
    <path d="M10.5 18.5h3" />
  </Svg>
);

export const CheckIcon = () => (
  <Svg>
    <path d="m5 12.5 4.5 4.5L19 7.5" />
  </Svg>
);

export const SparkIcon = () => (
  <Svg>
    <path d="M12 3c.4 3.9 2.1 5.6 6 6-3.9.4-5.6 2.1-6 6-.4-3.9-2.1-5.6-6-6 3.9-.4 5.6-2.1 6-6Z" />
    <path d="M18.5 15c.2 1.6.9 2.3 2.5 2.5-1.6.2-2.3.9-2.5 2.5-.2-1.6-.9-2.3-2.5-2.5 1.6-.2 2.3-.9 2.5-2.5Z" />
  </Svg>
);

const Sun = () => (
  <>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
  </>
);
const Cloud = ({ y = 0 }: { y?: number }) => (
  <path transform={`translate(0 ${y})`} d="M7 18.5h10a4 4 0 0 0 .6-8 5.5 5.5 0 0 0-10.6 1.2A3.4 3.4 0 0 0 7 18.5Z" />
);

/** Open-Meteo weather code → icon. */
export function WeatherIcon({ code }: { code: number }) {
  if (code === 0) return <Svg><Sun /></Svg>;
  if (code <= 3)
    return (
      <Svg>
        <path d="M8 2.5v1.5M3.8 4.3l1 1M2.5 8.5H4M12.2 5.3l1-1" />
        <path d="M5.4 11.4A3.6 3.6 0 1 1 11.6 8" />
        <path d="M9 20.5h9a3.6 3.6 0 0 0 .5-7.2 5 5 0 0 0-9.6 1.1A3.1 3.1 0 0 0 9 20.5Z" />
      </Svg>
    );
  if (code <= 48)
    return (
      <Svg>
        <Cloud y={-3} />
        <path d="M4 19h16M7 22h10" />
      </Svg>
    );
  if (code <= 67 || (code >= 80 && code <= 82))
    return (
      <Svg>
        <Cloud y={-4} />
        <path d="M8 17.5 7 21M12 17.5 11 21M16 17.5 15 21" />
      </Svg>
    );
  if (code <= 77)
    return (
      <Svg>
        <Cloud y={-4} />
        <path d="M8 18.5v.01M12 20.5v.01M16 18.5v.01M10 22v.01M14 22v.01" />
      </Svg>
    );
  return (
    <Svg>
      <Cloud y={-4} />
      <path d="m13 14.5-3 4h4l-3 4" />
    </Svg>
  );
}

export const CalendarIcon = () => (
  <Svg>
    <rect x="3.5" y="5" width="17" height="15.5" rx="3" />
    <path d="M3.5 10h17M8 3v4M16 3v4" />
  </Svg>
);

export const JacketIcon = () => (
  <Svg>
    <path d="M9 3.5 5 5.5 3 11v9.5h4.5V12M15 3.5l4 2 2 5.5v9.5h-4.5V12" />
    <path d="M9 3.5 12 7l3-3.5M12 7v13.5M7.5 20.5h9" />
  </Svg>
);

export const ShoeIcon = () => (
  <Svg>
    <path d="M3 17.5V9l4 .5 2.5 3 4.5 1.5 5 1.2c1.2.3 2 1.2 2 2.3v.5H3Z" />
    <path d="M3 20.5h18" />
  </Svg>
);

export const BagIcon = () => (
  <Svg>
    <path d="M5 8h14l-1 12.5H6L5 8Z" />
    <path d="M9 10V6.5a3 3 0 0 1 6 0V10" />
  </Svg>
);

export const ChevronLeft = () => (
  <Svg>
    <path d="m14.5 5-7 7 7 7" />
  </Svg>
);

export const ChevronRight = () => (
  <Svg>
    <path d="m9.5 5 7 7-7 7" />
  </Svg>
);

export const LeafIcon = () => (
  <Svg>
    <path d="M5 19c0-8 5-13 15-14-1 10-6 15-14 15" />
    <path d="M5 19c3-4 6-6.5 9-8" />
  </Svg>
);

export const UmbrellaIcon = () => (
  <Svg>
    <path d="M3 12a9 9 0 0 1 18 0H3Z" />
    <path d="M12 12v6.5a2 2 0 0 1-4 0" />
    <path d="M12 3v.5" />
  </Svg>
);

export const WasherIcon = () => (
  <Svg>
    <rect x="4" y="3" width="16" height="18" rx="2.5" />
    <circle cx="12" cy="13" r="4.5" />
    <path d="M7.5 6.5h.01M10.5 6.5h3" />
  </Svg>
);

export const AwayIcon = () => (
  <Svg>
    <path d="M4 20.5V5.5a2 2 0 0 1 2-2h7v17" />
    <path d="M13 3.5 19 6v14.5h-6" />
    <path d="M10.5 12.5h.01" />
  </Svg>
);

export const ChatIcon = () => (
  <Svg>
    <path d="M4.5 5.5h15a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5H10l-4.5 3.5v-3.5h-1A1.5 1.5 0 0 1 3 16V7a1.5 1.5 0 0 1 1.5-1.5Z" />
  </Svg>
);
