/*
 * The hub's wire format: the schemas of `kaonic-hub/docs/api/hub-api.yaml`
 * (v1) that the UI uses, as the hub sends them (snake_case). Nothing outside
 * `api/http/` sees these; `convert.ts` turns them into the UI's model.
 *
 * Keep this file in step with the spec. Fields the UI does not read are left
 * out; the hub may send more, and new optional fields never break a client.
 */

export type Hash = string;

export interface WireError {
  code: string;
  message: string;
  details?: { fields?: Record<string, string>; retry_after_secs?: number } | null;
}

/* ── setup / auth ── */

export interface WireAuthState {
  setup_required: boolean;
  password_set: boolean;
  authenticated: boolean;
  role: 'admin' | 'viewer' | null;
  csrf_token: string | null;
}

export interface WireSetupIdentity {
  identity_hash: Hash;
  public_identity: string;
}

export type WireAdminSecret = { seed_phrase: string };

export type WireSetupInput =
  | { mode: 'member'; password: string | null; codename: string }
  | ({ mode: 'admin'; password: string | null; codename: string } & WireAdminSecret);

/* ── device / system ── */

export interface WireDevice {
  serial: string;
  codename: string;
  hostname: string;
  model: string;
  identity_hash: Hash;
  api_version: string;
  versions: { hub: string; os: string; image?: string | null; webui: string | null };
  uptime_secs: number;
  radio_modules: number;
  /** Absent from hubs older than the field. */
  is_admin?: boolean;
  /** Older hubs send none. */
  ptt_key?: { epoch: number; fingerprint: string } | null;
}

export interface WireBattery {
  percent: number;
  charging: boolean;
}

export interface WireSystemMetrics {
  cpu_percent: number;
  ram_used_mb: number;
  ram_total_mb: number;
  fs_free_mb: number;
  fs_total_mb: number;
  uptime_secs: number;
  battery: WireBattery | null;
}

export interface WireServiceStatus {
  unit: string;
  name: string;
  state: 'active' | 'inactive' | 'failed';
  version: string | null;
}

/* ── network / Wi-Fi ── */

export type WireSourceId = 'wifi_client' | 'usb_phone' | 'mesh_gateway';
export type WireConsumerId = 'hotspot' | 'usb_computer' | 'mesh_peers';
export type WirePortState = 'active' | 'standby' | 'waiting' | 'off';

/** Ids are plain strings: a newer hub may send ones this UI does not know. */
export interface WireNetworkState {
  active_source: string | null;
  sources: Array<{ id: string; enabled: boolean; status: WirePortState; detail: string; mesh?: WirePortMesh }>;
  consumers: Array<{ id: string; enabled: boolean; status: WirePortState; detail: string; clients?: number }>;
  /** Older hubs send only `address` and `subnet`. */
  lan: { address: string; subnet: string; mode?: 'auto' | 'custom'; prefix?: number; setup_address?: string; conflict?: 'peer' | 'local' | null; detail?: string | null };
  usb_role?: 'client' | 'upstream';
  usb_upstream?: { id: string; enabled: boolean; status: WirePortState; detail: string; mesh?: WirePortMesh };
  sharing?: WireNetworkSharing;
}

/** Sent for the Wi-Fi client and the USB upstream by hubs that map their networks into the mesh. */
export interface WirePortMesh {
  enabled: boolean;
  network: string | null;
  mapped: string | null;
  detail: string;
}

export interface WireNetworkSharing {
  generation: number;
  exits: Hash[];
  role: string;
  exit_id: Hash | null;
  exit_codename: string | null;
  internet: string;
  can_edit: boolean;
}

export interface WireNetworkPatch {
  sources?: Partial<Record<WireSourceId, boolean>>;
  consumers?: Partial<Record<WireConsumerId, boolean>>;
  usb_role?: 'client' | 'upstream';
  lan?: { mode: 'auto' } | { mode: 'custom'; address: string; prefix: number };
  expose?: { wifi_client?: boolean; usb_computer_internet?: boolean };
}

