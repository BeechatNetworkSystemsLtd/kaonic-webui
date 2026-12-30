import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { Search } from 'lucide-react';
import { errorMessage, isApiError } from '@/api';
import { useAuthState, useDevice, useNetwork, useNetworkSharing, usePeers, useSetExit } from '@/data/queries';
import { useNodeName, type NameNode } from '@/data/nodeLabel';
import { shortHash } from '@/lib/format';
import { Badge, Button, Dialog, LoadError, Notice, Skeleton, StatusDot } from '@/ui';
import { CONSUMER_LABELS } from './labels';
import { exitName, internetFrom, ONLY_ADMIN } from './cards';
import { addRecent, highlight, loadRecents, moveActive, pickerNodes, pickerRows, saveRecents, type PickerNode, type RowGroup } from './nodeSearch';
import styles from './ExitDialog.module.css';
import shared from './dialogs.module.css';

const GROUP_TITLE: Record<RowGroup, string | null> = { exit: null, recent: 'Recent', internet: 'With internet', online: 'In range', other: 'Out of range' };

function Marked({ text, at }: { text: string; at?: number[] }) {
  return (
    <>
      {highlight(text, at).map((run, index) => (run.hit ? <mark key={index}>{run.text}</mark> : <span key={index}>{run.text}</span>))}
    </>
  );
}

/** Why choosing the exit node failed, in words that say what to do next. */
export function exitError(error: unknown): string {
  if (isApiError(error) && error.reason === 'stale_generation') {
    return 'The exit nodes changed meanwhile, so nothing was saved. The list shows the current settings: choose again.';
  }
  return errorMessage(error);
}

const nameOf = (node: PickerNode, name: NameNode) => (node.self ? `this device (${name(node.id)})` : name(node.id));

/**
 * The node the whole network takes internet from (the exit node). For an admin on the admin
 * device, picking a node, after a confirmation, makes it the only exit node; elsewhere the list
 * only shows which node it is.
 * Type to search by codename, tag, identity prefix, serial number, tunnel IP or version; arrows move, Enter picks.
 */
