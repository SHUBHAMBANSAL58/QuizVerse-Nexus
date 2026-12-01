import { Canvas, extend, useFrame, useThree, type ThreeElement } from '@react-three/fiber';
import { Component, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

extend({ OrbitControls });

declare module '@react-three/fiber' {
  interface ThreeElements {
    orbitControls: ThreeElement<typeof OrbitControls>;
  }
}

export interface GalaxyGraphNode {
  id: string;
  label: string;
  category: string;
  questionCount: number;
  masteryPct: number | null;
  quizIds: string[];
}

interface PositionedGalaxyNode {
  node: GalaxyGraphNode;
  position: [number, number, number];
  radius: number;
  color: string;
}

interface CategoryHub {
  category: string;
  position: [number, number, number];
}

interface NexusKnowledgeGalaxyProps {
  nodes: GalaxyGraphNode[];
  selectedId: string | null;
  onSelectNode: (node: GalaxyGraphNode) => void;
}

type CameraPreset = 'overview' | 'closer' | 'reset';

const PRESET_CAMERAS: Record<CameraPreset, { pos: [number, number, number]; target: [number, number, number] }> = {
  overview: { pos: [0, 8.5, 16.5], target: [0, 0, 0] },
  closer: { pos: [3.2, 4.2, 9.2], target: [0, 0, 0] },
  reset: { pos: [0, 8.5, 16.5], target: [0, 0, 0] },
};

function getMasteryColor(masteryPct: number | null): string {
  if (masteryPct === null) return '#64748b';
  if (masteryPct >= 75) return '#10b981';
  if (masteryPct >= 50) return '#2563eb';
  return '#f59e0b';
}

function detectLowPerfEnvironment(): boolean {
  if (typeof window === 'undefined') return true;
  if (navigator.webdriver) return true;
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    return true;
  }
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (ext) {
      const renderer = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '');
      if (/swiftshader|llvmpipe|software/i.test(renderer)) return true;
    }
  } catch {
    return true;
  }
  return false;
}

class GalaxyCanvasErrorBoundary extends Component<
  { children: ReactNode; onRetry?: () => void },
  { hasError: boolean }
> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-[380px] flex-col items-center justify-center gap-3 rounded-lg border border-slate-800 bg-[#050814] p-6 text-center text-xs text-slate-300">
          <p className="font-semibold">3D Knowledge Galaxy WebGL view could not initialize on this device.</p>
          <p className="text-slate-400">Switch to Accessible List above or retry WebGL initialization.</p>
          <button
            type="button"
            onClick={() => {
              this.setState({ hasError: false });
              this.props.onRetry?.();
            }}
            className="rounded-lg bg-blue-600 px-3 py-1.5 font-semibold text-white"
          >
            Reload 3D Galaxy
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

function OrbitControlsRig({
  preset,
  presetVersion,
  selectedPos,
}: {
  preset: CameraPreset;
  presetVersion: number;
  selectedPos: [number, number, number] | null;
}) {
  const { camera, gl, invalidate } = useThree();
  const controlsRef = useRef<OrbitControls | null>(null);

  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls) return;
    const onChange = () => invalidate();
    controls.addEventListener('change', onChange);
    return () => {
      controls.removeEventListener('change', onChange);
    };
  }, [invalidate]);

  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls) return;
    const cfg = PRESET_CAMERAS[preset];
    if (preset === 'closer' && selectedPos) {
      camera.position.set(selectedPos[0] + 3.4, selectedPos[1] + 2.8, selectedPos[2] + 5.6);
      controls.target.set(selectedPos[0], selectedPos[1], selectedPos[2]);
    } else {
      camera.position.set(...cfg.pos);
      controls.target.set(...cfg.target);
    }
    controls.update();
    invalidate();
  }, [preset, presetVersion, selectedPos, camera, invalidate]);

  return (
    <orbitControls
      ref={controlsRef}
      args={[camera, gl.domElement]}
      enableDamping
      dampingFactor={0.08}
      minDistance={3.5}
      maxDistance={28}
      maxPolarAngle={Math.PI * 0.85}
    />
  );
}

function StarfieldBackdrop() {
  const starGeometry = useMemo(() => {
    const count = 240;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      // Deterministic pseudo-random spherical distribution
      const phi = Math.acos(1 - (2 * (i + 0.5)) / count);
      const theta = Math.PI * (1 + Math.sqrt(5)) * i;
      const r = 16 + ((i * 19) % 14);
      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = r * Math.cos(phi) * 0.6;
      positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    return geo;
  }, []);

  useEffect(() => {
    return () => starGeometry.dispose();
  }, [starGeometry]);

  return (
    <points geometry={starGeometry}>
      <pointsMaterial color="#94a3b8" size={0.14} sizeAttenuation transparent opacity={0.65} />
    </points>
  );
}