export interface WireSharingView {
  generation: number;
  exits: Hash[];
  opt_out: Hash[];
  can_edit: boolean;
  nodes: Array<{ id: Hash; codename: string; generation: number | null; role: string; internet: string; applied: boolean; error: string | null; last_heard_ts: number | null }>;
}

export type WireWifiProblem = 'wrong_password' | 'not_found' | 'rejected' | 'timeout' | 'no_address';

export interface WireWifiConfig {
  client: {
    state: 'off' | 'searching' | 'connecting' | 'connected';
    ssid: string | null;
    signal_dbm: number | null;
    address: string | null;
    pinned: string | null;
    attempt: { ssid: string; reason: WireWifiProblem; ts: number } | null;
    scanned_ts: number | null;
    fault: string | null;
  };
  saved: Array<{
    ssid: string;
    secured: boolean;
    auto_connect: boolean;
    in_range: boolean;
    signal_dbm: number | null;
    last_connected_ts: number | null;
    problem: WireWifiProblem | null;
    retry_ts: number | null;
  }>;
  hotspot: { ssid: string; password: string | null; enabled?: boolean; open?: boolean };
  antenna: 'internal' | 'external';
  antenna_supported: boolean;
}

export interface WireWifiScanEntry {
  ssid: string;
  signal_dbm: number;
  security: 'open' | 'wpa2' | 'wpa3';
  frequency_mhz: number;
  saved: boolean;
}

export interface WireWifiScanResults {
  scanned_ts: number | null;
  networks: WireWifiScanEntry[];
}

/* ── radio ── */

export type WireBandId = 'a_sub' | 'a_24' | 'b_sub' | 'b_24';

export type WireModulation =
  | { kind: 'off' }
  | { kind: 'fsk'; symbol_rate_khz?: number; modulation_index?: number; order?: 2 | 4; bt?: number; fec?: boolean; whitening?: boolean; preamble?: number }
  | { kind: 'ofdm'; mcs: number; option: number }
  | { kind: 'qpsk'; chip_rate_khz: number; rate_mode: number };

export interface WireRadioConfig {
  frequency_hz: number;
  channel_spacing_hz: number;
  channel: number;
  modulation: WireModulation;
  tx_power: number;
  fcs?: boolean;
  cca?: { enabled: boolean; threshold_dbm: number; listen_us: number; retries: number; backoff_us: number };
  frontend?: { agc_map: number; agc_target: number; lna_bypass: boolean };
  adaptation?: WireAdaptationConfig;
}

export interface WireAdaptationConfig {
  enabled: boolean;
  cca: { enabled: boolean; offset_db: number; max_dbm: number };
  power: {
    enabled: boolean;
    min: number;
    down_margin_db: number;
    up_margin_db: number;
    down_every_secs: number;
    up_step: number;
    watch_secs: number;
    keep_mins: number;
    alone_secs: number;
  };
  bypass: boolean;
  max_changes_per_min: number;
}

export interface WireAdaptationEntry {
  seq: number;
  ts_ms: number;
  band: WireBandId;
  interface: string;
  part: 'adaptation' | 'cca' | 'power' | 'bypass';
  outcome: 'changed' | 'held';
  from: number | null;
  to: number | null;
  reason: string;
  text: string;
  peer?: string | null;
  inputs: {
    noise_floor_dbm: number | null;
    readings: number;
    last_ed_dbm: number | null;
    dropped_pct: number | null;
    heard_frames: number | null;
    boost_db: number;
    cap_dbm: number | null;
    neighbours?: number;
    margin_db?: number | null;
  };
}

export interface WireAdaptationValues {
  tx_power: number;
  cca_threshold_dbm: number;
  lna_bypass: boolean;
}

export interface WireAdaptation {
  bands: {
    band: WireBandId;
    interface: string;
    enabled: boolean;
    configured: WireAdaptationValues;
    now: WireAdaptationValues;
    noise_floor_dbm: number | null;
    readings: number;
    boost_db: number;
    can_bypass: boolean;
    legal_cca_max_dbm: number | null;
  }[];
  entries: WireAdaptationEntry[];
  kept: number;
}