export function ExitDialog({ onClose }: { onClose: () => void }) {
  const nodeName = useNodeName();
  const id = useId();
  const listId = `${id}-list`;
  const optionId = (index: number) => `${id}-option-${index}`;
  const list = useRef<HTMLUListElement>(null);
  const device = useDevice().data;
  const network = useNetwork().data;
  const sharing = useNetworkSharing(!!network?.sharing);
  const peers = usePeers().data;
  const setExit = useSetExit();
  const sessionAdmin = useAuthState().data?.role === 'admin';
  // Null: turn sharing off. Undefined: nothing to confirm.
  const [confirming, setConfirming] = useState<PickerNode | null | undefined>(undefined);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(-1);
  const [recents, setRecents] = useState(loadRecents);

  // Internet taken from the mesh is not this node's own.
  const ownInternet = network && network.activeSource !== 'mesh_gateway' ? internetFrom(network) : null;
  // Choosing needs both an admin session and the admin device, which signs the settings.
  const admin = sessionAdmin && (sharing.data?.canEdit ?? network?.sharing?.canEdit ?? false);
  const using = network ? exitName(network.sharing, nodeName) : null;
  const nodes = device
    ? pickerNodes({ id: device.identityHash, serial: device.serial, codename: device.codename, version: device.versions.hub, internetFrom: ownInternet }, peers ?? [], sharing.data ?? null)
    : [];
  const rows = pickerRows(nodes, query, recents);
  const exit = nodes.find((node) => node.exit);
  const listed = sharing.data?.exits ?? [];

  useEffect(() => {
    if (active >= 0) list.current?.querySelector(`#${CSS.escape(optionId(active))}`)?.scrollIntoView({ block: 'nearest' });
    // optionId only depends on `id`, which never changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  function pick(node: PickerNode) {
    if (!admin || setExit.isPending || node.exit) return;
    const next = addRecent(recents, node.id);
    setRecents(next);
    saveRecents(next);
    setExit.reset();
    setConfirming(node);
  }

  function apply(node: PickerNode | null) {
    if (!sharing.data) return;
    // The generation the choice was made on: the hub refuses it if the settings moved on since.
    setExit.mutate({ exit: node?.id ?? null, generation: sharing.data.generation }, { onSettled: () => setConfirming(undefined) });
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Escape' && query) {
      // Clears the search first; a second Escape closes the dialog.
      event.preventDefault();
      setQuery('');
      setActive(-1);
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      const row = rows[active] ?? (query ? rows[0] : undefined);
      if (row) pick(row.node);
      return;
    }
    if ((event.key === 'Home' || event.key === 'End') && query) return;
    const next = moveActive(active, rows.length, event.key);
    if (next !== null) {
      event.preventDefault();
      setActive(next);
    }
  }

  return (
    <Dialog title={CONSUMER_LABELS.mesh_peers.title} onClose={onClose}>
      {!device || sharing.isPending ? (
        <Skeleton lines={4} />
      ) : sharing.isError ? (
        <LoadError error={sharing.error} onRetry={() => void sharing.refetch()} />
      ) : confirming !== undefined ? (
        <ConfirmExit node={confirming} replaced={listed.filter((id) => id !== confirming?.id).map(nodeName)} busy={setExit.isPending} onConfirm={() => apply(confirming)} onCancel={() => setConfirming(undefined)} />
      ) : (
        <>
          <p className={shared.lead}>
            {exit ? (
              <>
                The network's exit node is <strong>{nameOf(exit, nodeName)}</strong>.
              </>
            ) : (
              'No exit node is chosen: nodes use only their own internet.'
            )}{' '}
            {using && !exit?.self ? (
              <>
                This device takes internet through <strong>{using}</strong>.
              </>
            ) : null}
          </p>
          {exit?.status && exit.status.tone !== 'accent' ? (
            <Notice tone="warn">
              {exit.status.text}. Nodes without internet of their own get none through it until this is fixed.
            </Notice>
          ) : null}
          {admin ? null : <Notice>{sessionAdmin ? ONLY_ADMIN : 'Sign in as admin on the Kaonic Admin to choose the exit node.'}</Notice>}
          {setExit.isError ? <Notice tone="danger">{exitError(setExit.error)}</Notice> : null}

          <section className={shared.section}>
            <div className={styles.search}>
              <Search className={styles.searchIcon} aria-hidden />
              <input
                className={styles.input}
                role="combobox"
                aria-label="Find a node"
                aria-expanded
                aria-controls={listId}
                aria-autocomplete="list"
                aria-activedescendant={active >= 0 && rows[active] ? optionId(active) : undefined}
                // Viewers only read the list: no keyboard pops up on a phone.
                autoFocus={admin}
                autoComplete="off"
                spellCheck={false}
                placeholder="Codename, tag, id, IP or version"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setActive(event.target.value.trim() ? 0 : -1);
                }}
                onKeyDown={onKeyDown}
              />
            </div>
            <ul ref={list} id={listId} role="listbox" aria-label="Nodes" className={`${shared.list} ${styles.list}`}>
              {rows.map((row, index) => {
                const { node, hits } = row;
                const title = rows[index - 1]?.group !== row.group ? GROUP_TITLE[row.group] : null;
                return [
                  title ? (
                    <li key={`${row.group}-title`} role="presentation" className={styles.group}>
                      {title}
                    </li>
                  ) : null,
                  <li
                    key={node.id}
                    id={optionId(index)}
                    role="option"
                    aria-selected={index === active}
                    aria-disabled={!admin || undefined}
                    data-exit={node.exit || undefined}
                    className={`${shared.row} ${styles.option}`}
                    onMouseMove={() => index !== active && setActive(index)}
                    onClick={() => pick(node)}
                  >
                    <StatusDot tone={node.online ? 'ok' : 'neutral'} />
                    <span className="visually-hidden">{node.online ? 'In range.' : 'Out of range.'}</span>
                    <span className={styles.names}>
                      <span className={styles.codename}>
                        {node.self ? 'This device · ' : null}
                        {/* Search hits index the full id: only those in its first four characters show in the short form, and none in a serial. */}
                        <span className="mono">
                          <Marked text={nodeName(node.id)} at={nodeName(node.id) === shortHash(node.id) ? hits.id?.filter((at) => at < 4) : undefined} />
                        </span>
                        {node.tag ? (
                          <span className={styles.tag}>
                            {' '}
                            <Marked text={node.tag} at={hits.tag} />
                          </span>
                        ) : null}
                      </span>
                      <span className={styles.meta}>
                        {node.codename ? <Marked text={node.codename} at={hits.codename} /> : null}
                        {node.tunnelIp ? (
                          <span className="num">
                            <Marked text={node.tunnelIp} at={hits.tunnelIp} />
                          </span>
                        ) : null}
                        {node.version ? (
                          <span className="num">
                            v<Marked text={node.version} at={hits.version} />
                          </span>
                        ) : null}
                        {node.status && !node.exit ? <span className={styles.status} data-tone={node.status.tone}>{node.status.text}</span> : null}
                      </span>
                    </span>
                    {node.exit ? (
                      <Badge tone={node.status?.tone === 'accent' ? 'ok' : (node.status?.tone ?? 'neutral')}>{node.status?.text ?? 'Exit node'}</Badge>
                    ) : admin ? (
                      // The option is the control; this only shows what picking it does.
                      <span className={styles.pick} aria-hidden>
                        Make exit node
                      </span>
                    ) : null}
                  </li>,
                ];
              })}
              {rows.length === 0 ? (
                <li role="presentation" className={styles.empty}>
                  No node matches "{query}".
                </li>
              ) : null}
            </ul>
          </section>

          {admin && exit ? (
            <Button
              disabled={setExit.isPending}
              onClick={() => {
                setExit.reset();
                setConfirming(null);
              }}
            >
              Turn sharing off
            </Button>
          ) : null}
        </>
      )}
    </Dialog>
  );
}

interface ConfirmExitProps {
  /** The new exit node; null turns sharing off. */
  node: PickerNode | null;
  /** The listed exit nodes the choice takes off the list, by name. */
  replaced: string[];
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** What replacing the exit nodes, or turning sharing off, does to the whole network, before it is signed. */
function ConfirmExit({ node, replaced, busy, onConfirm, onCancel }: ConfirmExitProps) {
  const nodeName = useNodeName();
  return (
    <>
      {node ? (
        <p className={shared.lead}>
          Make <strong>{nameOf(node, nodeName)}</strong> the only exit node? Every node in the network will route its internet through it.
          {replaced.length > 0 ? ` Removed from the exit nodes: ${replaced.join(', ')}.` : null}
        </p>
      ) : (
        <p className={shared.lead}>Turn internet sharing off for the whole network? Nodes without internet of their own lose it.</p>
      )}
      {node?.status && node.status.tone !== 'accent' ? (
        <Notice tone="warn">
          {node.status.text}. Nodes without internet of their own get none through it until this is fixed.
        </Notice>
      ) : null}
      <div className={shared.formActions}>
        <Button variant="primary" busy={busy} onClick={onConfirm}>
          {node ? `Make ${nodeName(node.id)} the exit node` : 'Turn sharing off'}
        </Button>
        <Button onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
      </div>
    </>
  );
}