function GalaxySceneContent({
  nodes,
  selectedId,
  onSelectNode,
  onHoverNode,
  preset,
  presetVersion,
  animateSpin,
}: {
  nodes: GalaxyGraphNode[];
  selectedId: string | null;
  onSelectNode: (node: GalaxyGraphNode) => void;
  onHoverNode: (node: GalaxyGraphNode | null) => void;
  preset: CameraPreset;
  presetVersion: number;
  animateSpin: boolean;
}) {
  const galaxyGroupRef = useRef<THREE.Group | null>(null);

  const { positionedNodes, categoryHubs, constellationGeometry } = useMemo(() => {
    const categories = Array.from(new Set(nodes.map((n) => n.category || 'General')));
    const armCount = Math.max(1, categories.length);
    const hubs: CategoryHub[] = [];
    const positioned: PositionedGalaxyNode[] = [];
    const lineCoords: number[] = [];

    categories.forEach((cat, armIdx) => {
      const baseAngle = (armIdx / armCount) * Math.PI * 2;
      const hubR = 4.2;
      const hubPos: [number, number, number] = [
        Math.cos(baseAngle) * hubR,
        Math.sin(armIdx * 1.1) * 0.45,
        Math.sin(baseAngle) * hubR,
      ];
      hubs.push({ category: cat, position: hubPos });

      // Core to category hub constellation edge
      lineCoords.push(0, 0, 0, hubPos[0], hubPos[1], hubPos[2]);

      const catNodes = nodes.filter((n) => (n.category || 'General') === cat);
      catNodes.forEach((n, idx) => {
        const spiralT = idx + 1;
        const angle = baseAngle + spiralT * 0.42;
        const r = hubR + 1.5 + spiralT * 1.15;
        const y = ((idx % 3) - 1) * 0.65 + Math.sin(angle * 2) * 0.3;
        const pos: [number, number, number] = [Math.cos(angle) * r, y, Math.sin(angle) * r];
        const radius = Math.min(0.62, Math.max(0.26, 0.24 + n.questionCount * 0.04));

        positioned.push({
          node: n,
          position: pos,
          radius,
          color: getMasteryColor(n.masteryPct),
        });

        lineCoords.push(hubPos[0], hubPos[1], hubPos[2], pos[0], pos[1], pos[2]);
      });
    });

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(lineCoords, 3));

    return { positionedNodes: positioned, categoryHubs: hubs, constellationGeometry: geo };
  }, [nodes]);

  useEffect(() => {
    return () => constellationGeometry.dispose();
  }, [constellationGeometry]);

  useFrame((_state, delta) => {
    if (animateSpin && galaxyGroupRef.current) {
      galaxyGroupRef.current.rotation.y += delta * 0.045;
    }
  });

  const selectedEntry = positionedNodes.find((p) => p.node.id === selectedId) || null;

  return (
    <>
      <color attach="background" args={['#050814']} />
      <ambientLight intensity={0.65} />
      <pointLight position={[0, 4, 0]} intensity={1.8} color="#38bdf8" />
      <directionalLight position={[10, 12, 8]} intensity={0.9} color="#f8fafc" />

      <StarfieldBackdrop />

      <group ref={galaxyGroupRef}>
        {/* Nexus Core */}
        <mesh position={[0, 0, 0]}>
          <sphereGeometry args={[0.82, 24, 24]} />
          <meshStandardMaterial color="#0ea5e9" emissive="#0284c7" emissiveIntensity={0.75} roughness={0.25} />
        </mesh>

        {/* Constellation Links */}
        <lineSegments geometry={constellationGeometry}>
          <lineBasicMaterial color="#38bdf8" transparent opacity={0.32} />
        </lineSegments>

        {/* Category Hubs */}
        {categoryHubs.map((hub) => (
          <mesh key={hub.category} position={hub.position}>
            <octahedronGeometry args={[0.38, 0]} />
            <meshStandardMaterial color="#e2e8f0" emissive="#38bdf8" emissiveIntensity={0.35} roughness={0.35} />
          </mesh>
        ))}

        {/* Topic Star Nodes */}
        {positionedNodes.map(({ node, position, radius, color }) => {
          const isSelected = node.id === selectedId;
          return (
            <group key={node.id} position={position}>
              <mesh
                onClick={(ev) => {
                  ev.stopPropagation();
                  onSelectNode(node);
                }}
                onPointerOver={(ev) => {
                  ev.stopPropagation();
                  onHoverNode(node);
                  document.body.style.cursor = 'pointer';
                }}
                onPointerOut={() => {
                  onHoverNode(null);
                  document.body.style.cursor = 'auto';
                }}
              >
                <sphereGeometry args={[radius, 20, 20]} />
                <meshStandardMaterial
                  color={color}
                  emissive={color}
                  emissiveIntensity={isSelected ? 0.8 : 0.35}
                  roughness={0.3}
                  metalness={0.15}
                />
              </mesh>
              {isSelected && (
                <mesh rotation={[Math.PI / 2, 0, 0]}>
                  <ringGeometry args={[radius + 0.14, radius + 0.24, 28]} />
                  <meshBasicMaterial color="#ffffff" side={THREE.DoubleSide} />
                </mesh>
              )}
            </group>
          );
        })}
      </group>

      <OrbitControlsRig
        preset={preset}
        presetVersion={presetVersion}
        selectedPos={selectedEntry?.position ?? null}
      />
    </>
  );
}

