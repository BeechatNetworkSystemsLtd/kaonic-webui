import { useMemo, useState, type PointerEvent } from 'react';
import { formatAge } from './AreaChart';
import styles from './AreaChart.module.css';
import lineStyles from './LineChart.module.css';

export interface LineSeries {
  id: string;
  label: string;
  /** A CSS colour, normally a `--series-*` token. */
  color: string;
  /** One value per entry of `times`; null leaves a gap. */
  values: readonly (number | null)[];
  /** Held until the next value, as a setting is: drawn as steps. */
  step?: boolean;
}

/** A level the series is compared with, drawn as a dashed line. */
export interface ReferenceLine {
  label: string;
  value: number;
}

interface LineChartProps {
  /** What the chart shows, for screen readers. */
  label: string;
  /** Sample times, Unix milliseconds, oldest first. Shared by all series. */
  times: readonly number[];
  series: readonly LineSeries[];
  references?: readonly ReferenceLine[];
  /** Width of the time axis. The newest sample sits at the right edge. */
  windowMs: number;
  formatValue: (value: number) => string;
  height?: number;
}

const VIEW_WIDTH = 1000;

/** The value range: the data and references with a little room, on round steps. */
function domain(values: number[], minSpan: number): [number, number] {
  if (values.length === 0) return [0, 1];
  let low = Math.min(...values);
  let high = Math.max(...values);
  if (high - low < minSpan) {
    const middle = (high + low) / 2;
    low = middle - minSpan / 2;
    high = middle + minSpan / 2;
  }
  const step = high - low > 40 ? 10 : high - low > 10 ? 5 : 1;
  return [Math.floor(low / step) * step - step, Math.ceil(high / step) * step + step];
}

/**
 * A live time-series chart of values that are not amounts (levels in dBm, settings): lines on
 * a range fitted to the data, optional steps and dashed reference levels, a legend, and a
 * tooltip with each value under the pointer. All series share one value axis.
 */
