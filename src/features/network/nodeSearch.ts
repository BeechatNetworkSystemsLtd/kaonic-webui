import type { NetworkSharingView, Peer, SharingNode } from '@/api';
import type { Tone } from '@/ui';

/*
 * The exit chooser's logic, kept free of React: which nodes it lists, what each
 * one is doing, how a query matches them, the order they come in, and the keys
 * that move through them.
 */

export interface NodeStatus {
  text: string;
  tone: Tone;
}

export interface PickerNode {
  id: string;
  /** Empty while not known. */
  serial: string;
  codename: string;
  tag: string;
  version: string;
  tunnelIp: string | null;
  /** The device the page runs on. */
  self: boolean;
  /** In range now. */
  online: boolean;
  /** The exit node the network settings name first. */
  exit: boolean;
  /** Has internet of its own. */
  internet: boolean;
  status: NodeStatus | null;
}

interface StatusInput {
  online: boolean;
  /** Its place among the exit nodes: 0 is the chosen one, more is a fallback; -1 when not listed. */
  exitRank: number;
  /** What the sharing view says about it: null when it is not listed, undefined when there is no view (an older hub). */
  heard: SharingNode | null | undefined;
  /** For this device: where its own working internet comes from, in a few words. */
  internetFrom?: string | null;
  /** The generation of the settings the admin holds, to tell nodes that lag behind. */
  generation?: number;
}

/** What a node's own internet check found, for a node whose upstream this page cannot name. */
const PROBE_TEXT: Record<SharingNode['internet'], string> = {
  online: 'has internet',
  needs_sign_in: 'internet needs a sign-in page',
  offline: 'no internet',
  unknown: 'internet not checked yet',
};

/**
 * One line on what a node does for internet, the way a Wi-Fi list shows signal and security.
 * Only an exit node that is in range, runs the current settings and has working internet gets an
 * `accent` (good) tone.
 */
export function nodeStatus({ online, exitRank, heard, internetFrom, generation }: StatusInput): NodeStatus | null {
  const listed = exitRank >= 0;
  const prefix = exitRank === 0 ? 'Exit node, ' : listed ? 'Fallback exit node, ' : '';
  const say = (rest: string, tone: Tone): NodeStatus => ({ text: prefix ? prefix + rest : rest.charAt(0).toUpperCase() + rest.slice(1), tone });
  if (heard?.error === 'unsupported') return say('needs a hub update', 'warn');
  if (!online) return say('out of range', listed ? 'warn' : 'neutral');
  if (heard?.error === 'vpn_off') return say('VPN off', 'warn');
  if (heard?.error) return say('settings failed to apply', 'warn');
  if (heard && heard.generation !== null && generation !== undefined && heard.generation < generation) return say(`on Gen ${heard.generation} of ${generation}`, 'warn');
  if (heard && heard.generation !== null && !heard.applied) return say('not applied yet', 'warn');
  if (listed) {
    if (internetFrom) return say(`internet from ${internetFrom}`, 'accent');
    const probe = heard?.internet ?? 'unknown';
    if (probe === 'online' && heard?.role !== 'standby') return say('has internet', 'accent');
    if (!heard || heard.role === 'unknown') return say('not heard yet', 'warn');
    // A listed exit node without working internet: the hub calls it standby, and its nodes use another one.
    return say(probe === 'online' ? 'no working internet' : PROBE_TEXT[probe], 'warn');
  }
  if (internetFrom) return { text: `Has internet (${internetFrom})`, tone: 'ok' };
  if (!heard) return null;
  if (heard.role === 'unknown') return { text: 'Not heard yet', tone: 'neutral' };
  if (heard.role === 'user') return { text: 'Uses mesh', tone: 'ok' };
  if (heard.internet === 'online') return { text: 'Has internet', tone: 'ok' };
  if (heard.internet === 'needs_sign_in') return { text: 'Internet needs a sign-in page', tone: 'warn' };
  return null;
}

interface SelfInfo {
  id: string;
  serial?: string;
  codename: string;
  version: string;
  /** Where this device's own internet comes from, or null. */
  internetFrom: string | null;
}

