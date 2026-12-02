import { Eye, EyeOff, Layers } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  PERFORMANCE_PROFILE_CONFIG,
  type OmniverseWorldObject,
  type OmniverseWorldSchema,
  type VisualPerformanceProfile,
} from '../../lib/omniverseWorldEngine';
import { compileRealityScene } from '../../lib/realityCompiler';

interface OmniverseWorldViewportProps {
  world: OmniverseWorldSchema;
  selectedObjectId: string | null;
  performanceProfile: VisualPerformanceProfile;
  onSelectObject: (id: string) => void;
  onChangeProfile?: (profile: VisualPerformanceProfile) => void;
}

function buildCompositeWorldObjectGroup(
  obj: OmniverseWorldObject,
  isSelected: boolean,
  disposables: { geometries: THREE.BufferGeometry[]; materials: THREE.Material[] },
): THREE.Group {
  const group = new THREE.Group();
  group.name = obj.id;
  group.position.set(obj.visual.position[0], obj.visual.position[1], obj.visual.position[2]);
  group.rotation.set(obj.visual.rotation[0], obj.visual.rotation[1], obj.visual.rotation[2]);
  group.scale.set(obj.visual.scale[0], obj.visual.scale[1], obj.visual.scale[2]);
  group.userData.objectId = obj.id;

  const baseColor = new THREE.Color(obj.visual.color || '#38BDF8');
  const metalness = obj.visual.materialPreset === 'metallic' ? 0.78 : obj.visual.materialPreset === 'glass' ? 0.25 : 0.28;
  const roughness = obj.visual.materialPreset === 'metallic' ? 0.24 : obj.visual.materialPreset === 'glass' ? 0.14 : 0.62;

  const primaryMat = new THREE.MeshStandardMaterial({
    color: baseColor,
    metalness,
    roughness,
    emissive: obj.visual.materialPreset === 'emissive' || isSelected ? baseColor : new THREE.Color(0x000000),
    emissiveIntensity: isSelected ? 0.38 : obj.visual.materialPreset === 'emissive' ? 0.28 : 0,
    transparent: obj.visual.materialPreset === 'glass',
    opacity: obj.visual.materialPreset === 'glass' ? 0.72 : 1,
  });
  const chassisMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    metalness: 0.65,
    roughness: 0.45,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: isSelected ? 0xfbbf24 : 0xe2e8f0,
    metalness: 0.85,
    roughness: 0.2,
    emissive: isSelected ? new THREE.Color(0xf59e0b) : new THREE.Color(0x000000),
    emissiveIntensity: isSelected ? 0.45 : 0,
  });
  disposables.materials.push(primaryMat, chassisMat, accentMat);

  // 1. Grounded Pedestal Collar
  const pedestalGeo = new THREE.CylinderGeometry(0.62, 0.72, 0.14, 24);
  const pedestal = new THREE.Mesh(pedestalGeo, chassisMat);
  pedestal.position.y = -0.52;
  pedestal.userData.objectId = obj.id;
  disposables.geometries.push(pedestalGeo);
  group.add(pedestal);

  // 2. Primary Silhouette Geometry
  let primaryGeo: THREE.BufferGeometry;
  if (obj.visual.shape === 'sphere') {
    primaryGeo = new THREE.SphereGeometry(0.54, 24, 18);
  } else if (obj.visual.shape === 'cylinder') {
    primaryGeo = new THREE.CylinderGeometry(0.48, 0.48, 0.86, 24);
  } else if (obj.visual.shape === 'torus') {
    primaryGeo = new THREE.TorusGeometry(0.46, 0.15, 16, 28);
  } else if (obj.visual.shape === 'octahedron') {
    primaryGeo = new THREE.OctahedronGeometry(0.56, 0);
  } else {
    primaryGeo = new THREE.BoxGeometry(0.95, 0.74, 0.95);
  }
  const primaryMesh = new THREE.Mesh(primaryGeo, primaryMat);
  primaryMesh.userData.objectId = obj.id;
  disposables.geometries.push(primaryGeo);
  group.add(primaryMesh);

  // 3. Secondary Collar / Rib Trim
  const ringGeo = new THREE.TorusGeometry(0.64, 0.045, 10, 28);
  const ringMesh = new THREE.Mesh(ringGeo, accentMat);
  ringMesh.rotation.x = Math.PI / 2;
  ringMesh.position.y = -0.38;
  ringMesh.userData.objectId = obj.id;
  disposables.geometries.push(ringGeo);
  group.add(ringMesh);

  // 4. Cap Beacon / Status Fin
  const capGeo = new THREE.BoxGeometry(0.32, 0.1, 0.32);
  const capMesh = new THREE.Mesh(capGeo, accentMat);
  capMesh.position.y = 0.56;
  capMesh.userData.objectId = obj.id;
  disposables.geometries.push(capGeo);
  group.add(capMesh);

  return group;
}

