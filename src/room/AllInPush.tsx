import { useLayoutEffect, useRef } from 'react'
import './all-in.css'

// The seat rotates the push, but gravity, lighting and the chip faces stay
// in screen space. Only one push is mounted on the table at a time.
function Artwork() {
  return (
    <defs>
      <linearGradient id="skin" x1="0" y1="0" x2=".95" y2=".45">
        <stop stopColor="#aa573b" />
        <stop offset=".28" stopColor="#db8659" />
        <stop offset=".66" stopColor="#f4b47f" />
        <stop offset=".9" stopColor="#ffca96" />
        <stop offset="1" stopColor="#d7845b" />
      </linearGradient>
      <linearGradient id="wool" x1="0" x2=".92" y2=".45">
        <stop stopColor="#07161d" />
        <stop offset=".44" stopColor="#294048" />
        <stop offset=".72" stopColor="#192b36" />
        <stop offset="1" stopColor="#081924" />
      </linearGradient>
      <linearGradient id="brass">
        <stop stopColor="#ab6424" />
        <stop offset=".36" stopColor="#fff2ba" />
        <stop offset=".58" stopColor="#e8b952" />
        <stop offset="1" stopColor="#995528" />
      </linearGradient>
      <linearGradient id="edge">
        <stop stopColor="#050f19" stopOpacity=".72" />
        <stop offset=".27" stopColor="#fff" stopOpacity=".15" />
        <stop offset=".55" stopColor="#24110b" stopOpacity=".12" />
        <stop offset="1" stopColor="#0a0b16" stopOpacity=".8" />
      </linearGradient>
      <linearGradient id="glaze" x1="0" x2=".75" y2="1">
        <stop stopColor="#fff" stopOpacity=".55" />
        <stop offset=".52" stopColor="#fff" stopOpacity="0" />
        <stop offset="1" stopColor="#24121a" stopOpacity=".36" />
      </linearGradient>
      <radialGradient id="contact">
        <stop stopColor="#00130e" stopOpacity=".86" />
        <stop offset="1" stopColor="#00130e" stopOpacity="0" />
      </radialGradient>
      <linearGradient id="sleeve-end" x1="0" x2="0" y2="1">
        <stop offset=".7" stopColor="white" />
        <stop offset=".93" stopColor="white" stopOpacity="0" />
      </linearGradient>
      <mask id="wrist-fade" x="-50%" width="200%">
        <rect x="-160" width="640" height="300" fill="url(#sleeve-end)" />
      </mask>
      <g id="hand" strokeLinecap="round" strokeLinejoin="round">
        {/* The four curled fingers cup the side. The thumb pushes from behind. */}
        <path
          fill="url(#skin)"
          stroke="#7b3d29"
          strokeWidth="1.4"
          d="M37 203 53 173Q47 148 52 132L66 107Q70 102 74 105L85 92Q90 87 95 91L105 84Q113 79 116 86L126 84Q134 83 134 89Q134 93 129 96L111 107 101 126Q98 136 99 151Q102 160 111 161L130 163C141 165 141 175 132 178L113 181Q102 192 83 195L70 221Z"
        />
        <path
          fill="#a74c34"
          opacity=".44"
          d="M38 202 54 173Q49 150 54 131L72 107Q56 142 64 161Q69 178 89 179L112 174 134 174 112 181Q100 192 82 194L69 221Z"
        />
        <path fill="#fff0c9" opacity=".38" d="M83 180Q105 158 114 164L132 165Q139 167 133 170L109 169Z" />
        <g fill="none" stroke="#9b5334" strokeWidth="1.4">
          <path d="m74 105-10 19-4 17m35-50-18 26-7 22m46-53-23 18-11 29M99 150q0 11-11 15" />
          <path opacity=".55" d="m67 151 5 2m2-12 7 3m6-10 7 2m16 30-1 7m-53 3 11 7" />
        </g>
        <path
          fill="none"
          stroke="#ffd3a3"
          strokeWidth="2.4"
          d="m78 107 10-14m-6 23 11-16m5 5 15-13m-1 10 15-9M66 130l-3 10"
        />
        <path fill="#f9d0ae" stroke="#cb8564" d="M124 167Q134 165 136 170Q136 175 124 175Q122 171 124 167Z" />
        <path fill="#fff6dc" stroke="#b8af93" d="M42 177Q63 184 88 205L76 223 31 194Z" />
        <path
          fill="url(#wool)"
          stroke="#081922"
          strokeWidth="2"
          d="M33 184Q62 197 84 216L35 300H-56L-26 265Z"
        />
        <path d="M31 190Q58 202 79 220" fill="none" stroke="url(#brass)" strokeWidth="2" />
        <path d="m6 239 35-39m-21 73 40-60m-17 54 26-45" stroke="#c0ded5" opacity=".13" />
        <circle cx="64" cy="229" r="5" fill="url(#brass)" stroke="#151f23" />
        <circle cx="64" cy="229" r="2.5" fill="#704923" />
      </g>
      <g id="inlay">
        <circle r="20" fill="currentColor" stroke="#281b19" strokeWidth=".8" />
        <circle r="17.3" fill="none" stroke="#fff2d5" strokeWidth="5" strokeDasharray="7 6.588" />
        <circle r="13.3" fill="none" stroke="#fff2d5" strokeWidth="1.2" />
        <circle r="10.8" fill="#13242b" stroke="url(#brass)" strokeWidth="1.3" />
        <path fill="#ffeab2" d="M0-8C-2-5-10 0-6 4Q-4 6-1 3L-3 7H3L1 3Q4 6 6 4C10 0 2-5 0-8Z" />
        <circle r="20" fill="url(#glaze)" />
      </g>
    </defs>
  )
}

