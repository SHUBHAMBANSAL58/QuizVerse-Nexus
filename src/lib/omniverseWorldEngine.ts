export type VisualPerformanceProfile = 'cinematic' | 'balanced' | 'performance';

export type WorldDomainPresetId =
  | 'os_kernel'
  | 'cyber_topology'
  | 'cpu_pipeline'
  | 'physics_sandbox';

export interface WorldObjectVisual {
  shape: 'box' | 'sphere' | 'cylinder' | 'torus' | 'octahedron';
  materialPreset: 'metallic' | 'matte' | 'glass' | 'emissive';
  color: string;
  position: [number, number, number];
  scale: [number, number, number];
  rotation: [number, number, number];
}

export interface OmniverseWorldObject {
  id: string;
  name: string;
  type: string;
  parentId: string | null;
  groupId: string | null;
  properties: Record<string, string | number | boolean>;
  educationalExplanation: string;
  interactionRules: Array<{
    actionId: string;
    label: string;
    effectSummary: string;
    statePatch: Record<string, string | number | boolean>;
  }>;
  relatedConcepts: string[];
  visual: WorldObjectVisual;
  state: Record<string, string | number | boolean>;
  learningObjective: string;
}

export interface OmniverseWorldRelation {
  id: string;
  fromId: string;
  toId: string;
  label: string;
  direction: 'unidirectional' | 'bidirectional';
  color: string;
}

export interface OmniverseWorldSchema {
  schemaVersion: '1.0';
  presetId: WorldDomainPresetId;
  title: string;
  domain: string;
  prompt: string;
  environment: {
    backgroundHex: string;
    gridVisible: boolean;
    ambientIntensity: number;
    keyLightIntensity: number;
    fogDensity: number;
  };
  camera: {
    position: [number, number, number];
    target: [number, number, number];
  };
  objects: OmniverseWorldObject[];
  relations: OmniverseWorldRelation[];
  simulationAssumptions: string[];
}

export interface ComposerHistoryState {
  past: OmniverseWorldSchema[];
  present: OmniverseWorldSchema;
  future: OmniverseWorldSchema[];
  snapGrid: number;
  selectedObjectId: string | null;
}

export const PERFORMANCE_PROFILE_CONFIG: Record<
  VisualPerformanceProfile,
  {
    label: string;
    description: string;
    pixelRatioCap: number;
    enableShadows: boolean;
    particleBudget: number;
    antialias: boolean;
  }
> = {
  cinematic: {
    label: 'Cinematic',
    description: 'High pixel ratio, shadows enabled, full particle density on capable GPUs.',
    pixelRatioCap: 2,
    enableShadows: true,
    particleBudget: 180,
    antialias: true,
  },
  balanced: {
    label: 'Balanced',
    description: 'Smooth frame pacing with moderate geometry & lighting fidelity.',
    pixelRatioCap: 1.5,
    enableShadows: false,
    particleBudget: 80,
    antialias: true,
  },
  performance: {
    label: 'Performance',
    description: 'Reduced GPU workload and minimal particle count for low-power devices.',
    pixelRatioCap: 1,
    enableShadows: false,
    particleBudget: 24,
    antialias: false,
  },
};

export const WORLD_DOMAIN_PRESETS: Array<{
  presetId: WorldDomainPresetId;
  label: string;
  samplePrompt: string;
}> = [
  {
    presetId: 'os_kernel',
    label: 'Operating Systems Kernel',
    samplePrompt: 'Create an interactive 3D environment that teaches me operating systems',
  },
  {
    presetId: 'cpu_pipeline',
    label: 'CPU Instruction Pipeline',
    samplePrompt: 'Build a 3D CPU 5-stage instruction pipeline and cache hierarchy world',
  },
  {
    presetId: 'cyber_topology',
    label: 'Cybersecurity Network Defense',
    samplePrompt: 'Generate an interactive cybersecurity network topology world',
  },
  {
    presetId: 'physics_sandbox',
    label: 'Orbital & Harmonic Sandbox',
    samplePrompt: 'Create a 3D physics world demonstrating harmonic coupling and gravity',
  },
];

