/** The ploughed-field patterns round a city. */
const fields = [
  { id: "fld0", turn: 20, size: 6, fill: "#e4d6b2", line: "#bfa877", stroke: 1 },
  { id: "fld1", turn: -50, size: 6, fill: "#dfd3a8", line: "#b49f6c", stroke: 1 },
  { id: "fld2", turn: 80, size: 7, fill: "#e6dcbc", line: "#c3b083", stroke: 0.8 },
];

/** The glyphs, patterns and filters every sheet draws with. Render it once per page; sheets refer to it by ID.
 * Glyphs carry their colours as attributes: a stylesheet rule with an ancestor in its selector does not reach inside a <use>. */
export function MapDefs() {
  const ink = "#3b2f23";
  return (
    <svg width="0" height="0" className="atlas-sheet map-defs" aria-hidden="true">
      <defs>
        {fields.map(({ id, turn, size, fill, line, stroke }) => (
          <pattern key={id} id={id} width={size} height={size} patternUnits="userSpaceOnUse" patternTransform={`rotate(${turn})`}>
            <rect width={size} height={size} fill={fill} />
            <path d={`M0 ${size / 2}H${size}`} stroke={line} strokeWidth={stroke} />
          </pattern>
        ))}
        {/* As tall as a sheet can be; the sheet itself clips to its own height. */}
        <clipPath id="map-clip"><rect width="1000" height="2000" /></clipPath>
        <filter id="map-grain" x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" seed="3" />
          <feColorMatrix values="0 0 0 0 .23 0 0 0 0 .18 0 0 0 0 .13 0 0 0 .5 0" />
        </filter>
        <g id="g-tree"><path d="M0 5V8.5" stroke={ink} strokeWidth="1" /><path d="M0-10L5-1H2L5.5 5H-5.5L-2-1H-5Z" fill="#6f8b4c" stroke={ink} strokeWidth=".7" strokeLinejoin="round" /></g>
        <g id="g-tree2"><path d="M0 8V1" stroke={ink} strokeWidth="1" /><path d="M-5.5 2C-8.5-3-3.5-10 0-8.5C3.5-10 8.5-3 5.5 2Z" fill="#86a25e" stroke={ink} strokeWidth=".7" /></g>
        <g id="g-peak"><path d="M-14 6L-2-13L4-4L7-8L15 6Z" fill="#efe6d2" stroke={ink} strokeWidth="1.1" strokeLinejoin="round" /><path d="M-2-13L4-4L7-8L15 6H2Z" fill={ink} opacity=".3" /></g>
        <g id="g-hill"><path d="M-9 3Q0-8 9 3" fill="#efe6d2" stroke={ink} strokeWidth="1" /><path d="M1-2.5Q5-1 9 3H3Z" fill={ink} opacity=".22" /></g>
        <g id="g-tuft"><path d="M-4 2L-5.5-3M0 2V-4M4 2L5.5-3M-6.5 2.5H6.5" stroke="#55734f" strokeWidth="1" fill="none" strokeLinecap="round" /></g>
        <g id="g-wave"><path d="M-7 0q3.5-3 7 0t7 0" fill="none" stroke="#5c878c" strokeWidth="1" strokeLinecap="round" /></g>
        <g id="g-sea"><use href="#g-wave" y="-3" /><use href="#g-wave" x="-3" y="4" /></g>
        <g id="g-land"><path d="M-10 4Q-7-2-3-2Q-1-8 3-5Q5-3 5-1Q10-1 10 4Q5 8-1 6Q-7 8-10 4Z" fill="#d9d4a3" stroke={ink} strokeWidth="1" strokeLinejoin="round" /><path d="M-12 9Q-7 7-3 9M3 9Q8 7 12 9" fill="none" stroke="#5c878c" strokeWidth="1" strokeLinecap="round" /></g>
        <g id="g-lake"><ellipse rx="9" ry="5.5" fill="#a9c4c4" stroke={ink} strokeWidth="1" /></g>
        <g id="g-house"><rect x="-2.6" y="-2" width="5.2" height="4" fill="#cbb089" stroke={ink} strokeWidth=".6" /></g>
        <g id="g-keep"><path d="M-7 6V-4H-4V-7H-1.5V-4H1.5V-7H4V-4H7V6Z" fill="#b3261e" stroke={ink} strokeWidth="1.2" strokeLinejoin="round" /><path d="M-1.8 6V2.2a1.8 1.8 0 0 1 3.6 0V6" fill={ink} /></g>
        <g id="g-castle"><path d="M-10 7V-3H-12V-8H-9V-6H-7V-8H-4V-3H4V-8H7V-6H9V-8H12V-3H10V7Z" fill="#efe6d2" stroke={ink} strokeWidth="1.2" strokeLinejoin="round" /><path d="M-2 7V2a2 2 0 0 1 4 0V7" fill={ink} /><path d="M0-3V-12L5-10.5L0-9" fill="#b3261e" stroke={ink} strokeWidth=".8" /></g>
        <g id="g-town"><circle r="6" fill="#efe6d2" stroke={ink} strokeWidth="1.7" /><circle r="2.4" fill="#b3261e" /></g>
        <g id="g-village"><circle r="3.6" fill="#b3261e" stroke={ink} strokeWidth="1.1" /></g>
        <g id="g-crossroads"><circle r="7" fill="#efe6d2" stroke={ink} strokeWidth="1" /><path d="M-5 0H5M0-5V5" fill="none" stroke={ink} strokeWidth="1.7" strokeLinecap="round" /></g>
        <g id="g-anchor"><circle r="9.5" fill="#efe6d2" stroke={ink} strokeWidth="1" /><g fill="none" stroke={ink} strokeWidth="1.5" strokeLinecap="round"><circle cy="-5.5" r="1.8" /><path d="M0-3.7V6M-3.5-1H3.5M-5.5 2Q-4.5 6.5 0 6.5Q4.5 6.5 5.5 2" /></g></g>
        <g id="g-inn"><path d="M-4 7V-7H5" stroke={ink} strokeWidth="1.4" fill="none" /><rect x="0" y="-5" width="6.5" height="5.5" fill="#b3261e" stroke={ink} strokeWidth=".8" /></g>
        <g id="g-temple"><path d="M-7-1L0-7L7-1Z" fill="#efe6d2" stroke={ink} strokeWidth="1.1" strokeLinejoin="round" /><path d="M-5-1V6M-1.7-1V6M1.7-1V6M5-1V6M-7 6.5H7" stroke={ink} strokeWidth="1.1" /></g>
        <g id="g-realm"><path d="M-8 5V-4L-4 0L0-6L4 0L8-4V5Z" fill="#d8b25a" stroke={ink} strokeWidth="1.1" strokeLinejoin="round" /><path d="M-8 5H8" stroke={ink} strokeWidth="1.6" /><circle cx="-8" cy="-4" r="1.2" fill={ink} /><circle cy="-6" r="1.2" fill={ink} /><circle cx="8" cy="-4" r="1.2" fill={ink} /></g>
        <g id="g-region"><path d="M-4 8V-8" stroke={ink} strokeWidth="1.3" strokeLinecap="round" /><path d="M-4-8L7-4.5L3-2.5L7 0L-4 0Z" fill="#6f8fa8" stroke={ink} strokeWidth=".8" strokeLinejoin="round" /></g>
        <g id="g-building"><rect x="-5" y="-4" width="10" height="8" fill="#cbb089" stroke={ink} strokeWidth="1" /><path d="M-5.8-4L0-8.5L5.8-4Z" fill="#a9876a" stroke={ink} strokeWidth="1" strokeLinejoin="round" /></g>
        <g id="g-district"><use href="#g-house" x="-4" y="-3" /><use href="#g-house" x="3.5" y="-1" /><use href="#g-house" x="-1" y="4" /></g>
      </defs>
    </svg>
  );
}
