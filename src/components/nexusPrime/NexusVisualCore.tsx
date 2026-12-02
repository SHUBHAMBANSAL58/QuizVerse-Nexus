import { Maximize2, Minimize2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { VisualCoreState } from '../../lib/nexusPrimeCore';

export type TitanAvatarFinish = 'obsidian' | 'sapphire' | 'amber' | 'emerald';

interface NexusVisualCoreProps {
  visualState: VisualCoreState;
  audioLevel?: number;
  motionMode?: 'full' | 'reduced' | '2d';
  avatarFinish?: TitanAvatarFinish;
  visible?: boolean;
  expanded?: boolean;
  onChangeMotionMode?: (mode: 'full' | 'reduced' | '2d') => void;
  onChangeAvatarFinish?: (finish: TitanAvatarFinish) => void;
  onToggleVisibility?: () => void;
  onToggleExpanded?: () => void;
}

const STATE_PALETTE: Record<
  VisualCoreState,
  { core: number; lattice: number; ring1: number; ring2: number; cssHex: string; label: string }
> = {
  IDLE: {
    core: 0x1e3a8a,
    lattice: 0x38bdf8,
    ring1: 0x60a5fa,
    ring2: 0x818cf8,
    cssHex: '#38BDF8',
    label: 'Standby Ready',
  },
  LISTENING: {
    core: 0x0e7490,
    lattice: 0x22d3ee,
    ring1: 0x06b6d4,
    ring2: 0x67e8f9,
    cssHex: '#22D3EE',
    label: 'Listening to Input',
  },
  THINKING: {
    core: 0x3730a3,
    lattice: 0x818cf8,
    ring1: 0x6366f1,
    ring2: 0xa78bfa,
    cssHex: '#818CF8',
    label: 'Reasoning & Planning',
  },
  RESEARCHING: {
    core: 0x065f46,
    lattice: 0x34d399,
    ring1: 0x10b981,
    ring2: 0x2dd4bf,
    cssHex: '#34D399',
    label: 'Searching Library',
  },
  EXECUTING: {
    core: 0x1d4ed8,
    lattice: 0xfbbf24,
    ring1: 0x3b82f6,
    ring2: 0xf59e0b,
    cssHex: '#FBBF24',
    label: 'Executing Swarm Wave',
  },
  SPEAKING: {
    core: 0x0369a1,
    lattice: 0x7dd3fc,
    ring1: 0x38bdf8,
    ring2: 0xfde047,
    cssHex: '#7DD3FC',
    label: 'Speaking Response',
  },
};

const FINISH_ACCENT: Record<TitanAvatarFinish, { shellColor: number; metalness: number; label: string }> = {
  obsidian: { shellColor: 0x0f172a, metalness: 0.88, label: 'Obsidian' },
  sapphire: { shellColor: 0x1e3a8a, metalness: 0.78, label: 'Sapphire' },
  amber: { shellColor: 0x78350f, metalness: 0.84, label: 'Solar' },
  emerald: { shellColor: 0x064e3b, metalness: 0.8, label: 'Emerald' },
};

export function NexusVisualCore({
  visualState,
  audioLevel = 0,
  motionMode = 'full',
  avatarFinish = 'obsidian',
  visible = true,
  expanded = false,
  onChangeMotionMode,
  onChangeAvatarFinish,
  onToggleVisibility,
  onToggleExpanded,
}: NexusVisualCoreProps) {
  const glContainerRef = useRef<HTMLDivElement | null>(null);
  const canvas2dRef = useRef<HTMLCanvasElement | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);

  const stateRef = useRef<VisualCoreState>(visualState);
  stateRef.current = visualState;
  const audioRef = useRef<number>(audioLevel);
  audioRef.current = Math.max(0, Math.min(1, audioLevel));
  const motionRef = useRef(motionMode);
  motionRef.current = motionMode;
  const finishRef = useRef<TitanAvatarFinish>(avatarFinish);
  finishRef.current = avatarFinish;

  const effectiveMode: '3d' | '2d' = motionMode === '2d' || webglFailed ? '2d' : '3d';
  const palette = STATE_PALETTE[visualState];

  useEffect(() => {
    if (!visible || effectiveMode !== '3d') return;
    const container = glContainerRef.current;
    if (!container) return;

    const isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas').getContext('webgl2');
        if (!probe) return true;
        const ext = probe.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
        const gpu = String(probe.getParameter(param));
        probe.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    const width = container.clientWidth || 320;
    const height = container.clientHeight || (expanded ? 340 : 210);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
        alpha: false,
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    renderer.setSize(width, height);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;

    container.replaceChildren();
    container.appendChild(renderer.domElement);

    const handleContextLost = (ev: Event) => {
      ev.preventDefault();
      setWebglFailed(true);
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#070C18');

    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.dispose();

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 60);
    camera.position.set(0, 0.35, expanded ? 4.7 : 5.2);

    const hemi = new THREE.HemisphereLight(0x93c5fd, 0x0f172a, 0.75);
    scene.add(hemi);
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.5);
    keyLight.position.set(4, 5, 4);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0x38bdf8, 1.1);
    rimLight.position.set(-4, -3, -3);
    scene.add(rimLight);

    const assembly = new THREE.Group();
    scene.add(assembly);

    // Multi-part TITAN Avatar Chassis:
    // 1. Inner resonant energy crystal
    const coreGeo = new THREE.OctahedronGeometry(0.84, 1);
    const coreMat = new THREE.MeshPhysicalMaterial({
      color: palette.core,
      metalness: 0.7,
      roughness: 0.16,
      clearcoat: 0.9,
      emissive: palette.core,
      emissiveIntensity: 0.42,
    });
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    assembly.add(coreMesh);

    // 2. Articulated Chassis Armor Shell & 8 Iris Shroud Blades
    const irisCount = 8;
    const irisGeo = new THREE.BoxGeometry(0.24, 0.56, 0.12);
    const irisMat = new THREE.MeshStandardMaterial({
      color: FINISH_ACCENT[finishRef.current].shellColor,
      metalness: FINISH_ACCENT[finishRef.current].metalness,
      roughness: 0.24,
    });
    const irisMesh = new THREE.InstancedMesh(irisGeo, irisMat, irisCount);
    const bladeDummy = new THREE.Object3D();
    for (let i = 0; i < irisCount; i++) {
      const a = (i / irisCount) * Math.PI * 2;
      bladeDummy.position.set(Math.cos(a) * 1.12, Math.sin(a * 2) * 0.12, Math.sin(a) * 1.12);
      bladeDummy.rotation.set(0.2, -a, 0.18);
      bladeDummy.updateMatrix();
      irisMesh.setMatrixAt(i, bladeDummy.matrix);
    }
    irisMesh.computeBoundingSphere();
    assembly.add(irisMesh);

    // 3. Harmonic Wireframe Lattice
    const latticeGeo = new THREE.IcosahedronGeometry(1.34, 2);
    const latticeMat = new THREE.MeshStandardMaterial({
      color: palette.lattice,
      wireframe: true,
      transparent: true,
      opacity: 0.38,
      roughness: 0.25,
      metalness: 0.6,
    });
    const latticeMesh = new THREE.Mesh(latticeGeo, latticeMat);
    assembly.add(latticeMesh);

    // 4. Dual Gimbal Rings
    const ringGeo1 = new THREE.TorusGeometry(1.75, 0.028, 12, 72);
    const ringMat1 = new THREE.MeshStandardMaterial({
      color: palette.ring1,
      metalness: 0.88,
      roughness: 0.18,
    });
    const ring1 = new THREE.Mesh(ringGeo1, ringMat1);
    ring1.rotation.x = Math.PI * 0.36;
    assembly.add(ring1);

    const ringGeo2 = new THREE.TorusGeometry(2.05, 0.02, 12, 72);
    const ringMat2 = new THREE.MeshStandardMaterial({
      color: palette.ring2,
      metalness: 0.85,
      roughness: 0.22,
    });
    const ring2 = new THREE.Mesh(ringGeo2, ringMat2);
    ring2.rotation.y = Math.PI * 0.28;
    ring2.rotation.z = Math.PI * 0.18;
    assembly.add(ring2);

    // 5. Fibonacci Telemetry Nodes
    const nodeCount = 32;
    const nodeGeo = new THREE.OctahedronGeometry(0.048, 0);
    const nodeMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: palette.lattice,
      emissiveIntensity: 0.85,
    });
    const nodes = new THREE.InstancedMesh(nodeGeo, nodeMat, nodeCount);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < nodeCount; i++) {
      const phi = Math.acos(1 - (2 * (i + 0.5)) / nodeCount);
      const theta = Math.PI * (1 + Math.sqrt(5)) * i;
      const r = 1.52;
      dummy.position.set(
        r * Math.sin(phi) * Math.cos(theta),
        r * Math.cos(phi),
        r * Math.sin(phi) * Math.sin(theta),
      );
      dummy.updateMatrix();
      nodes.setMatrixAt(i, dummy.matrix);
    }
    nodes.computeBoundingSphere();
    assembly.add(nodes);

    let frameId = 0;
    let disposed = false;
    let lastTime = performance.now();
    let smoothedLevel = 0;

    function afterDraw(cb: () => void) {
      if (disposed) return;
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const status = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 6);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 6);
    }

    function renderFrame() {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.1, (now - lastTime) / 1000);
      lastTime = now;

      const cur = STATE_PALETTE[stateRef.current];
      const fin = FINISH_ACCENT[finishRef.current];
      coreMat.color.setHex(cur.core);
      coreMat.emissive.setHex(cur.core);
      irisMat.color.setHex(fin.shellColor);
      irisMat.metalness = fin.metalness;
      latticeMat.color.setHex(cur.lattice);
      ringMat1.color.setHex(cur.ring1);
      ringMat2.color.setHex(cur.ring2);
      nodeMat.emissive.setHex(cur.lattice);

      smoothedLevel = THREE.MathUtils.damp(smoothedLevel, audioRef.current, 10, dt);
      const pulse =
        stateRef.current === 'SPEAKING' || stateRef.current === 'LISTENING'
          ? 1 + smoothedLevel * 0.24 + Math.sin(now * 0.006) * 0.035
          : stateRef.current === 'EXECUTING' || stateRef.current === 'THINKING'
            ? 1 + Math.sin(now * 0.005) * 0.05
            : 1;
      coreMesh.scale.setScalar(pulse);

      // Articulated Iris Aperture responds smoothly to speaking audio or active state
      const aperture =
        stateRef.current === 'SPEAKING'
          ? 1.18 + smoothedLevel * 0.25
          : stateRef.current === 'EXECUTING' || stateRef.current === 'THINKING'
            ? 1.24
            : 1.06;
      for (let i = 0; i < irisCount; i++) {
        const a = (i / irisCount) * Math.PI * 2;
        const rad = 1.05 * aperture;
        bladeDummy.position.set(
          Math.cos(a) * rad,
          Math.sin(now * 0.002 + i) * 0.08,
          Math.sin(a) * rad,
        );
        bladeDummy.rotation.set(0.25 + smoothedLevel * 0.35, -a, 0.2);
        bladeDummy.updateMatrix();
        irisMesh.setMatrixAt(i, bladeDummy.matrix);
      }
      irisMesh.instanceMatrix.needsUpdate = true;

      if (motionRef.current !== 'reduced') {
        const speedMult =
          stateRef.current === 'EXECUTING'
            ? 2.0
            : stateRef.current === 'THINKING' || stateRef.current === 'RESEARCHING'
              ? 1.5
              : stateRef.current === 'SPEAKING' || stateRef.current === 'LISTENING'
                ? 1.2 + smoothedLevel * 1.1
                : 0.45;
        assembly.rotation.y += dt * 0.35 * speedMult;
        ring1.rotation.z += dt * 0.45 * speedMult;
        ring2.rotation.x -= dt * 0.32 * speedMult;
      }

      renderer.render(scene, camera);

      if (motionRef.current === 'reduced') return;
      if (isSoftwareGl) afterDraw(renderFrame);
      else frameId = requestAnimationFrame(renderFrame);
    }

    const handleResize = () => {
      if (!container || disposed) return;
      const w = container.clientWidth || 320;
      const h = container.clientHeight || (expanded ? 340 : 210);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      renderer.render(scene, camera);
    };
    window.addEventListener('resize', handleResize);

    renderFrame();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', handleResize);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      envTarget.dispose();
      pmrem.dispose();
      coreGeo.dispose();
      coreMat.dispose();
      irisGeo.dispose();
      irisMat.dispose();
      latticeGeo.dispose();
      latticeMat.dispose();
      ringGeo1.dispose();
      ringMat1.dispose();
      ringGeo2.dispose();
      ringMat2.dispose();
      nodeGeo.dispose();
      nodeMat.dispose();
      renderer.dispose();
    };
  }, [effectiveMode, motionMode, visible, expanded, avatarFinish]);

  useEffect(() => {
    if (!visible || effectiveMode !== '2d') return;
    const canvas = canvas2dRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let frameId = 0;
    let angle = 0;
    const draw = () => {
      const w = canvas.width;
      const h = canvas.height;
      ctx.fillStyle = '#070C18';
      ctx.fillRect(0, 0, w, h);

      const cur = STATE_PALETTE[stateRef.current];
      const cx = w / 2;
      const cy = h / 2;
      const level = audioRef.current;
      const radius = 34 + level * 14 + (motionRef.current === 'reduced' ? 0 : Math.sin(angle * 2) * 3);

      ctx.strokeStyle = cur.cssHex;
      ctx.lineWidth = 1.5;
      ctx.globalAlpha = 0.35;
      ctx.beginPath();
      ctx.arc(cx, cy, radius + 28, 0, Math.PI * 2);
      ctx.stroke();

      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      for (let i = 0; i <= 8; i++) {
        const a = angle + (i * Math.PI * 2) / 8;
        const px = cx + Math.cos(a) * radius;
        const py = cy + Math.sin(a) * radius;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();

      ctx.fillStyle = cur.cssHex;
      ctx.globalAlpha = 0.22;
      ctx.fill();
      ctx.globalAlpha = 1;

      if (motionRef.current !== 'reduced') {
        angle += 0.025 + level * 0.05;
        frameId = requestAnimationFrame(draw);
      }
    };
    draw();
    return () => cancelAnimationFrame(frameId);
  }, [effectiveMode, visualState, visible]);

  return (
    <div
      data-testid="nexus-prime-visual-core"
      data-visual-state={visualState}
      data-renderer={effectiveMode}
      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-[#070C18] overflow-hidden"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-3.5 py-2 text-xs">
        <div className="min-w-0">
          <p className="font-display font-semibold text-slate-100 truncate">TITAN 3D Avatar</p>
          <p className="font-mono-tabular text-[11px] text-sky-300 truncate">{palette.label}</p>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {(['full', 'reduced', '2d'] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => onChangeMotionMode?.(mode)}
              className={`rounded px-2 py-0.5 text-[10px] font-mono-tabular uppercase transition-colors ${
                motionMode === mode
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-400 hover:text-white border border-slate-700'
              }`}
            >
              {mode === 'full' ? '3D' : mode}
            </button>
          ))}
          {onToggleExpanded && (
            <button
              type="button"
              onClick={onToggleExpanded}
              title={expanded ? 'Compact Avatar' : 'Expand Avatar Canvas'}
              className="rounded border border-slate-700 p-1 text-slate-300 hover:text-white"
            >
              {expanded ? <Minimize2 className="w-3 h-3" /> : <Maximize2 className="w-3 h-3" />}
            </button>
          )}
          {onToggleVisibility && (
            <button
              type="button"
              onClick={onToggleVisibility}
              className="rounded border border-slate-700 px-1.5 py-0.5 text-[10px] text-slate-300 hover:text-white"
            >
              {visible ? 'Hide' : 'Show'}
            </button>
          )}
        </div>
      </div>

      {visible && (
        <>
          <div className={`relative w-full flex items-center justify-center ${expanded ? 'h-80' : 'h-52'}`}>
            {effectiveMode === '3d' ? (
              <div ref={glContainerRef} className="h-full w-full" aria-label={`3D TITAN Avatar: ${visualState}`} />
            ) : (
              <canvas
                ref={canvas2dRef}
                width={340}
                height={expanded ? 320 : 208}
                className="h-full w-full"
                aria-label={`2D TITAN Avatar: ${visualState}`}
              />
            )}
          </div>

          {onChangeAvatarFinish && (
            <div className="flex items-center justify-between gap-2 border-t border-slate-800 px-3 py-1.5 text-[10px] text-slate-400">
              <span>Chassis Finish</span>
              <div className="flex items-center gap-1">
                {(Object.keys(FINISH_ACCENT) as TitanAvatarFinish[]).map((finKey) => (
                  <button
                    key={finKey}
                    type="button"
                    onClick={() => onChangeAvatarFinish(finKey)}
                    className={`rounded px-1.5 py-0.5 font-mono-tabular ${
                      avatarFinish === finKey
                        ? 'bg-slate-700 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {FINISH_ACCENT[finKey].label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