export function detectWorldPresetFromPrompt(prompt: string): WorldDomainPresetId {
  const lower = String(prompt || '').toLowerCase();
  if (/\b(operating\s+systems?|kernels?|process(?:es)?|schedulers?|syscalls?|virtual\s+memory|threads?)\b/.test(lower)) {
    return 'os_kernel';
  }
  if (/\b(cyber(?:security)?|firewalls?|siem|dmz|intrusions?|security|network\s+topolog(?:y|ies))\b/.test(lower)) {
    return 'cyber_topology';
  }
  if (/\b(cpu|pipelines?|alu|caches?|instructions?|registers?|fetch|decode)\b/.test(lower)) {
    return 'cpu_pipeline';
  }
  return 'physics_sandbox';
}

export function generateProceduralWorld(
  prompt: string,
  overridePreset?: WorldDomainPresetId,
): OmniverseWorldSchema {
  const cleanPrompt = String(prompt || '').trim() || WORLD_DOMAIN_PRESETS[0].samplePrompt;
  const presetId = overridePreset || detectWorldPresetFromPrompt(cleanPrompt);

  if (presetId === 'os_kernel') {
    return {
      schemaVersion: '1.0',
      presetId: 'os_kernel',
      title: 'Operating System Kernel Architecture World',
      domain: 'Operating Systems',
      prompt: cleanPrompt,
      environment: {
        backgroundHex: '#060B16',
        gridVisible: true,
        ambientIntensity: 0.75,
        keyLightIntensity: 1.4,
        fogDensity: 0.018,
      },
      camera: { position: [0, 5.8, 11.2], target: [0, 0.3, 0] },
      objects: [
        {
          id: 'os-cpu',
          name: 'Multi-Core CPU',
          type: 'processor',
          parentId: null,
          groupId: 'kernel-core',
          properties: { cores: 4, clockGhz: 3.6, privilegeRing: 'Ring 0 / Ring 3' },
          educationalExplanation:
            'Executes machine instructions on hardware threads and switches between User Mode (Ring 3) and Kernel Mode (Ring 0) on system calls or interrupts.',
          interactionRules: [
            {
              actionId: 'context_switch',
              label: 'Trigger Context Switch',
              effectSummary: 'Saves current PCB registers and dispatches next ready process.',
              statePatch: { activeProcess: 'proc-worker', ringMode: 'Kernel (Ring 0)' },
            },
          ],
          relatedConcepts: ['Interrupt Descriptor Table', 'Program Counter', 'Privilege Rings'],
          visual: {
            shape: 'box',
            materialPreset: 'metallic',
            color: '#38BDF8',
            position: [0, 0.8, 0],
            scale: [1.5, 0.75, 1.5],
            rotation: [0, 0, 0],
          },
          state: { activeProcess: 'proc-ui', ringMode: 'User (Ring 3)', utilizationPct: 48 },
          learningObjective: 'Explain how the CPU isolates user processes via privilege rings and context switches.',
        },
        {
          id: 'os-scheduler',
          name: 'CFS Process Scheduler',
          type: 'scheduler',
          parentId: 'os-cpu',
          groupId: 'kernel-core',
          properties: { policy: 'Completely Fair Scheduler', quantumMs: 4 },
          educationalExplanation:
            'Tracks virtual runtime (vruntime) in a red-black tree to allocate CPU time slices fairly across runnable processes and threads.',
          interactionRules: [
            {
              actionId: 'schedule_tick',
              label: 'Advance Scheduler Quantum',
              effectSummary: 'Rotates runnable queue and updates process state transitions.',
              statePatch: { queueDepth: 3, lastDecision: 'Preempted idle task' },
            },
          ],
          relatedConcepts: ['Ready Queue', 'vruntime', 'Starvation Prevention'],
          visual: {
            shape: 'octahedron',
            materialPreset: 'emissive',
            color: '#A855F7',
            position: [0, 2.2, 0],
            scale: [0.85, 0.85, 0.85],
            rotation: [0, 0.4, 0],
          },
          state: { queueDepth: 2, lastDecision: 'Dispatching proc-ui' },
          learningObjective: 'Trace how runnable processes transition between Ready, Running, and Blocked states.',
        },
        {
          id: 'os-memory',
          name: 'Virtual Memory & MMU',
          type: 'memory',
          parentId: null,
          groupId: 'memory-subsystem',
          properties: { pageSizeKb: 4, tlbEntries: 64, totalRamGb: 16 },
          educationalExplanation:
            'Translates process virtual addresses into physical RAM frames using page tables and caches hot translations in the TLB.',
          interactionRules: [
            {
              actionId: 'page_fault',
              label: 'Simulate Page Fault',
              effectSummary: 'Pauses faulting thread while kernel fetches page from NVMe swap.',
              statePatch: { tlbHitRatePct: 91.5, lastEvent: 'Minor page fault resolved' },
            },
          ],
          relatedConcepts: ['Page Table', 'TLB Cache', 'Demand Paging'],
          visual: {
            shape: 'box',
            materialPreset: 'glass',
            color: '#10B981',
            position: [-3.2, 0.7, 0.6],
            scale: [1.3, 1.3, 0.9],
            rotation: [0, 0.25, 0],
          },
          state: { tlbHitRatePct: 97.4, lastEvent: 'TLB translation hit' },
          learningObjective: 'Describe virtual-to-physical address translation and page fault handling.',
        },
        {
          id: 'os-processes',
          name: 'Processes & Threads Pool',
          type: 'processes',
          parentId: null,
          groupId: 'execution-units',
          properties: { activeProcesses: 2, activeThreads: 6, stateModel: 'Ready / Running / Blocked' },
          educationalExplanation:
            'Processes own isolated virtual address spaces and file descriptors; threads share that address space while keeping separate stacks and registers.',
          interactionRules: [
            {
              actionId: 'spawn_thread',
              label: 'Spawn Worker Thread',
              effectSummary: 'Adds lightweight thread sharing heap while allocating a fresh stack.',
              statePatch: { threadCount: 7, processState: 'Running' },
            },
          ],
          relatedConcepts: ['Process Control Block', 'Shared Heap', 'Thread Stack'],
          visual: {
            shape: 'sphere',
            materialPreset: 'metallic',
            color: '#F59E0B',
            position: [-2.4, 1.4, -2.4],
            scale: [1.05, 1.05, 1.05],
            rotation: [0, 0, 0],
          },
          state: { threadCount: 6, processState: 'Running' },
          learningObjective: 'Contrast process memory isolation against thread-level concurrency.',
        },
        {
          id: 'os-storage',
          name: 'NVMe Storage & VFS',
          type: 'storage',
          parentId: null,
          groupId: 'io-subsystem',
          properties: { blockSizeBytes: 4096, filesystem: 'ext4 / VFS' },
          educationalExplanation:
            'Virtual File System abstracts block devices into unified inode, dentry, and file-descriptor APIs backed by DMA block transfers.',
          interactionRules: [
            {
              actionId: 'flush_dirty_pages',
              label: 'Flush Page Cache',
              effectSummary: 'Writes buffered dirty pages cleanly down to persistent NVMe blocks.',
              statePatch: { dirtyBuffers: 0, iops: 4200 },
            },
          ],
          relatedConcepts: ['Inode Table', 'Page Cache', 'DMA Transfer'],
          visual: {
            shape: 'cylinder',
            materialPreset: 'metallic',
            color: '#6366F1',
            position: [3.2, 0.7, -1.2],
            scale: [1.1, 1.2, 1.1],
            rotation: [0, 0, 0],
          },
          state: { dirtyBuffers: 14, iops: 1850 },
          learningObjective: 'Trace how VFS file writes pass through kernel buffers to block storage.',
        },
        {
          id: 'os-io',
          name: 'I/O Devices & Interrupt Bus',
          type: 'io_device',
          parentId: null,
          groupId: 'io-subsystem',
          properties: { channels: 'PCIe / IRQ', dmaCapable: true },
          educationalExplanation:
            'Hardware peripherals raise asynchronous IRQ interrupts when I/O completes so the CPU avoids wasteful busy-waiting.',
          interactionRules: [
            {
              actionId: 'raise_irq',
              label: 'Raise I/O Completion IRQ',
              effectSummary: 'Wakes blocked process from wait queue back to Ready state.',
              statePatch: { pendingIrq: 'IRQ-14 (Disk Complete)', blockedWoken: 1 },
            },
          ],
          relatedConcepts: ['Interrupt Vector', 'DMA Controller', 'Wait Queue'],
          visual: {
            shape: 'torus',
            materialPreset: 'emissive',
            color: '#EC4899',
            position: [3.1, 0.9, 2.0],
            scale: [0.95, 0.95, 0.95],
            rotation: [0.5, 0.3, 0],
          },
          state: { pendingIrq: 'None', blockedWoken: 0 },
          learningObjective: 'Understand interrupt-driven I/O and blocked-to-ready state wakeups.',
        },
        {
          id: 'os-syscall',
          name: 'System Call Gate',
          type: 'syscall',
          parentId: null,
          groupId: 'kernel-core',
          properties: { abi: 'SYSCALL / SYSRET', auditedCalls: 'read, write, mmap, fork' },
          educationalExplanation:
            'Controlled trap instruction validating user pointers and permissions before invoking privileged kernel services.',
          interactionRules: [
            {
              actionId: 'invoke_read_syscall',
              label: 'Invoke read() Syscall',
              effectSummary: 'Transitions Ring 3 -> Ring 0, validates fd, reads buffer via VFS.',
              statePatch: { lastSyscall: 'sys_read(fd=3)', validationResult: 'Pointer verified' },
            },
          ],
          relatedConcepts: ['Trap Handler', 'User/Kernel Boundary', 'File Descriptors'],
          visual: {
            shape: 'cylinder',
            materialPreset: 'glass',
            color: '#22D3EE',
            position: [0, 0.65, 3.0],
            scale: [1.1, 0.7, 1.1],
            rotation: [0, 0, 0],
          },
          state: { lastSyscall: 'idle', validationResult: 'Ready' },
          learningObjective: 'Explain why user applications require validated system calls for hardware access.',
        },
      ],
      relations: [
        { id: 'r1', fromId: 'os-scheduler', toId: 'os-cpu', label: 'dispatches', direction: 'unidirectional', color: '#A855F7' },
        { id: 'r2', fromId: 'os-processes', toId: 'os-scheduler', label: 'ready/blocked', direction: 'bidirectional', color: '#F59E0B' },
        { id: 'r3', fromId: 'os-cpu', toId: 'os-memory', label: 'MMU translate', direction: 'bidirectional', color: '#10B981' },
        { id: 'r4', fromId: 'os-syscall', toId: 'os-cpu', label: 'Ring 3 → 0 trap', direction: 'unidirectional', color: '#22D3EE' },
        { id: 'r5', fromId: 'os-cpu', toId: 'os-storage', label: 'VFS / DMA', direction: 'bidirectional', color: '#6366F1' },
        { id: 'r6', fromId: 'os-io', toId: 'os-cpu', label: 'IRQ interrupt', direction: 'unidirectional', color: '#EC4899' },
      ],
      simulationAssumptions: [
        'Represents an idealized single-socket symmetric kernel model for conceptual clarity.',
        'Timings and hit-rates are illustrative pedagogical values rather than cycle-accurate silicon telemetry.',
      ],
    };
  }

  if (presetId === 'cyber_topology') {
    return {
      schemaVersion: '1.0',
      presetId: 'cyber_topology',
      title: 'Zero-Trust Cybersecurity Defense Topology',
      domain: 'Cybersecurity',
      prompt: cleanPrompt,
      environment: { backgroundHex: '#070B14', gridVisible: true, ambientIntensity: 0.7, keyLightIntensity: 1.35, fogDensity: 0.015 },
      camera: { position: [0, 5.4, 10.6], target: [0, 0.4, 0] },
      objects: [
        {
          id: 'sec-edge',
          name: 'Edge WAF & Firewall',
          type: 'firewall',
          parentId: null,
          groupId: 'perimeter',
          properties: { tlsMin: '1.3', rateLimitRpm: 120 },
          educationalExplanation: 'Filters malformed packets, enforces TLS termination, and blocks known malicious signatures before internal routing.',
          interactionRules: [
            {
              actionId: 'block_probe',
              label: 'Block Anomalous Burst',
              effectSummary: 'Engages strict IP rate-limiter and drops offending traffic.',
              statePatch: { status: 'Mitigating Burst', blockedCount: 142 },
            },
          ],
          relatedConcepts: ['Rate Limiting', 'Defense in Depth', 'WAF'],
          visual: { shape: 'box', materialPreset: 'metallic', color: '#EF4444', position: [-3.4, 0.8, 0], scale: [1.2, 1.4, 1.2], rotation: [0, 0, 0] },
          state: { status: 'Nominal', blockedCount: 18 },
          learningObjective: 'Analyze perimeter filtering and layered blast-radius containment.',
        },
        {
          id: 'sec-gateway',
          name: 'Identity & Token Gateway',
          type: 'auth_gateway',
          parentId: null,
          groupId: 'dmz',
          properties: { signing: 'HMAC-SHA256', mfaRequired: true },
          educationalExplanation: 'Validates cryptographic bearer tokens and enforces per-endpoint role and scope permissions.',
          interactionRules: [
            {
              actionId: 'rotate_keys',
              label: 'Rotate Session Keys',
              effectSummary: 'Invalidates stale signing keys and issues fresh epoch tokens.',
              statePatch: { keyEpoch: 4, authPolicy: 'Strict Scopes' },
            },
          ],
          relatedConcepts: ['Least Privilege', 'Token Validation', 'Zero Trust'],
          visual: { shape: 'octahedron', materialPreset: 'emissive', color: '#38BDF8', position: [0, 1.0, 0], scale: [1.0, 1.0, 1.0], rotation: [0, 0, 0] },
          state: { keyEpoch: 3, authPolicy: 'Active' },
          learningObjective: 'Verify fail-closed authentication before internal service dispatch.',
        },
        {
          id: 'sec-vault',
          name: 'Encrypted Vault & Audit SIEM',
          type: 'vault',
          parentId: null,
          groupId: 'core',
          properties: { cipher: 'AES-256-GCM', appendOnlyAudit: true },
          educationalExplanation: 'Keeps private secrets and immutable security logs completely isolated from client browsers.',
          interactionRules: [
            {
              actionId: 'audit_snapshot',
              label: 'Verify Audit Integrity',
              effectSummary: 'Checks cryptographic event log continuity across services.',
              statePatch: { integrity: 'Verified', alertsOpen: 0 },
            },
          ],
          relatedConcepts: ['Server-Side Secrets', 'Audit Trail', 'AES-GCM'],
          visual: { shape: 'cylinder', materialPreset: 'glass', color: '#10B981', position: [3.4, 0.9, 0], scale: [1.1, 1.4, 1.1], rotation: [0, 0, 0] },
          state: { integrity: 'Verified', alertsOpen: 0 },
          learningObjective: 'Keep credentials server-side and retain tamper-evident audit trails.',
        },
      ],
      relations: [
        { id: 'sr1', fromId: 'sec-edge', toId: 'sec-gateway', label: 'inspected HTTPS', direction: 'unidirectional', color: '#EF4444' },
        { id: 'sr2', fromId: 'sec-gateway', toId: 'sec-vault', label: 'scoped read/log', direction: 'bidirectional', color: '#38BDF8' },
      ],
      simulationAssumptions: [
        'Conceptual network defense model designed for threat-modeling education.',
        'Does not perform real packet capture or connect to production network interfaces.',
      ],
    };
  }

  if (presetId === 'cpu_pipeline') {
    const stages = [
      { id: 'pipe-if', name: 'IF · Instruction Fetch', x: -3.6, color: '#38BDF8', desc: 'Fetches instruction word at PC from L1 Instruction Cache.' },
      { id: 'pipe-id', name: 'ID · Decode & Registers', x: -1.8, color: '#818CF8', desc: 'Decodes opcode and reads source operands from Register File.' },
      { id: 'pipe-ex', name: 'EX · ALU Execute', x: 0, color: '#F59E0B', desc: 'Computes arithmetic/logic operation or branch target address.' },
      { id: 'pipe-mem', name: 'MEM · Data Cache', x: 1.8, color: '#10B981', desc: 'Reads or writes memory operands on load/store instructions.' },
      { id: 'pipe-wb', name: 'WB · Write Back', x: 3.6, color: '#A855F7', desc: 'Commits computed result cleanly back to architectural register.' },
    ];
    return {
      schemaVersion: '1.0',
      presetId: 'cpu_pipeline',
      title: 'Classic 5-Stage RISC Instruction Pipeline',
      domain: 'Computer Architecture',
      prompt: cleanPrompt,
      environment: { backgroundHex: '#060B16', gridVisible: true, ambientIntensity: 0.75, keyLightIntensity: 1.35, fogDensity: 0.015 },
      camera: { position: [0, 4.5, 10.2], target: [0, 0.5, 0] },
      objects: stages.map((st, idx) => ({
        id: st.id,
        name: st.name,
        type: 'pipeline_stage',
        parentId: idx > 0 ? stages[idx - 1].id : null,
        groupId: 'pipeline',
        properties: { stageNumber: idx + 1, cycleBudgetNs: 0.5 },
        educationalExplanation: st.desc,
        interactionRules: [
          {
            actionId: 'clock_pulse',
            label: 'Advance Clock Cycle',
            effectSummary: 'Latches stage outputs into next pipeline register.',
            statePatch: { instruction: `ADD R${idx + 1}, R${idx}, #4`, stall: false },
          },
        ],
        relatedConcepts: ['Pipeline Hazard', 'Forwarding Path', 'IPC'],
        visual: { shape: 'box', materialPreset: 'metallic', color: st.color, position: [st.x, 0.8, 0], scale: [1.15, 1.0, 1.15], rotation: [0, 0, 0] },
        state: { instruction: idx === 0 ? 'LW R1, 0(R2)' : 'NOP', stall: false },
        learningObjective: 'Identify how instruction-level parallelism overlaps 5 stages simultaneously.',
      })),
      relations: stages.slice(0, -1).map((st, idx) => ({
        id: `pr-${idx}`,
        fromId: st.id,
        toId: stages[idx + 1].id,
        label: 'latch',
        direction: 'unidirectional' as const,
        color: st.color,
      })),
      simulationAssumptions: [
        'Idealized single-issue in-order 5-stage RISC pipeline without superscalar out-of-order reorder buffers.',
      ],
    };
  }

  return {
    schemaVersion: '1.0',
    presetId: 'physics_sandbox',
    title: 'Coupled Harmonic & Orbital Field World',
    domain: 'Physics & Mechanics',
    prompt: cleanPrompt,
    environment: { backgroundHex: '#070C18', gridVisible: true, ambientIntensity: 0.75, keyLightIntensity: 1.4, fogDensity: 0.016 },
    camera: { position: [0, 5.2, 10.4], target: [0, 0.5, 0] },
    objects: [
      {
        id: 'phys-attractor',
        name: 'Central Graviton Mass',
        type: 'mass_source',
        parentId: null,
        groupId: 'gravity-well',
        properties: { massKg: 1000, fieldType: 'Inverse-Square' },
        educationalExplanation: 'Creates radial potential well pulling orbiting bodies inward inversely proportional to distance squared.',
        interactionRules: [
          {
            actionId: 'boost_mass',
            label: 'Increase Mass (+20%)',
            effectSummary: 'Increases centripetal acceleration required for stable circular orbit.',
            statePatch: { massKg: 1200 },
          },
        ],
        relatedConcepts: ['Centripetal Force', 'Potential Energy', 'Kepler Laws'],
        visual: { shape: 'sphere', materialPreset: 'emissive', color: '#F59E0B', position: [0, 1.0, 0], scale: [1.3, 1.3, 1.3], rotation: [0, 0, 0] },
        state: { massKg: 1000 },
        learningObjective: 'Relate orbital speed to central gravitational mass and radius.',
      },
      {
        id: 'phys-orbiter',
        name: 'Coupled Probe Body',
        type: 'dynamic_body',
        parentId: null,
        groupId: 'orbiters',
        properties: { massKg: 12, restitution: 0.85 },
        educationalExplanation: 'Demonstrates conservation of angular momentum and kinetic-potential exchange along elliptical motion.',
        interactionRules: [
          {
            actionId: 'apply_impulse',
            label: 'Apply Tangential Impulse',
            effectSummary: 'Transfers delta-v to alter orbital eccentricity.',
            statePatch: { speedMs: 14.2 },
          },
        ],
        relatedConcepts: ['Angular Momentum', 'Delta-v', 'Conservation Laws'],
        visual: { shape: 'sphere', materialPreset: 'metallic', color: '#38BDF8', position: [3.2, 1.0, 0], scale: [0.65, 0.65, 0.65], rotation: [0, 0, 0] },
        state: { speedMs: 11.4 },
        learningObjective: 'Observe tangential velocity vs radial attraction balance.',
      },
    ],
    relations: [
      { id: 'phr-1', fromId: 'phys-attractor', toId: 'phys-orbiter', label: 'gravity vector', direction: 'bidirectional', color: '#38BDF8' },
    ],
    simulationAssumptions: [
      'Uses normalized educational constants with zero relativistic corrections or multi-body tidal friction.',
    ],
  };
}