export interface WireSwitchNode {
  id: string;
  codename: string | null;
}

export interface WireSwitchNodes {
  targets: number;
  accepted: WireSwitchNode[];
  refused: WireSwitchNode[];
  missing: WireSwitchNode[];
  confirmed: WireSwitchNode[];
  older_hubs: WireSwitchNode[];
  /** Missing on hubs up to 0.4.2. */
  unreached?: WireSwitchNode[];
}

export interface WireRadioBand {
  id: WireBandId;
  module: 0 | 1;
  range: 'sub_ghz' | '2g4';
  min_hz: number;
  max_hz: number;
  config: WireRadioConfig;
  used_by: string[];
  last_rssi: number | null;
  interface?: string;
  state?: string | null;
  ranges_hz?: [number, number][];
  capabilities?: string[];
  pending_switch?: {
    at_ts_ms: number;
    switch_in_ms?: number | null;
    switched: boolean;
    config: WireRadioConfig;
    change_id?: string;
    stage?: 'preparing' | 'scheduled' | 'confirming' | 'cancelling';
    nodes?: WireSwitchNodes;
  } | null;
  last_switch?: { change_id: string; outcome: 'kept' | 'reverted' | 'cancelled'; summary: string; ended_ts_ms: number; config: WireRadioConfig; nodes: WireSwitchNodes } | null;
  test?: WireRadioTest | null;
  min_mhz?: number | null;
  max_mhz?: number | null;
  filter?: 'auto' | number;
  filters?: { index: number; label: string; min_mhz: number; max_mhz: number }[];
  active_filter?: number | null;
  filter_state?: 'ok' | 'unavailable' | 'none';
  tx_power_max?: { ofdm: number[]; qpsk: number[]; fsk: number[] };
}

export interface WireRadioFrame {
  seq: number;
  ts_ms: number;
  band: WireBandId;
  direction: 'rx' | 'tx';
  rssi: number | null;
  len: number;
  frequency_hz: number;
  bandwidth_hz: number;
  duration_ms: number;
  kind: 'announce' | 'data' | 'link_request' | 'proof' | 'segment' | 'corrupt';
  hops: number | null;
  destination: Hash | null;
  destination_type: 'single' | 'group' | 'plain' | 'link' | null;
  packet_len: number | null;
  peer_id: Hash | null;
  peer_codename: string | null;
  /** Older hubs send neither. */
  link_id?: Hash | null;
  link_purpose?: 'provisioning' | 'handshake' | 'secure' | null;
  step?: string | null;
}

/** `GET /radio/bands/{band}/test` answers `{ running: false }` alone when no test has run. */
export interface WireRadioTest {
  running: boolean;
  sent?: number;
  failed?: number;
  bytes?: number;
  interval_ms?: number | null;
  count?: number | null;
  started_ts_ms?: number;
  last_error?: string | null;
}

export interface WireRadioTestRequest {
  message: string;
  format: 'text' | 'hex';
  interval_ms?: number;
  count?: number;
}

export interface WireRadioBandStats {
  band: WireBandId;
  interface: string;
  rx_frames: number;
  rx_packets: number;
  rx_bytes: number;
  rx_bps: number;
  rx_decode_errors: number;
  tx_frames: number;
  tx_packets: number;
  tx_bytes: number;
  tx_bps: number;
  tx_errors: number;
  airtime: { rx_pct: number; tx_pct: number };
  last_rssi: number | null;
  noise_dbm: number | null;
  driver: { rx_errors: number; rx_dropped: number; tx_errors: number; tx_dropped: number };
}

/* ── VPN ── */

export interface WireTrafficCounters {
  tx_packets: number;
  tx_bytes: number;
  tx_bps: number;
  rx_packets: number;
  rx_bytes: number;
  rx_bps: number;
  dropped: number;
  last_tx_ts?: number | null;
  last_rx_ts?: number | null;
}

