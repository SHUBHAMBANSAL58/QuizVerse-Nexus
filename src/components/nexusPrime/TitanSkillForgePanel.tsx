import { CheckCircle2, Hammer, ShieldAlert, ShieldCheck, Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  evaluateDeclarativeFormulaWidget,
  type ForgedSkillArtifactSpec,
  type SkillForgeKind,
  type SkillValidationReport,
} from '../../lib/titanSkillForge';
import { apiFetch } from '../../utils/api';

export interface ForgedSkillRecord {
  id: string;
  name: string;
  description: string;
  kind: SkillForgeKind;
  stage: string;
  spec: ForgedSkillArtifactSpec;
  validationReport: SkillValidationReport;
  approved: boolean;
  published: boolean;
  updatedAt: string;
}

interface TitanSkillForgePanelProps {
  initialSkills: ForgedSkillRecord[];
  onSkillChanged?: () => void;
}

const PIPELINE_STAGES = [
  '1. Request',
  '2. Spec',
  '3. Generate',
  '4. Static Audit',
  '5. Sandbox',
  '6. User Approval',
  '7. Published',
];

export function TitanSkillForgePanel({ initialSkills, onSkillChanged }: TitanSkillForgePanelProps) {
  const [skills, setSkills] = useState<ForgedSkillRecord[]>(initialSkills);
  const [selectedId, setSelectedId] = useState<string | null>(initialSkills[0]?.id || null);
  const [requestPrompt, setRequestPrompt] = useState('Build an Ohm Law interactive voltage calculator');
  const [kind, setKind] = useState<SkillForgeKind>('simulation_preset');
  const [busy, setBusy] = useState(false);
  const [errMsg, setErrMsg] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  // Sandbox interactive state
  const [varA, setVarA] = useState(2.5);
  const [varB, setVarB] = useState(12);
  const [checkedItems, setCheckedItems] = useState<Record<number, boolean>>({});

  useEffect(() => {
    setSkills(initialSkills);
    if (!selectedId && initialSkills[0]) setSelectedId(initialSkills[0].id);
  }, [initialSkills]);

  const activeSkill = skills.find((s) => s.id === selectedId) || skills[0] || null;

  useEffect(() => {
    if (!activeSkill?.spec?.fields) return;
    const fA = activeSkill.spec.fields[0];
    const fB = activeSkill.spec.fields[1];
    if (fA && fA.type === 'number') setVarA(Number(fA.defaultValue) || 1);
    if (fB && fB.type === 'number') setVarB(Number(fB.defaultValue) || 1);
    setCheckedItems({});
  }, [activeSkill?.id]);

  const handleForge = async () => {
    if (!requestPrompt.trim()) return;
    setBusy(true);
    setErrMsg('');
    setStatusMsg('');
    try {
      const res = await apiFetch<{ skill: ForgedSkillRecord }>('/api/nexus-prime/skill-forge/create', {
        method: 'POST',
        body: JSON.stringify({ requestPrompt, kind }),
      });
      setSkills((prev) => [res.skill, ...prev]);
      setSelectedId(res.skill.id);
      setStatusMsg(`Staged "${res.skill.name}" in sandbox after static validation.`);
      onSkillChanged?.();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Unable to forge widget.');
    } finally {
      setBusy(false);
    }
  };

  const handleApprovePublish = async (skillId: string) => {
    setErrMsg('');
    setStatusMsg('');
    try {
      const res = await apiFetch<{ skill: { id: string; stage: string; approved: boolean; published: boolean } }>(
        `/api/nexus-prime/skill-forge/${skillId}/publish`,
        {
          method: 'POST',
          body: JSON.stringify({ explicitApproval: true }),
        },
      );
      setSkills((prev) =>
        prev.map((s) => (s.id === skillId ? { ...s, stage: 'published', approved: true, published: true } : s)),
      );
      setStatusMsg(`Widget ${res.skill.id} approved and published to workspace library.`);
      onSkillChanged?.();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Publish blocked.');
    }
  };

  const formulaEval = activeSkill?.spec?.widgetType === 'formula_explorer'
    ? evaluateDeclarativeFormulaWidget(activeSkill.spec.formulaExpression, varA, varB)
    : null;

  const currentStageNum = !activeSkill
    ? 1
    : activeSkill.stage === 'rejected'
      ? 4
      : activeSkill.published
        ? 7
        : 5;

  return (
    <div data-testid="titan-skill-forge-panel" className="space-y-5">
      {/* 7-Stage Pipeline + Creator Bar */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-4">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Hammer className="w-4 h-4 text-blue-600" />
            TITAN Skill Forge · Gated Mini-Tool Builder
          </h2>
          <p className="text-xs text-slate-500">
            Synthesizes declarative study widgets through a 7-stage security-scanned pipeline. Blocks scripts, eval, and inline event handlers.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-1.5 text-[10px] font-mono-tabular">
          {PIPELINE_STAGES.map((label, idx) => {
            const stepNum = idx + 1;
            const active = stepNum <= currentStageNum;
            return (
              <div
                key={label}
                className={`rounded-lg border px-2 py-1.5 text-center font-semibold ${
                  active
                    ? 'border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-sky-300'
                    : 'border-slate-200 dark:border-slate-800 text-slate-400'
                }`}
              >
                {label}
              </div>
            );
          })}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleForge();
          }}
          className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 text-xs"
        >
          <input
            type="text"
            data-testid="skill-forge-prompt"
            value={requestPrompt}
            onChange={(e) => setRequestPrompt(e.target.value)}
            placeholder="Describe a study widget, rubric template, or formula explorer..."
            className="sm:col-span-7 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
          />
          <select
            value={kind}
            onChange={(e) => setKind(e.target.value as SkillForgeKind)}
            className="sm:col-span-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
          >
            <option value="simulation_preset">Formula / Sim Preset</option>
            <option value="study_widget">Study Checklist Widget</option>
            <option value="assessment_template">Rubric Template</option>
            <option value="interactive_visualizer">Visualizer Spec</option>
          </select>
          <button
            type="submit"
            disabled={busy}
            data-testid="skill-forge-create-btn"
            className="sm:col-span-2 inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-3 py-2 font-semibold text-white"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Forge
          </button>
        </form>

        {errMsg && <p className="text-xs text-red-600 dark:text-red-400">{errMsg}</p>}
        {statusMsg && <p className="text-xs text-emerald-600 dark:text-emerald-400">{statusMsg}</p>}
      </section>

      {/* Active Sandbox Evaluator + Skill List */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-4">
          {!activeSkill ? (
            <p className="text-xs text-slate-500">Create your first Skill Forge widget above to preview it in the sandbox.</p>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
                <div>
                  <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                    {activeSkill.spec.heading || activeSkill.name}
                  </h3>
                  <p className="text-[11px] text-slate-500">{activeSkill.spec.instructions}</p>
                </div>
                <div className="flex items-center gap-2">
                  <span
                    className={`font-mono-tabular text-[10px] font-bold uppercase px-2 py-1 rounded border ${
                      activeSkill.published
                        ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                        : activeSkill.stage === 'rejected'
                          ? 'border-red-500/40 bg-red-500/10 text-red-600'
                          : 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    {activeSkill.stage}
                  </span>
                  {!activeSkill.published && activeSkill.validationReport?.passed && (
                    <button
                      type="button"
                      data-testid="skill-forge-publish-btn"
                      onClick={() => void handleApprovePublish(activeSkill.id)}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Approve &amp; Publish
                    </button>
                  )}
                </div>
              </div>

              {/* Declarative Widget Sandbox */}
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-4 space-y-3 text-xs">
                {activeSkill.spec.widgetType === 'formula_explorer' && (
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {activeSkill.spec.fields.map((f, i) => (
                        <label key={f.key} className="space-y-1">
                          <span className="font-semibold text-slate-700 dark:text-slate-300">{f.label}</span>
                          <input
                            type="number"
                            step="any"
                            value={i === 0 ? varA : varB}
                            onChange={(e) => (i === 0 ? setVarA(Number(e.target.value)) : setVarB(Number(e.target.value)))}
                            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 font-mono-tabular"
                          />
                        </label>
                      ))}
                    </div>
                    {formulaEval && (
                      <div className="rounded-lg border border-blue-500/30 bg-blue-500/10 p-3 flex items-center justify-between">
                        <span className="font-semibold text-blue-800 dark:text-sky-300">{formulaEval.unitNote}</span>
                        <span className="font-mono-tabular text-base font-bold text-slate-900 dark:text-slate-50">
                          {formulaEval.value}
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {activeSkill.spec.widgetType === 'comparison_matrix' && activeSkill.spec.rubricRows && (
                  <div className="space-y-2">
                    {activeSkill.spec.rubricRows.map((row) => (
                      <div
                        key={row.criterion}
                        className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2.5"
                      >
                        <div>
                          <p className="font-semibold text-slate-900 dark:text-slate-100">{row.criterion}</p>
                          <p className="text-[11px] text-slate-500">{row.target}</p>
                        </div>
                        <span className="font-mono-tabular font-bold text-blue-600 dark:text-sky-400">
                          {row.weightPct}%
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {activeSkill.spec.widgetType === 'checklist' && activeSkill.spec.checklistItems && (
                  <div className="space-y-2">
                    {activeSkill.spec.checklistItems.map((item, idx) => (
                      <label
                        key={idx}
                        className="flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2.5 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={Boolean(checkedItems[idx])}
                          onChange={(e) => setCheckedItems((prev) => ({ ...prev, [idx]: e.target.checked }))}
                          className="rounded accent-blue-600"
                        />
                        <span className={checkedItems[idx] ? 'line-through text-slate-400' : 'text-slate-800 dark:text-slate-200'}>
                          {item}
                        </span>
                      </label>
                    ))}
                  </div>
                )}
              </div>

              {/* Static Validation Audit */}
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 text-xs space-y-1.5">
                <p className="font-semibold flex items-center gap-1.5 text-slate-800 dark:text-slate-200">
                  {activeSkill.validationReport?.passed ? (
                    <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  ) : (
                    <ShieldAlert className="w-4 h-4 text-red-600" />
                  )}
                  Static Security &amp; Schema Verification
                </p>
                {activeSkill.validationReport?.checks?.map((c, idx) => (
                  <p key={idx} className="text-[11px] text-emerald-700 dark:text-emerald-300">
                    ✓ {c}
                  </p>
                ))}
                {activeSkill.validationReport?.blockedPatterns?.map((b, idx) => (
                  <p key={idx} className="text-[11px] text-red-600 dark:text-red-400">
                    ✕ {b}
                  </p>
                ))}
              </div>
            </>
          )}
        </section>

        <aside className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-4 space-y-3">
          <h3 className="font-display text-xs font-bold uppercase text-slate-500">
            Forged Artifacts ({skills.length})
          </h3>
          <div className="space-y-2 max-h-96 overflow-y-auto">
            {skills.map((sk) => (
              <button
                key={sk.id}
                type="button"
                onClick={() => setSelectedId(sk.id)}
                className={`w-full rounded-lg border p-3 text-left text-xs transition-colors ${
                  activeSkill?.id === sk.id
                    ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/30'
                    : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">{sk.name}</span>
                  <span className="font-mono-tabular text-[10px] uppercase text-slate-500">{sk.stage}</span>
                </div>
                <p className="text-[11px] text-slate-500 truncate mt-0.5">{sk.description}</p>
              </button>
            ))}
          </div>
        </aside>
      </div>
    </div>
  );
}
