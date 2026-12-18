// The drawings in readings (plan §6.5, slice R1; owner: "please also add drawings and diagrams if needed"). Inline SVG,
// no words inside (only the digits 1–3), so one drawing serves EN/HU/DE; the reading's caption, in the reader's
// language, says what it shows, and the drawing itself is hidden from screen readers. Colours come from the theme
// through classes (CSP: no style attributes), so dark mode works.
import type { Child } from "hono/jsx";

const Arrow = ({ id }: { id: string }) => (
  <marker id={id} viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
    <path d="M0 0 L10 5 L0 10 z" class="fig-accent-fill" />
  </marker>
);

const Num = ({ x, y, n, on }: { x: number; y: number; n: string; on?: boolean }) => (
  <>
    <circle cx={x} cy={y} r="11" class={on ? "fig-accent-fill" : "fig-badge"} />
    <text x={x} y={y + 0.5} class={on ? "fig-num fig-num-on-accent" : "fig-num"} text-anchor="middle" dominant-baseline="central">
      {n}
    </text>
  </>
);

// The shared frame: a soft rounded panel that everything is clipped to, so the drawings read as one set.
const Scene = ({ id, defs, children }: { id: string; defs?: Child; children: Child }) => (
  <>
    <defs>
      <clipPath id={`${id}-clip`}>
        <rect width="320" height="160" rx="14" />
      </clipPath>
      {defs}
    </defs>
    <g clip-path={`url(#${id}-clip)`}>
      <rect width="320" height="160" class="fig-bg" />
      {children}
    </g>
  </>
);

// A person sitting cross-legged, seen from the front, no face; (0,0) is the ground under them, about 70 high.
const Sitter = ({ at }: { at: string }) => (
  <g transform={at}>
    <path d="M-31 -5 q0 -12 18 -12 h26 q18 0 18 12 q0 7 -8 7 h-46 q-8 0 -8 -7z" class="fig-legs" />
    <path d="M-12 -12 L-14 -40 q0 -8 8 -8 h12 q8 0 8 8 L12 -12 z" class="fig-accent-fill" />
    <path d="M-12 -42 q-10 12 -13 27 M12 -42 q10 12 13 27" class="fig-limb" />
    <circle cx="-25" cy="-14" r="4" class="fig-skin" />
    <circle cx="25" cy="-14" r="4" class="fig-skin" />
    <rect x="-3.5" y="-53" width="7" height="7" class="fig-skin" />
    <circle cx="0" cy="-60" r="10.5" class="fig-skin" />
  </g>
);

const Cloud = ({ at, cls }: { at: string; cls?: string }) => (
  <path transform={at} d="M16 20 a16 16 0 0 1 28 -8 a18 18 0 0 1 30 12 a14 14 0 0 1 -4 27 h-52 a16 16 0 0 1 -2 -31 z" class={cls ?? "fig-cloud"} />
);

const Leaf = ({ at, cls }: { at: string; cls: string }) => (
  <g transform={at}>
    <path d="M-22 -3 h8 M-26 3 h10" class="fig-ripple" />
    <path d="M-10 0 q10 -11 20 0 q-10 11 -20 0z" class={cls} />
    <path d="M-6 0 h12" class="fig-vein" />
  </g>
);

// A person standing, seen from the front, no face; (0,0) is the ground under them, about 65 high. `bow` leans the
// upper body (degrees, positive to the right); `body` is the colour class of the top.
const Stander = ({ at, body, bow }: { at: string; body?: string; bow?: number }) => (
  <g transform={at}>
    <rect x="-7.5" y="-25" width="6.5" height="25" rx="3" class="fig-legs" />
    <rect x="1" y="-25" width="6.5" height="25" rx="3" class="fig-legs" />
    <g transform={`rotate(${bow ?? 0} 0 -22)`}>
      <rect x="-3" y="-51" width="6" height="7" class="fig-skin" />
      <rect x="-9.5" y="-46" width="19" height="27" rx="7.5" class={body ?? "fig-accent-fill"} />
      <circle cx="0" cy="-57" r="8.5" class="fig-skin" />
    </g>
  </g>
);

