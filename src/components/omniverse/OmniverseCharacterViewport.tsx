import { MessageSquare, Sparkles, UserCheck } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type {
  AvatarExpression,
  OmniverseCharacterSpec,
} from '../../lib/omniverseCharactersAndVisualProg';

interface OmniverseCharacterViewportProps {
  character: OmniverseCharacterSpec;
  expression: AvatarExpression;
  speaking: boolean;
  performanceProfile: 'cinematic' | 'balanced' | 'performance';
}

export function OmniverseCharacterViewport({
  character,
  expression,
  speaking,
  performanceProfile,
}: OmniverseCharacterViewportProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);

  const stateRef = useRef({ character, expression, speaking });
  stateRef.current = { character, expression, speaking };

  const triggerRenderRef = useRef<(() => void) | null>(null);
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

    const w = container.clientWidth || 320;
    const h = container.clientHeight || 260;
    renderer.setSize(w, h);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 1.5));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;

    container.replaceChildren();
    container.appendChild(renderer.domElement);

    const onContextLost = (ev: Event) => {
      ev.preventDefault();
      setWebglFailed(true);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x080d1a);
    scene.fog = new THREE.FogExp2(0x080d1a, 0.04);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTex.texture;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(40, w / h, 0.1, 40);
    camera.position.set(0, 1.55, 4.1);
    camera.lookAt(0, 1.15, 0);

    const hemi = new THREE.HemisphereLight(0x93c5fd, 0x0f172a, 0.9);
    const keyLight = new THREE.DirectionalLight(0xfff1dc, 1.5);
    keyLight.position.set(3, 5, 4);
    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.85);
    rimLight.position.set(-3, 3, -3);
    scene.add(hemi, keyLight, rimLight);

    // Articulated Composite Holographic Rig (8 distinct parts)
    const avatarGroup = new THREE.Group();
    scene.add(avatarGroup);

    const metalMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.85, roughness: 0.25 });
    const armorMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.55, roughness: 0.4 });
    const accentMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(stateRef.current.character.accentHex),
      emissive: new THREE.Color(stateRef.current.character.accentHex),
      emissiveIntensity: 0.55,
      metalness: 0.4,
      roughness: 0.2,
    });
    const eyeMat = new THREE.MeshStandardMaterial({
      color: 0xe0f2fe,
      emissive: new THREE.Color(0x38bdf8),
      emissiveIntensity: 0.9,
      roughness: 0.1,
    });

    const geometries: THREE.BufferGeometry[] = [];
    const regGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      geometries.push(g);
      return g;
    };

    // Base pedestal
    const pedestal = new THREE.Mesh(regGeo(new THREE.CylinderGeometry(0.85, 1.0, 0.16, 28)), metalMat);
    pedestal.position.y = 0.08;
    avatarGroup.add(pedestal);

    // Torso shoulder yoke
    const torso = new THREE.Mesh(regGeo(new THREE.CylinderGeometry(0.45, 0.62, 0.72, 24)), armorMat);
    torso.position.y = 0.56;
    avatarGroup.add(torso);

    // Chest crest
    const crest = new THREE.Mesh(regGeo(new THREE.OctahedronGeometry(0.18, 0)), accentMat);
    crest.position.set(0, 0.62, 0.46);
    avatarGroup.add(crest);

    // Shoulder emitters
    const shoulderGeo = regGeo(new THREE.SphereGeometry(0.16, 16, 14));
    const shL = new THREE.Mesh(shoulderGeo, metalMat);
    shL.position.set(-0.62, 0.76, 0);
    const shR = new THREE.Mesh(shoulderGeo, metalMat);
    shR.position.set(0.62, 0.76, 0);
    avatarGroup.add(shL, shR);

    // Articulated Head Group
    const headGroup = new THREE.Group();
    headGroup.position.set(0, 1.38, 0);
    avatarGroup.add(headGroup);

    const headShell = new THREE.Mesh(regGeo(new THREE.SphereGeometry(0.38, 24, 20)), metalMat);
    headGroup.add(headShell);

    const visorBand = new THREE.Mesh(regGeo(new THREE.BoxGeometry(0.58, 0.18, 0.24)), armorMat);
    visorBand.position.set(0, 0.04, 0.25);
    headGroup.add(visorBand);

    const eyeGeo = regGeo(new THREE.BoxGeometry(0.13, 0.055, 0.06));
    const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
    eyeL.position.set(-0.14, 0.05, 0.36);
    const eyeR = new THREE.Mesh(eyeGeo, eyeMat);
    eyeR.position.set(0.14, 0.05, 0.36);
    headGroup.add(eyeL, eyeR);

    // Viseme Mouth Bar
    const mouthMesh = new THREE.Mesh(regGeo(new THREE.BoxGeometry(0.24, 0.045, 0.06)), accentMat);
    mouthMesh.position.set(0, -0.14, 0.34);
    headGroup.add(mouthMesh);

    // Orbital Halo Ring
    const halo = new THREE.Mesh(regGeo(new THREE.TorusGeometry(0.88, 0.028, 10, 36)), accentMat);
    halo.position.set(0, 1.35, -0.12);
    halo.rotation.x = Math.PI * 0.18;
    avatarGroup.add(halo);

    let frameId = 0;
    let disposed = false;
    let renderBusy = false;
    let renderDirty = false;
    let phase = 0;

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

    const drawFrame = () => {
      const { character: ch, expression: exp, speaking: isSpeaking } = stateRef.current;
      accentMat.color.set(ch.accentHex);
      accentMat.emissive.set(ch.accentHex);
      eyeMat.emissive.set(exp === 'challenging' ? '#F59E0B' : exp === 'impressed' ? '#10B981' : ch.accentHex);

      phase += 0.25;
      headGroup.rotation.y = Math.sin(phase * 0.4) * 0.08;
      headGroup.rotation.x = exp === 'challenging' ? -0.07 : exp === 'impressed' ? 0.05 : 0;
      mouthMesh.scale.y = isSpeaking ? 1.8 + Math.abs(Math.sin(phase * 2.2)) * 1.4 : 1.0;
      halo.rotation.z += 0.06;

      renderer.render(scene, camera);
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
        drawFrame();
        const done = () => {
          renderBusy = false;
          if (renderDirty && !disposed) requestRender();
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    };

    triggerRenderRef.current = requestRender;
    requestRender();

    const onResize = () => {
      if (!container || disposed) return;
      const nw = container.clientWidth || 320;
      const nh = container.clientHeight || 260;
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
      geometries.forEach((g) => g.dispose());
      metalMat.dispose();
      armorMat.dispose();
      accentMat.dispose();
      eyeMat.dispose();
      envTex.dispose();
      renderer.dispose();
      triggerRenderRef.current = null;
    };
  }, [use2d]);

  useEffect(() => {
    triggerRenderRef.current?.();
  }, [character.id, expression, speaking]);

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-[#080D1A] overflow-hidden">
      <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-slate-800/80 bg-slate-950">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold truncate" style={{ color: character.accentHex }}>
            {character.title}
          </p>
          <p className="text-sm font-bold text-slate-100 truncate">{character.name}</p>
        </div>
        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-300 shrink-0">
          {speaking ? <MessageSquare className="w-3.5 h-3.5 text-sky-400" /> : <UserCheck className="w-3.5 h-3.5 text-emerald-400" />}
          <span>{expression}</span>
        </span>
      </div>

      {use2d ? (
        <div className="h-[240px] flex flex-col items-center justify-center p-4 text-center space-y-2 bg-slate-950">
          <div
            className="w-16 h-16 rounded-2xl border flex items-center justify-center"
            style={{ borderColor: character.accentHex, backgroundColor: '#0F172A' }}
          >
            <Sparkles className="w-7 h-7" style={{ color: character.accentHex }} />
          </div>
          <p className="text-xs font-semibold text-slate-100">{character.name} (2D Avatar Rig)</p>
          <p className="text-[11px] text-slate-400 max-w-xs">{character.personality}</p>
        </div>
      ) : (
        <div ref={hostRef} data-testid="omniverse-character-3d-canvas" className="h-[240px] w-full" />
      )}
    </div>
  );
}