export function validateOmniverseWorldSchema(raw: unknown): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];
  if (!raw || typeof raw !== 'object') return { valid: false, errors: ['World schema must be an object.'] };
  const w = raw as Partial<OmniverseWorldSchema>;
  if (w.schemaVersion !== '1.0') errors.push('Unsupported or missing schemaVersion.');
  if (!w.title || typeof w.title !== 'string') errors.push('World title is required.');
  if (!Array.isArray(w.objects) || w.objects.length === 0) errors.push('World must contain at least one declared object.');
  if (Array.isArray(w.objects)) {
    const ids = new Set<string>();
    for (const obj of w.objects) {
      if (!obj.id || !obj.name) errors.push('Every world object requires id and name.');
      if (ids.has(obj.id)) errors.push(`Duplicate object id: ${obj.id}`);
      ids.add(obj.id);
      const serialized = JSON.stringify(obj);
      if (/<script|eval\(|new Function|javascript:/i.test(serialized)) {
        errors.push(`Executable payload rejected inside object ${obj.id}.`);
      }
    }
  }
  return { valid: errors.length === 0, errors };
}

export function snapCoordinate(value: number, gridStep: number): number {
  if (!Number.isFinite(gridStep) || gridStep <= 0) return Number(value.toFixed(2));
  return Number((Math.round(value / gridStep) * gridStep).toFixed(2));
}