/**
 * Everything the chooser can show: this device, the whitelisted nodes, and any other
 * node the sharing view knows of.
 */
export function pickerNodes(self: SelfInfo, peers: readonly Peer[], sharing: NetworkSharingView | null): PickerNode[] {
  const heard = new Map((sharing?.nodes ?? []).map((node) => [node.id, node]));
  const lookup = (id: string) => (sharing ? (heard.get(id) ?? null) : undefined);
  const exits = sharing?.exits ?? [];
  const make = (id: string, base: Omit<PickerNode, 'id' | 'exit' | 'internet' | 'status'>, internetFrom: string | null = null): PickerNode => {
    const known = lookup(id);
    return {
      id,
      ...base,
      exit: exits[0] === id,
      internet: internetFrom !== null || known?.internet === 'online',
      status: nodeStatus({ online: base.online, exitRank: exits.indexOf(id), heard: known, internetFrom, generation: sharing?.generation }),
    };
  };
  const nodes: PickerNode[] = [make(self.id, { serial: self.serial ?? '', codename: self.codename, tag: '', version: self.version, tunnelIp: null, self: true, online: true }, self.internetFrom)];
  const listed = new Set([self.id]);
  for (const peer of peers) {
    if (listed.has(peer.id) || (peer.list !== 'whitelist' && !heard.has(peer.id))) continue;
    listed.add(peer.id);
    nodes.push(make(peer.id, { serial: peer.serial ?? '', codename: peer.codename, tag: peer.tag, version: peer.version, tunnelIp: peer.tunnelIp, self: false, online: peer.online }));
  }
  for (const node of sharing?.nodes ?? []) {
    if (listed.has(node.id)) continue;
    listed.add(node.id);
    nodes.push(make(node.id, { serial: '', codename: node.codename, tag: '', version: '', tunnelIp: null, self: false, online: false }));
  }
  return nodes;
}

/* ── matching ── */

export type MatchField = 'codename' | 'tag' | 'id' | 'serial' | 'tunnelIp' | 'version';

/** Matched character positions per field, for highlighting. */
export type Hits = Partial<Record<MatchField, number[]>>;

const range = (start: number, length: number) => Array.from({ length }, (_, index) => start + index);

/** Characters of `token` found in order in `text`, or null. Used for names only, where typos and skipped letters are common. */
function subsequence(text: string, token: string): number[] | null {
  const found: number[] = [];
  let from = 0;
  for (const char of token) {
    const at = text.indexOf(char, from);
    if (at < 0) return null;
    found.push(at);
    from = at + 1;
  }
  return found;
}

/** How well one token matches one field, and where. Higher is better. */
function matchField(field: MatchField, value: string, token: string): { score: number; at: number[] } | null {
  const text = value.toLowerCase();
  if (!text) return null;
  if (field === 'id') return text.startsWith(token) ? { score: 90, at: range(0, token.length) } : null;
  const at = text.indexOf(token);
  if (at >= 0) {
    const base = field === 'codename' ? 100 : field === 'tag' ? 85 : 70;
    return { score: at === 0 ? base : base - 15, at: range(at, token.length) };
  }
  if ((field === 'codename' || field === 'tag') && token.length >= 2) {
    const found = subsequence(text, token);
    // The tighter the letters sit together, the better the match.
    if (found) return { score: 40 - (found[found.length - 1]! - found[0]! - token.length + 1), at: found };
  }
  return null;
}

/**
 * Matches a node against a query: every word of the query must match some field
 * (codename, tag, identity prefix, serial number, tunnel IP or version). Null when it does not match.
 */
export function matchNode(node: PickerNode, query: string): { score: number; hits: Hits } | null {
  const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
  const hits: Hits = {};
  let score = 0;
  const fields: Array<[MatchField, string]> = [
    ['codename', node.codename],
    ['tag', node.tag],
    ['id', node.id],
    ['serial', node.serial],
    ['tunnelIp', node.tunnelIp ?? ''],
    ['version', node.version],
  ];
  for (const token of tokens) {
    let best = 0;
    for (const [field, value] of fields) {
      const found = matchField(field, value, token);
      if (!found) continue;
      best = Math.max(best, found.score);
      hits[field] = [...new Set([...(hits[field] ?? []), ...found.at])].sort((a, b) => a - b);
    }
    if (best === 0) return null;
    score += best;
  }
  return { score, hits };
}

