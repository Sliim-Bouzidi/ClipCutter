// Solar icons, Linear style (the player's Solar set with continuous strokes: no "Broken" gaps), for buttons.
// Solar icons by 480 Design, CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/); paths from Iconify.

type Props = { className?: string };
const base = {
  viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round",
  strokeLinejoin: "round", "aria-hidden": true, focusable: false,
} as const;

export const ArrowRightIcon = ({ className }: Props) => (
  <svg {...base} className={className}><path d="M4 12H20M14 18L20 12L14 6" /></svg>
);

export const ScissorsIcon = ({ className }: Props) => (
  <svg {...base} className={className}>
    <path d="M16.4013 20.5L6 2M22 19C22 20.6569 20.6569 22 19 22C17.3431 22 16 20.6569 16 19C16 17.3431 17.3431 16 19 16C20.6569 16 22 17.3431 22 19Z" />
    <path d="M7.59865 20.5L18 2M2 19C2 20.6569 3.34315 22 5 22C6.65685 22 8 20.6569 8 19C8 17.3431 6.65685 16 5 16C3.34315 16 2 17.3431 2 19Z" />
  </svg>
);

export const DownloadIcon = ({ className }: Props) => (
  <svg {...base} className={className}>
    <path d="M3 15C3 17.8284 3 19.2426 3.87868 20.1213C4.75736 21 6.17157 21 9 21H15C17.8284 21 19.2426 21 20.1213 20.1213C21 19.2426 21 17.8284 21 15" />
    <path d="M12 3V16M8 11.625L12 16L16 11.625" />
  </svg>
);

export const SearchIcon = ({ className }: Props) => (
  <svg {...base} className={className}>
    <circle cx="11.5" cy="11.5" r="9.5" />
    <path d="M18.2168 18.2178L21.9994 22.0004" />
  </svg>
);
