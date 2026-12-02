import { AlertTriangle, CheckCircle2, Cpu } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  DEFAULT_ROBOTICS_OBSTACLES,
  type ArmJointConfig,
  type ArmKinematicsResult,
  type LidarRayReading,
} from '../../lib/omniverseRoboticsAndTwins';

interface OmniverseRoboticsViewportProps {
  angles: ArmJointConfig;
  fk: ArmKinematicsResult;
  lidar: LidarRayReading[];
  performanceProfile: 'cinematic' | 'balanced' | 'performance';
}

export function OmniverseRoboticsViewport({
  angles,
  fk,
  lidar,
  performanceProfile,
}: OmniverseRoboticsViewportProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);

  const dataRef = useRef({ angles, fk, lidar });
  dataRef.current = { angles, fk, lidar };

  const rebuildRef = useRef<(() => void) | null>(null);
  const use2d = webglFailed || performanceProfile === 'performance';

  useEffect(() => {
    if (use2d) return;
    const container = hostRef.current;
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
      renderer = new THREE.WebGLRenderer({ antialias: !isSoftwareGl, powerPreference: 'high-performance' });
    } catch {
      setWebglFailed(true);
      return;
    }

    const w = container.clientWidth || 520;
    const h = container.clientHeight || 300;
    renderer.setSize(w, h);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 1.5));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;

    container.replaceChildren();
    container.appendChild(renderer.domElement);

    const onContextLost = (ev: Event) => {
      ev.preventDefault();
      setWebglFailed(true);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x070c17);
    scene.fog = new THREE.FogExp2(0x070c17, 0.03);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(46, w / h, 0.1, 60);
    camera.position.set(2.8, 2.7, 4.2);
    camera.lookAt(0, 0.9, 0);

    const hemi = new THREE.HemisphereLight(0x93c5fd, 0x0f172a, 0.9);
    const keyLight = new THREE.DirectionalLight(0xfff1dc, 1.5);
    keyLight.position.set(4, 7, 5);
    scene.add(hemi, keyLight);

    const floorGeo = new THREE.PlaneGeometry(14, 14);
    const floorMat = new THREE.MeshStandardMaterial({ color: 0x0b1222, roughness: 0.85, metalness: 0.2 });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.02;
    scene.add(floor);
    scene.add(new THREE.GridHelper(10, 10, 0x1e3a8a, 0x172554));

    const dynamicGroup = new THREE.Group();
    scene.add(dynamicGroup);

    const disposables = { geometries: [] as THREE.BufferGeometry[], materials: [] as THREE.Material[] };
    const clearDynamic = () => {
      while (dynamicGroup.children.length > 0) dynamicGroup.remove(dynamicGroup.children[0]);
      disposables.geometries.forEach((g) => g.dispose());
      disposables.materials.forEach((m) => m.dispose());
      disposables.geometries = [];
      disposables.materials = [];
    };

    const addSeg = (pA: { x: number; y: number; z: number }, pB: { x: number; y: number; z: number }, radius: number, mat: THREE.Material) => {
      const va = new THREE.Vector3(pA.x, pA.y, pA.z);
      const vb = new THREE.Vector3(pB.x, pB.y, pB.z);
      const dir = vb.clone().sub(va);
      const len = dir.length();
      if (len < 0.01) return;
      const geo = new THREE.CylinderGeometry(radius, radius * 1.08, len, 14);
      disposables.geometries.push(geo);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.copy(va.clone().add(vb).multiplyScalar(0.5));
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
      dynamicGroup.add(mesh);
    };

    const rebuildArmAndLidar = () => {
      clearDynamic();
      const { fk: k, lidar: rays } = dataRef.current;

      const armMat = new THREE.MeshStandardMaterial({
        color: k.safeWorkspace ? 0x38bdf8 : 0xef4444,
        metalness: 0.72,
        roughness: 0.26,
      });
      const jointMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, metalness: 0.85, roughness: 0.2 });
      const obsMat = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.4, roughness: 0.65 });
      const obsHitMat = new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0x991b1b, emissiveIntensity: 0.4, roughness: 0.4 });
      const lidarMat = new THREE.LineBasicMaterial({ color: 0x10b981, transparent: true, opacity: 0.65 });
      disposables.materials.push(armMat, jointMat, obsMat, obsHitMat, lidarMat);

      // Base turntable
      const baseGeo = new THREE.CylinderGeometry(0.42, 0.52, 0.16, 20);
      disposables.geometries.push(baseGeo);
      const baseMesh = new THREE.Mesh(baseGeo, jointMat);
      baseMesh.position.y = 0.08;
      dynamicGroup.add(baseMesh);

      // Arm links
      addSeg(k.joints.base, k.joints.shoulder, 0.1, armMat);
      addSeg(k.joints.shoulder, k.joints.elbow, 0.085, armMat);
      addSeg(k.joints.elbow, k.joints.wrist, 0.07, armMat);
      addSeg(k.joints.wrist, k.joints.endEffector, 0.045, jointMat);

      // Joint knuckles
      const knGeo = new THREE.SphereGeometry(0.11, 14, 12);
      disposables.geometries.push(knGeo);
      [k.joints.shoulder, k.joints.elbow, k.joints.wrist, k.joints.endEffector].forEach((pt) => {
        const jMesh = new THREE.Mesh(knGeo, jointMat);
        jMesh.position.set(pt.x, pt.y, pt.z);
        dynamicGroup.add(jMesh);
      });

      // Obstacles
      for (const obs of DEFAULT_ROBOTICS_OBSTACLES) {
        const isHit = k.collidingObstacles.includes(obs.id);
        const oGeo = new THREE.CylinderGeometry(obs.radiusM, obs.radiusM, obs.heightM, 18);
        disposables.geometries.push(oGeo);
        const oMesh = new THREE.Mesh(oGeo, isHit ? obsHitMat : obsMat);
        oMesh.position.set(obs.x, obs.heightM / 2, obs.z);
        dynamicGroup.add(oMesh);
      }

      // LiDAR scan fan lines
      const lidarPoints: THREE.Vector3[] = [];
      for (const r of rays) {
        lidarPoints.push(new THREE.Vector3(0, 0.55, 0), new THREE.Vector3(r.hitPoint.x, 0.55, r.hitPoint.z));
      }
      const lidarGeo = new THREE.BufferGeometry().setFromPoints(lidarPoints);
      disposables.geometries.push(lidarGeo);
      dynamicGroup.add(new THREE.LineSegments(lidarGeo, lidarMat));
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
        const st = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (st === gl.UNSIGNALED) {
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
        renderer.render(scene, camera);
        const done = () => {
          renderBusy = false;
          if (renderDirty && !disposed) requestRender();
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    };

    rebuildRef.current = () => {
      rebuildArmAndLidar();
      requestRender();
    };
    rebuildArmAndLidar();
    requestRender();

    const onResize = () => {
      if (!container || disposed) return;
      const nw = container.clientWidth || 520;
      const nh = container.clientHeight || 300;
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
      requestRender();
    };
    window.addEventListener('resize', onResize);

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      clearDynamic();
      floorGeo.dispose();
      floorMat.dispose();
      envTarget.dispose();
      renderer.dispose();
      rebuildRef.current = null;
    };
  }, [use2d]);

  useEffect(() => {
    rebuildRef.current?.();
  }, [angles, fk, lidar]);

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-[#070C17] overflow-hidden">
      <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-800/80 bg-slate-950">
        <div className="flex items-center gap-2">
          <Cpu className="w-4 h-4 text-sky-400" />
          <span className="text-xs font-bold text-slate-100">4-DOF Manipulator &amp; 360° LiDAR Bay</span>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
            fk.safeWorkspace ? 'text-emerald-400' : 'text-red-400'
          }`}
        >
          {fk.safeWorkspace ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertTriangle className="w-3.5 h-3.5" />}
          <span>{fk.safeWorkspace ? `Clearance ${fk.minClearanceM}m` : `Collision: ${fk.collidingObstacles.join(', ')}`}</span>
        </span>
      </div>

      {use2d ? (
        <div className="h-[280px] p-4 flex flex-col justify-between text-slate-200 bg-[#070C17]">
          <p className="text-xs text-slate-400">2D Top-Down Kinematic Projection (Performance / Fallback Mode)</p>
          <div className="grid grid-cols-2 gap-3 text-xs font-mono-tabular">
            <div className="rounded-lg border border-slate-800 bg-slate-900 p-3">
              <p className="text-slate-400">End Effector (X, Y, Z)</p>
              <p className="mt-1 text-sm font-bold text-sky-300">
                ({fk.joints.endEffector.x}, {fk.joints.endEffector.y}, {fk.joints.endEffector.z}) m
              </p>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-900 p-3">
              <p className="text-slate-400">Reach &amp; Min Clearance</p>
              <p className="mt-1 text-sm font-bold text-emerald-300">
                {fk.reachM} m · {fk.minClearanceM} m
              </p>
            </div>
          </div>
          <p className="text-[11px] text-slate-400">
            LiDAR hits detected on {lidar.filter((r) => r.hitObstacleId !== null).length}/{lidar.length} perimeter rays.
          </p>
        </div>
      ) : (
        <div ref={hostRef} data-testid="omniverse-robotics-3d-canvas" className="h-[280px] w-full" />
      )}
    </div>
  );
}
