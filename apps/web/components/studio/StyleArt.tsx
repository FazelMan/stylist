'use client';
/**
 * Abstract pictures of the studio's choices (owner request 2026-12-20, ADR 0078): a line figure
 * for every pose, a flat sketch for every background and a bust for every head covering. Drawn
 * once in code: no AI image, no cost, no network (CLAUDE.md rule 9); they only show the idea of
 * the style next to its name.
 */
import {
  POSE_GROUPS,
  type Headwear,
  type PersonaDescription,
  type PoseGroup,
  type StudioPose,
  type StudioScene,
} from '@stylist/contracts';
import { cn } from '@stylist/ui';
import { type ReactNode, useId } from 'react';

type P = readonly [number, number];
type Facing = 'FRONT' | 'LEFT' | 'RIGHT' | 'BACK' | 'LAUGH';
interface Figure {
  /** Shoulders and hips (viewer's left first). */
  sh?: readonly [P, P];
  hip?: readonly [P, P];
  /** Elbow and hand of the viewer's left and right arms. */
  arms: readonly [P, P, P, P];
  /** Knee and foot of the viewer's left and right legs. */
  legs: readonly [P, P, P, P];
  facing?: Facing;
  head?: P;
  extra?: 'motion' | 'turn' | 'wall' | 'jacket' | 'half';
}

const SH: readonly [P, P] = [
  [22, 23],
  [38, 23],
];
const HIP: readonly [P, P] = [
  [25, 52],
  [35, 52],
];
const STAND: Figure['legs'] = [
  [27, 72],
  [26, 92],
  [34, 72],
  [36, 92],
];
const LOOSE: Figure['arms'] = [
  [20, 37],
  [19, 50],
  [40, 37],
  [41, 50],
];
const NARROW_SH: readonly [P, P] = [
  [24, 23],
  [36, 23],
];
const NARROW_HIP: readonly [P, P] = [
  [26, 52],
  [34, 52],
];