/* ── ordering ── */

export type RowGroup = 'exit' | 'recent' | 'internet' | 'online' | 'other';

export interface PickerRow {
  node: PickerNode;
  hits: Hits;
  group: RowGroup;
}

/** At most this many rows, so a crowded mesh stays quick to scroll and render. */
export const MAX_ROWS = 60;

const byName = (a: PickerNode, b: PickerNode) => (a.codename || a.id).localeCompare(b.codename || b.id);

const groupOf = (node: PickerNode): RowGroup => (node.exit ? 'exit' : node.online && node.internet ? 'internet' : node.online ? 'online' : 'other');
const GROUP_ORDER: RowGroup[] = ['exit', 'recent', 'internet', 'online', 'other'];

/**
 * The rows for a query: the current exit first, then nodes with internet, nodes in
 * range, and the rest. With no query, recent picks come right after the exit.
 */
export function pickerRows(nodes: readonly PickerNode[], query: string, recents: readonly string[]): PickerRow[] {
  let rows: Array<PickerRow & { score: number }>;
  if (!query.trim()) {
    rows = nodes.map((node) => {
      const recent = recents.indexOf(node.id);
      // Recent picks keep the order they were picked in.
      return { node, hits: {}, group: !node.exit && recent >= 0 ? 'recent' : groupOf(node), score: recent >= 0 ? -recent : 0 };
    });
  } else {
    rows = nodes.flatMap((node) => {
      const match = matchNode(node, query);
      return match ? [{ node, hits: match.hits, group: groupOf(node), score: match.score }] : [];
    });
  }
  return rows
    .sort((a, b) => GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group) || b.score - a.score || byName(a.node, b.node))
    .slice(0, MAX_ROWS)
    .map(({ node, hits, group }) => ({ node, hits, group }));
}

/** Splits text into plain and highlighted runs. */
export function highlight(text: string, at: readonly number[] = []): Array<{ text: string; hit: boolean }> {
  const marked = new Set(at);
  const runs: Array<{ text: string; hit: boolean }> = [];
  for (let index = 0; index < text.length; index += 1) {
    const hit = marked.has(index);
    const last = runs[runs.length - 1];
    if (last && last.hit === hit) last.text += text[index];
    else runs.push({ text: text[index]!, hit });
  }
  return runs;
}

/* ── keyboard ── */

/** The active row after a key press, or null when the key does not move it. -1: none. */
export function moveActive(active: number, count: number, key: string): number | null {
  if (count === 0) return key === 'ArrowDown' || key === 'ArrowUp' ? -1 : null;
  switch (key) {
    case 'ArrowDown':
      return active < 0 ? 0 : (active + 1) % count;
    case 'ArrowUp':
      return active <= 0 ? count - 1 : active - 1;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return null;
  }
}

/* ── recent picks ── */

const RECENT_KEY = 'kaonic-network-recent';
const MAX_RECENT = 5;

/** Puts a pick first, without repeats, keeping the last few. */
export function addRecent(recents: readonly string[], id: string, max = MAX_RECENT): string[] {
  return [id, ...recents.filter((item) => item !== id)].slice(0, max);
}

type Store = Pick<Storage, 'getItem' | 'setItem'>;

const browserStore = (): Store | null => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

export function loadRecents(store: Store | null = browserStore()): string[] {
  try {
    const parsed: unknown = JSON.parse(store?.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string').slice(0, MAX_RECENT) : [];
  } catch {
    return [];
  }
}

export function saveRecents(recents: readonly string[], store: Store | null = browserStore()) {
  try {
    store?.setItem(RECENT_KEY, JSON.stringify(recents));
  } catch {
    // Private windows and full storage: recent picks are a convenience only.
  }
}
