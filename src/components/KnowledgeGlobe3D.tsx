import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

interface KnowledgeGlobe3DProps {
  reducedMotion: boolean;
  onSelectDomain?: (category: string) => void;
}

const DOMAIN_CLUSTERS = [
  { label: 'Computer Science', color: '#38BDF8', lat: 0.45, lon: 0.3 },
  { label: 'Physics', color: '#818CF8', lat: -0.35, lon: 1.8 },
  { label: 'Mathematics', color: '#60A5FA', lat: 0.65, lon: 3.4 },
  { label: 'Cybersecurity', color: '#A78BFA', lat: -0.45, lon: 4.9 },
];

export function KnowledgeGlobe3D({ reducedMotion, onSelectDomain }: KnowledgeGlobe3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const reducedMotionRef = useRef(reducedMotion);
  reducedMotionRef.current = reducedMotion;
  const [preset, setPreset] = useState<'orbit' | 'polar' | 'close'>('orbit');
  const presetTriggerRef = useRef<((p: 'orbit' | 'polar' | 'close') => void) | null>(null);

  useEffect(() => {
    const container = mountRef.current;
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

    const width = container.clientWidth || 640;
    const height = container.clientHeight || 420;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#070C18');
    scene.fog = new THREE.FogExp2('#070C18', 0.045);

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
    camera.position.set(0, 1.3, 6.2);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.shadowMap.enabled = false;

    container.replaceChildren();
    container.appendChild(renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    // Warm key + cool sky/ground fill
    const hemi = new THREE.HemisphereLight(0x93c5fd, 0x0f172a, 0.85);
    scene.add(hemi);
    const keyLight = new THREE.DirectionalLight(0xfff1e0, 1.8);
    keyLight.position.set(4, 6, 5);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0x6366f1, 1.1);
    rimLight.position.set(-5, -2, -4);
    scene.add(rimLight);

    // Composite Knowledge Core Group (multi-part assembly)
    const globeGroup = new THREE.Group();
    scene.add(globeGroup);

    // 1. Inner crystalline icosahedron core
    const coreGeo = new THREE.IcosahedronGeometry(1.15, 1);
    const coreMat = new THREE.MeshPhysicalMaterial({
      color: 0x1e3a8a,
      metalness: 0.72,
      roughness: 0.22,
      clearcoat: 0.8,
      clearcoatRoughness: 0.15,
    });
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    globeGroup.add(coreMesh);

    // 2. Geodesic wireframe lattice
    const latticeGeo = new THREE.IcosahedronGeometry(1.42, 2);
    const latticeMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      wireframe: true,
      transparent: true,
      opacity: 0.35,
      roughness: 0.3,
      metalness: 0.6,
    });
    const latticeMesh = new THREE.Mesh(latticeGeo, latticeMat);
    globeGroup.add(latticeMesh);

    // 3. Precision tilted orbital rings
    const ringGeo1 = new THREE.TorusGeometry(2.05, 0.025, 16, 96);
    const ringMat1 = new THREE.MeshStandardMaterial({
      color: 0x60a5fa,
      metalness: 0.88,
      roughness: 0.18,
    });
    const ring1 = new THREE.Mesh(ringGeo1, ringMat1);
    ring1.rotation.x = Math.PI * 0.38;
    ring1.rotation.y = Math.PI * 0.12;
    globeGroup.add(ring1);

    const ringGeo2 = new THREE.TorusGeometry(2.38, 0.018, 16, 96);
    const ringMat2 = new THREE.MeshStandardMaterial({
      color: 0x818cf8,
      metalness: 0.85,
      roughness: 0.25,
    });
    const ring2 = new THREE.Mesh(ringGeo2, ringMat2);
    ring2.rotation.x = -Math.PI * 0.28;
    ring2.rotation.z = Math.PI * 0.22;
    globeGroup.add(ring2);

    // 4. Instanced surface knowledge nodes
    const nodeCount = 64;
    const nodeGeo = new THREE.OctahedronGeometry(0.055, 0);
    const nodeMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0x1d4ed8,
      emissiveIntensity: 0.6,
      roughness: 0.25,
      metalness: 0.7,
    });
    const instancedNodes = new THREE.InstancedMesh(nodeGeo, nodeMat, nodeCount);
    const dummy = new THREE.Object3D();
    const colorHelper = new THREE.Color();

    for (let i = 0; i < nodeCount; i++) {
      const phi = Math.acos(1 - (2 * (i + 0.5)) / nodeCount);
      const theta = Math.PI * (1 + Math.sqrt(5)) * i;
      const r = 1.56 + (i % 3) * 0.12;
      dummy.position.set(
        r * Math.sin(phi) * Math.cos(theta),
        r * Math.cos(phi),
        r * Math.sin(phi) * Math.sin(theta),
      );
      const scale = 0.85 + (i % 5) * 0.12;
      dummy.scale.setScalar(scale);
      dummy.updateMatrix();
      instancedNodes.setMatrixAt(i, dummy.matrix);
      colorHelper.setHex(i % 2 === 0 ? 0x38bdf8 : 0x818cf8);
      instancedNodes.setColorAt(i, colorHelper);
    }
    instancedNodes.computeBoundingSphere();
    globeGroup.add(instancedNodes);

    // 5. Subtle background starfield
    const starCount = 180;
    const starPositions = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const theta = (i * 2.39996) % (Math.PI * 2);
      const radius = 5.5 + (i % 7) * 1.1;
      const y = ((i % 19) - 9) * 0.65;
      starPositions[i * 3] = Math.cos(theta) * radius;
      starPositions[i * 3 + 1] = y;
      starPositions[i * 3 + 2] = Math.sin(theta) * radius;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    const starMat = new THREE.PointsMaterial({ color: 0x94a3b8, size: 0.045, transparent: true, opacity: 0.7 });
    const stars = new THREE.Points(starGeo, starMat);
    scene.add(stars);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enablePan = false;
    controls.enableZoom = true;
    controls.minDistance = 3.8;
    controls.maxDistance = 9.0;
    controls.enableDamping = !isSoftwareGl;

    const targetCamPos = new THREE.Vector3(0, 1.3, 6.2);
    let transitioning = false;

    controls.addEventListener('start', () => {
      transitioning = false;
    });

    presetTriggerRef.current = (p) => {
      if (p === 'orbit') targetCamPos.set(0, 1.3, 6.2);
      if (p === 'polar') targetCamPos.set(0, 5.2, 2.6);
      if (p === 'close') targetCamPos.set(2.4, 0.9, 3.6);
      transitioning = true;
      requestRender();
    };

    let frameId = 0;
    let disposed = false;
    let renderBusy = false;
    let renderDirty = false;
    let lastTime = performance.now();

    function afterDraw(cb: () => void) {
      if (disposed) return;
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function requestRender() {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (disposed) return;
        renderDirty = false;
        if (transitioning) {
          camera.position.lerp(targetCamPos, 0.14);
          if (camera.position.distanceTo(targetCamPos) < 0.04) {
            camera.position.copy(targetCamPos);
            transitioning = false;
          } else {
            renderDirty = true;
          }
        }
        controls.update();
        renderer.render(scene, camera);
        const done = () => {
          renderBusy = false;
          if (renderDirty && !disposed) requestRender();
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    }

    controls.addEventListener('change', requestRender);

    function tick() {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.1, (now - lastTime) / 1000);
      lastTime = now;

      if (!reducedMotionRef.current) {
        globeGroup.rotation.y += dt * 0.22;
        ring1.rotation.z += dt * 0.18;
        ring2.rotation.y -= dt * 0.14;
      }

      if (transitioning) {
        camera.position.lerp(targetCamPos, 1 - Math.exp(-6 * dt));
        if (camera.position.distanceTo(targetCamPos) < 0.03) {
          camera.position.copy(targetCamPos);
          transitioning = false;
        }
      }

      controls.update();
      renderer.render(scene, camera);

      if (!reducedMotionRef.current) {
        if (isSoftwareGl) afterDraw(tick);
        else frameId = requestAnimationFrame(tick);
      }
    }

    const handleResize = () => {
      if (!container || disposed) return;
      const w = container.clientWidth || 640;
      const h = container.clientHeight || 420;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    };
    window.addEventListener('resize', handleResize);

    if (reducedMotionRef.current) {
      requestRender();
    } else {
      tick();
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', handleResize);
      controls.dispose();
      coreGeo.dispose();
      coreMat.dispose();
      latticeGeo.dispose();
      latticeMat.dispose();
      ringGeo1.dispose();
      ringMat1.dispose();
      ringGeo2.dispose();
      ringMat2.dispose();
      nodeGeo.dispose();
      nodeMat.dispose();
      starGeo.dispose();
      starMat.dispose();
      renderer.dispose();
    };
  }, [reducedMotion]);

  return (
    <div className="relative h-[380px] sm:h-[440px] w-full overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-[#070C18]">
      <div
        ref={mountRef}
        data-testid="knowledge-globe-canvas"
        aria-label="Interactive 3D Knowledge Globe"
        className="h-full w-full"
      />

      {/* Minimal Collapsible Bottom Dock — Zero backdrop-blur over WebGL */}
      <div className="absolute bottom-3 inset-x-3 mx-auto w-fit max-w-[calc(100%-1.5rem)] flex flex-wrap items-center justify-center gap-x-2 gap-y-1 rounded-lg border border-slate-700/70 bg-[#0B1120]/90 px-2.5 py-1.5 text-xs text-slate-200">
        <div className="flex items-center gap-1 pr-2 border-r border-slate-700">
          {(['orbit', 'polar', 'close'] as const).map((view) => (
            <button
              key={view}
              type="button"
              onClick={() => {
                setPreset(view);
                presetTriggerRef.current?.(view);
              }}
              className={`px-2 py-1 rounded text-[11px] font-medium capitalize transition-colors whitespace-nowrap ${
                preset === view ? 'bg-blue-600 text-white' : 'text-slate-300 hover:text-white'
              }`}
            >
              {view}
            </button>
          ))}
        </div>
        <div className="hidden sm:flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1">
          {DOMAIN_CLUSTERS.map((d) => (
            <button
              key={d.label}
              type="button"
              onClick={() => onSelectDomain?.(d.label)}
              className="text-[11px] text-slate-300 hover:text-sky-300 transition-colors whitespace-nowrap"
            >
              {d.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