export interface WireVpnPeer {
  peer_id: Hash;
  codename: string;
  tag?: string;
  tunnel_ip: string | null;
  state: 'discovered' | 'pending' | 'active' | 'closed' | 'error';
  is_gateway: boolean;
  routes: string[];
  counters: WireTrafficCounters;
  arq?: { resent?: number; fast_resent?: number; given_up?: number; duplicates?: number; rtt_ms?: number } | null;
  last_error?: string | null;
}

export interface WireVpnRemoteRoute {
  network: string;
  peer_id: Hash;
  status: string;
  installed: boolean;
  last_seen_ts: number;
  reason?: string | null;
}

export interface WireVpnState {
  enabled: boolean;
  status: 'running' | 'stopped' | 'error';
  interface?: string | null;
  network: string | null;
  tunnel_ip?: string | null;
  counters: WireTrafficCounters;
  peers: WireVpnPeer[];
  routes?: { advertised?: string[]; local_mappings?: WireVpnLanMapping[]; remote?: WireVpnRemoteRoute[] };
  uplink?: WireVpnUplink;
  gateway?: WireVpnGateway;
  settings?: WireVpnShareSettings;
  mtu?: number | null;
  last_error?: string | null;
}

export interface WireVpnLanMapping {
  subnet: string;
  mapped_subnet: string;
  interface?: string | null;
}

export interface WireVpnUplink {
  enabled: boolean;
  active: boolean;
  peer_id?: string | null;
  routes: string[];
  default_route: boolean;
  detail?: string | null;
  gateways?: Array<{ peer_id: string; codename: string; routes: string[] }>;
}

export interface WireVpnGateway {
  enabled: boolean;
  active: boolean;
  egress_interface?: string | null;
  routes: string[];
  available_interfaces: string[];
  detail?: string | null;
}

export interface WireVpnShareSettings {
  share_lans: boolean;
  lan_interfaces: string[];
  map_lans: boolean;
  mapping_pool: string;
  lan_router: 'auto' | 'always' | 'never';
  dns_servers: string[];
  advertise?: string[];
  expose_wifi?: boolean;
  expose_usb?: boolean;
  expose_pool?: string;
}

export interface WireVpnPing {
  ok: boolean;
  latency_ms: number | null;
  sent?: number;
  received?: number;
  rtts_ms?: Array<number | null>;
  min_ms?: number | null;
  avg_ms?: number | null;
  max_ms?: number | null;
}

export interface WireVpnCapture {
  running: boolean;
  started_ts_ms: number | null;
  stopped_ts_ms: number | null;
  snaplen: number;
  max_packets: number;
  max_secs: number;
  ring: boolean;
  packets: number;
  dropped: number;
  bytes: number;
  first_seq?: number | null;
  last_seq?: number | null;
}

export interface WireVpnCapturedPacket {
  seq: number;
  ts_us: number;
  dir: 'tx' | 'rx';
  peer_id: Hash | null;
  peer_codename: string | null;
  flood?: boolean;
  len: number;
  /** Base64. */
  data: string;
  verdict: 'sent' | 'delivered' | 'dropped';
  reason?: string | null;
}

export interface WireVpnPacket {
  ts_ms: number;
  dir: 'tx' | 'rx';
  src: string;
  dst: string;
  proto: string;
  sport?: number | null;
  dport?: number | null;
  len: number;
}

/* ── mesh / peers ── */

export interface WirePeer {
  id: Hash;
  codename: string;
  tag: string;
  version: string;
  online: boolean;
  first_seen_ts: number;
  last_seen_ts: number;
  hops: number | null;
  via_id: Hash | null;
  rssi: number | null;
  list: 'whitelist' | 'blacklist' | 'none';
  trust: {
    network: 'ours' | 'other' | 'unprovisioned' | 'unknown';
    is_admin: boolean;
    provisioning: { state: 'running' | 'failed'; detail: string; updated_ts: number } | null;
  };
  link: { state: 'none' | 'pending' | 'active' | 'refused' | 'no_answer'; rtt_ms: number | null; detail: string | null };
  tunnel_ip: string | null;
  last_radio?: { config: WireRadioConfig; source: 'confirmed' | 'stayed' | 'assumed' | 'reported'; change_id: string | null; ts_ms: number } | null;
  serial?: string;
}

