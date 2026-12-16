import { ShieldAlert, ShieldBan, ShieldCheck, ShieldEllipsis, ShieldMinus, ShieldQuestion, ShieldUser, type LucideIcon } from 'lucide-react';
import type { Peer } from '@/api';
import { NETWORK_TEXT } from './labels';
import styles from './NodeShield.module.css';

interface ShieldLook {
  Icon: LucideIcon;
  color: string;
  /** The full meaning: the tooltip and the accessible name. */
  label: string;
  /** A word or two, shown beside the shield where there is room. */
  short: string;
}

/** The one shield that sums up a node's standing: admin, blocked, trusted, another network, joining or unknown. */
export function shieldLook(peer: Pick<Peer, 'list' | 'trust'>): ShieldLook {
  if (peer.list === 'blacklist') return { Icon: ShieldBan, color: 'var(--danger)', label: 'Blocked', short: 'Blocked' };
  if (peer.trust.isAdmin) return { Icon: ShieldUser, color: 'var(--admin)', label: 'Kaonic Admin', short: 'Admin' };
  switch (peer.trust.network) {
    case 'ours':
      return peer.list === 'whitelist'
        ? { Icon: ShieldCheck, color: 'var(--ok)', label: `${NETWORK_TEXT.ours}, whitelisted`, short: 'Trusted' }
        : { Icon: ShieldMinus, color: 'var(--text-muted)', label: `${NETWORK_TEXT.ours}, not whitelisted`, short: 'Not whitelisted' };
    case 'other':
      return { Icon: ShieldAlert, color: 'var(--warn)', label: NETWORK_TEXT.other, short: 'Other network' };
    case 'unprovisioned':
      return { Icon: ShieldEllipsis, color: 'var(--accent)', label: NETWORK_TEXT.unprovisioned, short: 'Joining' };
    default:
      return { Icon: ShieldQuestion, color: 'var(--text-muted)', label: NETWORK_TEXT.unknown, short: 'Not verified' };
  }
}

/** A node's standing as a shield, each standing with its own icon, and a short word beside it with `text`. */
export function NodeShield({ peer, size = 18, text = false }: { peer: Pick<Peer, 'list' | 'trust'>; size?: number; text?: boolean }) {
  const { Icon, color, label, short } = shieldLook(peer);
  return (
    <span className={styles.shield} role="img" aria-label={label} title={label} style={{ color }}>
      <Icon size={size} aria-hidden />
      {text ? <span className={styles.text}>{short}</span> : null}
    </span>
  );
}
