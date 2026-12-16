import { useEffect, useId, useRef, useState } from 'react';
import { areaPaths, gaugeArc, gaugeFraction, gaugePoint, GAUGE_TICKS, speedParts, tickLabel } from './speedTestView';
import styles from './SpeedTest.module.css';

const EASE_MS = 700;
const RADIUS = 100;

const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** `target`, eased towards over a short while each time it changes; at once with reduced motion. */
function useEased(target: number): number {
  const [shown, setShown] = useState(target);
  const from = useRef(target);
  const frame = useRef(0);
  const still = reducedMotion();

  useEffect(() => {
    if (still) {
      from.current = target;
      return;
    }
    const start = from.current;
    const began = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - began) / EASE_MS);
      const value = start + (target - start) * (1 - (1 - t) ** 3);
      from.current = value;
      setShown(value);
      if (t < 1) frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame.current);
  }, [target, still]);

  return still ? target : shown;
}

/**
 * A speedometer: the needle and the coloured arc sweep to `kbps`, with the number under it.
 * The dial is drawn for the eye only; the number is the text.
 */
export function SpeedGauge({ kbps, color, caption }: { kbps: number | null; color: string; caption: string }) {
  const fraction = useEased(gaugeFraction(kbps ?? 0));
  const number = useEased(kbps ?? 0);
  const tip = gaugePoint(fraction, RADIUS - 16);
  const speed = kbps === null ? null : speedParts(number);
  return (
    <div className={styles.gauge}>
      <svg className={styles.dial} viewBox="-122 -122 244 190" aria-hidden>
        <path className={styles.dialTrack} d={gaugeArc(0, 1, RADIUS)} />
        {fraction > 0.002 ? <path className={styles.dialValue} d={gaugeArc(0, fraction, RADIUS)} style={{ stroke: color }} /> : null}
        {GAUGE_TICKS.map((tick) => {
          const at = gaugeFraction(tick);
          const label = gaugePoint(at, RADIUS - 26);
          return (
            <text key={tick} className={styles.dialTick} x={label.x} y={label.y} textAnchor="middle" dominantBaseline="middle">
              {tickLabel(tick)}
            </text>
          );
        })}
        <line className={styles.needle} x1={0} y1={0} x2={tip.x} y2={tip.y} />
        <circle className={styles.hub} r={6} />
      </svg>
      <div className={styles.reading}>
        <span className={`${styles.huge} num`}>{speed?.value ?? '–'}</span>
        <span className={styles.unit}>{speed?.unit ?? 'kbit/s'}</span>
      </div>
      <span className={styles.caption}>{caption}</span>
    </div>
  );
}

const CHART = { width: 300, height: 56 };

/** The per-second speeds as a filled line, the top at the largest. */
export function SpeedChart({ samples, color, label }: { samples: readonly number[]; color: string; label?: string }) {
  // Ids from useId carry characters a url() reference may not.
  const fill = `speed-fill-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const { line, area } = areaPaths(samples, CHART.width, CHART.height);
  return (
    <svg className={styles.chart} viewBox={`0 0 ${CHART.width} ${CHART.height}`} preserveAspectRatio="none" role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <defs>
        <linearGradient id={fill} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={color} stopOpacity={0.35} />
          <stop offset="1" stopColor={color} stopOpacity={0} />
        </linearGradient>
      </defs>
      {area ? <path d={area} fill={`url(#${fill})`} /> : null}
      {line ? <path className={styles.chartLine} d={line} style={{ stroke: color }} /> : null}
    </svg>
  );
}
