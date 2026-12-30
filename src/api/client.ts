import type {
  Adaptation,
  MediaCapabilities,
  MediaLogPart,
  MediaSession,
  MediaStartRequest,
  AdaptationHistory,
  MicLevels,
  Telemetry,
  CoreProgramId,
  AdminSecret,
  AuthState,
  PhraseLength,
  BandId,
  BootImage,
  BootJob,
  DeviceTime,
  OsJob,
  OsState,
  BootMode,
  BootSlotId,
  BootStaged,
  BootState,
  KernelInstallOptions,
  ConsumerId,
  ExposeId,
  Device,
  FilterChoice,
  HotspotConfig,
  HubEvents,
  HubTopic,
  ClientLanInput,
  NetworkSharingView,
  NetworkState,
  NodeDetails,
  NodeJob,
  NodeLabel,
  NodeList,
  Peer,
  HubUpdate,
  InstallerUpdateResult,
  PackageUpload,
  Plugin,
  PluginAction,
  PluginInstallResult,
  PluginPackageInfo,
  PluginPolicy,
  PluginTicket,
  PttDevices,
  PttKeyResult,
  PttSession,
  PttSettings,
  PttState,
  PttTalker,
  PttTestWav,
  RadioBand,
  RadioBandStats,
  RadioConfig,
  RadioFrame,
  RadioTest,
  RadioTestRequest,
  RemotePttSettings,
  RemoteShell,
  RemoteShellHandlers,
  ServiceStatus,
  SetupInput,
  SoftwareEvent,
  UpdatePackage,
  SoftwareState,
  SourceId,
  UsbRole,
  SystemMetrics,
  VpnCapture,
  VpnCaptureOptions,
  VpnCapturedPacket,
  VpnPing,
  VpnPacket,
  VpnState,
  WifiConfig,
  WifiNetworkInput,
  WifiNetworkPatch,
  WifiScanEntry,
  WifiScanResults,
  ForgotMethods,
  ForgotResetInput,
} from './types';
import type { SpeedTestInput, SpeedTestJob } from './speedTest';

export type ConnectionState = 'connecting' | 'open' | 'closed';

/** What the hub says on a push-to-talk audio socket. */
export type PttAudioMessage =
  | { type: 'keyed' }
  | { type: 'busy'; talker: PttTalker | null }
  | { type: 'unkeyed'; reason: 'released' | 'preempted' | 'timeout' | 'forbidden' }
  | { type: 'talker'; talker: PttTalker | null };

export interface PttAudioHandlers {
  /** One 20 ms frame of the group's audio: 320 samples, 16 kHz mono. */
  onFrame?: (frame: Int16Array) => void;
  onMessage?: (message: PttAudioMessage) => void;
  onState?: (state: ConnectionState) => void;
}

/**
 * A live audio socket: listen to the group, take the floor, send the
 * microphone. It reconnects on its own, and stops for good when the session
 * ends or `close()` is called.
 */
export interface PttAudioSocket {
  state(): ConnectionState;
  /** Starts or stops receiving the group's audio; kept across reconnects. */
  listen(on: boolean): void;
  /** Ask for the floor; the answer is a `keyed` or `busy` message. */
  key(): void;
  unkey(): void;
  /** One 20 ms frame of the microphone, 320 samples at 16 kHz. Sent only while keyed. */
  sendFrame(frame: Int16Array): void;
  close(): void;
}

/**
 * Everything the UI asks of the hub. Features depend on this interface only.
 *
 * Implementations: `http/` (the hub's REST API and events WebSocket) and
 * `mock/` (in-browser, for development and demos). `index.ts` picks one.
 *
 * Writes resolve with the updated resource so callers never have to re-fetch.
 * Every failure rejects with an `ApiError`.
 */