export function LineChart({ label, times, series, references = [], windowMs, formatValue, height = 96 }: LineChartProps) {
  const [hovered, setHovered] = useState<number | null>(null);
  const end = times.at(-1) ?? 0;
  const start = end - windowMs;

  const { first, visible, low, high, paths } = useMemo(() => {
    const inside = times.findIndex((time) => time >= start);
    const first = Math.max(0, inside - 1);
    const values = series.flatMap((s) => s.values.slice(first).filter((value): value is number => value !== null));
    const [low, high] = domain([...values, ...references.map((reference) => reference.value)], 4);
    const x = (time: number) => (((time - start) / windowMs) * VIEW_WIDTH).toFixed(1);
    const y = (value: number) => ((1 - (value - low) / (high - low)) * height).toFixed(1);
    const paths = series.map((s) => {
      if (inside < 0) return '';
      let path = '';
      let previous: number | null = null;
      for (let index = first; index < times.length; index += 1) {
        const value = s.values[index] ?? null;
        if (value === null) {
          previous = null;
          continue;
        }
        if (previous === null) path += `M${x(times[index]!)},${y(value)}`;
        else if (s.step) path += `L${x(times[index]!)},${y(previous)}L${x(times[index]!)},${y(value)}`;
        else path += `L${x(times[index]!)},${y(value)}`;
        previous = value;
      }
      return path;
    });
    return { first, visible: inside >= 0 && values.length > 0, low, high, paths };
  }, [times, series, references, start, windowMs, height]);

  const yRatio = (value: number) => 1 - (value - low) / (high - low);

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    if (!visible) return;
    const box = event.currentTarget.getBoundingClientRect();
    const time = start + ((event.clientX - box.left) / box.width) * windowMs;
    let nearest = first;
    for (let index = first; index < times.length; index += 1) {
      if (Math.abs(times[index]! - time) < Math.abs(times[nearest]! - time)) nearest = index;
    }
    setHovered(nearest);
  }

  const at = hovered !== null && hovered < times.length && times[hovered]! >= start ? hovered : null;
  const atX = at !== null ? (times[at]! - start) / windowMs : 0;
  const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour12: false });

  return (
    <figure className={styles.chart}>
      <div className={styles.plot} style={{ height }} onPointerMove={onPointerMove} onPointerLeave={() => setHovered(null)}>
        <svg className={styles.svg} viewBox={`0 0 ${VIEW_WIDTH} ${height}`} preserveAspectRatio="none" role="img" aria-label={label}>
          {[0, 0.5].map((ratio) => (
            <line key={ratio} className={styles.grid} x1={0} x2={VIEW_WIDTH} y1={ratio * height + 0.5} y2={ratio * height + 0.5} />
          ))}
          <line className={styles.axis} x1={0} x2={VIEW_WIDTH} y1={height - 0.5} y2={height - 0.5} />
          {visible
            ? references.map((reference) => (
                <line key={reference.label} className={lineStyles.reference} x1={0} x2={VIEW_WIDTH} y1={yRatio(reference.value) * height} y2={yRatio(reference.value) * height} />
              ))
            : null}
          {series.map((s, index) => (paths[index] ? <path key={s.id} className={`${styles.line} ${lineStyles.line}`} stroke={s.color} d={paths[index]} /> : null))}
        </svg>

        {!visible ? (
          <span className={styles.waiting}>Waiting for data</span>
        ) : (
          <>
            <span className={`${styles.tick} ${lineStyles.tick}`} style={{ top: 0 }}>{formatValue(high)}</span>
            <span className={`${styles.tick} ${lineStyles.tick}`} style={{ top: '50%' }}>{formatValue((high + low) / 2)}</span>
            <span className={`${styles.tick} ${lineStyles.tick}`} style={{ bottom: 0 }}>{formatValue(low)}</span>
          </>
        )}

        {at !== null ? (
          <>
            <span className={styles.cursor} style={{ left: `${atX * 100}%` }} />
            {series.map((s) => {
              const value = s.values[at];
              return value === null || value === undefined ? null : (
                <span key={s.id} className={styles.marker} style={{ left: `${atX * 100}%`, top: `${yRatio(value) * 100}%`, background: s.color }} />
              );
            })}
            <div className={styles.tooltip} data-side={atX > 0.5 ? 'left' : 'right'} style={{ left: `${atX * 100}%` }}>
              <p className={`${styles.tooltipTime} num`}>{clock(times[at]!)}</p>
              {series.map((s) => (
                <p key={s.id} className={styles.tooltipRow}>
                  <span className={styles.swatch} style={{ background: s.color }} />
                  {s.label}
                  <span className={`${styles.tooltipValue} num`}>{s.values[at] === null || s.values[at] === undefined ? '–' : formatValue(s.values[at]!)}</span>
                </p>
              ))}
              {references.map((reference) => (
                <p key={reference.label} className={styles.tooltipRow}>
                  <span className={lineStyles.dash} />
                  {reference.label}
                  <span className={`${styles.tooltipValue} num`}>{formatValue(reference.value)}</span>
                </p>
              ))}
            </div>
          </>
        ) : null}
      </div>
      <div className={styles.timeAxis} aria-hidden>
        <span>{formatAge(windowMs)}</span>
        <span>{formatAge(windowMs / 2)}</span>
        <span>now</span>
      </div>
      {series.length + references.length > 1 ? (
        <ul className={lineStyles.legend}>
          {series.map((s) => (
            <li key={s.id}>
              <span className={lineStyles.key} style={{ background: s.color }} />
              {s.label}
            </li>
          ))}
          {references.map((reference) => (
            <li key={reference.label}>
              <span className={lineStyles.dash} />
              {reference.label}
            </li>
          ))}
        </ul>
      ) : null}
    </figure>
  );
}