export interface WireMeshPacket {
  ts_ms: number;
  kind: 'data' | 'announce' | 'relayed' | 'overheard';
  from_id: Hash | null;
  to_id: Hash | null;
  bytes: number;
}

export interface WireRemoteDevice {
  id: Hash;
  codename?: string;
  version: string;
  os_version?: string;
  image_version?: string | null;
  serial?: string | null;
  model?: string | null;
  uptime_secs: number;
  battery: WireBattery | null;
  bands: WireRadioBand[];
  metrics?: WireSystemMetrics | null;
  ptt?: WirePttSettings | null;
  sharing?: { uplink: WireVpnUplink; gateway: WireVpnGateway; internet: boolean } | null;
}

export type WireRemoteJobsInput =
  | { kind: 'node_update'; node_ids: Hash[]; package: string; allow_downgrade?: boolean }
  | { kind: 'node_restart'; node_ids: Hash[] }
  | { kind: 'node_radio'; node_ids: Hash[]; band: WireBandId; config: WireRadioConfig }
  | { kind: 'node_ptt'; node_ids: Hash[]; settings: WirePttSettingsPatch };

/* ── plugins / updates / jobs ── */

export interface WirePlugin {
  id: string;
  name: string;
  version: string;
  description: string;
  developer: string;
  official: boolean;
  running: boolean;
  enabled: boolean;
  removable: boolean;
  has_icon: boolean;
  app_url: string | null;
  channel: string | null;
  url: string | null;
  permissions: Array<'audio' | 'realtime' | 'mesh' | 'network' | 'root'>;
  service: string;
  installed_ts: number;
  highest_version: string;
  previous_version: string | null;
}

export interface WirePluginPolicy {
  require_signed: boolean;
  /** GET only. */
  release_key?: boolean;
}

/** `POST /plugin-check`. */
export interface WirePluginCheck {
  id: string;
  name: string;
  version: string;
  developer: string;
  description?: string;
  permissions: Array<'audio' | 'realtime' | 'mesh' | 'network' | 'root'>;
  page: boolean;
  signed: boolean;
  installed?: string | null;
}

export interface WirePluginTicket {
  url: string;
  expires_in_secs: number;
}

/** installer-api.yaml `HubJob`. */
export interface WireHubJob {
  id: number;
  version: string;
  state: 'running' | 'done' | 'failed';
  message: string;
  started: number;
  finished: number | null;
}

/** `GET /software`. */
export interface WireSoftware {
  hub: { version: string; from_update: boolean };
  installer: { version: string | null; reachable: boolean };
  core: unknown[] | null;
  programs?: Array<{ id: string; name?: string; description?: string; running: boolean; version: string | null; from_update: boolean }>;
  hub_update: WireHubJob | null;
  release_key: boolean | null;
}

/** installer-api.yaml `Event`: optional fields are left out when empty. */
export interface WireSoftwareEvent {
  time: number;
  id: string;
  action: 'install' | 'upgrade' | 'downgrade' | 'rollback' | 'start' | 'stop' | 'restart' | 'remove';
  outcome: 'done' | 'rolled_back' | 'failed';
  from?: string;
  to?: string;
  signed?: boolean;
  actor?: string;
  message?: string;
}

export interface WireUpdatePackage {
  id: string;
  version: string;
  signed: boolean;
  size_bytes: number;
  packed_bytes: number;
}

export interface WireJob {
  id: string;
  kind: string;
  state: 'queued' | 'running' | 'done' | 'failed' | 'cancelled';
  node_id: Hash | null;
  progress: number | null;
  detail: string | null;
  result?: unknown;
  error?: WireError | null;
  created_ts: number;
  updated_ts: number;
}

/* ── push-to-talk ── */

