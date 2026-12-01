import { List, Network } from 'lucide-react';
import { useEffect, useState } from 'react';
import { apiFetch } from '../utils/api';
import { NexusKnowledgeGalaxy, type GalaxyGraphNode } from './NexusKnowledgeGalaxy';

interface KnowledgeGraphPanelProps {
  onStartQuiz: (quizId: string) => void;
}

export function KnowledgeGraphPanel({ onStartQuiz }: KnowledgeGraphPanelProps) {
  const [nodes, setNodes] = useState<GalaxyGraphNode[]>([]);
  const [selected, setSelected] = useState<GalaxyGraphNode | null>(null);
  const [viewMode, setViewMode] = useState<'galaxy' | 'list'>('galaxy');

  useEffect(() => {
    apiFetch<{ nodes: GalaxyGraphNode[] }>('/api/intelligence/knowledge-graph')
      .then((res) => {
        setNodes(res.nodes);
        if (res.nodes.length > 0) setSelected(res.nodes[0]);
      })
      .catch(() => {});
  }, []);

  if (nodes.length === 0) return null;

  return (
    <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Network className="w-4 h-4 text-blue-500" />
            Nexus Knowledge Galaxy
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Explore subjects as interconnected 3D galaxies, zoom and orbit through learning constellations, or switch to the accessible list.
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-slate-300 dark:border-slate-700 p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setViewMode('galaxy')}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium ${
              viewMode === 'galaxy'
                ? 'bg-blue-600 text-white'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Network className="w-3.5 h-3.5" />
            Galaxy View
          </button>
          <button
            type="button"
            onClick={() => setViewMode('list')}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium ${
              viewMode === 'list'
                ? 'bg-blue-600 text-white'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <List className="w-3.5 h-3.5" />
            Accessible List
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8">
          {viewMode === 'galaxy' ? (
            <NexusKnowledgeGalaxy
              nodes={nodes}
              selectedId={selected?.id ?? null}
              onSelectNode={(node) => setSelected(node)}
            />
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {nodes.map((node) => {
                const isSelected = selected?.id === node.id;
                return (
                  <button
                    key={node.id}
                    type="button"
                    onClick={() => setSelected(node)}
                    className={`rounded-lg border p-3.5 text-left transition-colors ${
                      isSelected
                        ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40'
                        : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900'
                    }`}
                  >
                    <p className="text-[11px] text-slate-500 truncate">{node.category}</p>
                    <p className="mt-1 text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {node.label}
                    </p>
                    <p className="mt-2 text-[11px] font-mono-tabular text-slate-500">
                      {node.questionCount} {node.questionCount === 1 ? 'item' : 'items'}
                      {node.masteryPct !== null ? ` · ${node.masteryPct}% mastery` : ''}
                    </p>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {selected && (
          <div className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 p-4 space-y-3">
            <p className="text-xs text-slate-500">{selected.category}</p>
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              {selected.label}
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 font-mono-tabular">
              Connected Questions: {selected.questionCount}
              {selected.masteryPct !== null ? ` · BKT Mastery: ${selected.masteryPct}%` : ' · Not attempted yet'}
            </p>
            {selected.quizIds.length > 0 && (
              <button
                type="button"
                onClick={() => onStartQuiz(selected.quizIds[0])}
                className="w-full rounded-lg bg-blue-600 hover:bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white"
              >
                Practice Connected Assessment
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
