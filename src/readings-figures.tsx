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

// A person sitting cross-legged, seen from the front, no face; (0,0) is the ground under them, about 70 high. With
// `book` they hold an open book instead of resting their hands on their knees.
const Sitter = ({ at, book }: { at: string; book?: boolean }) => (
  <g transform={at}>
    <path d="M-31 -5 q0 -12 18 -12 h26 q18 0 18 12 q0 7 -8 7 h-46 q-8 0 -8 -7z" class="fig-legs" />
    <path d="M-12 -12 L-14 -40 q0 -8 8 -8 h12 q8 0 8 8 L12 -12 z" class="fig-accent-fill" />
    <path d={book ? "M-12 -42 q-9 9 -7 20 M12 -42 q9 9 7 20" : "M-12 -42 q-10 12 -13 27 M12 -42 q10 12 13 27"} class="fig-limb" />
    {book ? <path d="M-17 -35 L0 -31 L17 -35 V-16 L0 -12 L-17 -16z" class="fig-rust" /> : null}
    {book ? <path d="M0 -30 V-13" class="fig-vein" /> : null}
    <circle cx={book ? -18 : -25} cy={book ? -21 : -14} r="4" class="fig-skin" />
    <circle cx={book ? 18 : 25} cy={book ? -21 : -14} r="4" class="fig-skin" />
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
// upper body (degrees, positive to the right); `body` is the colour class of the top. `legs` is a path that replaces
// the straight legs (a stride, sitting on a seat); children (arms, a scarf) move with the upper body.
type StanderProps = { at: string; body?: string; bow?: number; legs?: string; children?: Child };
const Stander = ({ at, body, bow, legs, children }: StanderProps) => (
  <g transform={at}>
    {legs ? <path d={legs} class="fig-limb-dark" stroke-linejoin="round" /> : null}
    {legs ? null : <rect x="-7.5" y="-25" width="6.5" height="25" rx="3" class="fig-legs" />}
    {legs ? null : <rect x="1" y="-25" width="6.5" height="25" rx="3" class="fig-legs" />}
    <g transform={`rotate(${bow ?? 0} 0 -22)`}>
      <rect x="-3" y="-51" width="6" height="7" class="fig-skin" />
      <rect x="-9.5" y="-46" width="19" height="27" rx="7.5" class={body ?? "fig-accent-fill"} />
      <circle cx="0" cy="-57" r="8.5" class="fig-skin" />
      {children}
    </g>
  </g>
);
const STRIDE = "M0 -23 L-9 -3.5 M0 -23 L9 -3.5";
const SEATED = "M1 -22 H18 V-3.5";

// A Stander's arm with its hand, from the shoulder at (x,-41); `turn` in degrees: 0 hangs down, 90 points left, -90 right.
const Arm = ({ x, turn, body }: { x: number; turn: number; body?: string }) => (
  <g transform={`translate(${x} -41) rotate(${turn})`}>
    <rect x="-3.25" y="-3.25" width="6.5" height="23" rx="3.25" class={body ?? "fig-accent-fill"} />
    <circle cy="20" r="3.6" class="fig-skin" />
  </g>
);

// A speech bubble with two lines as its text; (0,0) is the tip of its tail, at the lower left.
const Bubble = ({ at }: { at: string }) => (
  <g transform={at}>
    <path d="M0 0 L4 -10 h-2 q-6 0 -6 -6 v-14 q0 -6 6 -6 h32 q6 0 6 6 v14 q0 6 -6 6 h-20z" class="fig-cloud" />
    <path d="M4 -27 h28 M4 -19 h17" class="fig-line-muted" />
  </g>
);

// A fir tree; (0,0) is the ground under it, 74 high.
const Fir = ({ at, cls }: { at: string; cls?: string }) => (
  <g transform={at}>
    <rect x="-3" y="-12" width="6" height="12" class="fig-rust" />
    <path d="M0 -74 L15 -46 H9 L20 -26 H12 L24 -8 H-24 L-12 -26 H-20 L-9 -46 H-15z" class={cls ?? "fig-grass-deep"} />
  </g>
);

// A label on a string; (0,0) is its hole, at the left end. Its picture goes in as children, centred on its own (0,0).
const Label = ({ at, children }: { at: string; children: Child }) => (
  <g transform={at}>
    <path d="M-9 0 L3 -17 H41 q5 0 5 5 V12 q0 5 -5 5 H3z" class="fig-badge" />
    <circle r="3" class="fig-dot" />
    <g transform="translate(25 0)">{children}</g>
  </g>
);

// The one person of "one-person", known by the scarf.
const Scarfed = ({ at, children }: { at: string; children?: Child }) => (
  <Stander at={at}>
    {children}
    <path
      d="M-4.25 -49 h8.5 a3.25 3.25 0 0 1 0 6.5 h-8.5 a3.25 3.25 0 0 1 0 -6.5z M4 -46 h.5 a2.5 2.5 0 0 1 2.5 2.5 v11 a2.5 2.5 0 0 1 -2.5 2.5 h-.5 a2.5 2.5 0 0 1 -2.5 -2.5 v-11 a2.5 2.5 0 0 1 2.5 -2.5z"
      class="fig-rust fig-edge"
    />
  </Stander>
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
  // A path with two equal ends: at the left one a person reads under a tree, at the right one three people are
  // together under bunting; someone walks in between, and arrows point both ways.
  "two-ends": () => (
    <Scene id="fig-ends" defs={<Arrow id="fig-ends-arrow" />}>
      <circle cx="160" cy="36" r="13" class="fig-sun" />
      <path d="M0 104 Q160 84 320 104 V160 H0z" class="fig-hill" />
      <path d="M0 126 Q160 114 320 126 V160 H0z" class="fig-grass" />
      <path d="M26 139 Q160 125 294 139 a5 5 0 0 1 0 10 Q160 135 26 149 a5 5 0 0 1 0 -10z" class="fig-sun" />
      <circle cx="58" cy="100" r="46" class="fig-ring" />
      <circle cx="262" cy="100" r="46" class="fig-ring" />
      <path d="M25 137 L27 70 h7 L36 137z" class="fig-rust" />
      <path d="M14 74 a15 15 0 0 1 2 -29 a19 19 0 0 1 35 0 a15 15 0 0 1 3 29 a12.5 12.5 0 0 1 -20 3 a12.5 12.5 0 0 1 -20 -3z" class="fig-grass-deep" />
      <Sitter at="translate(68 147) scale(.86)" book />
      <path d="M218 140 V52 M306 140 V52 M218 54 Q262 74 306 54" class="fig-line-muted" />
      <path d="M225 57 L235 60 L229 70z M299 57 L289 60 L295 70z" class="fig-warm" />
      <path d="M241 62 L251 63.5 L245 74z M283 62 L273 63.5 L279 74z" class="fig-rose" />
      <path d="M257 64 H267 L262 75z" class="fig-mat" />
      <Stander at="translate(236 147) scale(.86)" body="fig-mat">
        <Arm x={-7} turn={12} body="fig-mat" />
      </Stander>
      <Stander at="translate(262 147) scale(.86)" body="fig-rust">
        <Arm x={-7} turn={160} body="fig-rust" />
        <Arm x={7} turn={-160} body="fig-rust" />
      </Stander>
      <Stander at="translate(288 147) scale(.86)" body="fig-warm">
        <Arm x={7} turn={-12} body="fig-warm" />
      </Stander>
      <Stander at="translate(160 138) scale(.86)" legs={STRIDE}>
        <Arm x={-4} turn={35} />
        <Arm x={4} turn={-35} />
      </Stander>
      <path d="M138 106 H111" class="fig-line-accent" marker-end="url(#fig-ends-arrow)" />
      <path d="M182 106 H208" class="fig-line-accent" marker-end="url(#fig-ends-arrow)" />
    </Scene>
  ),
  // The same person, known by the scarf, in three places: 1 talking with friends, 2 careful at a desk, 3 silent in the woods.
  "one-person": () => (
    <Scene id="fig-person">
      <path d="M0 132 Q160 122 320 132 V160 H0z" class="fig-hill" />
      <path d="M107 18 V150 M213 18 V150" class="fig-line-muted fig-dotted" />
      <Stander at="translate(65 142)" body="fig-mat" />
      <Stander at="translate(89 142)" body="fig-warm" />
      <Scarfed at="translate(24 142)">
        <Arm x={-7} turn={20} />
        <Arm x={7} turn={-138} />
      </Scarfed>
      <Bubble at="translate(40 72)" />
      <Scarfed at="translate(160 138)">
        <path d="M-7 -40 Q-17 -32 -11 -25 M7 -40 Q17 -32 11 -25" class="fig-limb" />
      </Scarfed>
      <path d="M143 117 l6 -11 h22 l6 11z" class="fig-badge" />
      <circle cx="149" cy="112" r="3.6" class="fig-skin" />
      <circle cx="171" cy="112" r="3.6" class="fig-skin" />
      <rect x="118" y="115" width="84" height="6" rx="3" class="fig-rust" />
      <path d="M124 119 h6 v26 h-6z M190 119 h6 v26 h-6z" class="fig-rust" />
      <path d="M128 114 V96 L136 87" class="fig-line-muted" />
      <path d="M130 85 l9 -7 l8 13z" class="fig-warm" />
      <path d="M181 110.5 h16 v4.5 h-16z M183 105 h13 v4.5 h-13z" class="fig-mat" />
      <Fir at="translate(247 131) scale(.66)" cls="fig-grass" />
      <Fir at="translate(287 131) scale(.72)" cls="fig-grass" />
      <Fir at="translate(236 138) scale(.8)" />
      <Fir at="translate(296 141) scale(.86)" />
      <Scarfed at="translate(266 147)">
        <Arm x={-8} turn={8} />
        <Arm x={8} turn={-8} />
      </Scarfed>
      <Num x={20} y={24} n="1" />
      <Num x={127} y={24} n="2" />
      <Num x={233} y={24} n="3" />
    </Scene>
  ),
  // Three things to look at: 1 what set it off (a buzzing phone), 2 what the body did (raised shoulders, a fast heart),
  // 3 what the person did next (hurry off).
  "stress-log": () => (
    <Scene id="fig-log" defs={<Arrow id="fig-log-arrow" />}>
      <path d="M0 134 Q160 122 320 134 V160 H0z" class="fig-hill" />
      <circle cx="160" cy="98" r="43" class="fig-ring" />
      <rect x="22" y="112" width="44" height="6" rx="3" class="fig-rust" />
      <path d="M41 118 h6 v26 h-6z" class="fig-rust" />
      <rect x="31" y="66" width="26" height="46" rx="5" class="fig-legs" />
      <rect x="34" y="71" width="20" height="36" rx="2" class="fig-badge" />
      <path d="M37 78 h14 v10 h-7 l-4 5 v-5 h-3z" class="fig-warm" />
      <path d="M24 78 q-4 11 0 22 M16 82 q-3 7 0 14 M64 78 q4 11 0 22 M72 82 q3 7 0 14" class="fig-line-muted" />
      <Stander at="translate(160 144) scale(1.35)">
        <rect x="-13.5" y="-51" width="27" height="16" rx="7" class="fig-accent-fill" />
        <Arm x={-10.5} turn={8} />
        <Arm x={10.5} turn={-8} />
        <path d="M0 -33 c-8 -5 -7 -11.5 -3 -11.5 c2 0 3 1.3 3 3 c0 -1.7 1 -3 3 -3 c4 0 5 6.5 -3 11.5z" class="fig-rose fig-edge" />
      </Stander>
      <path d="M125 64 l8 4 l-4 5 l8 4 M195 64 l-8 4 l4 5 l-8 4" class="fig-line-muted" />
      <path d="M83 98 H106" class="fig-line-accent" marker-end="url(#fig-log-arrow)" />
      <path d="M208 98 H231" class="fig-line-accent" marker-end="url(#fig-log-arrow)" />
      <path d="M250 91 h7 M244 124 h11" class="fig-line-muted" />
      <Stander at="translate(283 144)" bow={14} legs="M0 -23 L-7 -13 L-18 -4 M0 -23 L12 -18 L13 -5">
        <Arm x={-3} turn={60} />
        <Arm x={3} turn={-75} />
      </Stander>
      <Num x={44} y={28} n="1" />
      <Num x={160} y={28} n="2" />
      <Num x={285} y={28} n="3" />
    </Scene>
  ),
  // A sheet of paper with a pencilled line down its middle: 1 a person takes the first small step of a longer stair, 2 the same
  // person stands in the rain under an umbrella, with a heart for the care they give themselves.
  "two-sides": () => (
    <Scene id="fig-sides">
      <rect width="320" height="160" class="fig-hill" />
      <path d="M36 10 h236 l16 16 v120 q0 4 -4 4 h-248 q-4 0 -4 -4 v-132 q0 -4 4 -4z" class="fig-badge" />
      <path d="M272 10 v12 q0 4 4 4 h12z" class="fig-grass" />
      <path d="M160 22 V112 M46 138 h102 M196 138 h80" class="fig-line-muted" />
      <g transform="translate(160 114) rotate(-38)">
        <path d="M0 0 L5.5 13 h-11z" class="fig-sun" />
        <path d="M0 0 L2.2 5 h-4.4z" class="fig-legs" />
        <path d="M-5.5 13 h11 v30 h-11z" class="fig-warm" />
        <path d="M-5.5 43 h11 v3 q0 3 -3 3 h-5 q-3 0 -3 -3z" class="fig-rose" />
      </g>
      <path d="M92 137 v-11 h15 v11z" class="fig-accent-fill" />
      <path d="M107 137 v-24 h14 v-13 h13 v-13 h13 v50z" class="fig-grass" />
      <Stander at="translate(79 137) scale(.92)" legs="M0 -23 L-7 -3.5 M0 -23 L15 -27 L19.5 -15.5">
        <Arm x={-4} turn={35} />
        <Arm x={4} turn={-80} />
      </Stander>
      <Cloud at="translate(184 10) scale(.6)" />
      <path d="M200 52 l-3 8 M216 48 l-3 8 M205 72 l-3 8 M203 96 l-3 8 M198 116 l-3 8 M282 58 l-3 8 M284 92 l-3 8 M278 110 l-3 8" class="fig-ripple" />
      <path d="M247 58 V104" class="fig-line-muted" />
      <path d="M213 82 a34 26 0 0 1 68 0 q-5.7 -5 -11.3 0 q-5.7 -5 -11.3 0 q-5.7 -5 -11.4 0 q-5.7 -5 -11.3 0 q-5.7 -5 -11.3 0 q-5.7 -5 -11.4 0z" class="fig-rust" />
      <Stander at="translate(232 137) scale(.92)">
        <Arm x={-7} turn={12} />
        <Arm x={5} turn={-60} />
        <path d="M-1 -27 c-8 -5 -7 -11.5 -3 -11.5 c2 0 3 1.3 3 3 c0 -1.7 1 -3 3 -3 c4 0 5 6.5 -3 11.5z" class="fig-rose fig-edge" />
      </Stander>
      <Num x={52} y={32} n="1" />
      <Num x={258} y={34} n="2" />
    </Scene>
  ),
  // One vague, blurred cloud hangs over a person; from it strings lead to four labels, each with its own clear shape.
  "finer-words": () => (
    <Scene
      id="fig-words"
      defs={
        <filter id="fig-words-blur" x="-20%" y="-30%" width="140%" height="160%">
          <feGaussianBlur stdDeviation="4" />
        </filter>
      }
    >
      <path d="M0 132 Q90 112 190 134 T320 128 V160 H0z" class="fig-hill" />
      <g filter="url(#fig-words-blur)" opacity=".5">
        <Cloud at="translate(12 3) scale(1.32)" cls="fig-muted-fill" />
      </g>
      <Sitter at="translate(68 152)" />
      <Label at="translate(184 28)">
        <path d="M2 -9 a9.5 9.5 0 1 0 9 13 a8 8 0 0 1 -9 -13z" class="fig-warm" />
      </Label>
      <Label at="translate(242 56)">
        <path d="M0 -10 q8 10 8 13 a8 8 0 0 1 -16 0 q0 -3 8 -13z" class="fig-mat" />
      </Label>
      <Label at="translate(184 88)">
        <path d="M0 -11 l2.5 5 l5.3 -1.8 l-1.8 5.3 l5 2.5 l-5 2.5 l1.8 5.3 l-5.3 -1.8 l-2.5 5 l-2.5 -5 l-5.3 1.8 l1.8 -5.3 l-5 -2.5 l5 -2.5 l-1.8 -5.3 l5.3 1.8z" class="fig-rust" />
      </Label>
      <Label at="translate(242 120)">
        <path d="M0 10 c-14 -9 -12 -19 -5 -19 c3 0 5 2 5 5 c0 -3 2 -5 5 -5 c7 0 9 10 -5 19z" class="fig-rose" />
      </Label>
      <path d="M124 30 Q152 14 180 26 M133 46 Q190 70 238 57 M128 60 Q150 84 180 88 M114 72 Q172 140 238 121" class="fig-line-muted fig-dashed" />
    </Scene>
  ),
  // A path: 1 a person with a feeling, 2 the urge as an arrow that pushes on, then a pause on a bench, and 3 the
  // signpost at the fork, where the action is chosen.
  "feeling-urge-action": () => (
    <Scene id="fig-urge">
      <circle cx="172" cy="28" r="12" class="fig-sun" />
      <path d="M0 98 Q90 78 180 92 T320 80 V160 H0z" class="fig-hill" />
      <path d="M0 126 H196 Q262 122 320 84 V101 Q276 128 240 133 Q284 135 320 146 V163 Q262 143 196 142 H0z" class="fig-sun" />
      <circle cx="170" cy="102" r="44" class="fig-ring" />
      <circle cx="170" cy="102" r="31" class="fig-ring" />
      <circle cx="36" cy="98" r="25" class="fig-glow" />
      <Stander at="translate(36 135)">
        <path d="M0 -26 c-8 -5 -7 -11.5 -3 -11.5 c2 0 3 1.3 3 3 c0 -1.7 1 -3 3 -3 c4 0 5 6.5 -3 11.5z" class="fig-rose fig-edge" />
      </Stander>
      <path d="M66 106 Q84 95 96 95 v-9 l24 15 l-24 15 v-9 Q84 107 66 106z" class="fig-rust" />
      <rect x="138" y="114" width="42" height="5" rx="2.5" class="fig-rust" />
      <path d="M143 118 h5 v17 h-5z M166 118 h5 v17 h-5z" class="fig-rust" />
      <Stander at="translate(161 136)" legs={SEATED}>
        <Arm x={1} turn={-42} />
      </Stander>
      <rect x="271" y="60" width="6" height="70" rx="3" class="fig-rust" />
      <path d="M264 64 h32 l8 7 l-8 7 h-32z" class="fig-warm" transform="rotate(-14 274 71)" />
      <path d="M264 85 h32 l8 7 l-8 7 h-32z" class="fig-warm" transform="rotate(10 274 92)" />
      <Num x={36} y={50} n="1" />
      <Num x={92} y={62} n="2" />
      <Num x={274} y={42} n="3" on />
    </Scene>
  ),
  // A loop: 1 a desk with work half done and a note stuck to it, a dashed line to 2 a child who calls, and 3 the person
  // on the way back to the note.
  "come-back": () => (
    <Scene id="fig-back" defs={<Arrow id="fig-back-arrow" />}>
      <path d="M0 130 Q160 118 320 130 V160 H0z" class="fig-hill" />
      <rect x="16" y="108" width="104" height="6" rx="3" class="fig-rust" />
      <path d="M24 112 h6 v34 h-6z M106 112 h6 v34 h-6z" class="fig-rust" />
      <rect x="32" y="62" width="62" height="42" rx="4" class="fig-glass" />
      <path d="M26 103 h74 l-4 5 h-66z" class="fig-legs" />
      <path d="M41 72 h28 M41 80 h28 M41 88 h15" class="fig-line-muted" />
      <circle cx="88" cy="86" r="21" class="fig-ring" />
      <path d="M77 75 h23 v16 l-7 7 h-16z" class="fig-warm" />
      <path d="M100 91 l-7 7 v-7z" class="fig-sun" />
      <path d="M81.5 81.5 h14 M81.5 87 h9" class="fig-vein" />
      <path d="M94 48 Q196 -10 258 78" class="fig-line-muted fig-dashed" />
      <Stander at="translate(264 144) scale(.72)" body="fig-mat">
        <Arm x={-7} turn={150} body="fig-mat" />
        <Arm x={7} turn={-15} body="fig-mat" />
      </Stander>
      <Bubble at="translate(276 93) scale(.8)" />
      <Stander at="translate(184 144) scale(-1 1)" legs={STRIDE} bow={5}>
        <Arm x={-4} turn={35} />
        <Arm x={4} turn={-45} />
      </Stander>
      <path d="M156 106 Q138 112 120 97" class="fig-line-accent" marker-end="url(#fig-back-arrow)" />
      <Num x={63} y={42} n="1" />
      <Num x={294} y={44} n="2" />
      <Num x={184} y={62} n="3" on />
    </Scene>
  ),
  // A stretch of time between two clocks: 1 the beginning and 2 the end, with a person at one task in between; after it
  // 3 the break, the same person stretching beside a hot drink. The line below runs on dotted through the break.
  "focus-block": () => (
    <Scene id="fig-block">
      <path d="M0 132 Q160 126 320 132 V160 H0z" class="fig-hill" />
      <rect x="40" y="60" width="152" height="80" class="fig-badge" />
      <rect x="37" y="48" width="6" height="96" rx="3" class="fig-rust" />
      <rect x="189" y="48" width="6" height="96" rx="3" class="fig-rust" />
      <circle cx="40" cy="38" r="15" class="fig-glass" />
      <circle cx="192" cy="38" r="15" class="fig-glass" />
      <path d="M40 28 V38 H34 M192 48 V38 L185.5 35.5" class="fig-line-muted" />
      <rect x="70" y="118" width="26" height="5" rx="2.5" class="fig-rust" />
      <path d="M74 122 h4.5 v18 h-4.5z M88 122 h4.5 v18 h-4.5z" class="fig-rust" />
      <rect x="102" y="107" width="70" height="6" rx="3" class="fig-rust" />
      <path d="M160 111 h6 v29 h-6z" class="fig-rust" />
      <path d="M112 107 l6 -10 q8 -3 13 0 q5 -3 13 0 l6 10 q-11 -4 -19 0 q-9 -4 -19 0z" class="fig-mat" />
      <path d="M131 98 V106" class="fig-vein" />
      <Stander at="translate(86 140)" legs={SEATED} bow={7}>
        <Arm x={2} turn={-62} />
      </Stander>
      <Stander at="translate(244 143)">
        <Arm x={-7} turn={155} />
        <Arm x={7} turn={-155} />
      </Stander>
      <rect x="278" y="118" width="28" height="5" rx="2.5" class="fig-rust" />
      <path d="M289.5 122 h5 v22 h-5z" class="fig-rust" />
      <path d="M284 106 h13 v9 q0 3 -3 3 h-7 q-3 0 -3 -3z M297 107.5 h1.5 a3.5 3.5 0 0 1 0 7 h-1.5 v-2 h1.5 a1.5 1.5 0 0 0 0 -3 h-1.5z" class="fig-warm" />
      <path d="M288 101 q-3 -4 0 -8 M294 101 q-3 -4 0 -8" class="fig-line-muted" />
      <path d="M40 151 H192" class="fig-line-accent" />
      <path d="M202 151 H304" class="fig-line-muted fig-dotted" />
      <Num x={71} y={38} n="1" />
      <Num x={161} y={38} n="2" />
      <Num x={244} y={38} n="3" />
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
