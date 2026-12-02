import { Check, Copy, Pause, Play, RotateCcw, Share2, SkipBack, SkipForward, Sparkles } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  compileHolodeckSceneFromPrompt,
  evaluateHolodeckStepState,
  HOLODECK_PRESET_PROMPTS,
  type HolodeckPresetId,
  type HolodeckSceneConfig,
} from '../../lib/titanHolodeck';
import { apiFetch } from '../../utils/api';

export interface SavedHolodeckSceneRecord {
  id: string;
  title: string;
  prompt: string;
  presetId: HolodeckPresetId;
  sceneConfig: HolodeckSceneConfig;
  shareToken: string;
  isShared: boolean;
  updatedAt: string;
}

interface TitanHolodeckPanelProps {
  initialScenes: SavedHolodeckSceneRecord[];
  onSceneChanged?: () => void;
}

export function TitanHolodeckPanel({ initialScenes, onSceneChanged }: TitanHolodeckPanelProps) {
  const [scenes, setScenes] = useState<SavedHolodeckSceneRecord[]>(initialScenes);
  const [activeSceneId, setActiveSceneId] = useState<string | null>(initialScenes[0]?.id || null);
  const [promptInput, setPromptInput] = useState('Create a visualization of binary search');
  const [activeConfig, setActiveConfig] = useState<HolodeckSceneConfig>(() =>
    initialScenes[0]?.sceneConfig || compileHolodeckSceneFromPrompt('Create a visualization of binary search'),
  );
  const [paramValues, setParamValues] = useState<Record<string, number>>({});
  const [stepIndex, setStepIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [shareMsg, setShareMsg] = useState('');
  const [copiedToken, setCopiedToken] = useState(false);

  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const [webglUnavailable, setWebglUnavailable] = useState(false);

  useEffect(() => {
    setScenes(initialScenes);
    if (!activeSceneId && initialScenes[0]) {
      setActiveSceneId(initialScenes[0].id);
      setActiveConfig(initialScenes[0].sceneConfig);
    }
  }, [initialScenes]);

  // Sync parameter defaults when activeConfig updates
  useEffect(() => {
    const next: Record<string, number> = {};
    for (const p of activeConfig.parameters) {
      next[p.key] = p.value;
    }
    setParamValues(next);
    setStepIndex(0);
    setPlaying(false);
  }, [activeConfig]);

  // Step auto-player
  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => {
      setStepIndex((prev) => {
        if (prev + 1 >= activeConfig.totalSteps) {
          setPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, 1100);
    return () => window.clearInterval(id);
  }, [playing, activeConfig.totalSteps]);

  const frame = useMemo(
    () => evaluateHolodeckStepState(activeConfig, stepIndex, paramValues),
    [activeConfig, stepIndex, paramValues],
  );

  // Interactive Three.js Holodeck Scene Viewport
  useEffect(() => {
    const container = canvasHostRef.current;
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

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
        alpha: false,
      });
    } catch {
      setWebglUnavailable(true);
      return;
    }

    const w = container.clientWidth || 640;
    const h = container.clientHeight || 340;
    renderer.setSize(w, h);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;

    container.replaceChildren();
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(activeConfig.backgroundHex || '#070C18');

    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.dispose();

    const camera = new THREE.PerspectiveCamera(45, w / h, 0.1, 100);
    camera.position.set(...activeConfig.cameraPreset.position);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.target.set(...activeConfig.cameraPreset.target);
    controls.update();

    const grid = new THREE.GridHelper(12, 16, 0x1e293b, 0x0f172a);
    grid.position.y = -1.6;
    scene.add(grid);

    const hemi = new THREE.HemisphereLight(0xbae6fd, 0x0f172a, 0.75);
    scene.add(hemi);
    const dirLight = new THREE.DirectionalLight(0xffffff, 1.4);
    dirLight.position.set(5, 8, 6);
    scene.add(dirLight);

    const dynamicGroup = new THREE.Group();
    scene.add(dynamicGroup);

    const boxGeo = new THREE.BoxGeometry(1, 1, 1);
    const sphereGeo = new THREE.SphereGeometry(0.5, 24, 18);
    const cylGeo = new THREE.CylinderGeometry(0.5, 0.5, 1, 20);
    const createdMats: THREE.Material[] = [];
    const createdEdgeGeos: THREE.BufferGeometry[] = [];
    const createdLines: THREE.Line[] = [];

    const posMap = new Map<string, THREE.Vector3>();
    for (const node of frame.nodes) {
      const geo = node.shape === 'sphere' ? sphereGeo : node.shape === 'cylinder' ? cylGeo : boxGeo;
      const mat = new THREE.MeshStandardMaterial({
        color: node.color,
        metalness: node.metalness ?? 0.45,
        roughness: node.roughness ?? 0.25,
        emissive: node.active ? node.color : '#000000',
        emissiveIntensity: node.active ? 0.38 : 0,
      });
      createdMats.push(mat);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(node.x, node.y, node.z);
      mesh.scale.set(node.scaleX, node.scaleY, node.scaleZ);
      dynamicGroup.add(mesh);
      posMap.set(node.id, new THREE.Vector3(node.x, node.y, node.z));

      if (node.orbitRadius) {
        const ringGeo = new THREE.RingGeometry(node.orbitRadius - 0.015, node.orbitRadius + 0.015, 64);
        const ringMat = new THREE.MeshBasicMaterial({
          color: 0x334155,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.5,
        });
        createdEdgeGeos.push(ringGeo);
        createdMats.push(ringMat);
        const ring = new THREE.Mesh(ringGeo, ringMat);
        ring.rotation.x = Math.PI / 2;
        dynamicGroup.add(ring);
      }
    }

    for (const edge of frame.edges) {
      const p1 = posMap.get(edge.fromId);
      const p2 = posMap.get(edge.toId);
      if (!p1 || !p2) continue;
      const lineGeo = new THREE.BufferGeometry().setFromPoints([p1, p2]);
      const lineMat = new THREE.LineBasicMaterial({ color: edge.color });
      createdEdgeGeos.push(lineGeo);
      createdMats.push(lineMat);
      const line = new THREE.Line(lineGeo, lineMat);
      createdLines.push(line);
      dynamicGroup.add(line);
    }

    let renderQueued = false;
    let disposed = false;
    const renderOnce = () => {
      if (disposed) return;
      renderQueued = false;
      controls.update();
      renderer.render(scene, camera);
    };
    const requestRender = () => {
      if (disposed || renderQueued) return;
      renderQueued = true;
      requestAnimationFrame(renderOnce);
    };

    controls.addEventListener('change', requestRender);
    const onResize = () => {
      if (!container || disposed) return;
      const nw = container.clientWidth || 640;
      const nh = container.clientHeight || 340;
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
      requestRender();
    };
    window.addEventListener('resize', onResize);

    renderOnce();

    return () => {
      disposed = true;
      window.removeEventListener('resize', onResize);
      controls.removeEventListener('change', requestRender);
      controls.dispose();
      envTarget.dispose();
      pmrem.dispose();
      boxGeo.dispose();
      sphereGeo.dispose();
      cylGeo.dispose();
      createdEdgeGeos.forEach((g) => g.dispose());
      createdMats.forEach((m) => m.dispose());
      renderer.dispose();
    };
  }, [activeConfig, frame]);

  const handleGenerate = async (presetOverride?: HolodeckPresetId) => {
    setBusy(true);
    setShareMsg('');
    try {
      const res = await apiFetch<{ scene: SavedHolodeckSceneRecord }>('/api/nexus-prime/holodeck/generate', {
        method: 'POST',
        body: JSON.stringify({
          prompt: presetOverride ? HOLODECK_PRESET_PROMPTS.find((p) => p.presetId === presetOverride)?.samplePrompt : promptInput,
          presetId: presetOverride,
        }),
      });
      setScenes((prev) => [res.scene, ...prev.filter((s) => s.id !== res.scene.id)]);
      setActiveSceneId(res.scene.id);
      setActiveConfig(res.scene.sceneConfig);
      onSceneChanged?.();
    } catch {
      // Deterministic client-side compile fallback preserves usability even offline
      const localCfg = compileHolodeckSceneFromPrompt(promptInput, { presetId: presetOverride });
      setActiveConfig(localCfg);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveAndShare = async () => {
    setShareMsg('');
    if (!activeSceneId) {
      await handleGenerate(activeConfig.presetId);
      return;
    }
    try {
      const res = await apiFetch<{ scene: SavedHolodeckSceneRecord }>(`/api/nexus-prime/holodeck/${activeSceneId}/save`, {
        method: 'POST',
        body: JSON.stringify({ share: true, paramValues }),
      });
      setScenes((prev) => prev.map((s) => (s.id === res.scene.id ? res.scene : s)));
      const shareUrl = `${window.location.origin}/api/nexus-prime/holodeck/shared/${res.scene.shareToken}`;
      await navigator.clipboard?.writeText(shareUrl).catch(() => {});
      setCopiedToken(true);
      setShareMsg(`Saved & shared cleanly (token: ${res.scene.shareToken}).`);
      window.setTimeout(() => setCopiedToken(false), 2000);
    } catch (err) {
      setShareMsg(err instanceof Error ? err.message : 'Unable to share scene.');
    }
  };

  const activeCheckpoints = activeConfig.checkpoints.filter((c) => c.stepIndex <= stepIndex);

  return (
    <div data-testid="titan-holodeck-panel" className="space-y-5">
      {/* Prompt & Preset Bar */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
              TITAN Holodeck · 3D Knowledge &amp; Simulation Compiler
            </h2>
            <p className="text-xs text-slate-500">
              Compiles natural-language educational prompts into safe, declarative Three.js scenes with live parameter controls.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleSaveAndShare()}
            className="shrink-0 self-start inline-flex items-center gap-1.5 rounded-lg border border-blue-500/40 bg-blue-500/10 px-3 py-1.5 text-xs font-semibold text-blue-700 dark:text-sky-300 hover:bg-blue-500/20"
          >
            {copiedToken ? <Check className="w-3.5 h-3.5" /> : <Share2 className="w-3.5 h-3.5" />}
            Save &amp; Share Link
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleGenerate();
          }}
          className="flex flex-col sm:flex-row gap-2"
        >
          <input
            type="text"
            data-testid="holodeck-prompt-input"
            value={promptInput}
            onChange={(e) => setPromptInput(e.target.value)}
            placeholder="Describe a 3D scene (e.g. 'Show how a database index works' or 'Solar system orbits')"
            className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
          />
          <button
            type="submit"
            disabled={busy}
            data-testid="holodeck-compile-btn"
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {busy ? 'Compiling...' : 'Compile 3D Scene'}
          </button>
        </form>

        <div className="flex flex-wrap gap-1.5">
          {HOLODECK_PRESET_PROMPTS.map((preset) => (
            <button
              key={preset.presetId}
              type="button"
              data-testid={`holodeck-preset-${preset.presetId}`}
              onClick={() => {
                setPromptInput(preset.samplePrompt);
                void handleGenerate(preset.presetId);
              }}
              className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                activeConfig.presetId === preset.presetId
                  ? 'border-blue-600 bg-blue-600 text-white'
                  : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-blue-500/40'
              }`}
            >
              {preset.label}
            </button>
          ))}
        </div>

        {shareMsg && <p className="text-xs text-emerald-600 dark:text-emerald-400">{shareMsg}</p>}
      </section>

      {/* Main 3D Viewport + Parameter Controls */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 px-4 py-3">
          <div>
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">{activeConfig.title}</h3>
            <p className="font-mono-tabular text-[11px] text-slate-500">{activeConfig.subtitle}</p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setStepIndex((s) => Math.max(0, s - 1))}
              className="rounded border border-slate-300 dark:border-slate-700 p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Previous step"
            >
              <SkipBack className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              data-testid="holodeck-play-btn"
              onClick={() => setPlaying((p) => !p)}
              className="inline-flex items-center gap-1 rounded bg-blue-600 hover:bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white"
            >
              {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              {playing ? 'Pause' : 'Play'}
            </button>
            <button
              type="button"
              data-testid="holodeck-step-btn"
              onClick={() => setStepIndex((s) => Math.min(activeConfig.totalSteps - 1, s + 1))}
              className="rounded border border-slate-300 dark:border-slate-700 p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Next step"
            >
              <SkipForward className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setPlaying(false);
                setStepIndex(0);
              }}
              className="rounded border border-slate-300 dark:border-slate-700 p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Reset simulation"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12">
          <div className="lg:col-span-8 bg-[#070C18] relative min-h-[340px]">
            {webglUnavailable ? (
              <div className="h-[340px] flex items-center justify-center p-6 text-xs text-slate-400">
                WebGL viewport unavailable in this browser context; numeric frame telemetry remains active on the right.
              </div>
            ) : (
              <div ref={canvasHostRef} className="h-[340px] w-full" aria-label={`3D Holodeck: ${activeConfig.title}`} />
            )}
          </div>

          <div className="lg:col-span-4 border-t lg:border-t-0 lg:border-l border-slate-200 dark:border-slate-800 p-4 space-y-4 text-xs">
            <div className="space-y-1">
              <div className="flex items-center justify-between font-mono-tabular text-[11px] text-slate-500">
                <span>FRAME</span>
                <span>
                  {stepIndex + 1} / {activeConfig.totalSteps}
                </span>
              </div>
              <p className="font-semibold text-slate-900 dark:text-slate-100">{frame.stepTitle}</p>
              <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">{frame.stepExplanation}</p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {frame.metrics.map((m) => (
                <div key={m.label} className="rounded-lg border border-slate-200 dark:border-slate-800 p-2">
                  <p className="text-[10px] uppercase text-slate-500">{m.label}</p>
                  <p className="font-mono-tabular font-bold text-slate-900 dark:text-slate-100">{m.value}</p>
                </div>
              ))}
            </div>

            <div className="space-y-2.5 border-t border-slate-200 dark:border-slate-800 pt-3">
              <p className="font-semibold text-[11px] uppercase text-slate-500">Live Parameters</p>
              {activeConfig.parameters.map((param) => {
                const val = paramValues[param.key] ?? param.value;
                return (
                  <label key={param.key} className="block space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-medium text-slate-700 dark:text-slate-300">{param.label}</span>
                      <span className="font-mono-tabular text-blue-600 dark:text-sky-400">
                        {val} {param.unit}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={param.min}
                      max={param.max}
                      step={param.step}
                      value={val}
                      onChange={(e) =>
                        setParamValues((prev) => ({ ...prev, [param.key]: Number(e.target.value) }))
                      }
                      className="w-full accent-blue-600"
                    />
                  </label>
                );
              })}
            </div>

            {activeCheckpoints.length > 0 && (
              <div className="rounded-lg border border-sky-500/30 bg-sky-500/5 p-3 space-y-1.5">
                <p className="font-mono-tabular text-[10px] font-bold uppercase text-sky-600 dark:text-sky-400">
                  Concept Checkpoint
                </p>
                {activeCheckpoints.map((cp) => (
                  <div key={cp.stepIndex} className="space-y-1">
                    <p className="font-semibold text-slate-900 dark:text-slate-100">{cp.question}</p>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300">{cp.expectedInsight}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {scenes.length > 0 && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-4 space-y-2.5">
          <p className="text-xs font-bold uppercase text-slate-500">Saved Holodeck Scenes ({scenes.length})</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
            {scenes.slice(0, 6).map((sc) => (
              <button
                key={sc.id}
                type="button"
                onClick={() => {
                  setActiveSceneId(sc.id);
                  setActiveConfig(sc.sceneConfig);
                }}
                className={`rounded-lg border p-3 text-left transition-colors ${
                  activeSceneId === sc.id
                    ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/30'
                    : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">{sc.title}</span>
                  <span className="font-mono-tabular text-[10px] text-slate-400">{sc.presetId}</span>
                </div>
                <p className="text-[11px] text-slate-500 truncate mt-0.5">{sc.prompt}</p>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
