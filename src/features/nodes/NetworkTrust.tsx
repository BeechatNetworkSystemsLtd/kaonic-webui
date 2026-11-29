import { ShieldCheck } from 'lucide-react';
import type { NodeNetwork } from '@/api';
import { NETWORK_TEXT } from './labels';

/** A node's standing in the network: a green shield when our admin certified it, else a word. */
export function NetworkTrust({ network }: { network: NodeNetwork }) {
  if (network !== 'ours') return <>{NETWORK_TEXT[network]}</>;
  return (
    <ShieldCheck role="img" aria-label={NETWORK_TEXT.ours} size={18} style={{ color: 'var(--ok)', verticalAlign: 'middle' }}>
      <title>{NETWORK_TEXT.ours}</title>
    </ShieldCheck>
  );
}
