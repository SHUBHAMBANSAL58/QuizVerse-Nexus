import { Download, Edit3, Network, Search, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { MemoryPalaceEdge, MemoryPalaceNode } from '../../lib/titanEngines';
import { apiFetch } from '../../utils/api';

export interface MemoryPalacePayload {
  graph: {
    nodes: MemoryPalaceNode[];
    edges: MemoryPalaceEdge[];
  };
  memories: Array<{
    id: string;
    memoryType: string;
    topic: string;
    content: string;
    updatedAt: string;
  }>;
  studyPlans: Array<{ id: string; title: string }>;
}

interface TitanMemoryPalacePanelProps {
  initialData: MemoryPalacePayload | null;
  onChanged?: () => void;
  onExportJson?: () => void;
}

export function TitanMemoryPalacePanel({
  initialData,
  onChanged,
  onExportJson,
}: TitanMemoryPalacePanelProps) {
  const [data, setData] = useState<MemoryPalacePayload | null>(initialData);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedNode, setSelectedNode] = useState<MemoryPalaceNode | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTopic, setEditTopic] = useState('');
  const [editContent, setEditContent] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  const canvasHostRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setData(initialData);
    if (!selectedNode && initialData?.graph.nodes[0]) {
      setSelectedNode(initialData.graph.nodes[0]);
    }
  }, [initialData]);

  const filteredMemories = useMemo(() => {
    const all = data?.memories || [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return all;
    return all.filter((m) => m.topic.toLowerCase().includes(q) || m.content.toLowerCase().includes(q));
  }, [data, searchQuery]);

  // 3D Raycasted Spatial Knowledge & Memory Graph
  useEffect(() => {
    const container = canvasHostRef.current;
    if (!container || !data || data.graph.nodes.length === 0) return;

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
      return;
    }

    const w = container.clientWidth || 620;
    const h = container.clientHeight || 320;
    renderer.setSize(w, h);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    container.replaceChildren();
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#070C18');

    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.dispose();

    const camera = new THREE.PerspectiveCamera(45, w / h, 0.1, 100);
    camera.position.set(0, 5.2, 8.6);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.update();

    const grid = new THREE.GridHelper(14, 18, 0x1e293b, 0x0f172a);
    grid.position.y = -1.4;
    scene.add(grid);

    const hemi = new THREE.HemisphereLight(0x93c5fd, 0x0f172a, 0.8);
    scene.add(hemi);
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.4);
    keyLight.position.set(4, 6, 5);
    scene.add(keyLight);

    const sphereGeo = new THREE.SphereGeometry(0.32, 22, 16);
    const boxGeo = new THREE.BoxGeometry(0.45, 0.45, 0.45);
    const cylGeo = new THREE.CylinderGeometry(0.24, 0.3, 0.72, 16);

    const pickables: THREE.Mesh[] = [];
    const mats: THREE.Material[] = [];
    const geos: THREE.BufferGeometry[] = [];
    const posLookup = new Map<string, THREE.Vector3>();

    // Central TITAN Memory Hub & Orbital Ring
    const hubGeo = new THREE.OctahedronGeometry(0.42, 0);
    const hubMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      metalness: 0.72,
      roughness: 0.22,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.35,
    });
    geos.push(hubGeo);
    mats.push(hubMat);
    const hubMesh = new THREE.Mesh(hubGeo, hubMat);
    hubMesh.position.set(0, 0.2, 0);
    scene.add(hubMesh);

    const orbitRingGeo = new THREE.RingGeometry(3.18, 3.22, 72);
    const orbitRingMat = new THREE.MeshBasicMaterial({
      color: 0x1e293b,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.75,
    });
    geos.push(orbitRingGeo);
    mats.push(orbitRingMat);
    const orbitRing = new THREE.Mesh(orbitRingGeo, orbitRingMat);
    orbitRing.rotation.x = Math.PI / 2;
    orbitRing.position.y = -0.35;
    scene.add(orbitRing);

    const hubOrigin = new THREE.Vector3(0, 0.2, 0);
    for (const node of data.graph.nodes) {
      const geo = node.category === 'subject' ? cylGeo : node.category === 'memory' ? sphereGeo : boxGeo;
      const mat = new THREE.MeshStandardMaterial({
        color: node.color,
        metalness: 0.48,
        roughness: 0.24,
        emissive: selectedNode?.id === node.id ? node.color : '#000000',
        emissiveIntensity: selectedNode?.id === node.id ? 0.45 : 0,
      });
      mats.push(mat);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(node.x, node.y, node.z);
      mesh.userData = { node };
      scene.add(mesh);
      pickables.push(mesh);
      const nodePos = new THREE.Vector3(node.x, node.y, node.z);
      posLookup.set(node.id, nodePos);

      // Connect top-level nodes cleanly to central TITAN anchor
      if (node.category === 'subject' || node.category === 'plan') {
        const spokeGeo = new THREE.BufferGeometry().setFromPoints([hubOrigin, nodePos]);
        const spokeMat = new THREE.LineBasicMaterial({ color: 0x1e3a5f, transparent: true, opacity: 0.6 });
        geos.push(spokeGeo);
        mats.push(spokeMat);
        scene.add(new THREE.Line(spokeGeo, spokeMat));
      }
    }

    for (const edge of data.graph.edges) {
      const a = posLookup.get(edge.fromId);
      const b = posLookup.get(edge.toId);
      if (!a || !b) continue;
      const lg = new THREE.BufferGeometry().setFromPoints([a, b]);
      const lm = new THREE.LineBasicMaterial({ color: 0x334155 });
      geos.push(lg);
      mats.push(lm);
      scene.add(new THREE.Line(lg, lm));
    }

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();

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

    const handleClick = (ev: MouseEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(pickables, false);
      if (hits.length > 0 && hits[0].object.userData?.node) {
        setSelectedNode(hits[0].object.userData.node as MemoryPalaceNode);
      }
    };

    renderer.domElement.addEventListener('click', handleClick);
    controls.addEventListener('change', requestRender);
    const onResize = () => {
      if (!container || disposed) return;
      const nw = container.clientWidth || 620;
      const nh = container.clientHeight || 320;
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
      renderer.domElement.removeEventListener('click', handleClick);
      controls.removeEventListener('change', requestRender);
      controls.dispose();
      envTarget.dispose();
      pmrem.dispose();
      sphereGeo.dispose();
      boxGeo.dispose();
      cylGeo.dispose();
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
      renderer.dispose();
    };
  }, [data, selectedNode?.id]);

  const handleSaveEdit = async (memoryId: string) => {
    try {
      const res = await apiFetch<{ memory: { id: string; topic: string; content: string; updatedAt: string } }>(
        `/api/nexus-prime/memory/${memoryId}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ topic: editTopic, content: editContent }),
        },
      );
      setData((prev) =>
        prev
          ? {
              ...prev,
              memories: prev.memories.map((m) =>
                m.id === memoryId ? { ...m, topic: res.memory.topic, content: res.memory.content } : m,
              ),
            }
          : prev,
      );
      setEditingId(null);
      setStatusMsg('Persistent memory updated cleanly.');
      onChanged?.();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Unable to update memory.');
    }
  };

  const handleDeleteMemory = async (memoryId: string) => {
    try {
      await apiFetch(`/api/nexus-prime/memory/${memoryId}`, { method: 'DELETE' });
      setData((prev) =>
        prev ? { ...prev, memories: prev.memories.filter((m) => m.id !== memoryId) } : prev,
      );
      setStatusMsg('Persistent memory deleted.');
      onChanged?.();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Unable to delete memory.');
    }
  };

  return (
    <div data-testid="titan-memory-palace-panel" className="space-y-5">
      {/* 3D Memory Palace Graph */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 px-4 py-3">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Network className="w-4 h-4 text-blue-600" />
              TITAN Memory Palace · 3D Knowledge Graph
            </h2>
            <p className="text-xs text-slate-500">
              Click any 3D pillar or memory node to inspect mastery, relationships, and study notes. Drag to orbit.
            </p>
          </div>
          {onExportJson && (
            <button
              type="button"
              onClick={onExportJson}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Download className="w-3.5 h-3.5" />
              Export JSON
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12">
          <div className="lg:col-span-8 bg-[#070C18] min-h-[320px]">
            <div ref={canvasHostRef} className="h-[320px] w-full" aria-label="3D TITAN Memory Palace Graph" />
          </div>

          <div className="lg:col-span-4 border-t lg:border-t-0 lg:border-l border-slate-200 dark:border-slate-800 p-4 space-y-3 text-xs">
            <p className="font-mono-tabular text-[10px] font-bold uppercase text-slate-500">Selected Spatial Node</p>
            {selectedNode ? (
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-1.5">
                <span className="font-mono-tabular text-[10px] uppercase text-blue-600 dark:text-sky-400">
                  {selectedNode.category}
                </span>
                <p className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                  {selectedNode.label}
                </p>
                <p className="text-slate-600 dark:text-slate-300">{selectedNode.subtitle}</p>
                <p className="font-mono-tabular text-[11px] text-emerald-600 dark:text-emerald-400">
                  Mastery Index: {selectedNode.masteryPct}%
                </p>
              </div>
            ) : (
              <p className="text-slate-500">Click any node in the 3D scene or choose below.</p>
            )}

            <div className="space-y-1.5 max-h-44 overflow-y-auto">
              {(data?.graph.nodes || []).slice(0, 10).map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => setSelectedNode(n)}
                  className={`w-full flex items-center justify-between rounded border px-2.5 py-1.5 text-[11px] ${
                    selectedNode?.id === n.id
                      ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/30 text-blue-700 dark:text-sky-300'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <span className="truncate font-medium">{n.label}</span>
                  <span className="font-mono-tabular text-[10px] text-slate-400">{n.masteryPct}%</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Searchable Editable Persistent Memories */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
              User-Approved Persistent Memory Notes ({filteredMemories.length})
            </h3>
            <p className="text-xs text-slate-500">
              Search, edit, or delete persisted learning memories at any time.
            </p>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter memories..."
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 pl-8 pr-3 py-1.5 text-xs"
            />
          </div>
        </div>

        {statusMsg && <p className="text-xs text-emerald-600 dark:text-emerald-400">{statusMsg}</p>}

        {filteredMemories.length === 0 ? (
          <p className="text-xs text-slate-500">
            No approved memory entries match your query yet. Save highlights from any assistant message or Preferences.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            {filteredMemories.map((mem) => (
              <div
                key={mem.id}
                className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5 space-y-2"
              >
                {editingId === mem.id ? (
                  <div className="space-y-2">
                    <input
                      type="text"
                      value={editTopic}
                      onChange={(e) => setEditTopic(e.target.value)}
                      className="w-full rounded border border-blue-500 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs font-semibold"
                    />
                    <textarea
                      rows={2}
                      value={editContent}
                      onChange={(e) => setEditContent(e.target.value)}
                      className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-2 text-xs"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => void handleSaveEdit(mem.id)}
                        className="rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white"
                      >
                        Save Changes
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="rounded border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-[11px]"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="font-mono-tabular text-[10px] uppercase text-blue-600 dark:text-sky-400">
                          {mem.memoryType}
                        </span>
                        <h4 className="font-semibold text-slate-900 dark:text-slate-100">{mem.topic}</h4>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(mem.id);
                            setEditTopic(mem.topic);
                            setEditContent(mem.content);
                          }}
                          className="p-1 text-slate-400 hover:text-blue-600"
                          aria-label={`Edit ${mem.topic}`}
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteMemory(mem.id)}
                          className="p-1 text-slate-400 hover:text-red-500"
                          aria-label={`Delete ${mem.topic}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <p className="text-slate-600 dark:text-slate-300 leading-relaxed">{mem.content}</p>
                  </>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
