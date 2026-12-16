import { useState, type FormEvent } from 'react';
import { validationFields, type Hotspot } from '@/api';
import { useSetHotspot, useWifi } from '@/data/queries';
import { Button, Dialog, Field, FormError, Input, LoadError, Notice, Skeleton } from '@/ui';
import { CONSUMER_LABELS } from './labels';
import styles from './dialogs.module.css';

/** The settings for access point (AP) mode: the network this device broadcasts. Read-only unless `canChange`. */
export function HotspotDialog({ canChange, onClose }: { canChange: boolean; onClose: () => void }) {
  const wifi = useWifi();
  return (
    <Dialog title={CONSUMER_LABELS.hotspot.title} onClose={onClose}>
      {wifi.isPending ? (
        <Skeleton lines={3} />
      ) : wifi.isError ? (
        <LoadError error={wifi.error} onRetry={() => void wifi.refetch()} />
      ) : (
        <HotspotForm saved={wifi.data.hotspot} canChange={canChange} onClose={onClose} />
      )}
    </Dialog>
  );
}

function HotspotForm({ saved, canChange, onClose }: { saved: Hotspot; canChange: boolean; onClose: () => void }) {
  const [ssid, setSsid] = useState(saved.ssid);
  const [password, setPassword] = useState(saved.password ?? '');
  const [open, setOpen] = useState(saved.open);
  const [reveal, setReveal] = useState(false);
  const save = useSetHotspot();
  const fields = validationFields(save.error);
  const dirty = ssid !== saved.ssid || open !== saved.open || (!open && password !== (saved.password ?? ''));

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (canChange) save.mutate({ ssid, password: open ? null : password }, { onSuccess: onClose });
  }

  return (
    <form className={styles.form} onSubmit={onSubmit}>
      {canChange ? null : <Notice>Sign in as admin to change these settings.</Notice>}
      {saved.open ? <Notice tone="warn">No password: anyone in range can join and reach this device's sign-in page.</Notice> : null}
      <Field label="Network name" hint="The name phones and laptops see in their Wi-Fi list." error={fields.ssid}>
        {(control) => (
          <Input {...control} maxLength={32} autoCapitalize="none" autoCorrect="off" spellCheck={false} readOnly={!canChange} value={ssid} onChange={(event) => setSsid(event.target.value)} />
        )}
      </Field>
      {open ? null : canChange ? (
        <Field label="Password" hint="8 to 63 characters." error={fields.password}>
          {(control) => (
            <div className={styles.withButton}>
              <Input {...control} className="mono" type={reveal ? 'text' : 'password'} autoComplete="off" value={password} onChange={(event) => setPassword(event.target.value)} />
              <Button onClick={() => setReveal(!reveal)} aria-pressed={reveal}>
                {reveal ? 'Hide' : 'Show'}
              </Button>
            </div>
          )}
        </Field>
      ) : (
        // The hub sends viewers no password: say it is set, not that there is none.
        <Field label="Password">{(control) => <Input {...control} readOnly value="Hidden" />}</Field>
      )}
      {canChange ? (
        <label className="muted">
          <input type="checkbox" checked={open} onChange={(event) => setOpen(event.target.checked)} /> No password (open, not recommended)
        </label>
      ) : null}
      {canChange && dirty ? <Notice tone="warn">Saving disconnects the clients; they join again with the new details.</Notice> : null}
      <FormError error={save.error} />
      <div className={styles.formActions}>
        {canChange ? (
          <Button type="submit" variant="primary" busy={save.isPending} disabled={!dirty}>
            Save
          </Button>
        ) : null}
        <Button onClick={onClose} disabled={save.isPending}>
          {canChange ? 'Cancel' : 'Close'}
        </Button>
      </div>
    </form>
  );
}
