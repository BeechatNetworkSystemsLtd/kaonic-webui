import { ALWAYS_SHOWN, DEFAULT_SHOWN, PAGES, shownPages } from '@/app/pages';
import { errorMessage, type NodeLabel } from '@/api';
import { useSetUiNodeLabel, useSetUiPages, useUiNodeLabel, useUiPages } from '@/data/queries';
import { Button, Field, LoadError, Notice, Panel, Select, Skeleton, Switch } from '@/ui';
import styles from './SystemPage.module.css';

/** Which pages the menu shows and how nodes are named, for every browser of this device. A fresh device shows the everyday ones. */
export function PagesPanel({ admin }: { admin: boolean }) {
  const saved = useUiPages();
  const save = useSetUiPages();
  const nodeLabel = useUiNodeLabel();
  const saveNodeLabel = useSetUiNodeLabel();
  const shown = new Set(shownPages(saved.data).map((page) => page.id));

  function toggle(id: string, on: boolean) {
    const next = PAGES.map((page) => page.id).filter((page) => (page === id ? on : shown.has(page)));
    save.mutate(next);
  }

  const isDefault = saved.data == null;
  return (
    <Panel
      title="Pages"
      actions={
        admin && !isDefault ? (
          <Button size="small" variant="ghost" onClick={() => save.mutate(null)}>
            Reset
          </Button>
        ) : null
      }
    >
      {saved.isPending ? (
        <Skeleton lines={4} />
      ) : saved.isError ? (
        <LoadError error={saved.error} onRetry={() => void saved.refetch()} />
      ) : (
        <div className={styles.maintenance}>
          <p className={styles.unit}>
            The pages in the menu. A hidden page still opens from its address. {admin ? '' : 'Only the admin can change these.'}
          </p>
          <ul className={styles.pageList}>
            {PAGES.map(({ id, label, icon: Icon }) => (
              <li key={id} className={styles.pageRow}>
                <Icon aria-hidden className={styles.pageIcon} />
                <span className={styles.serviceName}>{label}</span>
                {DEFAULT_SHOWN.includes(id) ? null : <span className={styles.unit}>Advanced</span>}
                <Switch
                  label={`Show ${label}`}
                  checked={shown.has(id)}
                  disabled={!admin || id === ALWAYS_SHOWN || save.isPending}
                  onChange={(on) => toggle(id, on)}
                />
              </li>
            ))}
          </ul>
          <Field label="Show nodes by" hint="Only changes how nodes are named on this device. Nodes with an unknown serial number show their ID.">
            {(control) => (
              <Select
                {...control}
                value={nodeLabel.data ?? 'id'}
                disabled={!admin || !nodeLabel.data || saveNodeLabel.isPending}
                onChange={(event) => saveNodeLabel.mutate(event.target.value as NodeLabel)}
              >
                <option value="id">Reticulum ID (a41f..6e30)</option>
                <option value="serial">Serial number (LE7I7S)</option>
              </Select>
            )}
          </Field>
          {saveNodeLabel.isError ? <Notice tone="danger">{errorMessage(saveNodeLabel.error)}</Notice> : null}
          {save.isError ? <Notice tone="danger">{errorMessage(save.error)}</Notice> : null}
        </div>
      )}
    </Panel>
  );
}