const POSES: Record<StudioPose, Figure> = {
  FRONT: { arms: LOOSE, legs: STAND },
  THREE_QUARTER: {
    sh: NARROW_SH,
    hip: NARROW_HIP,
    arms: [
      [23, 37],
      [23, 50],
      [37, 37],
      [38, 50],
    ],
    legs: [
      [28, 72],
      [27, 92],
      [33, 72],
      [35, 91],
    ],
    facing: 'RIGHT',
  },
  SIDE: {
    sh: [
      [28, 23],
      [33, 23],
    ],
    hip: [
      [28, 52],
      [32, 52],
    ],
    arms: [
      [29, 37],
      [30, 50],
      [32, 37],
      [33, 50],
    ],
    legs: [
      [29, 72],
      [28, 92],
      [31, 72],
      [32, 92],
    ],
    facing: 'RIGHT',
  },
  BACK: { arms: LOOSE, legs: STAND, facing: 'BACK' },
  OVER_SHOULDER: {
    sh: NARROW_SH,
    hip: NARROW_HIP,
    arms: [
      [23, 37],
      [23, 50],
      [37, 37],
      [38, 50],
    ],
    legs: STAND,
    facing: 'LEFT',
    head: [28, 12],
  },
  WALKING: {
    arms: [
      [19, 36],
      [22, 48],
      [41, 37],
      [39, 49],
    ],
    legs: [
      [27, 70],
      [25, 92],
      [35, 73],
      [37, 87],
    ],
    extra: 'motion',
  },
  WALKING_SIDE: {
    sh: [
      [28, 23],
      [33, 23],
    ],
    hip: [
      [28, 52],
      [32, 52],
    ],
    arms: [
      [26, 37],
      [23, 48],
      [34, 37],
      [37, 48],
    ],
    legs: [
      [24, 72],
      [18, 90],
      [35, 71],
      [40, 91],
    ],
    facing: 'RIGHT',
    extra: 'motion',
  },
  MID_TURN: {
    arms: [
      [16, 35],
      [12, 44],
      [42, 38],
      [40, 50],
    ],
    legs: STAND,
    extra: 'turn',
  },
  HAND_ON_HIP: {
    arms: [
      [20, 37],
      [19, 50],
      [46, 40],
      [36, 50],
    ],
    legs: [
      [28, 72],
      [29, 92],
      [34, 72],
      [36, 92],
    ],
  },
  HANDS_ON_HIPS: {
    arms: [
      [14, 40],
      [25, 50],
      [46, 40],
      [35, 50],
    ],
    legs: [
      [25, 72],
      [23, 92],
      [35, 72],
      [37, 92],
    ],
  },
  ONE_HAND_POCKET: {
    arms: [
      [20, 37],
      [19, 50],
      [41, 39],
      [35, 53],
    ],
    legs: STAND,
  },
  HANDS_IN_POCKETS: {
    arms: [
      [19, 39],
      [25, 53],
      [41, 39],
      [35, 53],
    ],
    legs: STAND,
  },
  THUMBS_IN_POCKETS: {
    arms: [
      [20, 40],
      [27, 53],
      [40, 40],
      [33, 53],
    ],
    legs: [
      [29, 71],
      [28, 92],
      [34, 72],
      [36, 92],
    ],
  },
  HAND_TO_COLLAR: {
    arms: [
      [20, 37],
      [19, 50],
      [41, 36],
      [33, 25],
    ],
    legs: STAND,
  },
  HAND_NEAR_FACE: {
    arms: [
      [20, 37],
      [19, 50],
      [45, 22],
      [37, 11],
    ],
    legs: STAND,
  },
  ADJUST_CUFF: {
    arms: [
      [22, 40],
      [30, 46],
      [38, 40],
      [31, 47],
    ],
    legs: STAND,
  },
  HANDS_CLASPED: {
    arms: [
      [21, 40],
      [29, 54],
      [39, 40],
      [31, 54],
    ],
    legs: STAND,
  },
  OPEN_JACKET: {
    arms: [
      [18, 38],
      [26, 41],
      [42, 38],
      [34, 41],
    ],
    legs: STAND,
    extra: 'jacket',
  },
  CROSSED_ANKLES: {
    arms: LOOSE,
    legs: [
      [28, 72],
      [33, 92],
      [32, 72],
      [27, 92],
    ],
  },
  WIDE_STANCE: {
    arms: [
      [18, 37],
      [16, 50],
      [42, 37],
      [44, 50],
    ],
    legs: [
      [22, 72],
      [16, 92],
      [38, 72],
      [44, 92],
    ],
  },
  LEAN_WALL: {
    arms: [
      [19, 37],
      [21, 50],
      [40, 37],
      [41, 50],
    ],
    legs: [
      [28, 72],
      [33, 92],
      [32, 72],
      [27, 92],
    ],
    extra: 'wall',
  },
  KNEE_BENT: {
    arms: LOOSE,
    legs: [
      [30, 70],
      [27, 92],
      [34, 72],
      [36, 92],
    ],
  },
  LAUGHING: { arms: LOOSE, legs: STAND, facing: 'LAUGH', head: [32, 12] },
  LOOK_AWAY: { arms: LOOSE, legs: STAND, facing: 'LEFT' },
  HALF_BODY_SMILE: { arms: LOOSE, legs: STAND, extra: 'half' },
};

// A fashion croquis (owner feedback 2026-12-21: the line figures looked ugly): a faceless
// mannequin in a long-sleeved manteau, trousers and the default bandana, on a studio sweep with
// a floor shadow. The joints of each pose stay the same; only the drawing changed.
const SKIN = '#E8C9B0';
const SKIN_SHADE = '#D9B396';
const TROUSERS = '#3A3340';
const SCARF = '#231C22';

const seg = (...pts: P[]) => pts.map((q, i) => `${i === 0 ? 'M' : 'L'}${q[0]} ${q[1]}`).join('');
const mid = (a: P, b: P, t = 0.5): P => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** The manteau: shoulders to a soft waist, flaring to a hem at mid-thigh. */
function coat(sl: P, sr: P, hl: P, hr: P): string {
  const waistY = sl[1] + (hl[1] - sl[1]) * 0.55;
  const hemY = hl[1] + 13;
  const w = (hr[0] - hl[0]) / 2;
  return [
    `M${sl[0]} ${sl[1] + 1}`,
    `Q${sl[0] - 0.5} ${waistY - 6} ${hl[0] + 0.5} ${waistY}`,
    `Q${hl[0] - 1} ${hl[1]} ${hl[0] - w * 0.55} ${hemY}`,
    `Q${(hl[0] + hr[0]) / 2} ${hemY + 2} ${hr[0] + w * 0.55} ${hemY}`,
    `Q${hr[0] + 1} ${hr[1]} ${hr[0] - 0.5} ${waistY}`,
    `Q${sr[0] + 0.5} ${waistY - 6} ${sr[0]} ${sr[1] + 1}`,
    `Q${(sl[0] + sr[0]) / 2} ${sl[1] + 4} ${sl[0]} ${sl[1] + 1}Z`,
  ].join('');
}

