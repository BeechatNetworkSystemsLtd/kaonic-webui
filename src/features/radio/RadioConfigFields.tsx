import { useState } from 'react';
import type { AdaptationConfig, AdaptationValues, CcaConfig, FrontendConfig, Modulation, RadioCapability, RadioConfig, TxPowerMax } from '@/api';
import { FSK_SYMBOL_RATES_KHZ, maxTxPower } from '@/api/radioLimits';
import { formatFrequency } from '@/lib/format';
import { Button, Field, Input, Select, Switch } from '@/ui';
import styles from './RadioConfigFields.module.css';

/*
 * The form fields for one radio band, and the state behind them. Used for this
 * device's own bands (Radio page) and for the bands of other nodes (Nodes).
 */

const MODULATION_LABELS: Record<Modulation['kind'], string> = { off: 'Off', ofdm: 'OFDM', qpsk: 'QPSK', fsk: 'FSK' };

/** What a modulation starts with when the user switches to it. */
const MODULATION_DEFAULTS: { [K in Modulation['kind']]: Extract<Modulation, { kind: K }> } = {
  off: { kind: 'off' },
  fsk: { kind: 'fsk', symbolRateKhz: 200, modulationIndex: 1, order: 2, bt: 0.5, fec: false, whitening: true, preamble: 8 },
  ofdm: { kind: 'ofdm', mcs: 3, option: 1 },
  qpsk: { kind: 'qpsk', chipRateKhz: 100, rateMode: 0 },
};

const OFDM_MCS = ['BPSK 1/2, 4x repeat', 'BPSK 1/2, 2x repeat', 'QPSK 1/2, 2x repeat', 'QPSK 1/2', 'QPSK 3/4', '16-QAM 1/2', '16-QAM 3/4'];

