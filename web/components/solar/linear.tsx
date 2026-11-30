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

// More Solar Linear icons (drawings as published, stroke weight set by the <svg>).
const drawn = (body: string) => function SolarIcon({ className }: Props) {
  return <svg {...base} className={className} dangerouslySetInnerHTML={{ __html: body }} />;
};

export const ShareIcon = drawn("<g fill=\"none\" stroke=\"currentColor\" stroke-linecap=\"round\"><path d=\"M19.5 5.5C19.5 6.88071 18.3807 8 17 8C15.6193 8 14.5 6.88071 14.5 5.5C14.5 4.11929 15.6193 3 17 3C18.3807 3 19.5 4.11929 19.5 5.5Z\"/><path d=\"M14.5 18.5C14.5 17.1193 15.6193 16 17 16C18.3807 16 19.5 17.1193 19.5 18.5C19.5 19.8807 18.3807 21 17 21C15.6193 21 14.5 19.8807 14.5 18.5Z\"/><path d=\"M4.5 12C4.5 10.6193 5.61929 9.5 7 9.5C8.38071 9.5 9.5 10.6193 9.5 12C9.5 13.3807 8.38071 14.5 7 14.5C5.61929 14.5 4.5 13.3807 4.5 12Z\"/><path d=\"M9.09668 13.3628L14.9038 17.1374\"/><path d=\"M9.09668 10.6372L14.9039 6.86258\"/></g>");
export const LinkIcon = drawn("<g fill=\"none\" stroke=\"currentColor\" stroke-linecap=\"round\"><path d=\"M14.1625 18.4876L13.4417 19.2085C11.053 21.5972 7.18019 21.5972 4.79151 19.2085C2.40283 16.8198 2.40283 12.947 4.79151 10.5583L5.51236 9.83746\"/><path d=\"M9.83789 14.1625L14.163 9.8374\"/><path d=\"M9.83789 5.51236L10.5587 4.79151C12.9474 2.40283 16.8202 2.40283 19.2089 4.79151C21.5976 7.18019 21.5976 11.053 19.2089 13.4417L18.4881 14.1625\"/></g>");
export const CheckCircleIcon = drawn("<g fill=\"none\" stroke=\"currentColor\" stroke-linecap=\"round\"><circle cx=\"12\" cy=\"12\" r=\"10\"/><path stroke-linejoin=\"round\" d=\"M8.5 12.5L10.5 14.5L15.5 9.5\"/></g>");
export const DotsIcon = drawn("<g fill=\"none\" stroke=\"currentColor\" stroke-linecap=\"round\"><circle cx=\"5\" cy=\"12\" r=\"2\"/><circle cx=\"12\" cy=\"12\" r=\"2\"/><circle cx=\"19\" cy=\"12\" r=\"2\"/></g>");
export const CloseIcon = drawn("<g fill=\"none\" stroke=\"currentColor\" stroke-linecap=\"round\"><path d=\"M19.0068 5L5.00684 19\"/><path d=\"M19 19L5 5\"/></g>");
export const VideoFrameIcon = drawn("<g fill=\"none\" stroke=\"currentColor\" stroke-linecap=\"round\"><path d=\"M2 12C2 7.28595 2 4.92893 3.46447 3.46447C4.92893 2 7.28595 2 12 2C16.714 2 19.0711 2 20.5355 3.46447C22 4.92893 22 7.28595 22 12C22 16.714 22 19.0711 20.5355 20.5355C19.0711 22 16.714 22 12 22C7.28595 22 4.92893 22 3.46447 20.5355C2 19.0711 2 16.714 2 12Z\"/><path d=\"M21.5 17L2.5 17\"/><path d=\"M21.5 7L2.5 7\"/><path d=\"M12 17L12 22M12 2L12 7\"/><path d=\"M17 2.5L17 7M17 17L17 21.5\"/><path d=\"M7 17L7 21.5M7 2.5L7 7\"/><path d=\"M12.4112 10.4043C13.4704 11.1162 14 11.4722 14 12C14 12.5278 13.4704 12.8838 12.4112 13.5957C11.3375 14.3173 10.8006 14.6781 10.4003 14.4132C10 14.1483 10 13.4322 10 12C10 10.5678 10 9.85174 10.4003 9.58682C10.8006 9.3219 11.3375 9.68271 12.4112 10.4043Z\"/></g>");
export const PlayIcon = drawn("<path fill=\"none\" stroke=\"currentColor\" stroke-linecap=\"round\" d=\"M3 5.0329L3 18.9671C3 21.2763 5.53435 22.736 7.59662 21.6145L20.4086 14.6474C22.5305 13.4935 22.5305 10.5065 20.4086 9.35258L7.59661 2.38548C5.53435 1.26402 3 2.72368 3 5.0329Z\"/>");
export const PauseIcon = drawn("<g fill=\"none\" stroke=\"currentColor\" stroke-linecap=\"round\"><path d=\"M6 22C4.11438 22 3.17157 22 2.58579 21.4142C2 20.8284 2 19.8856 2 18V6C2 4.11438 2 3.17157 2.58579 2.58579C3.17157 2 4.11438 2 6 2C7.88562 2 8.82843 2 9.41421 2.58579C10 3.17157 10 4.11438 10 6V18C10 19.8856 10 20.8284 9.41421 21.4142C8.82843 22 7.88562 22 6 22Z\"/><path d=\"M18 22C16.1144 22 15.1716 22 14.5858 21.4142C14 20.8284 14 19.8856 14 18V6C14 4.11438 14 3.17157 14.5858 2.58579C15.1716 2 16.1144 2 18 2C19.8856 2 20.8284 2 21.4142 2.58579C22 3.17157 22 4.11438 22 6V18C22 19.8856 22 20.8284 21.4142 21.4142C20.8284 22 19.8856 22 18 22Z\"/></g>");