export function NexusKnowledgeGalaxy({ nodes, selectedId, onSelectNode }: NexusKnowledgeGalaxyProps) {
  const [preset, setPreset] = useState<CameraPreset>('overview');
  const [presetVersion, setPresetVersion] = useState(0);
  const [hovered, setHovered] = useState<GalaxyGraphNode | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const [canvasKey, setCanvasKey] = useState(0);

  const lowPerfMode = useMemo(() => detectLowPerfEnvironment(), []);
  const selectedNode = nodes.find((n) => n.id === selectedId) || null;
  const activeInspectNode = hovered || selectedNode;

  const triggerPreset = (next: CameraPreset) => {
    setPreset(next);
    setPresetVersion((v) => v + 1);
  };

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-[#050814] p-3 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          {(['overview', 'closer', 'reset'] as CameraPreset[]).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => triggerPreset(p)}
              className={`rounded-md border px-2.5 py-1 font-medium transition-colors ${
                preset === p
                  ? 'border-sky-500 bg-sky-600 text-white'
                  : 'border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800'
              }`}
            >
              {p === 'overview' ? 'Overview' : p === 'closer' ? 'Orbit Closer' : 'Reset View'}
            </button>
          ))}
        </div>

        <span className="text-[11px] font-mono-tabular text-slate-300 truncate max-w-xs">
          {activeInspectNode
            ? `${activeInspectNode.category} · ${activeInspectNode.label} (${activeInspectNode.questionCount} items)`
            : 'Drag to orbit · Scroll to zoom · Click sphere to inspect'}
        </span>
      </div>

      <div
        data-testid="nexus-knowledge-galaxy-canvas"
        className="relative h-[380px] sm:h-[420px] w-full overflow-hidden rounded-lg border border-slate-800 bg-[#050814]"
      >
        {contextLost ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center text-xs text-slate-300">
            <p className="font-semibold">WebGL context paused or lost.</p>
            <button
              type="button"
              onClick={() => {
                setContextLost(false);
                setCanvasKey((k) => k + 1);
              }}
              className="rounded-lg bg-blue-600 px-3 py-1.5 font-semibold text-white"
            >
              Restore 3D Galaxy
            </button>
          </div>
        ) : (
          <GalaxyCanvasErrorBoundary onRetry={() => setCanvasKey((k) => k + 1)}>
            <Canvas
              key={canvasKey}
              dpr={[1, 1.5]}
              frameloop={lowPerfMode ? 'demand' : 'always'}
              camera={{ position: PRESET_CAMERAS.overview.pos, fov: 48, near: 0.1, far: 120 }}
              onCreated={({ gl }) => {
                gl.domElement.addEventListener('webglcontextlost', (e) => {
                  e.preventDefault();
                  setContextLost(true);
                });
              }}
            >
              <GalaxySceneContent
                nodes={nodes}
                selectedId={selectedId}
                onSelectNode={onSelectNode}
                onHoverNode={setHovered}
                preset={preset}
                presetVersion={presetVersion}
                animateSpin={!lowPerfMode}
              />
            </Canvas>
          </GalaxyCanvasErrorBoundary>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-4 px-1 text-[11px] text-slate-400">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /> Mastery ≥ 75%
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-blue-600" /> Progressing (50–74%)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-amber-500" /> Focus Needed (&lt; 50%)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-slate-500" /> Unattempted
        </span>
      </div>
    </div>
  );
}