const FSK_MODULATION_INDEX = [0.375, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
const FSK_BT = [0.5, 1, 1.5, 2];
/** The only BT 4-FSK works with. */
const FSK4_BT = 2;
const CCA_DEFAULT: CcaConfig = { enabled: true, thresholdDbm: -80, listenUs: 0, retries: 96, backoffUs: 500 };
const FRONTEND_DEFAULT: FrontendConfig = { agcMap: 2, agcTarget: 3, lnaBypass: false };
export const ADAPTATION_DEFAULT: AdaptationConfig = {
  enabled: false,
  cca: { enabled: true, offsetDb: 10, maxDbm: -65 },
  power: { enabled: true, min: 5, downMarginDb: 20, upMarginDb: 12, downEverySecs: 30, upStep: 3, watchSecs: 60, keepMins: 10, aloneSecs: 30 },
  bypass: true,
  maxChangesPerMin: 6,
};

/** Numeric adaptation fields: where they live, their label and range. */
const ADAPT_POWER_FIELDS: { key: keyof Omit<AdaptationConfig['power'], 'enabled'>; label: string; min: number; max: number }[] = [
  { key: 'min', label: 'Lowest power', min: 0, max: 31 },
  { key: 'upStep', label: 'Step up by', min: 1, max: 10 },
  { key: 'downMarginDb', label: 'Step down above margin, dB', min: 1, max: 60 },
  { key: 'upMarginDb', label: 'Step up below margin, dB', min: 0, max: 59 },
  { key: 'downEverySecs', label: 'Step down at most every, s', min: 10, max: 600 },
  { key: 'watchSecs', label: 'Watch after a change, s', min: 10, max: 600 },
  { key: 'keepMins', label: 'Neighbour kept for, min', min: 1, max: 120 },
  { key: 'aloneSecs', label: 'No neighbours: back to full after, s', min: 10, max: 600 },
];

/** The tunable limits of a band. */
export interface FrequencyLimits {
  minHz: number;
  maxHz: number;
  /** The ranges the channel centre must fall in (sub-GHz has two); defaults to min..max. */
  rangesHz?: [number, number][];
  /** The board's TX power limits; the usual ones when the hub does not report them. */
  txPowerMax?: TxPowerMax;
}

/** The RF215 tunes to frequency + channel × spacing. */
export function centreHz(config: Pick<RadioConfig, 'frequencyHz' | 'channel' | 'channelSpacingHz'>): number {
  return config.frequencyHz + config.channel * config.channelSpacingHz;
}

/** Whether the channel centre falls in one of the band's ranges. */
export function centreInBand(centre: number, limits: FrequencyLimits): boolean {
  const ranges = limits.rangesHz ?? [[limits.minHz, limits.maxHz]];
  return ranges.some(([low, high]) => centre >= low && centre <= high);
}

function describeRanges(limits: FrequencyLimits): string {
  const ranges = limits.rangesHz ?? [[limits.minHz, limits.maxHz]];
  return ranges.map(([low, high]) => `${low / 1_000_000}–${high / 1_000_000} MHz`).join(' or ');
}

/** Problems a draft has before it is sent: the hub checks the same and more. */
export function draftProblems(config: RadioConfig, limits: FrequencyLimits): Record<string, string> {
  const problems: Record<string, string> = {};
  if (config.modulation.kind === 'off') return problems;
  const maxPower = maxTxPower(config.modulation, limits.txPowerMax);
  if (!Number.isInteger(config.txPower) || config.txPower < 0 || config.txPower > maxPower) problems.txPower = `Use 0 to ${maxPower} with this modulation.`;
  if (!centreInBand(centreHz(config), limits)) {
    problems.frequencyHz = `The channel centre ${formatFrequency(centreHz(config))} is outside ${describeRanges(limits)}.`;
  }
  if (!Number.isInteger(config.channel) || config.channel < 0 || config.channel > 65535) problems.channel = 'Use 0 to 65535.';
  if (!(config.channelSpacingHz >= 1 && config.channelSpacingHz <= 6_375_000)) problems.channelSpacingHz = 'Use 0.001 to 6375 kHz.';
  if (config.modulation.kind === 'fsk' && config.modulation.preamble !== undefined && (config.modulation.preamble < 1 || config.modulation.preamble > 1023)) {
    problems['modulation.preamble'] = 'Use 1 to 1023.';
  }
  if (config.modulation.kind === 'fsk' && config.modulation.order === 4 && (config.modulation.bt ?? 0.5) !== FSK4_BT) problems['modulation.bt'] = '4-FSK needs BT 2.';
  if (config.modulation.kind === 'qpsk' && config.modulation.rateMode === 4 && config.modulation.chipRateKhz !== 2000) {
    problems['modulation.rate_mode'] = 'Rate mode 4 needs 2000 kchip/s.';
  }
  if (config.cca) {
    if (config.cca.thresholdDbm < -127 || config.cca.thresholdDbm > 4) problems['cca.thresholdDbm'] = 'Use −127 to 4 dBm.';
    if (config.cca.listenUs < 0 || config.cca.listenUs > 8064) problems['cca.listenUs'] = 'Use 0 to 8064 µs.';
    if (config.cca.retries < 0 || config.cca.retries > 255) problems['cca.retries'] = 'Use 0 to 255.';
    if (config.cca.backoffUs < 0 || config.cca.backoffUs > 2000) problems['cca.backoffUs'] = 'Use 0 to 2000 µs.';
  }
  const adapt = config.adaptation;
  if (adapt) {
    if (adapt.cca.offsetDb < 1 || adapt.cca.offsetDb > 30) problems['adaptation.cca.offset_db'] = 'Use 1 to 30 dB.';
    if (adapt.cca.maxDbm < -95 || adapt.cca.maxDbm > 4) problems['adaptation.cca.max_dbm'] = 'Use −95 to 4 dBm.';
    if (adapt.power.upMarginDb >= adapt.power.downMarginDb) problems['adaptation.power.up_margin_db'] = 'Use less than the margin for stepping down.';
    if (adapt.maxChangesPerMin < 1 || adapt.maxChangesPerMin > 60) problems['adaptation.max_changes_per_min'] = 'Use 1 to 60.';
  }
  return problems;
}

export interface RadioDraft {
  /** The settings as they would be sent. */
  config: RadioConfig;
  /** False while the frequency typed in is not a usable one. A band that is off is always valid. */
  valid: boolean;
  /** True when the draft differs from the saved settings. */
  dirty: boolean;
  /** Internal to `RadioConfigFields`. */
  fields: {
    config: RadioConfig;
    frequencyMhz: string;
    frequencyValid: boolean;
    limits: FrequencyLimits;
    patch: (change: Partial<RadioConfig>) => void;
    setFrequencyMhz: (text: string) => void;
  };
}

/** Editing state for one band's settings, starting from the saved ones. */
export function useRadioDraft(saved: RadioConfig, limits: FrequencyLimits): RadioDraft {
  // A node on older software may run above today's limit: the draft starts within it.
  const [config, setConfig] = useState<RadioConfig>(() => ({ ...saved, txPower: Math.min(saved.txPower, maxTxPower(saved.modulation, limits.txPowerMax)) }));
  // The frequency is kept as typed, so half-entered numbers are not rewritten under the cursor.
  const [frequencyMhz, setFrequencyMhz] = useState(String(saved.frequencyHz / 1_000_000));

  const frequencyHz = Math.round(Number(frequencyMhz) * 1_000_000);
  const typed = Number.isFinite(frequencyHz) && frequencyHz > 0;
  const off = config.modulation.kind === 'off';
  // Switching a band off must not also save whatever was left in the frequency box.
  const next: RadioConfig = { ...config, frequencyHz: off || !typed ? saved.frequencyHz : frequencyHz };
  const frequencyValid = typed && centreInBand(centreHz(next), limits);

  return {
    config: next,
    valid: off || (frequencyValid && Object.keys(draftProblems(next, limits)).length === 0),
    dirty: JSON.stringify(next) !== JSON.stringify(saved),
    fields: { config, frequencyMhz, frequencyValid, limits, patch: (change) => setConfig((current) => ({ ...current, ...change })), setFrequencyMhz },
  };
}

interface RadioConfigFieldsProps {
  draft: RadioDraft;
  /** Messages from the device, by field name. */
  errors?: Readonly<Record<string, string>>;
  /** Optional settings this band offers (this device's own bands); none for other nodes. */
  capabilities?: readonly RadioCapability[];
  /** What the radio runs now while adaptation changes it; absent otherwise. */
  running?: AdaptationValues;
}

export function RadioConfigFields({ draft, errors = {}, capabilities = [], running }: RadioConfigFieldsProps) {
  const { config, frequencyMhz, frequencyValid, limits, patch, setFrequencyMhz } = draft.fields;
  const { modulation } = config;
  const frequencyRange = describeRanges(limits);
  const [advanced, setAdvanced] = useState(false);
  const can = (capability: RadioCapability) => capabilities.includes(capability);
  const kinds = (Object.keys(MODULATION_LABELS) as Modulation['kind'][]).filter(
    (kind) => kind === 'ofdm' || capabilities.length === 0 || can(kind) || kind === modulation.kind,
  );
  const problems = draftProblems(draft.config, limits);
  const cca = config.cca ?? CCA_DEFAULT;
  const frontend = config.frontend ?? FRONTEND_DEFAULT;
  const adapt = config.adaptation ?? ADAPTATION_DEFAULT;
  // What adaptation runs is not set by hand while it does.
  const adapting = can('adaptation') && adapt.enabled;
  const thresholdAdapted = adapting && adapt.cca.enabled;
  const bypassAdapted = adapting && adapt.bypass && can('auto_bypass');
  const patchAdapt = (change: Partial<AdaptationConfig>) => patch({ adaptation: { ...adapt, ...change } });
  const snake = (key: string) => key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
  const adaptError = (path: string) => errors[`adaptation.${path}`] ?? problems[`adaptation.${path}`];

  return (
    <>
      <Field label="Modulation">
        {(control) => (
          <Select
            {...control}
            value={modulation.kind}
            onChange={(event) => {
              const kind = event.target.value as Modulation['kind'];
              // A lower limit brings the power down with it.
              patch({ modulation: MODULATION_DEFAULTS[kind], txPower: Math.min(config.txPower, maxTxPower(MODULATION_DEFAULTS[kind], limits.txPowerMax)) });
            }}
          >
            {kinds.map((kind) => (
              <option key={kind} value={kind}>{MODULATION_LABELS[kind]}</option>
            ))}
          </Select>
        )}
      </Field>

      {modulation.kind === 'ofdm' ? (
        <div className={styles.pair}>
          <Field label="Rate" hint="Lower rates reach further.">
            {(control) => (
              <Select {...control} value={modulation.mcs} onChange={(event) => {
                  const next = { ...modulation, mcs: Number(event.target.value) };
                  patch({ modulation: next, txPower: Math.min(config.txPower, maxTxPower(next, limits.txPowerMax)) });
                }}>
                {OFDM_MCS.map((label, mcs) => (
                  <option key={mcs} value={mcs}>{label}</option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Bandwidth option">
            {(control) => (
              <Select {...control} value={modulation.option} onChange={(event) => patch({ modulation: { ...modulation, option: Number(event.target.value) } })}>
                {[1, 2, 3, 4].map((option) => (
                  <option key={option} value={option}>Option {option}</option>
                ))}
              </Select>
            )}
          </Field>
        </div>
      ) : null}

      {modulation.kind === 'qpsk' ? (
        <div className={styles.pair}>
          <Field label="Chip rate">
            {(control) => (
              <Select {...control} value={modulation.chipRateKhz} onChange={(event) => patch({ modulation: { ...modulation, chipRateKhz: Number(event.target.value) } })}>
                {[100, 200, 1000, 2000].map((rate) => (
                  <option key={rate} value={rate}>{rate} kchip/s</option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Rate mode" error={errors['modulation.rate_mode'] ?? problems['modulation.rate_mode']}>
            {(control) => (
              <Select {...control} value={modulation.rateMode} onChange={(event) => patch({ modulation: { ...modulation, rateMode: Number(event.target.value) } })}>
                {[0, 1, 2, 3, 4].map((mode) => (
                  <option key={mode} value={mode}>Mode {mode}</option>
                ))}
              </Select>
            )}
          </Field>
        </div>
      ) : null}

      {modulation.kind === 'fsk' ? (
        <>
          <div className={styles.pair}>
            <Field label="Symbol rate">
              {(control) => (
                <Select {...control} value={modulation.symbolRateKhz ?? 200} onChange={(event) => patch({ modulation: { ...modulation, symbolRateKhz: Number(event.target.value) } })}>
                  {FSK_SYMBOL_RATES_KHZ.map((rate) => (
                    <option key={rate} value={rate}>{rate} ksym/s</option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Order">
              {(control) => (
                <Select {...control} value={modulation.order ?? 2} onChange={(event) => patch({ modulation: { ...modulation, ...(Number(event.target.value) === 4 ? { order: 4, bt: FSK4_BT } : { order: 2 }) } })}>
                  <option value={2}>2-FSK</option>
                  <option value={4}>4-FSK</option>
                </Select>
              )}
            </Field>
          </div>
          <div className={styles.pair}>
            <Field label="Modulation index">
              {(control) => (
                <Select {...control} value={modulation.modulationIndex ?? 1} onChange={(event) => patch({ modulation: { ...modulation, modulationIndex: Number(event.target.value) } })}>
                  {FSK_MODULATION_INDEX.map((index) => (
                    <option key={index} value={index}>{index}</option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Gaussian BT" error={errors['modulation.bt'] ?? problems['modulation.bt']}>
              {(control) => (
                <Select {...control} value={modulation.bt ?? 0.5} onChange={(event) => patch({ modulation: { ...modulation, bt: Number(event.target.value) } })}>
                  {FSK_BT.map((bt) => (
                    <option key={bt} value={bt}>{bt}</option>
                  ))}
                </Select>
              )}
            </Field>
          </div>
          <div className={styles.pair}>
            <Field label="Preamble, octets" error={errors['modulation.preamble'] ?? problems['modulation.preamble']}>
              {(control) => (
                <Input {...control} className="num" type="number" min={1} max={1023} value={modulation.preamble ?? 8} onChange={(event) => patch({ modulation: { ...modulation, preamble: Number(event.target.value) } })} />
              )}
            </Field>
            <div className={styles.switches}>
              <Toggle label="Forward error correction" checked={modulation.fec ?? false} onChange={(fec) => patch({ modulation: { ...modulation, fec } })} />
              <Toggle label="Data whitening" checked={modulation.whitening ?? true} onChange={(whitening) => patch({ modulation: { ...modulation, whitening } })} />
            </div>
          </div>
        </>
      ) : null}

      {modulation.kind !== 'off' ? (
        <>
          <div className={styles.pair}>
            <Field label="Frequency, MHz" hint={frequencyRange} error={errors.frequencyHz ?? (frequencyValid ? undefined : problems.frequencyHz ?? `Use ${frequencyRange}.`)}>
              {(control) => <Input {...control} className="num" inputMode="decimal" value={frequencyMhz} onChange={(event) => setFrequencyMhz(event.target.value)} />}
            </Field>
            <Field label="Channel" error={errors.channel ?? problems.channel}>
              {(control) => (
                <Input {...control} className="num" type="number" min={0} max={65535} value={config.channel} onChange={(event) => patch({ channel: Number(event.target.value) })} />
              )}
            </Field>
          </div>
          <div className={styles.pair}>
            <Field label="Channel spacing, kHz" error={errors.channelSpacingHz ?? problems.channelSpacingHz}>
              {(control) => (
                <Input
                  {...control}
                  className="num"
                  inputMode="decimal"
                  value={config.channelSpacingHz / 1000}
                  onChange={(event) => patch({ channelSpacingHz: Math.round(Number(event.target.value) * 1000) })}
                />
              )}
            </Field>
            <Field label="Channel centre" hint="Frequency + channel × spacing: what the radio tunes to.">
              {(control) => <Input {...control} className="num" readOnly value={formatFrequency(centreHz(draft.config))} />}
            </Field>
          </div>
          <Field
            label={
              running && running.txPower !== config.txPower
                ? `Transmit power: ${config.txPower} of ${maxTxPower(modulation, limits.txPowerMax)} · now ${running.txPower}, set by adaptation`
                : `Transmit power: ${config.txPower} of ${maxTxPower(modulation, limits.txPowerMax)}`
            }
            hint={
              adapting && adapt.power.enabled
                ? 'Adaptation lowers it as far as every neighbour allows; this is the most it uses.'
                : 'Use the lowest power that keeps the link stable. The limit is set by this board, per modulation.'
            }
            error={errors.txPower ?? problems.txPower}
          >
            {(control) => (
              <input
                {...control}
                className={styles.range}
                type="range"
                min={0}
                max={maxTxPower(modulation, limits.txPowerMax)}
                value={Math.min(config.txPower, maxTxPower(modulation, limits.txPowerMax))}
                onChange={(event) => patch({ txPower: Number(event.target.value) })}
              />
            )}
          </Field>

          {can('cca') || can('frontend') || can('fcs') ? (
            <Button
              type="button"
              variant="ghost"
              size="small"
              title={`Listen before talk, receiver, ${can('adaptation') ? 'adaptation, ' : ''}frame check sequence`}
              onClick={() => setAdvanced((open) => !open)}
              aria-expanded={advanced}
            >
              {advanced ? 'Hide advanced settings' : 'Advanced settings'}
            </Button>
          ) : null}

          {advanced && can('cca') ? (
            <fieldset className={styles.group}>
              <legend>Listen before talk</legend>
              <Toggle label="Check the channel is free before sending" checked={cca.enabled} onChange={(enabled) => patch({ cca: { ...cca, enabled } })} />
              <div className={styles.pair}>
                <Field
                  label="Busy above, dBm"
                  hint={
                    thresholdAdapted
                      ? `${running ? `Now ${running.ccaThresholdDbm} dBm, set` : 'Set'} by adaptation, which starts from and falls back to this value.`
                      : undefined
                  }
                  error={errors['cca.thresholdDbm'] ?? problems['cca.thresholdDbm']}
                >
                  {(control) => (
                    <Input
                      {...control}
                      className="num"
                      type="number"
                      min={-127}
                      max={4}
                      disabled={thresholdAdapted}
                      value={cca.thresholdDbm}
                      onChange={(event) => patch({ cca: { ...cca, thresholdDbm: Number(event.target.value) } })}
                    />
                  )}
                </Field>
                <Field label="Listen time, µs" hint="0: the modulation's own." error={errors['cca.listenUs'] ?? problems['cca.listenUs']}>
                  {(control) => (
                    <Input {...control} className="num" type="number" min={0} max={8064} value={cca.listenUs} onChange={(event) => patch({ cca: { ...cca, listenUs: Number(event.target.value) } })} />
                  )}
                </Field>
              </div>
              <div className={styles.pair}>
                <Field label="Retries when busy" error={errors['cca.retries'] ?? problems['cca.retries']}>
                  {(control) => (
                    <Input {...control} className="num" type="number" min={0} max={255} value={cca.retries} onChange={(event) => patch({ cca: { ...cca, retries: Number(event.target.value) } })} />
                  )}
                </Field>
                <Field label="Backoff, µs" error={errors['cca.backoffUs'] ?? problems['cca.backoffUs']}>
                  {(control) => (
                    <Input {...control} className="num" type="number" min={0} max={2000} value={cca.backoffUs} onChange={(event) => patch({ cca: { ...cca, backoffUs: Number(event.target.value) } })} />
                  )}
                </Field>
              </div>
            </fieldset>
          ) : null}

          {advanced && can('frontend') ? (
            <fieldset className={styles.group}>
              <legend>Receiver</legend>
              <div className={styles.pair}>
                <Field label="AGC map">
                  {(control) => (
                    <Select {...control} value={frontend.agcMap} onChange={(event) => patch({ frontend: { ...frontend, agcMap: Number(event.target.value) } })}>
                      {[0, 1, 2].map((map) => (
                        <option key={map} value={map}>Map {map}</option>
                      ))}
                    </Select>
                  )}
                </Field>
                <Field label="AGC target">
                  {(control) => (
                    <Select {...control} value={frontend.agcTarget} onChange={(event) => patch({ frontend: { ...frontend, agcTarget: Number(event.target.value) } })}>
                      {[0, 1, 2, 3, 4, 5, 6, 7].map((target) => (
                        <option key={target} value={target}>Target {target}</option>
                      ))}
                    </Select>
                  )}
                </Field>
              </div>
              <Toggle
                label="Bypass the external LNA"
                checked={bypassAdapted || frontend.lnaBypass}
                disabled={bypassAdapted}
                onChange={(lnaBypass) => patch({ frontend: { ...frontend, lnaBypass } })}
              />
              {bypassAdapted ? <p className={styles.hint}>Set by adaptation: the transceiver bypasses it on strong signals.</p> : null}
            </fieldset>
          ) : null}

          {advanced && can('adaptation') ? (
            <fieldset className={styles.group}>
              <legend>Adaptive radio</legend>
              <Toggle label="Adapt this band to its channel and neighbours" checked={adapt.enabled} onChange={(enabled) => patchAdapt({ enabled })} />
              {adapt.enabled ? (
                <>
                  <p className={styles.hint}>Starts from the settings above, which are the most it uses. What it changes is not saved: a restart begins again from them.</p>
                  <Toggle label="Adapt the busy threshold" checked={adapt.cca.enabled} onChange={(enabled) => patchAdapt({ cca: { ...adapt.cca, enabled } })} />
                  {adapt.cca.enabled ? (
                    <div className={styles.pair}>
                      <Field label="Above the noise floor, dB" error={adaptError('cca.offset_db')}>
                        {(control) => (
                          <Input {...control} className="num" type="number" min={1} max={30} value={adapt.cca.offsetDb} onChange={(event) => patchAdapt({ cca: { ...adapt.cca, offsetDb: Number(event.target.value) } })} />
                        )}
                      </Field>
                      <Field label="Highest threshold, dBm" hint="868 MHz bands stay at −79 dBm or below." error={adaptError('cca.max_dbm')}>
                        {(control) => (
                          <Input {...control} className="num" type="number" min={-95} max={4} value={adapt.cca.maxDbm} onChange={(event) => patchAdapt({ cca: { ...adapt.cca, maxDbm: Number(event.target.value) } })} />
                        )}
                      </Field>
                    </div>
                  ) : null}
                  <Toggle label="Adapt the TX power" checked={adapt.power.enabled} onChange={(enabled) => patchAdapt({ power: { ...adapt.power, enabled } })} />
                  {adapt.power.enabled ? (
                    <div className={styles.pair}>
                      {ADAPT_POWER_FIELDS.map(({ key, label, min, max }) => (
                        <Field key={key} label={label} error={adaptError(`power.${snake(key)}`)}>
                          {(control) => (
                            <Input {...control} className="num" type="number" min={min} max={max} value={adapt.power[key]} onChange={(event) => patchAdapt({ power: { ...adapt.power, [key]: Number(event.target.value) } })} />
                          )}
                        </Field>
                      ))}
                    </div>
                  ) : null}
                  {can('auto_bypass') ? (
                    <Toggle label="Bypass the external LNA on strong signals" checked={adapt.bypass} onChange={(bypass) => patchAdapt({ bypass })} />
                  ) : null}
                  <Field label="Changes at most per minute" error={adaptError('max_changes_per_min')}>
                    {(control) => (
                      <Input {...control} className="num" type="number" min={1} max={60} value={adapt.maxChangesPerMin} onChange={(event) => patchAdapt({ maxChangesPerMin: Number(event.target.value) })} />
                    )}
                  </Field>
                  <Button type="button" variant="ghost" size="small" onClick={() => patchAdapt({ ...ADAPTATION_DEFAULT, enabled: true })}>
                    Reset to defaults
                  </Button>
                </>
              ) : null}
            </fieldset>
          ) : null}

          {advanced && can('fcs') ? (
            <Toggle label="Chip appends a frame check sequence (the mesh runs without it)" checked={config.fcs ?? false} onChange={(fcs) => patch({ fcs })} />
          ) : null}
        </>
      ) : null}
    </>
  );
}

/** A switch with its label beside it. */
function Toggle({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (checked: boolean) => void; disabled?: boolean }) {
  return (
    <div className={styles.toggle}>
      <span>{label}</span>
      <Switch label={label} checked={checked} onChange={onChange} disabled={disabled} />
    </div>
  );
}

/** "869.535 MHz, OFDM", or "Off". */
export function describeRadio(config: RadioConfig): string {
  if (config.modulation.kind === 'off') return 'Off';
  return `${formatFrequency(config.frequencyHz)}, ${MODULATION_LABELS[config.modulation.kind]}`;
}