export function createComposerState(world: OmniverseWorldSchema): ComposerHistoryState {
  return {
    past: [],
    present: structuredClone(world),
    future: [],
    snapGrid: 0.5,
    selectedObjectId: world.objects[0]?.id || null,
  };
}

export function commitComposerWorld(
  history: ComposerHistoryState,
  nextWorld: OmniverseWorldSchema,
  nextSelectedId?: string | null,
): ComposerHistoryState {
  return {
    ...history,
    past: [...history.past.slice(-24), structuredClone(history.present)],
    present: structuredClone(nextWorld),
    future: [],
    selectedObjectId: nextSelectedId !== undefined ? nextSelectedId : history.selectedObjectId,
  };
}

export function undoComposer(history: ComposerHistoryState): ComposerHistoryState {
  if (history.past.length === 0) return history;
  const previous = history.past[history.past.length - 1];
  return {
    ...history,
    past: history.past.slice(0, -1),
    present: structuredClone(previous),
    future: [structuredClone(history.present), ...history.future.slice(0, 24)],
  };
}

export function redoComposer(history: ComposerHistoryState): ComposerHistoryState {
  if (history.future.length === 0) return history;
  const next = history.future[0];
  return {
    ...history,
    past: [...history.past.slice(-24), structuredClone(history.present)],
    present: structuredClone(next),
    future: history.future.slice(1),
  };
}

