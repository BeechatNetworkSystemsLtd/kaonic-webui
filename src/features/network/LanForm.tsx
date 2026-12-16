import { useState, type FormEvent } from 'react';
import { validationFields, type ClientLan } from '@/api';
import { checkClientLan, DEFAULT_MESH_NETWORKS, hostCount, parseIpv4, PREFIX_MAX, PREFIX_MIN, prefixToMask, subnetOf } from '@/api/clientLan';
import { useSetLan } from '@/data/queries';
import { Button, Field, FormError, Input, Notice, Segmented, Select } from '@/ui';
import styles from './dialogs.module.css';

type Mode = NonNullable<ClientLan['mode']>;

const MODES: ReadonlyArray<{ value: Mode; label: string }> = [
  { value: 'auto', label: 'Automatic (recommended)' },
  { value: 'custom', label: 'Custom' },
];

const PREFIXES = Array.from({ length: PREFIX_MAX - PREFIX_MIN + 1 }, (_, index) => PREFIX_MIN + index);

/** The network this device serves its clients: picked for the mesh, or chosen here. Closes once saved. */
export function LanForm({ lan, onClose }: { lan: ClientLan; onClose: () => void }) {
  const [mode, setMode] = useState<Mode>(lan.mode ?? 'auto');
  const [address, setAddress] = useState(lan.mode === 'custom' ? lan.address : '192.168.50.1');
  const [prefix, setPrefix] = useState(lan.mode === 'custom' ? lan.prefix : 24);
  const save = useSetLan();
  const server = validationFields(save.error);
  const custom = mode === 'custom';
  const local = custom ? checkClientLan(address, prefix) : null;
  // The usual tunnel network and pools: worth a warning, but this network may use others.
  const usual = custom && !local && !server.address ? checkClientLan(address, prefix, DEFAULT_MESH_NETWORKS) : null;
  const errors = {
    address: server.address ?? (local?.field === 'address' ? local.message : undefined),
    prefix: server.prefix ?? (local?.field === 'prefix' ? local.message : undefined),
  };
  const parsed = parseIpv4(address);
  const dirty = mode !== lan.mode || (custom && (address.trim() !== lan.address || prefix !== lan.prefix));

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    save.mutate(custom ? { mode: 'custom', address: address.trim(), prefix } : { mode: 'auto' }, { onSuccess: onClose });
  }

  function edit(change: () => void) {
    change();
    save.reset();
  }

  return (
    <form className={styles.form} onSubmit={onSubmit}>
      <p className="muted">The network this device's Wi-Fi AP and LAN clients get their addresses from.</p>
      <Segmented label="Client network" options={MODES} value={mode} onChange={(value) => edit(() => setMode(value))} />
      {custom ? (
        <>
          <Field label="Gateway address" hint="This device's address on the network; clients use it as their gateway." error={errors.address}>
            {(control) => (
              // A plain keyboard: numeric keypads offer a comma for the dot in many locales, which is taken as one.
              <Input
                {...control}
                className="mono"
                inputMode="text"
                autoComplete="off"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={address}
                onChange={(event) => edit(() => setAddress(event.target.value.replaceAll(',', '.')))}
              />
            )}
          </Field>
          <Field label="Mask" hint={`/${prefix} = ${prefixToMask(prefix)}, room for ${hostCount(prefix).toLocaleString()} clients${parsed !== null ? `. Network ${subnetOf(parsed, prefix)}` : ''}`} error={errors.prefix}>
            {(control) => (
              <Select {...control} className="mono" value={prefix} onChange={(event) => edit(() => setPrefix(Number(event.target.value)))}>
                {PREFIXES.map((length) => (
                  <option key={length} value={length}>
                    /{length} ({prefixToMask(length)})
                  </option>
                ))}
              </Select>
            )}
          </Field>
          {usual ? <Notice tone="warn">{usual.message}</Notice> : null}
          <p className="muted">An overlap with another node's network is allowed, but the mesh then cannot reach these clients. This tile shows the clash.</p>
        </>
      ) : (
        <p className="muted">This device picks a network from the mesh's pool, different from every other node's, so its clients keep one address across the mesh.</p>
      )}
      {dirty ? (
        <Notice tone="warn">
          Clients get new addresses when they renew, within about 10 minutes, or at once on reconnecting. This page stays reachable at{' '}
          <span className="mono">{lan.setupAddress}</span>.
        </Notice>
      ) : null}
      {/* `mode`, or any field without a control of its own here. */}
      {Object.entries(server)
        .filter(([field]) => field !== 'address' && field !== 'prefix')
        .map(([field, message]) => (
          <Notice key={field} tone="danger">
            {message}
          </Notice>
        ))}
      {Object.keys(server).length === 0 ? <FormError error={save.error} /> : null}
      <div className={styles.formActions}>
        <Button type="submit" variant="primary" busy={save.isPending} disabled={!dirty || local !== null}>
          Save network
        </Button>
        <Button onClick={onClose} disabled={save.isPending}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
