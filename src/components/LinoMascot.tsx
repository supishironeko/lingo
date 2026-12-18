import { useId } from 'react';
import type { LinoMood } from '../types/lingo';

interface LinoMascotProps {
  mood?: LinoMood;
  size?: number;
  className?: string;
  label?: string;
  featured?: boolean;
}

/**
 * Lino — original hand-crafted SVG mascot for LINGO:
 * A plump round teal hummingbird with a warm sunshine-yellow belly and small beak,
 * expressing live learning states (idle, happy, listening, thinking, speaking, celebrating, guided).
 */
export function LinoMascot({
  mood = 'idle',
  size = 64,
  className = '',
  label = 'Lino si kolibri',
  featured = false,
}: LinoMascotProps) {
  const uid = useId().replace(/:/g, '');
  const bodyGradId = `linoBody_${uid}`;
  const bellyGradId = `linoBelly_${uid}`;
  const wingGradId = `linoWing_${uid}`;
  const beakGradId = `linoBeak_${uid}`;
  const haloGradId = `linoHalo_${uid}`;

  const isSpeaking = mood === 'speaking';
  const isListening = mood === 'listening';
  const isThinking = mood === 'thinking';
  const isCelebrating = mood === 'celebrating';
  const isGuided = mood === 'guided';

  const bodyAnimClass = isCelebrating
    ? 'lino-celebrate'
    : isSpeaking || isListening
      ? 'lino-float'
      : 'lino-float';

  const leftWingClass =
    isSpeaking || isCelebrating
      ? 'lino-wing-l'
      : isListening
        ? 'lino-wing-l-gentle'
        : 'lino-wing-l-gentle';

  const rightWingClass =
    isSpeaking || isCelebrating
      ? 'lino-wing-r'
      : isListening
        ? 'lino-wing-r-gentle'
        : 'lino-wing-r-gentle';

  return (
    <svg
      width={size}
      height={size}
      viewBox={featured ? '-16 -12 152 140' : '0 0 120 120'}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label={label}
      className={`shrink-0 select-none ${className}`}
    >
      <defs>
        <linearGradient id={bodyGradId} x1="25" y1="20" x2="96" y2="104" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#2DD4BF" />
          <stop offset="55%" stopColor="#0D9488" />
          <stop offset="100%" stopColor="#0F766E" />
        </linearGradient>
        <linearGradient id={bellyGradId} x1="60" y1="54" x2="60" y2="102" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FEF08A" />
          <stop offset="100%" stopColor="#FACC15" />
        </linearGradient>
        <linearGradient id={wingGradId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#14B8A6" />
          <stop offset="100%" stopColor="#0A5C56" />
        </linearGradient>
        <linearGradient id={beakGradId} x1="54" y1="52" x2="72" y2="62" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FBBF24" />
          <stop offset="100%" stopColor="#EA580C" />
        </linearGradient>
        <radialGradient id={haloGradId} cx="50%" cy="46%" r="52%">
          <stop offset="0%" stopColor="#FEF9C3" stopOpacity="0.92" />
          <stop offset="58%" stopColor="#CCFBF1" stopOpacity="0.62" />
          <stop offset="100%" stopColor="#CCFBF1" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* Original decorative botanical & sky accents for featured hero pose */}
      {featured && (
        <g aria-hidden="true">
          {/* Soft sunlit mint halo */}
          <circle cx="60" cy="60" r="56" fill={`url(#${haloGradId})`} />
          <circle
            cx="60"
            cy="60"
            r="49"
            stroke="#99F6E4"
            strokeWidth="1.6"
            strokeDasharray="4 6"
            strokeOpacity="0.7"
          />

          {/* Tiny botanical leaf sprig (bottom-left) */}
          <g transform="translate(-4, 78) rotate(-18)">
            <path
              d="M2 16 C4 6, 14 2, 22 4 C20 13, 12 19, 2 16 Z"
              fill="#5EEAD4"
              stroke="#0D9488"
              strokeWidth="1.6"
              strokeLinejoin="round"
            />
            <path d="M4 15 C10 11, 15 8, 20 5" stroke="#0F766E" strokeWidth="1.2" strokeLinecap="round" />
          </g>

          {/* Tiny golden-leaf sprig (top-right) */}
          <g transform="translate(104, 16) rotate(24)">
            <path
              d="M0 12 C2 4, 10 0, 17 2 C15 10, 8 14, 0 12 Z"
              fill="#99F6E4"
              stroke="#0D9488"
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
            <path d="M2 11 C7 8, 11 5, 15 3" stroke="#0F766E" strokeWidth="1.1" strokeLinecap="round" />
          </g>

          {/* Playful floating sunshine sparkle (top-left) */}
          <g className="lino-sparkle">
            <path
              d="M8 14 L10.2 19.8 L16 22 L10.2 24.2 L8 30 L5.8 24.2 L0 22 L5.8 19.8 Z"
              fill="#FACC15"
              stroke="#CA8A04"
              strokeWidth="1.1"
              strokeLinejoin="round"
            />
          </g>

          {/* Small warm coral sparkle (bottom-right) */}
          <g className="lino-sparkle-delay">
            <path
              d="M116 78 L117.6 82 L121.6 83.6 L117.6 85.2 L116 89.2 L114.4 85.2 L110.4 83.6 L114.4 82 Z"
              fill="#FB7185"
              stroke="#E11D48"
              strokeWidth="1"
              strokeLinejoin="round"
            />
          </g>

          {/* Gentle floating pastel dots */}
          <circle cx="118" cy="48" r="3" fill="#FDE047" />
          <circle cx="-3" cy="50" r="2.4" fill="#5EEAD4" />
          <circle cx="24" cy="2" r="2" fill="#FDA4AF" />
        </g>
      )}

      {/* Listening pulse ripple */}
      {isListening && (
        <g className="lino-ring">
          <circle cx="60" cy="64" r="46" stroke="#14B8A6" strokeWidth="3" strokeDasharray="8 6" />
        </g>
      )}

      {/* Ground shadow */}
      <ellipse cx="60" cy="108" rx="28" ry="6" fill="#0F766E" fillOpacity="0.14" />

      <g className={bodyAnimClass}>
        {/* Tail feathers peeking below */}
        <path
          d="M46 95 L38 106 C44 106 50 103 54 99 Z"
          fill="#0A5C56"
        />
        <path
          d="M74 95 L82 106 C76 106 70 103 66 99 Z"
          fill="#0A5C56"
        />

        {/* Left fluttering wing */}
        <g className={leftWingClass}>
          <path
            d="M34 59 C14 48, 8 66, 20 77 C26 82, 34 78, 38 71 Z"
            fill={`url(#${wingGradId})`}
            stroke="#0A5C56"
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          <path
            d="M27 63 C20 62, 18 67, 23 71"
            stroke="#5EEAD4"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        </g>

        {/* Right fluttering wing */}
        <g className={rightWingClass}>
          <path
            d="M86 59 C106 48, 112 66, 100 77 C94 82, 86 78, 82 71 Z"
            fill={`url(#${wingGradId})`}
            stroke="#0A5C56"
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          <path
            d="M93 63 C100 62, 102 67, 97 71"
            stroke="#5EEAD4"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        </g>

        {/* Crown feather tuft */}
        <path
          d="M55 24 C52 13, 62 10, 64 21 C68 13, 75 17, 69 26 Z"
          fill="#0D9488"
          stroke="#0A5C56"
          strokeWidth="2.4"
          strokeLinejoin="round"
        />

        {/* Round plump teal hummingbird body */}
        <ellipse
          cx="60"
          cy="62"
          rx="34"
          ry="38"
          fill={`url(#${bodyGradId})`}
          stroke="#0A5C56"
          strokeWidth="2.8"
        />

        {/* Soft highlight on crown */}
        <path
          d="M42 36 C49 28, 63 26, 74 32"
          stroke="#99F6E4"
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeOpacity="0.65"
        />

        {/* Warm yellow round belly */}
        <ellipse
          cx="60"
          cy="76"
          rx="22"
          ry="21"
          fill={`url(#${bellyGradId})`}
        />
        {/* Soft scalloped feather edge on top of belly */}
        <path
          d="M44 66 Q52 60 60 64 Q68 60 76 66"
          fill="#FEF08A"
        />

        {/* Cute tiny feet */}
        <path
          d="M49 97 L47 103 M49 97 L52 103 M71 97 L68 103 M71 97 L73 103"
          stroke="#D97706"
          strokeWidth="3"
          strokeLinecap="round"
        />

        {/* Rosy cheeks */}
        <ellipse cx="39" cy="57" rx="5.5" ry="3.4" fill="#FB7185" fillOpacity="0.48" />
        <ellipse cx="81" cy="57" rx="5.5" ry="3.4" fill="#FB7185" fillOpacity="0.48" />

        {/* Eyes by expression */}
        {isCelebrating ? (
          <g stroke="#132A2E" strokeWidth="3.4" strokeLinecap="round" fill="none">
            <path d="M40 50 Q46 43 52 50" />
            <path d="M68 50 Q74 43 80 50" />
          </g>
        ) : isSpeaking ? (
          <g>
            <path d="M40 50 Q46 44 52 50" stroke="#132A2E" strokeWidth="3.2" strokeLinecap="round" fill="none" />
            <path d="M68 50 Q74 44 80 50" stroke="#132A2E" strokeWidth="3.2" strokeLinecap="round" fill="none" />
          </g>
        ) : (
          <g>
            {/* Left eye */}
            <circle cx="46" cy="49" r="6.2" fill="#132A2E" />
            <circle cx={isThinking ? 48 : 44.2} cy={isThinking ? 46.8 : 47} r="2.2" fill="#FFFFFF" />
            <circle cx="48.2" cy="51.2" r="1" fill="#FFFFFF" fillOpacity="0.7" />
            {/* Right eye */}
            <circle cx="74" cy="49" r="6.2" fill="#132A2E" />
            <circle cx={isThinking ? 76 : 72.2} cy={isThinking ? 46.8 : 47} r="2.2" fill="#FFFFFF" />
            <circle cx="76.2" cy="51.2" r="1" fill="#FFFFFF" fillOpacity="0.7" />
          </g>
        )}

        {/* Expressive eyebrows for thinking / listening */}
        {isThinking && (
          <g stroke="#0A5C56" strokeWidth="2.4" strokeLinecap="round">
            <path d="M40 40 L51 39" />
            <path d="M69 38 L80 40" />
          </g>
        )}

        {/* Small cute hummingbird beak */}
        {isSpeaking ? (
          <g>
            {/* Upper beak */}
            <path
              d="M54 55 Q60 50 66 55 L60 58 Z"
              fill={`url(#${beakGradId})`}
              stroke="#9A3412"
              strokeWidth="1.8"
              strokeLinejoin="round"
            />
            {/* Open cheerful mouth */}
            <path
              d="M55.5 57.5 Q60 64.5 64.5 57.5 Z"
              fill="#F43F5E"
              stroke="#9A3412"
              strokeWidth="1.6"
              strokeLinejoin="round"
            />
          </g>
        ) : (
          <g>
            <path
              d="M54 54.5 Q60 51.5 66 54.5 L60 63.5 Z"
              fill={`url(#${beakGradId})`}
              stroke="#9A3412"
              strokeWidth="1.8"
              strokeLinejoin="round"
            />
            <path
              d="M57 56 Q60 57.5 63 56"
              stroke="#FEF3C7"
              strokeWidth="1.2"
              strokeLinecap="round"
            />
          </g>
        )}

        {/* Listening sound arcs */}
        {isListening && (
          <g stroke="#0D9488" strokeWidth="2.5" strokeLinecap="round" fill="none">
            <path d="M16 42 Q12 52 16 62" />
            <path d="M104 42 Q108 52 104 62" />
          </g>
        )}

        {/* Thinking dots */}
        {isThinking && (
          <g>
            <circle cx="88" cy="24" r="3.2" fill="#FACC15" stroke="#B47B04" strokeWidth="1.5" />
            <circle cx="97" cy="17" r="4.3" fill="#FACC15" stroke="#B47B04" strokeWidth="1.5" />
            <circle cx="107" cy="11" r="2.8" fill="#FEF08A" stroke="#B47B04" strokeWidth="1.3" />
          </g>
        )}

        {/* Celebrating sparkles */}
        {isCelebrating && (
          <g>
            <path
              d="M22 22 L24.5 28 L30.5 30.5 L24.5 33 L22 39 L19.5 33 L13.5 30.5 L19.5 28 Z"
              fill="#FACC15"
              stroke="#CA8A04"
              strokeWidth="1.3"
            />
            <path
              d="M98 18 L100 23 L105 25 L100 27 L98 32 L96 27 L91 25 L96 23 Z"
              fill="#FB7185"
              stroke="#E11D48"
              strokeWidth="1.2"
            />
          </g>
        )}

        {/* Guided mode tiny compass / booklet badge */}
        {isGuided && (
          <g transform="translate(82, 78)">
            <circle cx="14" cy="14" r="12" fill="#FEF08A" stroke="#B47B04" strokeWidth="2.2" />
            <path d="M14 7 L17 14 L14 21 L11 14 Z" fill="#0D9488" />
            <circle cx="14" cy="14" r="2" fill="#FFFFFF" />
          </g>
        )}
      </g>
    </svg>
  );
}
