/** A "G" drawn with Gobstones balls, in the spirit of the Gobstones favicon. */
const G = ['.XXX.', 'X...X', 'X....', 'X..XX', 'X...X', '.XXX.'];

export function Logo({ size = 28 }: { size?: number }) {
  const r = 4.2;
  const step = 10;
  const balls = G.flatMap((row, y) => [...row].map((c, x) => (c === 'X' ? [x, y] : null)).filter(Boolean) as number[][]);
  return (
    <svg width={size} height={size * 1.2} viewBox="0 0 50 60" aria-hidden="true" className="logo">
      <defs>
        <radialGradient id="bola" cx="35%" cy="30%" r="70%">
          <stop offset="0" stopColor="#ff8a8a" />
          <stop offset=".45" stopColor="#e0242c" />
          <stop offset="1" stopColor="#8f0d12" />
        </radialGradient>
      </defs>
      {balls.map(([x, y]) => (
        <g key={`${x},${y}`}>
          <circle cx={5 + x! * step} cy={5 + y! * step} r={r} fill="url(#bola)" />
          <circle cx={3.6 + x! * step} cy={3.4 + y! * step} r={1} fill="#fff" opacity=".85" />
        </g>
      ))}
    </svg>
  );
}