export interface WirePttTalker {
  id: Hash;
  codename: string;
  is_admin: boolean;
  local: boolean;
  source: 'device' | 'browser' | 'udp' | 'squelch' | 'test' | null;
  /** Absent from hubs older than the field. */
  hops?: number | null;
}

export interface WirePttBurst {
  talker: WirePttTalker;
  started_ts_ms: number;
  duration_ms: number;
  frames: number;
  lost_frames: number;
  hops: number | null;
  ended: 'released' | 'preempted' | 'timeout';
}

export interface WirePttSettings {
  volume: number | null;
  mic_gain: number | null;
  capture_device: string;
  playback_device: string;
  talk_input: 'device' | 'browser';
  play_on_device: boolean;
  rx_while_tx: boolean;
  auto_arm: boolean;
  squelch_enabled: boolean;
  squelch_open_dbfs: number;
  squelch_hysteresis_db: number;
  squelch_hangover_ms: number;
  squelch_preroll_ms: number;
  jitter_target_ms: number;
  jitter_max_ms: number;
  opus_bitrate_bps: number;
  opus_complexity: number;
  opus_dtx: boolean;
  opus_fec: boolean;
  opus_packet_loss_pct: number;
  opus_cbr: boolean;
  packet_frames: number;
  packet_frames_max: number;
  packet_align_ldpc: boolean;
  relay: boolean;
  ttl: number;
  spectrum_enabled: boolean;
  spectrum_bands: number;
}

export interface WirePttDevices {
  capture: Array<{ name: string; description: string }>;
  playback: Array<{ name: string; description: string }>;
}

export interface WirePttTestWav {
  duration_ms: number;
  size_bytes: number;
  uploaded_ts: number;
}

export type WirePttSettingsPatch = Partial<WirePttSettings>;

export interface WirePttState {
  status: 'running' | 'unprovisioned' | 'error';
  detail: string | null;
  self: { id: Hash; is_admin: boolean };
  group: { name: string; epoch: number | null; members: number };
  floor: { state: 'idle' | 'talking' | 'receiving'; talker: WirePttTalker | null; since_ts_ms: number | null; level: number };
  settings: WirePttSettings;
  audio: { device: boolean; codec: string | null };
  recent: WirePttBurst[];
  stats: { tx_packets: number; rx_packets: number; relayed: number; suppressed: number; duplicates: number };
}

export interface WirePttSession {
  token: string;
  transport: 'udp';
  udp_port: number;
  format: 'pcm_s16le_mono';
  sample_rate_hz: number;
  frame_ms: number;
  samples_per_frame: number;
  keepalive_interval_ms: number;
  unkey_timeout_ms: number;
}

/** Control messages on the `/ptt/audio` socket, hub → client. */
export type WirePttAudioMessage =
  | { type: 'keyed' }
  | { type: 'busy'; talker: WirePttTalker | null }
  | { type: 'unkeyed'; reason: 'released' | 'preempted' | 'timeout' | 'forbidden' }
  | { type: 'talker'; talker: WirePttTalker | null };

/* ── events ── */

export interface WireTrafficSample {
  ts_ms: number;
  channels: Record<WireBandId | 'vpn', { rx_bps: number; tx_bps: number }>;
}

/** A topic of the events WebSocket, as listed in the API README. */
export type WireTopic = 'metrics' | 'traffic' | 'frames' | 'radio' | 'vpn' | 'packets' | 'peers' | 'jobs' | 'network' | 'ptt' | 'system';

export interface WireEvent {
  topic: string;
  type: string;
  ts_ms: number;
  data?: unknown;
}

export interface WireAdaptationHistory {
  bands: {
    band: WireBandId;
    configured_tx_power: number;
    configured_cca_threshold_dbm: number;
    down_margin_db: number;
    up_margin_db: number;
    ts_ms: number[];
    cca_threshold_dbm: number[];
    noise_floor_dbm: (number | null)[];
    tx_power: number[];
    margin_db: (number | null)[];
  }[];
}