// A fence running away from the viewer: a post at each step `t` (0 near, 1 at the horizon) and two rails between.
const fencePost = (t: number) => ({ x: 190 - 60 * t, y: 152 - 74 * t, h: 34 - 20 * t });
const FenceRun = ({ ts }: { ts: number[] }) => (
  <>
    {ts.slice(1).map((t, i) => {
      const a = fencePost(ts[i]!);
      const b = fencePost(t);
      return [0.3, 0.72].map((f) => (
        <path
          d={`M${a.x} ${a.y - a.h * f} L${b.x} ${b.y - b.h * f} v${b.h * 0.13} L${a.x} ${a.y - a.h * f + a.h * 0.13}z`}
          class="fig-rust"
        />
      ));
    })}
    {ts.map((t) => {
      const p = fencePost(t);
      const w = p.h * 0.17;
      return <rect x={p.x - w / 2} y={p.y - p.h} width={w} height={p.h} rx={w / 2} class="fig-rust" />;
    })}
  </>
);

const DRAWINGS: Record<string, () => Child> = {
  // A person sits on a hill, the breath as soft rings; a dashed line drifts to a thought cloud; an arrow comes back.
  "breath-loop": () => (
    <Scene id="fig-breath" defs={<Arrow id="fig-breath-arrow" />}>
      <circle cx="38" cy="34" r="14" class="fig-sun" />
      <path d="M0 122 Q80 94 170 114 T320 100 V160 H0z" class="fig-hill" />
      <path d="M0 142 Q100 124 200 140 T320 134 V160 H0z" class="fig-grass" />
      <circle cx="104" cy="106" r="50" class="fig-ring" />
      <circle cx="104" cy="106" r="35" class="fig-ring" />
      <Sitter at="translate(104 142)" />
      <Cloud at="translate(214 12)" />
      <circle cx="247" cy="46" r="3" class="fig-muted-fill" />
      <circle cx="260" cy="46" r="3" class="fig-muted-fill" />
      <circle cx="273" cy="46" r="3" class="fig-muted-fill" />
      <path d="M120 70 Q160 24 210 40" class="fig-line-muted fig-dashed" />
      <path d="M244 76 Q222 126 146 112" class="fig-line-accent" marker-end="url(#fig-breath-arrow)" />
    </Scene>
  ),
  // A person lies on a mat, feet left, head right; a warm band of attention is at the knees and steps on to the head.
  "body-scan": () => (
    <Scene id="fig-body" defs={<Arrow id="fig-body-arrow" />}>
      <rect y="126" width="320" height="34" class="fig-hill" />
      <path d="M294 108 q-16 -14 -10 -34 q14 10 10 34 q-2 -24 12 -40 q10 22 -12 40" class="fig-grass" />
      <path d="M284 106 h20 l-3 20 h-14z" class="fig-rust" />
      <rect x="40" y="118" width="232" height="8" rx="4" class="fig-mat" />
      <rect x="228" y="110" width="36" height="9" rx="4.5" class="fig-badge" />
      <rect x="62" y="102" width="102" height="16" rx="8" class="fig-legs" />
      <path d="M56 118 v-22 q0 -5 5 -5 q5 0 5 5 v22z" class="fig-skin" />
      <rect x="152" y="95" width="76" height="23" rx="10" class="fig-accent-fill" />
      <path d="M216 106 L172 111" class="fig-limb-dark" />
      <circle cx="168" cy="111.5" r="4" class="fig-skin" />
      <rect x="224" y="101" width="10" height="8" class="fig-skin" />
      <circle cx="244" cy="101" r="11" class="fig-skin" />
      <rect x="97" y="88" width="30" height="40" rx="13" class="fig-glow" />
      <path d="M62 44 Q155 26 244 44" class="fig-line-accent" marker-end="url(#fig-body-arrow)" />
      <circle cx="62" cy="68" r="4" class="fig-accent-fill" />
      <circle cx="87" cy="68" r="4" class="fig-accent-fill" />
      <circle cx="112" cy="68" r="11" class="fig-ring" />
      <circle cx="112" cy="68" r="6" class="fig-warm" />
      <circle cx="145" cy="68" r="4" class="fig-dot" />
      <circle cx="178" cy="68" r="4" class="fig-dot" />
      <circle cx="211" cy="68" r="4" class="fig-dot" />
      <circle cx="244" cy="68" r="4" class="fig-dot" />
    </Scene>
  ),
  // A stream with leaves floating to the right; a person watches from the near bank.
  "leaves-stream": () => (
    <Scene id="fig-stream">
      <circle cx="272" cy="28" r="13" class="fig-sun" />
      <path d="M0 60 Q60 36 130 52 T250 44 T320 50 V84 H0z" class="fig-hill" />
      <path d="M0 66 C70 56 110 78 170 68 S270 58 320 66 V122 H0z" class="fig-water" />
      <path d="M150 74 q8 -4 16 0 M222 104 q8 -4 16 0 M96 100 q8 -4 16 0 M292 78 q8 -4 16 0" class="fig-ripple" />
      <Leaf at="translate(128 86) rotate(-8)" cls="fig-grass-deep" />
      <Leaf at="translate(196 92) rotate(10)" cls="fig-warm" />
      <Leaf at="translate(258 80) rotate(-14)" cls="fig-rust" />
      <path d="M0 118 C60 104 120 124 190 114 S280 106 320 116 V160 H0z" class="fig-grass" />
      <path d="M150 132 l-3 -9 M154 132 v-11 M158 132 l3 -9 M246 138 l-3 -9 M250 138 v-11 M254 138 l3 -9" class="fig-blade" />
      <path d="M296 120 v-34 M304 122 v-26 M288 122 v-22" class="fig-blade" />
      <rect x="293" y="80" width="6" height="14" rx="3" class="fig-rust" />
      <rect x="301" y="92" width="6" height="12" rx="3" class="fig-rust" />
      <Sitter at="translate(60 152) scale(.86)" />
    </Scene>
  ),
  // An hourglass: wide (1 notice), narrow (2 gather on the breath), wide again (3 the whole body); a person sits by it.
  "breathing-space": () => (
    <Scene
      id="fig-space"
      defs={
        <clipPath id="fig-space-glass">
          <path d="M170 20 H240 C240 52 212 62 212 80 C212 98 240 108 240 140 H170 C170 108 198 98 198 80 C198 62 170 52 170 20 z" />
        </clipPath>
      }
    >
      <path d="M0 140 Q100 126 200 138 T320 134 V160 H0z" class="fig-hill" />
      <circle cx="74" cy="108" r="46" class="fig-ring" />
      <circle cx="74" cy="108" r="32" class="fig-ring" />
      <Sitter at="translate(74 146)" />
      <path d="M170 20 H240 C240 52 212 62 212 80 C212 98 240 108 240 140 H170 C170 108 198 98 198 80 C198 62 170 52 170 20 z" class="fig-glass" />
      <g clip-path="url(#fig-space-glass)">
        <rect x="165" y="44" width="80" height="36" class="fig-sun" />
        <path d="M165 142 Q205 100 245 142z" class="fig-sun" />
      </g>
      <path d="M205 78 V124" class="fig-sand" />
      <rect x="160" y="12" width="90" height="9" rx="4.5" class="fig-rust" />
      <rect x="160" y="139" width="90" height="9" rx="4.5" class="fig-rust" />
      <path d="M246 40 H262 M218 80 H262 M246 120 H262" class="fig-line-muted fig-dotted" />
      <Num x={276} y={40} n="1" />
      <Num x={276} y={80} n="2" on />
      <Num x={276} y={120} n="3" />
    </Scene>
  ),
  // Three overlapping circles, 1 mindfulness, 2 common humanity, 3 kindness, with a heart where they meet.
  "three-circles": () => (
    <Scene id="fig-circles">
      <circle cx="30" cy="124" r="40" class="fig-hill" />
      <circle cx="296" cy="30" r="34" class="fig-hill" />
      <circle cx="128" cy="60" r="45" class="fig-venn fig-venn-a" />
      <circle cx="192" cy="60" r="45" class="fig-venn fig-venn-b" />
      <circle cx="160" cy="104" r="45" class="fig-venn fig-venn-c" />
      <path d="M160 88 c-14 -9 -12 -20 -5 -20 c3 0 5 2 5 5 c0 -3 2 -5 5 -5 c7 0 9 11 -5 20z" class="fig-rose" />
      <Num x={106} y={48} n="1" />
      <Num x={214} y={48} n="2" />
      <Num x={160} y={128} n="3" />
    </Scene>
  ),
  // A low fence runs away between two sides of a meadow, its gate standing open onto the near side; a person on each
  // side: 1 your side, 2 the gate, 3 the other person's side.
  "fence-gate": () => (
    <Scene id="fig-fence">
      <circle cx="276" cy="30" r="13" class="fig-sun" />
      <Cloud at="translate(22 6) scale(.7)" />
      <path d="M0 84 Q70 72 130 78 L197 160 H0z" class="fig-grass" />
      <path d="M130 78 Q230 70 320 84 V160 H197z" class="fig-hill" />
      <path d="M30 126 Q110 107 157 107 Q215 107 296 122 v9 Q215 116 157 116 Q110 116 30 136z" class="fig-sun" />
      <path d="M20 150 l-3 -9 M24 150 v-11 M28 150 l3 -9 M116 96 l-2 -6 M119 96 v-8 M122 96 l2 -6" class="fig-blade" />
      <FenceRun ts={[0.7, 0.85, 1]} />
      <path d="M139 97 h3.5 v3 h23.5 v3.5 h-8.5 v10.5 h8.5 v3.5 h-23.5 v3 h-3.5z M142.5 103.5 v10.5 h5 v-10.5z M151 103.5 v10.5 h3 v-10.5z" class="fig-warm" fill-rule="evenodd" />
      <FenceRun ts={[-0.2, 0, 0.2, 0.4]} />
      <Stander at="translate(76 132)" />
      <Stander at="translate(252 130)" body="fig-mat" />
      <Num x={34} y={100} n="1" />
      <Num x={170} y={76} n="2" on />
      <Num x={292} y={100} n="3" />
    </Scene>
  ),
  // Three pairs of people: 1 one made small and bowed beside the other, 2 the two level with each other, 3 one tall
  // and leaning over the other.
  "three-styles": () => (
    <Scene id="fig-styles">
      <path d="M0 134 Q160 122 320 134 V160 H0z" class="fig-hill" />
      <path d="M107 18 V150 M213 18 V150" class="fig-line-muted fig-dotted" />
      <circle cx="160" cy="102" r="46" class="fig-ring" />
      <Stander at="translate(36 140) scale(.7)" bow={20} />
      <Stander at="translate(72 140)" body="fig-mat" />
      <Stander at="translate(142 138)" />
      <Stander at="translate(178 138)" body="fig-mat" />
      <Stander at="translate(244 140) scale(1.25)" bow={16} />
      <Stander at="translate(286 140) scale(.7)" body="fig-mat" />
      <Num x={53} y={26} n="1" />
      <Num x={160} y={26} n="2" on />
      <Num x={267} y={26} n="3" />
    </Scene>
  ),
};

export const FIGURE_NAMES = Object.keys(DRAWINGS);

/** A drawing with its caption. An unknown name (the build already refuses it) shows the caption only. */
export function ReadingFigure({ name, caption }: { name: string; caption: string }) {
  const draw = DRAWINGS[name];
  return (
    <figure class="reading-fig">
      {draw ? (
        <svg viewBox="0 0 320 160" class="fig-svg" aria-hidden="true" focusable="false">
          {draw()}
        </svg>
      ) : null}
      <figcaption>{caption}</figcaption>
    </figure>
  );
}