export function OmniverseWorldViewport({
  world,
  selectedObjectId,
  performanceProfile,
  onSelectObject,
  onChangeProfile,
}: OmniverseWorldViewportProps) {
  const compileResult = useMemo(() => compileRealityScene(world), [world]);
  const safeWorld = compileResult.compiledWorld ?? world;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);
  const [hudOpen, setHudOpen] = useState(true);
  const onSelectRef = useRef(onSelectObject);
  onSelectRef.current = onSelectObject;

  const renderRef = useRef<{ requestRender: () => void; rebuildScene: () => void } | null>(null);
  const worldRef = useRef(safeWorld);
  worldRef.current = safeWorld;
  const selectedRef = useRef(selectedObjectId);
  selectedRef.current = selectedObjectId;
  const profileRef = useRef(performanceProfile);
  profileRef.current = performanceProfile;

  const use2dFallback = webglFailed || performanceProfile === 'performance' || !compileResult.ok;

  useEffect(() => {
    if (use2dFallback) return;
    const container = containerRef.current;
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
      const cfg = PERFORMANCE_PROFILE_CONFIG[profileRef.current];
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl && cfg.antialias,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    const width = container.clientWidth || 720;
    const height = container.clientHeight || 390;
    const cfg = PERFORMANCE_PROFILE_CONFIG[profileRef.current];
    renderer.setSize(width, height);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, cfg.pixelRatioCap));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.shadowMap.enabled = !isSoftwareGl && cfg.enableShadows;

    container.replaceChildren();
    container.appendChild(renderer.domElement);

    const onContextLost = (ev: Event) => {
      ev.preventDefault();
      setWebglFailed(true);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    const scene = new THREE.Scene();
    const bgHex = worldRef.current.environment.backgroundHex || '#060B16';
    scene.background = new THREE.Color(bgHex);
    scene.fog = new THREE.FogExp2(bgHex, worldRef.current.environment.fogDensity || 0.016);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(46, width / height, 0.1, 120);
    camera.position.set(
      worldRef.current.camera.position[0],
      worldRef.current.camera.position[1],
      worldRef.current.camera.position[2],
    );

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(
      worldRef.current.camera.target[0],
      worldRef.current.camera.target[1],
      worldRef.current.camera.target[2],
    );
    controls.enableDamping = !isSoftwareGl;
    controls.maxPolarAngle = Math.PI * 0.48;
    controls.minDistance = 4;
    controls.maxDistance = 26;

    // 3-Point Warm Key + Cool Hemisphere Fill + Rim Light
    const hemi = new THREE.HemisphereLight(
      0x93c5fd,
      0x0f172a,
      worldRef.current.environment.ambientIntensity || 0.85,
    );
    const keyLight = new THREE.DirectionalLight(
      0xfff4e0,
      worldRef.current.environment.keyLightIntensity || 1.45,
    );
    keyLight.position.set(7, 11, 6);
    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.7);
    rimLight.position.set(-7, 5, -6);
    scene.add(hemi, keyLight, rimLight);

    // Ground Floor + Disjoint Grid
    const floorGeo = new THREE.PlaneGeometry(36, 36);
    const floorMat = new THREE.MeshStandardMaterial({ color: 0x0b1222, metalness: 0.25, roughness: 0.85 });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.02;
    scene.add(floor);

    const grid = new THREE.GridHelper(24, 24, 0x1e3a8a, 0x172554);
    grid.position.y = 0;
    grid.visible = worldRef.current.environment.gridVisible;
    scene.add(grid);

    const dynamicRoot = new THREE.Group();
    scene.add(dynamicRoot);

    const disposables = {
      geometries: [] as THREE.BufferGeometry[],
      materials: [] as THREE.Material[],
    };
    const pickTargets: THREE.Object3D[] = [];

    const clearDynamic = () => {
      while (dynamicRoot.children.length > 0) {
        dynamicRoot.remove(dynamicRoot.children[0]);
      }
      pickTargets.length = 0;
      disposables.geometries.forEach((g) => g.dispose());
      disposables.materials.forEach((m) => m.dispose());
      disposables.geometries = [];
      disposables.materials = [];
    };

    const rebuildScene = () => {
      clearDynamic();
      const w = worldRef.current;
      const sel = selectedRef.current;
      const posMap = new Map<string, THREE.Vector3>();

      for (const obj of w.objects) {
        const grp = buildCompositeWorldObjectGroup(obj, obj.id === sel, disposables);
        dynamicRoot.add(grp);
        pickTargets.push(grp);
        posMap.set(obj.id, new THREE.Vector3(obj.visual.position[0], obj.visual.position[1], obj.visual.position[2]));
      }

      // Link tubes between connected entities
      for (const rel of w.relations) {
        const from = posMap.get(rel.fromId);
        const to = posMap.get(rel.toId);
        if (!from || !to) continue;
        const mid = from.clone().add(to).multiplyScalar(0.5);
        mid.y += 0.45;
        const curve = new THREE.QuadraticBezierCurve3(from, mid, to);
        const tubeGeo = new THREE.TubeGeometry(curve, 16, 0.035, 8, false);
        const tubeMat = new THREE.MeshStandardMaterial({
          color: rel.color || '#60A5FA',
          emissive: new THREE.Color(rel.color || '#60A5FA'),
          emissiveIntensity: 0.3,
          roughness: 0.35,
          metalness: 0.5,
        });
        disposables.geometries.push(tubeGeo);
        disposables.materials.push(tubeMat);
        dynamicRoot.add(new THREE.Mesh(tubeGeo, tubeMat));
      }
    };

    let frameId = 0;
    let disposed = false;
    let renderBusy = false;
    let renderDirty = false;

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const requestRender = () => {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (disposed) return;
        renderDirty = false;
        controls.update();
        renderer.render(scene, camera);
        const done = () => {
          renderBusy = false;
          if (renderDirty && !disposed) requestRender();
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    };

    renderRef.current = { requestRender, rebuildScene };
    rebuildScene();
    requestRender();

    const onControlsChange = () => requestRender();
    controls.addEventListener('change', onControlsChange);

    // Raycast selection
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const onPointerDown = (ev: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(pickTargets, true);
      if (hits.length > 0) {
        let cur: THREE.Object3D | null = hits[0].object;
        while (cur && !cur.userData.objectId) cur = cur.parent;
        if (cur?.userData.objectId) {
          onSelectRef.current(String(cur.userData.objectId));
        }
      }
    };
    renderer.domElement.addEventListener('pointerdown', onPointerDown);

    const onResize = () => {
      if (!container || disposed) return;
      const w = container.clientWidth || 720;
      const h = container.clientHeight || 390;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    };
    window.addEventListener('resize', onResize);

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', onResize);
      controls.removeEventListener('change', onControlsChange);
      controls.dispose();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      clearDynamic();
      floorGeo.dispose();
      floorMat.dispose();
      envTarget.dispose();
      renderer.dispose();
      renderRef.current = null;
    };
  }, [use2dFallback]);

  useEffect(() => {
    if (!use2dFallback && renderRef.current) {
      renderRef.current.rebuildScene();
      renderRef.current.requestRender();
    }
  }, [world, selectedObjectId, use2dFallback]);

  const selectedObj = world.objects.find((o) => o.id === selectedObjectId) || world.objects[0] || null;

  return (
    <div className="relative rounded-xl border border-slate-200 dark:border-slate-800 bg-[#060B16] overflow-hidden">
      <div className="flex items-center justify-between gap-3 border-b border-slate-800/80 px-4 py-2.5 bg-[#090F1E]">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-sky-400 truncate">{world.domain} · Schema v{world.schemaVersion}</p>
          <h3 className="text-sm font-bold text-slate-100 truncate">{world.title}</h3>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {onChangeProfile && (
            <div className="flex items-center gap-1 rounded-lg bg-slate-900 border border-slate-800 p-0.5">
              {(['cinematic', 'balanced', 'performance'] as VisualPerformanceProfile[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => onChangeProfile(p)}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
                    performanceProfile === p
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {PERFORMANCE_PROFILE_CONFIG[p].label}
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            onClick={() => setHudOpen((v) => !v)}
            aria-label={hudOpen ? 'Hide scene HUD overlay' : 'Show scene HUD overlay'}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-800 whitespace-nowrap"
          >
            {hudOpen ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            <span>{hudOpen ? 'Zen View' : 'Show HUD'}</span>
          </button>
        </div>
      </div>

      {!compileResult.ok ? (
        <div
          role="alert"
          data-testid="reality-compiler-blocked"
          className="h-[360px] w-full p-5 bg-[#090D18] text-xs text-red-300 space-y-2 overflow-y-auto"
        >
          <p className="font-semibold text-red-400">
            RealityCompiler rejected scene configuration before 3D engine initialization:
          </p>
          <ul className="list-disc pl-4 space-y-1">
            {compileResult.diagnostics.map((d, i) => (
              <li key={i} className="font-mono-tabular">
                [{d.path}] {d.message}
              </li>
            ))}
          </ul>
        </div>
      ) : use2dFallback ? (
        <div
          data-testid="omniverse-world-2d-fallback"
          className="h-[360px] w-full p-5 bg-[#070D1B] flex flex-col justify-between"
        >
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="inline-flex items-center gap-1.5 font-medium text-sky-300">
              <Layers className="w-4 h-4" />
              2D Schematic Topology ({performanceProfile === 'performance' ? 'Performance Profile' : 'WebGL Fallback'})
            </span>
            <span>{world.objects.length} interactive entities · {world.relations.length} links</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 my-auto py-4">
            {world.objects.map((obj) => (
              <button
                key={obj.id}
                type="button"
                onClick={() => onSelectObject(obj.id)}
                className={`text-left rounded-lg border p-3 transition-colors ${
                  obj.id === selectedObjectId
                    ? 'border-sky-400 bg-sky-950/50 text-white'
                    : 'border-slate-800 bg-slate-900/90 text-slate-200 hover:border-slate-600'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold truncate">{obj.name}</span>
                  <span
                    className="w-2.5 h-2.5 rounded-sm shrink-0"
                    style={{ backgroundColor: obj.visual.color }}
                  />
                </div>
                <p className="mt-1 text-[11px] text-slate-400 truncate">
                  {obj.type} · ({obj.visual.position.join(', ')})
                </p>
              </button>
            ))}
          </div>
          <p className="text-[11px] text-slate-400">
            Select any node above to inspect its properties, learning objective, and interaction triggers.
          </p>
        </div>
      ) : (
        <div className="relative h-[380px] w-full">
          <div
            ref={containerRef}
            data-testid="omniverse-world-3d-canvas"
            className="h-full w-full"
          />
          {hudOpen && selectedObj && (
            <div className="absolute bottom-3 left-1/2 -translate-x-1/2 w-[min(94%,740px)] rounded-xl border border-slate-700/90 bg-slate-950/92 px-4 py-2.5 text-slate-100">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-sky-400 truncate">
                    Selected: {selectedObj.name} · {selectedObj.type}
                  </p>
                  <p className="text-xs text-slate-300 line-clamp-1">{selectedObj.educationalExplanation}</p>
                </div>
                <span className="font-mono-tabular text-[11px] text-slate-400 shrink-0">
                  Pos [{selectedObj.visual.position.join(', ')}]
                </span>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