export function duplicateComposerObject(
  history: ComposerHistoryState,
  objectId: string,
): ComposerHistoryState {
  const src = history.present.objects.find((o) => o.id === objectId);
  if (!src) return history;
  const newId = `${src.id}-copy-${(history.present.objects.length + 1).toString()}`;
  const clone: OmniverseWorldObject = {
    ...structuredClone(src),
    id: newId,
    name: `${src.name} (Copy)`,
    visual: {
      ...src.visual,
      position: [
        snapCoordinate(src.visual.position[0] + 1.2, history.snapGrid),
        src.visual.position[1],
        snapCoordinate(src.visual.position[2] + 0.8, history.snapGrid),
      ],
    },
  };
  return commitComposerWorld(
    history,
    {
      ...history.present,
      objects: [...history.present.objects, clone],
    },
    newId,
  );
}

export function moveComposerObject(
  history: ComposerHistoryState,
  objectId: string,
  pos: [number, number, number],
): ComposerHistoryState {
  const snapped: [number, number, number] = [
    snapCoordinate(pos[0], history.snapGrid),
    snapCoordinate(pos[1], history.snapGrid),
    snapCoordinate(pos[2], history.snapGrid),
  ];
  const nextWorld: OmniverseWorldSchema = {
    ...history.present,
    objects: history.present.objects.map((o) =>
      o.id === objectId ? { ...o, visual: { ...o.visual, position: snapped } } : o,
    ),
  };
  return commitComposerWorld(history, nextWorld, objectId);
}

export function triggerWorldObjectInteraction(
  history: ComposerHistoryState,
  objectId: string,
  actionId: string,
): { nextState: ComposerHistoryState; summary: string } {
  const obj = history.present.objects.find((o) => o.id === objectId);
  if (!obj) return { nextState: history, summary: 'Object not found.' };
  const rule = obj.interactionRules.find((r) => r.actionId === actionId);
  if (!rule) return { nextState: history, summary: 'Action not defined on object.' };
  const nextWorld: OmniverseWorldSchema = {
    ...history.present,
    objects: history.present.objects.map((o) =>
      o.id === objectId ? { ...o, state: { ...o.state, ...rule.statePatch } } : o,
    ),
  };
  return {
    nextState: commitComposerWorld(history, nextWorld, objectId),
    summary: rule.effectSummary,
  };
}