/** An abstract figure of a pose of the library (fashion croquis). */
export function PoseArt({ pose, className }: { pose: StudioPose; className?: string }) {
  const uid = useId().replace(/:/g, '');
  const f = POSES[pose];
  const [sl, sr] = f.sh ?? SH;
  const [hl, hr] = f.hip ?? HIP;
  const [le, lh, re, rh] = f.arms;
  const [lk, lf, rk, rf] = f.legs;
  const head = f.head ?? [30, 12];
  const facing = f.facing ?? 'FRONT';
  const half = f.extra === 'half';
  const view = half ? '6 0 48 66' : '0 0 60 100';
  const neck: P = [(sl[0] + sr[0]) / 2, sl[1] - 1];
  // The knot of the bandana sits at the nape: behind the head, opposite to where she looks.
  const knot: P | null =
    facing === 'RIGHT'
      ? [head[0] - 6.5, head[1] + 2]
      : facing === 'LEFT'
        ? [head[0] + 6.5, head[1] + 2]
        : facing === 'BACK'
          ? [head[0], head[1] + 5.5]
          : null;
  const tilt = facing === 'LAUGH' ? 10 : facing === 'LEFT' ? -6 : facing === 'RIGHT' ? 6 : 0;
  const limb = (a: P, b: P, c: P, color: string, w1: number, w2: number) => (
    <g stroke={color} strokeLinecap="round" fill="none">
      <path d={seg(a, b)} strokeWidth={w1} />
      <path d={seg(b, c)} strokeWidth={w2} />
    </g>
  );
  // A sleeve covers the arm to the wrist; the hand is a small skin oval.
  const arm = (s: P, e: P, h: P) => (
    <g>
      {limb(s, e, mid(e, h, 0.86), `url(#${uid}-coat)`, 5.2, 4.2)}
      <circle cx={h[0]} cy={h[1]} r="1.9" fill={SKIN} />
    </g>
  );
  const leg = (h: P, k: P, foot: P) => (
    <g>
      {limb(h, k, foot, TROUSERS, 6.4, 5)}
      <ellipse cx={foot[0]} cy={foot[1] + 1.2} rx="3" ry="1.5" fill={SCARF} />
    </g>
  );
  return (
    <svg viewBox={view} className={cn('h-full w-full', className)} aria-hidden="true">
      <defs>
        <linearGradient id={`${uid}-sweep`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FBF8F6" />
          <stop offset="0.78" stopColor="#F1EAE6" />
          <stop offset="1" stopColor="#E7DED8" />
        </linearGradient>
        <linearGradient id={`${uid}-coat`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--color-brand-400)" />
          <stop offset="1" stopColor="var(--color-brand-600)" />
        </linearGradient>
      </defs>
      <rect x="0" y="0" width="60" height="100" fill={`url(#${uid}-sweep)`} />
      {half ? null : <ellipse cx="30" cy="94.5" rx="15" ry="2.6" fill="#000" opacity="0.08" />}
      {f.extra === 'wall' ? <rect x="3" y="0" width="7" height="100" fill="#E2D8D1" /> : null}
      {f.extra === 'motion' ? (
        <g stroke="var(--color-brand-200)" strokeWidth="1.2" strokeLinecap="round">
          <path d="M7 40h6M5 47h8M7 54h6" />
        </g>
      ) : null}
      {f.extra === 'turn' ? (
        <path
          d="M14 66q16 9 32 0"
          stroke="var(--color-brand-200)"
          strokeWidth="1.2"
          fill="none"
          strokeLinecap="round"
        />
      ) : null}
      <g transform={f.extra === 'wall' ? 'rotate(-7 30 92)' : undefined}>
        {leg(hl, lk, lf)}
        {leg(hr, rk, rf)}
        <path d={seg(neck, [neck[0], neck[1] - 5])} stroke={SKIN_SHADE} strokeWidth="3.4" />
        {arm(sl, le, lh)}
        <path d={coat(sl, sr, hl, hr)} fill={`url(#${uid}-coat)`} />
        {f.extra === 'jacket' ? (
          <g stroke="var(--color-brand-100)" strokeWidth="0.9" fill="none" opacity="0.8">
            <path d={`M${neck[0] - 1.5} ${neck[1] + 3}L${neck[0] - 3} ${hl[1] + 12}`} />
            <path d={`M${neck[0] + 1.5} ${neck[1] + 3}L${neck[0] + 3} ${hr[1] + 12}`} />
          </g>
        ) : (
          <path
            d={`M${neck[0]} ${neck[1] + 3}L${neck[0]} ${hl[1] + 12}`}
            stroke="var(--color-brand-700)"
            strokeWidth="0.5"
            opacity="0.5"
          />
        )}
        {arm(sr, re, rh)}
        <g transform={`rotate(${String(tilt)} ${head[0]} ${head[1] + 6})`}>
          <ellipse cx={head[0]} cy={head[1] + 0.6} rx="4.6" ry="5.8" fill={SKIN} />
          {/* The bandana: over the crown and the ears, a hint of the forehead showing. */}
          <path
            d={
              facing === 'BACK'
                ? `M${head[0] - 5.2} ${head[1] + 2}Q${head[0] - 5.6} ${head[1] - 6.4} ${head[0]} ${head[1] - 6.6}Q${head[0] + 5.6} ${head[1] - 6.4} ${head[0] + 5.2} ${head[1] + 2}Q${head[0]} ${head[1] + 6} ${head[0] - 5.2} ${head[1] + 2}Z`
                : `M${head[0] - 5.1} ${head[1] + 2.6}Q${head[0] - 5.8} ${head[1] - 6.2} ${head[0]} ${head[1] - 6.4}Q${head[0] + 5.8} ${head[1] - 6.2} ${head[0] + 5.1} ${head[1] + 2.6}Q${head[0] + 3.6} ${head[1] - 2.6} ${head[0]} ${head[1] - 2.8}Q${head[0] - 3.6} ${head[1] - 2.6} ${head[0] - 5.1} ${head[1] + 2.6}Z`
            }
            fill={SCARF}
          />
          {knot ? (
            <g fill={SCARF}>
              <circle cx={knot[0]} cy={knot[1]} r="1.6" />
              <path
                d={`M${knot[0]} ${knot[1]}l${facing === 'LEFT' ? 2.4 : facing === 'RIGHT' ? -2.4 : -1.2} 4.5l1.4 -0.6z`}
              />
            </g>
          ) : null}
          {facing === 'LAUGH' ? (
            <path
              d={`M${head[0] - 1.8} ${head[1] + 2.6}q1.8 1.8 3.6 0`}
              stroke={SKIN_SHADE}
              strokeWidth="0.9"
              fill="none"
              strokeLinecap="round"
            />
          ) : null}
        </g>
      </g>
    </svg>
  );
}

/** A flat sketch of a background: a plain colour or a scene. */
export function BackdropArt({
  backdrop,
  hex,
  className,
}: {
  backdrop: 'WHITE' | 'GRAY' | 'BRAND' | StudioScene;
  hex?: string;
  className?: string;
}) {
  const plain: Record<'WHITE' | 'GRAY' | 'BRAND', string> = {
    WHITE: '#FFFFFF',
    GRAY: '#E5E7EB',
    BRAND: hex ?? '#E9D8D3',
  };
  const scene: Record<StudioScene, ReactNode> = {
    STREET: (
      <>
        <rect width="60" height="40" fill="#EEF2F7" />
        <rect x="2" y="12" width="12" height="24" fill="#CBD5E1" />
        <rect x="16" y="6" width="10" height="30" fill="#94A3B8" />
        <rect x="40" y="10" width="16" height="26" fill="#CBD5E1" />
        <rect x="0" y="36" width="60" height="4" fill="#9CA3AF" />
        <path d="M5 16h2M9 16h2M5 22h2M9 22h2M19 10h2M19 16h2M44 14h3M50 14h3" stroke="#fff" />
      </>
    ),
    CAFE: (
      <>
        <rect width="60" height="40" fill="#F5EBDD" />
        <path d="M30 0v8" stroke="#A16207" />
        <path d="M24 12h12l-3-4h-6z" fill="#A16207" />
        <ellipse cx="44" cy="30" rx="9" ry="2" fill="#B45309" />
        <path d="M44 30v8" stroke="#B45309" strokeWidth="1.5" />
        <rect x="41" y="25" width="4" height="4" rx="1" fill="#fff" />
        <rect x="4" y="18" width="14" height="10" fill="#FDE68A" opacity=".6" />
      </>
    ),
    NATURE: (
      <>
        <rect width="60" height="40" fill="#E0F2FE" />
        <path d="M0 32q15-10 30 0t30 0v8H0z" fill="#86EFAC" />
        <circle cx="12" cy="20" r="7" fill="#4ADE80" />
        <path d="M12 26v8" stroke="#92400E" strokeWidth="1.5" />
        <circle cx="48" cy="18" r="8" fill="#22C55E" />
        <path d="M48 25v9" stroke="#92400E" strokeWidth="1.5" />
      </>
    ),
    LOFT: (
      <>
        <rect width="60" height="40" fill="#F3F4F6" />
        <rect x="8" y="4" width="28" height="26" fill="#DBEAFE" stroke="#374151" />
        <path d="M17 4v26M26 4v26M8 13h28M8 22h28" stroke="#374151" strokeWidth=".8" />
        <rect x="0" y="34" width="60" height="6" fill="#D6C4A8" />
      </>
    ),
    BOUTIQUE: (
      <>
        <rect width="60" height="40" fill="#FAF5F0" />
        <path d="M6 8h48" stroke="#6B7280" strokeWidth="1.5" />
        {[10, 20, 30, 40, 50].map((x, i) => (
          <path
            key={x}
            d={`M${x} 8v2l-4 3v14h8v-14l-4-3`}
            fill={['#FCA5A5', '#FDE68A', '#A5B4FC', '#D1D5DB', '#86EFAC'][i]}
          />
        ))}
        <rect x="0" y="34" width="60" height="6" fill="#E7DED3" />
      </>
    ),
  };
  return (
    <svg viewBox="0 0 60 40" className={cn('h-full w-full', className)} aria-hidden="true">
      {backdrop in plain ? (
        <>
          <rect
            width="60"
            height="40"
            fill={plain[backdrop as 'WHITE' | 'GRAY' | 'BRAND']}
            stroke="#E5E7EB"
          />
          <circle cx="30" cy="12" r="4" fill="#D1D5DB" />
          <path d="M24 36q0-18 6-18t6 18z" fill="#D1D5DB" />
        </>
      ) : (
        scene[backdrop as StudioScene]
      )}
    </svg>
  );
}

type HeadLook = Headwear | 'NONE' | PersonaDescription['hair'];

// Fashion-portrait busts (owner feedback 2026-12-21: «جذابترش کن»): an oval face with closed
// eyes, the shoulders in the brand colour, and each covering in its own fabric colour and folds.
const HAIR = '#3B2418';
const HAIR_LIGHT = '#5A3524';
const FOLD = { stroke: '#FFFFFF', strokeOpacity: 0.35, strokeWidth: 0.5, fill: 'none' } as const;

/** Cloth over the crown that frames the face, the forehead line just showing. */
const crown = (fill: string) => (
  <path
    d="M12.6 19Q11.8 8 20 7.4Q28.2 8 27.4 19Q26.3 11.8 20 11.4Q13.7 11.8 12.6 19Z"
    fill={fill}
  />
);
/** Parted hair in front of the crown. */
const fringe = (
  <path
    d="M12.6 15.5Q12.4 7 20 7Q27.6 7 27.4 15.5Q25.5 10 20.6 9.6L20 11L19.4 9.6Q14.5 10 12.6 15.5Z"
    fill={HAIR}
  />
);
/** Cloth wrapped under the chin, over the neck (full cover). */
const chinWrap = (fill: string) => (
  <path d="M13 21.5Q20 31 27 21.5Q28 28 20 30.5Q12 28 13 21.5Z" fill={fill} />
);

interface HeadLayer {
  back?: ReactNode;
  front?: ReactNode;
  /** A full cover hides the neck. */
  neck?: boolean;
}

const HEAD_LAYERS: Partial<Record<HeadLook, HeadLayer>> = {
  BANDANA: {
    front: (
      <>
        {crown('#1F1A1E')}
        <circle cx="28.3" cy="16.8" r="1.5" fill="#1F1A1E" />
        <path d="M28.3 16.8l3.6 4.2l-1.4 0.8zM28.3 16.8l1.2 5.4l-1.5 0.2z" fill="#1F1A1E" />
        <path d="M14 15Q20 9.4 26 15" {...FOLD} />
      </>
    ),
  },
  SCARF: {
    back: (
      <path d="M11.5 19Q10.5 6 20 6Q29.5 6 28.5 19Q29 26 34 31H6Q11 26 11.5 19Z" fill="#C98B98" />
    ),
    front: (
      <>
        {crown('#C98B98')}
        {chinWrap('#B9798A')}
        <path d="M15 27.5Q20 30 25 27.5M14 16Q20 9 26 16" {...FOLD} />
      </>
    ),
    neck: false,
  },
  SHAWL: {
    back: <path d="M11 19Q10 5.5 20 5.5Q30 5.5 29 19L35 40H5Z" fill="#C9A98A" />,
    front: (
      <>
        {crown('#C9A98A')}
        {chinWrap('#B8966F')}
        <path d="M23 26Q31 30 29.5 40H23Q25 33 21 28.5Z" fill="#B8966F" />
        <path d="M24.5 30Q27 34 26.5 39M14 16Q20 9 26 16" {...FOLD} />
      </>
    ),
    neck: false,
  },
  SPORTS_HIJAB: {
    back: <path d="M12 19Q11.5 7 20 7Q28.5 7 28 19Q28.5 27 20 30Q11.5 27 12 19Z" fill="#26232B" />,
    front: (
      <>
        <path
          d="M12.9 18Q12.5 8.3 20 8Q27.5 8.3 27.1 18Q26 10.8 20 10.4Q14 10.8 12.9 18Z"
          fill="#26232B"
        />
        {chinWrap('#26232B')}
        <path d="M13.6 20Q20 28 26.4 20" stroke="#6A6377" strokeWidth="0.6" fill="none" />
      </>
    ),
    neck: false,
  },
  TURBAN: {
    back: <path d="M14.5 22h11v9h-11z" fill="#B5603F" />,
    front: (
      <>
        <path
          d="M12.4 15Q10.8 4.6 20 5Q29.2 4.6 27.6 15Q24 10.8 20 11.2Q16 10.8 12.4 15Z"
          fill="#C46C48"
        />
        <path d="M13.5 12Q19 4.5 26 9.5M14.5 14Q20 7 26.5 13M16 6.5Q22 8 25 13" {...FOLD} />
        <circle cx="20" cy="9.4" r="1.6" fill="#B5603F" />
      </>
    ),
    neck: false,
  },
  LOOSE_SHAWL: {
    back: (
      <>
        <path d="M11.5 15Q11 5.8 20 5.8Q29 5.8 28.5 15L33.5 40H6.5Z" fill="#EADBC9" />
        <path d="M12 17Q11 7 20 7.5Q29 7 28 17L29 28H11Z" fill={HAIR} />
      </>
    ),
    front: (
      <>
        {fringe}
        <path
          d="M12.2 13Q13 6.4 20 6.3Q27 6.4 27.8 13Q24 8.6 20 8.7Q16 8.6 12.2 13Z"
          fill="#EADBC9"
        />
        <path
          d="M8.5 31Q9 36 8 40M31.5 31Q31 36 32 40"
          stroke="#D3BFA6"
          strokeWidth="0.6"
          fill="none"
        />
      </>
    ),
  },
  HEADBAND: {
    back: <path d="M12 17Q11 7 20 7.5Q29 7 28 17L28.5 26H11.5Z" fill={HAIR} />,
    front: (
      <>
        {fringe}
        <path d="M12.7 12.6Q20 6.2 27.3 12.6L27 15Q20 9.4 13 15Z" fill="#8FA58A" />
      </>
    ),
  },
  HAIRBAND: {
    back: <path d="M12 17Q11 7 20 7.5Q29 7 28 17L28.5 26H11.5Z" fill={HAIR} />,
    front: (
      <>
        {fringe}
        <path
          d="M13 12Q20 5.6 27 12"
          stroke="#C9A44C"
          strokeWidth="1.2"
          fill="none"
          strokeLinecap="round"
        />
      </>
    ),
  },
  CAP: {
    back: <path d="M12.5 16Q12 9 20 9Q28 9 27.5 16L28 24H12Z" fill={HAIR} />,
    front: (
      <>
        <path d="M12.4 13.8Q12.5 6.2 20 6.1Q27.5 6.2 27.6 13.8Z" fill="#2C3E5C" />
        <path d="M24 13.2L34.5 13.8Q33.5 15.8 26 15.1Z" fill="#22324D" />
        <circle cx="20" cy="6.5" r="0.7" fill="#22324D" />
      </>
    ),
  },
  BEANIE: {
    back: <path d="M12.5 16Q12 9 20 9Q28 9 27.5 16L28 24H12Z" fill={HAIR} />,
    front: (
      <>
        <path d="M12.3 14.4Q12 5 20 4.8Q28 5 27.7 14.4Z" fill="#D4A24C" />
        <path d="M12.1 12.2H27.9V15H12.1Z" fill="#C18F38" />
        <circle cx="20" cy="4.4" r="1.7" fill="#D4A24C" />
        <path d="M15 6.8V12M17.5 5.6V12M20 5.3V12M22.5 5.6V12M25 6.8V12" {...FOLD} />
      </>
    ),
  },
  BUCKET_HAT: {
    back: <path d="M12.5 16Q12 9 20 9Q28 9 27.5 16L28 24H12Z" fill={HAIR} />,
    front: (
      <>
        <path d="M14.2 11.8Q14.8 5.4 20 5.4Q25.2 5.4 25.8 11.8Z" fill="#6F8FB3" />
        <path d="M9.6 14.4Q20 8.6 30.4 14.4Q20 12.4 9.6 14.4Z" fill="#5C7DA2" />
      </>
    ),
  },
  LONG_WAVY: {
    back: (
      <path
        d="M12 17Q10 6 20 6.6Q30 6 28 17Q31 23 28.5 28Q31 33 29 37H11Q9 33 11.5 28Q9 23 12 17Z"
        fill={HAIR}
      />
    ),
    front: (
      <>
        {fringe}
        <path
          d="M12 22Q10.5 27 12.5 31M28 22Q29.5 27 27.5 31"
          stroke={HAIR_LIGHT}
          strokeWidth="0.7"
          fill="none"
        />
      </>
    ),
  },
  LONG_STRAIGHT: {
    back: <path d="M12 16Q11 6.5 20 6.6Q29 6.5 28 16L29 37H11Z" fill={HAIR} />,
    front: fringe,
  },
  SHOULDER: {
    back: (
      <path
        d="M12 16Q11 6.5 20 6.6Q29 6.5 28 16L28.8 28Q24 29.5 20 28.5Q16 29.5 11.2 28Z"
        fill={HAIR}
      />
    ),
    front: fringe,
  },
  SHORT: {
    front: (
      <path
        d="M12.6 15Q12 6.2 20 6.4Q28 6.2 27.4 15Q25 10.4 20 10.6Q15 10.4 12.6 15Z"
        fill={HAIR}
      />
    ),
  },
};
HEAD_LAYERS.COVERED = HEAD_LAYERS.SCARF;

/** A bust with the head covering or the hair style: a layer behind the face, one in front. */
export function HeadArt({ look, className }: { look: HeadLook; className?: string }) {
  const uid = useId().replace(/:/g, '');
  const layer: HeadLayer = HEAD_LAYERS[look] ?? {
    // «مثل عکس مدل»: short neutral hair inside a photo frame.
    back: <path d="M12.5 16Q12 8 20 8Q28 8 27.5 16L28 25H12Z" fill={HAIR} />,
    front: (
      <path
        d="M5 9V5H9M31 5H35V9M35 31V35H31M9 35H5V31"
        stroke="var(--color-brand-300)"
        strokeWidth="1"
        fill="none"
        strokeLinecap="round"
      />
    ),
  };
  return (
    <svg viewBox="0 0 40 40" className={cn('h-full w-full', className)} aria-hidden="true">
      <defs>
        <linearGradient id={`${uid}-bg`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FBF8F6" />
          <stop offset="1" stopColor="#EFE7E2" />
        </linearGradient>
        <linearGradient id={`${uid}-coat`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--color-brand-400)" />
          <stop offset="1" stopColor="var(--color-brand-600)" />
        </linearGradient>
      </defs>
      <rect width="40" height="40" fill={`url(#${uid}-bg)`} />
      <circle cx="20" cy="19" r="15" fill="var(--color-brand-50)" />
      {layer.back}
      <path d="M5 40Q6 30.5 20 29.5Q34 30.5 35 40Z" fill={`url(#${uid}-coat)`} />
      {layer.neck === false ? null : (
        <path d="M17.3 22.5H22.7V29.5Q20 31.5 17.3 29.5Z" fill={SKIN_SHADE} />
      )}
      <ellipse cx="20" cy="17" rx="6.1" ry="7.6" fill={SKIN} />
      <g stroke="#5B3A2E" strokeWidth="0.5" fill="none" strokeLinecap="round">
        <path d="M16.3 17.2q1.2 0.9 2.4 0M21.3 17.2q1.2 0.9 2.4 0" />
      </g>
      <path
        d="M18.9 21.4q1.1 0.7 2.2 0"
        stroke="#B5646E"
        strokeWidth="0.8"
        fill="none"
        strokeLinecap="round"
      />
      <circle cx="16.4" cy="19.6" r="1.2" fill="#E59A8F" opacity="0.25" />
      <circle cx="23.6" cy="19.6" r="1.2" fill="#E59A8F" opacity="0.25" />
      {layer.front}
    </svg>
  );
}

/**
 * A grid of choices, each with its abstract picture: a visual twin of the select next to it
 * (both set the same value).
 */
export function ArtGrid<T extends string>({
  options,
  value,
  onChange,
  art,
  label,
  testId,
  tall,
}: {
  options: readonly T[];
  value: T | '';
  onChange: (v: T) => void;
  art: (v: T) => ReactNode;
  label: (v: T) => string;
  testId: string;
  /** Portrait tiles (poses); landscape otherwise. */
  tall?: boolean;
}) {
  return (
    <div
      role="radiogroup"
      className={cn(
        'grid gap-2',
        tall
          ? 'grid-cols-5 sm:grid-cols-7 lg:grid-cols-9'
          : 'grid-cols-4 sm:grid-cols-6 lg:grid-cols-8',
      )}
      data-testid={testId}
    >
      {options.map((v) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={value === v}
          onClick={() => {
            onChange(v);
          }}
          className={cn(
            'flex flex-col items-center gap-1 rounded-lg border p-1 text-center text-[11px] leading-tight',
            value === v ? 'border-brand-700 bg-brand-50 ring-1 ring-brand-700' : 'border-gray-200',
          )}
          data-testid={`${testId}-${v}`}
        >
          <span className={cn('block w-full', tall ? 'aspect-[3/5]' : 'aspect-[3/2]')}>
            {art(v)}
          </span>
          <span>{label(v)}</span>
        </button>
      ))}
    </div>
  );
}

/** The pose library in its groups, each pose with its line figure (ADR 0078). */
export function PoseGallery({
  offered,
  value,
  onChange,
  groupLabel,
  poseLabel,
  testId,
}: {
  offered: readonly StudioPose[];
  value: StudioPose | '';
  onChange: (v: StudioPose) => void;
  groupLabel: (g: PoseGroup) => string;
  poseLabel: (p: StudioPose) => string;
  testId: string;
}) {
  return (
    <div className="flex flex-col gap-3" data-testid={testId}>
      {(Object.keys(POSE_GROUPS) as PoseGroup[]).map((g) => {
        const poses = POSE_GROUPS[g].filter((p) => offered.includes(p));
        if (poses.length === 0) return null;
        return (
          <div key={g} className="flex flex-col gap-1">
            <span className="text-xs font-medium text-gray-600">{groupLabel(g)}</span>
            <ArtGrid
              options={poses}
              value={value}
              onChange={onChange}
              art={(p) => <PoseArt pose={p} />}
              label={poseLabel}
              testId={`${testId}-${g}`}
              tall
            />
          </div>
        );
      })}
    </div>
  );
}