export interface HubApi {
  auth: {
    state(): Promise<AuthState>;
    /** Before setup only: the identity this device generated on first boot. A member keeps it. */
    bootIdentity(): Promise<string>;
    /** Before setup only: the admin identity a seed phrase derives, so a recovery can be checked before it is applied. Changes nothing. */
    deriveIdentity(secret: AdminSecret): Promise<string>;
    /** Before setup only: a new admin's seed phrase, made by the device. It keeps nothing until setup. */
    newSeedPhrase(words: PhraseLength): Promise<string[]>;
    /** The words a seed phrase is made of, for typing one in. */
    wordlist(): Promise<string[]>;
    setup(input: SetupInput): Promise<void>;
    login(password: string): Promise<void>;
    logout(): Promise<void>;
    /** Signed out: which ways to erase the device without its password this connection has. */
    forgotMethods(): Promise<ForgotMethods>;
    /** Signed out: erase the device after a forgotten password. It restarts in setup. */
    forgotReset(input: ForgotResetInput): Promise<void>;
  };
  device: {
    get(): Promise<Device>;
    reboot(): Promise<void>;
    /** Needs the password again. The device returns to the provisioning flow. */
    factoryReset(password: string): Promise<void>;
  };
  system: {
    /** Everything about this device's Kaonic software and OS, as plain text to paste into a support request. Admin only. */
    report(): Promise<string>;
    /** The newest lines of the device's event log (key sync, provisioning, links), oldest first. Admin only. */
    logs(lines?: number): Promise<string[]>;
    /** The system report, the event log and the hub's latest journal lines, as a text file. Admin only. */
    downloadLogs(): Promise<Blob>;
    /** The local telemetry recording. */
    telemetry(): Promise<Telemetry>;
    /** Starts recording everything on the radio (replacing the last recording), or stops it. */
    setTelemetry(on: boolean): Promise<Telemetry>;
    /** The recording as a binary file, also while it runs. */
    downloadTelemetry(): Promise<Blob>;
    /** The device's clock and whether it is valid. */
    time(): Promise<DeviceTime>;
    /** Sets this device's clock from this browser and saves it. On the admin device it goes to every node at once. Admin only. */
    setTime(nowMs: number): Promise<DeviceTime>;
    /** Pushes this device's clock to every node with a link, which take it even when behind theirs. Admin only. */
    syncTime(): Promise<{ nodes: number; time: DeviceTime }>;
    metrics(): Promise<SystemMetrics>;
    services(): Promise<ServiceStatus[]>;
    restartService(unit: string): Promise<ServiceStatus>;
    /** The A/B boot slots. Reading them is cached on the hub for a minute unless `refresh`. */
    boot(refresh?: boolean): Promise<BootState>;
    /** The boot switch: which slot boots next. Needs the password again. */
    setBootNext(slot: BootSlotId, mode: BootMode, password: string): Promise<BootState>;
    /** Upload a kernel (uImage) or device tree; it is checked and kept until installed. */
    uploadBootImage(kind: 'kernel' | 'dtb', file: Blob): Promise<BootImage>;
    stagedBoot(): Promise<BootStaged>;
    discardStagedBoot(): Promise<void>;
    /** Installs the uploaded files into the slot that is not running; follow the job with `bootJob`. */
    installKernel(options: KernelInstallOptions): Promise<BootJob>;
    bootJob(id: string): Promise<BootJob>;
    /** The running system image, and an update uploaded to the device, if any. */
    os(): Promise<OsState>;
    /** Uploads a release bundle (`image-…-emmc.tar.gz`); the device checks it in the job this returns. */
    uploadOs(file: Blob, onProgress: (fraction: number) => void): Promise<OsJob>;
    discardOs(): Promise<void>;
    /** Writes the checked update into the slot that is not running; it boots from the next restart. Needs the password again, when one is set. */
    installOs(password: string): Promise<OsJob>;
    osJob(id: string): Promise<OsJob>;
  };
  ui: {
    /** The page ids shown in the menu, as saved on the device; null until the admin chooses. */
    pages(): Promise<string[] | null>;
    /** Saves the menu for every browser; null goes back to the defaults. Admin only. */
    setPages(shown: string[] | null): Promise<string[] | null>;
    /** What nodes are named by, as saved on the device. */
    nodeLabel(): Promise<NodeLabel>;
    /** Saves it for every browser. Admin only; no other node is told. */
    setNodeLabel(label: NodeLabel): Promise<NodeLabel>;
  };
  network: {
    get(): Promise<NetworkState>;
    setSource(id: SourceId, enabled: boolean): Promise<NetworkState>;
    setConsumer(id: ConsumerId, enabled: boolean): Promise<NetworkState>;
    /** Whether the USB port serves a computer or takes internet from it. */
    setUsbRole(role: UsbRole): Promise<NetworkState>;
    /** Whether the network on the Wi-Fi client or the USB upstream is reachable from the mesh. */
    setExpose(id: ExposeId, enabled: boolean): Promise<NetworkState>;
    /** The network this node serves its clients. Refused with the field at fault (`address`, `prefix`). */
    setLan(lan: ClientLanInput): Promise<NetworkState>;
    /** Internet sharing across the whole network, and every node heard of. `not_found` from hubs without it. */
    sharing(): Promise<NetworkSharingView>;
    /**
     * Sets the exits, in priority order, as new signed network settings (admin device only).
     * Empty turns sharing off; the opt-outs are kept. With `generation`, refused with reason
     * `stale_generation` when the settings changed since; `exit_unsupported` when an exit's hub
     * cannot take the role.
     */
    setExits(exits: string[], generation?: number): Promise<void>;
  };
  wifi: {
    get(): Promise<WifiConfig>;
    /** The networks the last scan found, without scanning. The hub scans in the background. */
    lastScan(): Promise<WifiScanResults>;
    /** Looks for networks in range now. Takes a few seconds. Needs the Wi-Fi client on. */
    scan(): Promise<WifiScanEntry[]>;
    /** Saves a network (or replaces its password), puts it first and joins it now. */
    join(network: WifiNetworkInput): Promise<WifiConfig>;
    /** Joins a saved network now and stays on it. */
    connect(ssid: string): Promise<WifiConfig>;
    /** A new password, or whether the network is joined on its own. */
    update(ssid: string, patch: WifiNetworkPatch): Promise<WifiConfig>;
    forget(ssid: string): Promise<WifiConfig>;
    /** Every saved network, most preferred first. */
    reorder(ssids: string[]): Promise<WifiConfig>;
    /** Lets the client choose among saved networks again after a manual join. */
    unpin(): Promise<WifiConfig>;
    setHotspot(config: HotspotConfig): Promise<WifiConfig>;
  };
  radio: {
    bands(): Promise<RadioBand[]>;
    updateBand(id: BandId, config: RadioConfig): Promise<RadioBand>;
    /**
     * Changes the mesh band on every node (admin device only). All switch at about `switchAt`
     * (this browser's time); progress is in the band's `pendingSwitch`.
     */
    updateBandEverywhere(id: BandId, config: RadioConfig, now?: boolean): Promise<{ switchAt: number; nodes: number; changeId: string | null }>;
    /** Calls off the change on every node: before the switch nobody moves, after it everyone goes back. */
    cancelSwitch(id: BandId): Promise<RadioBand>;
    /** The band's sub-GHz filter, applied straight away for the frequency the band runs now. */
    setBandFilter(id: BandId, filter: FilterChoice): Promise<RadioBand>;
    /** Sends a test message on a band (once), or starts sending it repeatedly; replaces the band's running test. */
    startTest(id: BandId, request: RadioTestRequest): Promise<RadioTest>;
    /** The band's last test run, or null if none ran. */
    test(id: BandId): Promise<RadioTest | null>;
    stopTest(id: BandId): Promise<RadioTest | null>;
    /** Moves the mesh (and what rides on it) to radio A (0) or B (1); the hub restarts on it. */
    setMeshRadio(band: BandId): Promise<{ interface: string; restarting: boolean }>;
    /** Every band's counters since the hub started. */
    stats(): Promise<RadioBandStats[]>;
    /** Every band's adaptation and its last decisions (at most `kept`, oldest first). */
    adaptation(): Promise<Adaptation>;
    /** Each adapting band's values over the last 15 minutes. */
    adaptationHistory(): Promise<AdaptationHistory[]>;
    /** The frames the hub still holds, oldest first: the analyser's start before the live feed. */
    frames(options?: { band?: BandId; limit?: number }): Promise<RadioFrame[]>;
  };
  vpn: {
    get(): Promise<VpnState>;
    /** The tunnel's latest packets, newest first. */
    packets(limit?: number): Promise<VpnPacket[]>;
    /** The packet capture's state. Admin only, like everything about the capture. */
    capture(): Promise<VpnCapture>;
    /** Starts a capture; the previous one's packets are dropped. */
    startCapture(options?: VpnCaptureOptions): Promise<VpnCapture>;
    stopCapture(): Promise<VpnCapture>;
    /** Captured packets with a seq above `after`, oldest first. */
    capturePackets(after: number, limit?: number): Promise<VpnCapturedPacket[]>;
    /** The whole capture as a pcap file, for Wireshark. */
    capturePcap(): Promise<Blob>;
    /** Pings an address on the mesh VPN `count` times (1 to 10, 4 by default), a second apart. */
    ping(address: string, count?: number): Promise<VpnPing>;
  };
  ptt: {
    get(): Promise<PttState>;
    updateSettings(patch: Partial<PttSettings>): Promise<PttSettings>;
    /** A one-second tone on the device's speaker; nothing goes on the air. */
    testTone(): Promise<void>;
    /** Records `seconds` from the device's microphone (nothing goes on the air) and measures it. */
    micTest(seconds: number): Promise<MicLevels>;
    /** Plays the last microphone test on the device's speaker. */
    micReplay(): Promise<void>;
    /** A UDP session for a phone app or ATAK plugin. */
    createSession(): Promise<PttSession>;
    /** The device's ALSA capture and playback devices. */
    devices(): Promise<PttDevices>;
    /** Key the device's own microphone. Repeat at least every second while held: the hub unkeys 2 s after the last. */
    key(): Promise<PttKeyResult>;
    /** Release the device microphone, or stop a test transmission. */
    unkey(): Promise<void>;
    /** The uploaded test recording, or null. */
    testWav(): Promise<PttTestWav | null>;
    /** Upload a WAV (≤ 32 MiB) to transmit as a test; the hub keeps it as 16 kHz mono. */
    uploadTestWav(file: Blob): Promise<PttTestWav>;
    deleteTestWav(): Promise<void>;
    /** Transmit the test recording or a 1 kHz tone to every node, once or until stopped. */
    startTestTx(options: { source: 'wav' | 'tone'; loop: boolean }): Promise<PttKeyResult>;
    stopTestTx(): Promise<void>;
    /** Opens the audio socket. While listening (`listen`, or `socket.listen(true)`), the group's audio arrives on `onFrame`. */
    audio(options: { listen: boolean }, handlers: PttAudioHandlers): PttAudioSocket;
  };
  media: {
    /** Cameras, encoders and files on this node. */
    capabilities(): Promise<MediaCapabilities>;
    session(): Promise<MediaSession | null>;
    /** What happened to the streams; only what is new after `since`, if given. */
    log(since?: { log: number; seq: number }): Promise<MediaLogPart>;
    /** Starts a stream (a camera or file to other nodes, or receiving one). */
    start(request: MediaStartRequest): Promise<MediaSession | null>;
    stop(): Promise<void>;
    /** The preview socket's address, or null where there is no hub to preview from. */
    previewUrl(): string | null;
  };
  peers: {
    list(): Promise<Peer[]>;
    /**
     * Moves a node to the whitelist or the blacklist, or takes it off both with
     * `none`. Only the admin device can change the whitelist: whitelisting a
     * node that waits for an admin provisions it first (watch `trust.provisioning`),
     * and taking a node off the whitelist revokes it across the mesh.
     */
    setList(id: string, list: NodeList): Promise<Peer>;
  };
  /**
   * Managing other nodes over the mesh, from the admin device. Only whitelisted
   * nodes can be managed. The actions take a list of nodes and answer with one
   * job per node; progress arrives on the `jobs` topic.
   */
  nodes: {
    /** Asks the node about itself. Fails if it cannot be reached. */
    details(id: string): Promise<NodeDetails>;
    /** Checks a hub package and keeps it on this device for sending to nodes. */
    uploadUpdate(file: File, password: string, onProgress?: (fraction: number) => void): Promise<UpdatePackage>;
    jobs(): Promise<NodeJob[]>;
    /** Sends the uploaded package to each node over the radio, one at a time, and installs it. */
    updateSoftware(ids: string[], packageId: string): Promise<NodeJob[]>;
    /** Stops an update; what the node received so far is kept for the next try. */
    cancelJob(id: string): Promise<void>;
    setRadio(ids: string[], band: BandId, config: RadioConfig): Promise<NodeJob[]>;
    restart(ids: string[]): Promise<NodeJob[]>;
    /** Sets the talk basics on each node. */
    setPtt(ids: string[], settings: RemotePttSettings): Promise<NodeJob[]>;
    /** Renames one node; answers with its details as they are now. */
    setCodename(id: string, codename: string): Promise<void>;
    /**
     * Opens a shell on the node, after the admin's password again. Resolves once the
     * socket is open; `onOpen` follows when the node has started the shell.
     */
    openShell(id: string, password: string, size: { cols: number; rows: number }, handlers: RemoteShellHandlers): Promise<RemoteShell>;
  };
  /**
   * Plugins, installed and run by the plugin installer through the hub. `list` fails
   * with `unavailable` (reason `installer_unavailable`) while the installer is not running.
   */
  plugins: {
    list(): Promise<Plugin[]>;
    /** Start (and turn on at boot), stop (and turn off), restart, or go back to the version kept before the last upgrade. */
    act(id: string, action: PluginAction): Promise<Plugin>;
    /**
     * Installs a plugin from its package, or upgrades it when it is already installed.
     * A version older than one installed before is refused (`conflict`, reason `downgrade`) unless `allowDowngrade`.
     */
    install(file: File, upload: PackageUpload): Promise<PluginInstallResult>;
    /** What a package is and asks for, without installing it (admin; no password). Rejects an invalid package as a `file` field error. */
    check(file: File): Promise<PluginPackageInfo>;
    /** Upgrades this plugin only: a package of another plugin is refused. */
    update(id: string, file: File, upload: PackageUpload): Promise<Plugin>;
    /** Stops and removes a plugin; its data goes too unless `keepData`. */
    remove(id: string, keepData: boolean): Promise<void>;
    /** A ticket URL for the plugin's page. `not_found` when it has none. */
    open(id: string): Promise<PluginTicket>;
    policy(): Promise<PluginPolicy>;
    setPolicy(requireSigned: boolean, password: string): Promise<PluginPolicy>;
  };
  /**
   * Speed tests between this admin device and one of its whitelisted nodes (admin). One
   * test at a time per device, at most one every 30 s. `start` resolves once the node
   * agreed; follow the job, whose result fills in every second.
   */
  speedTest: {
    start(nodeId: string, input: SpeedTestInput): Promise<SpeedTestJob>;
    job(id: string): Promise<SpeedTestJob>;
    /** Stops the test; the job ends as `cancelled`, keeping what was measured. */
    cancel(id: string): Promise<void>;
  };
  /** The hub's and the installer's own updates, and what the installer did. */
  software: {
    state(): Promise<SoftwareState>;
    /** Starts a hub update and resolves once the package is checked; the hub then restarts. Read the outcome from `state().hubUpdate`. */
    updateHub(file: File, upload: PackageUpload, onProgress?: (fraction: number) => void): Promise<HubUpdate>;
    /** Updates the installer and waits for it (up to two minutes). Rejects with the reason if the old one had to come back. */
    updateInstaller(file: File, upload: PackageUpload, onProgress?: (fraction: number) => void): Promise<InstallerUpdateResult>;
    /** Updates commd or the factory server and waits until it runs the update (up to two minutes). Rejects with the reason if the old one had to come back. */
    updateProgram(id: CoreProgramId, file: File, upload: PackageUpload, onProgress?: (fraction: number) => void): Promise<InstallerUpdateResult>;
    /** Newest first. `id` narrows it to one plugin, `kaonic-hub` or `kaonic-hub-installer`. */
    history(filter?: { id?: string; limit?: number }): Promise<SoftwareEvent[]>;
  };
  events: {
    /** Starts delivery of a topic. Returns the function that stops it. */
    subscribe<T extends HubTopic>(topic: T, handler: (payload: HubEvents[T]) => void): () => void;
    connection(): ConnectionState;
    onConnectionChange(handler: (state: ConnectionState) => void): () => void;
  };
}