function Tower({ count }: { count: number }) {
  // Draw the edge as one cylinder. Each row has its own offset ivory inserts.
  const h = count * 4
  return (
    <g className="tower">
      <ellipse cx="2" cy={h + 3} rx="31" ry="19" fill="url(#contact)" />
      <path d={`M-20 0H20v${h}a20 14 0 0 1-40 0Z`} fill="currentColor" />
      {Array.from({ length: count }, (_, i) => (
        <g key={i} transform={`translate(0 ${i * 4})`}>
          <path
            d="M-20 0a20 14 0 0 0 40 0"
            fill="none"
            stroke="#fff0d6"
            strokeWidth="3.5"
            strokeDasharray="5 8.45"
            strokeDashoffset={i * 5}
            transform="translate(0 2) scale(.94 1)"
          />
          <path
            d="M-20 4a20 14 0 0 0 40 0"
            stroke="#200f12"
            strokeOpacity=".8"
            strokeWidth="1.15"
            fill="none"
          />
        </g>
      ))}
      <path d={`M-20 0H20v${h}a20 14 0 0 1-40 0Z`} fill="url(#edge)" />
      <use href="#inlay" transform="scale(1 .7)" />
    </g>
  )
}

function Stack({
  x,
  y,
  count,
  color,
  side,
}: {
  x: number
  y: number
  count: number
  color: string
  side: string
}) {
  return (
    <g transform={`translate(${x} ${y})`} color={color} className={side}>
      <g className="stack-slide">
        <g className="upright">
          <g transform={`translate(0 ${-count * 2})`}>
            <Tower count={count} />
          </g>
        </g>
      </g>
      <g className="loose">
        <ellipse cy="4" rx="28" ry="18" fill="url(#contact)" />
        <g className="upright">
          <g className="hop">
            <ellipse rx="20" ry="14" cy="4" fill="#261e18" />
            <ellipse rx="20" ry="14" cy="2.5" fill="currentColor" />
            <g transform="scale(1 .7)">
              <use className="spin-chip" href="#inlay" />
            </g>
          </g>
        </g>
      </g>
    </g>
  )
}

export function AllInPush({ name }: { name: string }) {
  const layer = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const node = layer.current!
    const origin = node.parentElement?.querySelector('[data-shoving]')?.getBoundingClientRect()
    if (!origin) return
    const table = node.getBoundingClientRect()
    const x = origin.left + origin.width / 2 - table.left - table.width / 2
    const y = origin.top + origin.height / 2 - table.top - table.height / 2
    node.style.setProperty('--from-x', x * 0.69 + 'px')
    node.style.setProperty('--from-y', y * 0.69 + 'px')
    node.style.setProperty('--direction', Math.atan2(-x, y) + 'rad')
  }, [])
  return (
    <div ref={layer} className="shove" role="status">
      <span className="sr-only">{name} went all-in.</span>
      <svg aria-hidden="true" viewBox="0 0 320 300">
        <Artwork />
        <g mask="url(#wrist-fade)">
          <g className="grip">
            <use href="#hand" />
          </g>
          <g transform="translate(320 0) scale(-1 1)">
            <g className="grip second">
              <use href="#hand" />
            </g>
          </g>
        </g>
        <Stack x={118} y={141} count={6} color="#e14232" side="ruby" />
        <Stack x={202} y={141} count={7} color="#198cba" side="azure" />
        <Stack x={160} y={148} count={10} color="#efa82c" side="gold" />
      </svg>
    </div>
  )
}
