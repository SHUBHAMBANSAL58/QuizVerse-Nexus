import { Atom, FlaskConical, Pause, Play, RotateCcw, Sparkles, StepForward } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  CHEMISTRY_REACTIONS,
  evaluateCalculusLab,
  simulateAlgorithmTrace,
  simulateChemistryReaction,
  simulatePendulumMotion,
  simulateProjectileMotion,
  type AlgorithmId,
  type CalculusPresetId,
  type ChemistryReactionId,
} from '../lib/scienceSimulations';
import { apiFetch } from '../utils/api';

interface NexusScienceLabProps {
  onStartQuiz?: (quizId: string) => void;
}

const GRAPH_COORDS: Record<string, { x: number; y: number }> = {
  A: { x: 95, y: 110 },
  B: { x: 215, y: 52 },
  C: { x: 215, y: 168 },
  D: { x: 340, y: 34 },
  E: { x: 340, y: 110 },
  F: { x: 430, y: 162 },
};

export function NexusScienceLab({ onStartQuiz }: NexusScienceLabProps) {
  const [labMode, setLabMode] = useState<'projectile' | 'pendulum' | 'calculus' | 'chemistry' | 'algorithm'>('projectile');

  // Projectile params
  const [velocity, setVelocity] = useState(28);
  const [angle, setAngle] = useState(45);
  const [gravity, setGravity] = useState(9.81);
  const [drag, setDrag] = useState(0.02);

  // Pendulum params
  const [pendLength, setPendLength] = useState(1.5);
  const [pendAngle, setPendAngle] = useState(32);
  const [pendGravity, setPendGravity] = useState(9.81);
  const [pendDamping, setPendDamping] = useState(0.08);

  // Calculus params
  const [calcPreset, setCalcPreset] = useState<CalculusPresetId>('quadratic');
  const [calcMax, setCalcMax] = useState(4);
  const [calcSteps, setCalcSteps] = useState(12);

  // Chemistry params
  const [reactionId, setReactionId] = useState<ChemistryReactionId>('haber_ammonia');
  const [massAGrams, setMassAGrams] = useState(28);
  const [massBGrams, setMassBGrams] = useState(9);

  // Algorithm visualizer params
  const [algorithmId, setAlgorithmId] = useState<AlgorithmId>('bubble_sort');
  const [algoArrayText, setAlgoArrayText] = useState('38, 12, 47, 5, 29, 18');
  const [algoStartNode, setAlgoStartNode] = useState('A');

  // Playback cursor & QuizEngine generation state
  const [isPlaying, setIsPlaying] = useState(false);
  const [cursorIndex, setCursorIndex] = useState(0);
  const [generatingQuiz, setGeneratingQuiz] = useState(false);
  const [labError, setLabError] = useState('');
  const [labStatus, setLabStatus] = useState('');

  const projectile = useMemo(
    () =>
      simulateProjectileMotion({
        velocityMps: velocity,
        angleDeg: angle,
        gravityMps2: gravity,
        dragCoeff: drag,
      }),
    [velocity, angle, gravity, drag],
  );

  const pendulum = useMemo(
    () =>
      simulatePendulumMotion({
        lengthM: pendLength,
        gravityMps2: pendGravity,
        initialAngleDeg: pendAngle,
        damping: pendDamping,
        durationSec: 8,
      }),
    [pendLength, pendGravity, pendAngle, pendDamping],
  );

  const calculus = useMemo(
    () =>
      evaluateCalculusLab({
        presetId: calcPreset,
        xMin: 0,
        xMax: calcMax,
        steps: calcSteps,
      }),
    [calcPreset, calcMax, calcSteps],
  );

  const chemistry = useMemo(
    () =>
      simulateChemistryReaction({
        reactionId,
        massAGrams,
        massBGrams,
      }),
    [reactionId, massAGrams, massBGrams],
  );

  const parsedAlgoArray = useMemo(() => {
    const nums = algoArrayText
      .split(/[\s,]+/)
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isFinite(n) && n > 0);
    return nums.length >= 3 ? nums.slice(0, 10) : [38, 12, 47, 5, 29, 18];
  }, [algoArrayText]);

  const algorithmTrace = useMemo(
    () =>
      simulateAlgorithmTrace({
        algorithmId,
        inputArray: parsedAlgoArray,
        startNode: algoStartNode,
      }),
    [algorithmId, parsedAlgoArray, algoStartNode],
  );

  const maxFrames =
    labMode === 'projectile'
      ? Math.max(1, projectile.points.length - 1)
      : labMode === 'pendulum'
        ? Math.max(1, pendulum.points.length - 1)
        : labMode === 'calculus'
          ? Math.max(1, calculus.samples.length - 1)
          : labMode === 'chemistry'
            ? 4
            : Math.max(1, algorithmTrace.frames.length - 1);

  const activeIndex = Math.min(cursorIndex, maxFrames);

  useEffect(() => {
    setIsPlaying(false);
    setCursorIndex(labMode === 'algorithm' ? 0 : maxFrames);
  }, [labMode, maxFrames]);

  useEffect(() => {
    if (!isPlaying) return;
    const intervalMs =
      labMode === 'algorithm' ? 420 : labMode === 'chemistry' ? 320 : labMode === 'calculus' ? 180 : 32;
    const id = window.setInterval(() => {
      setCursorIndex((prev) => {
        if (prev >= maxFrames) {
          setIsPlaying(false);
          return maxFrames;
        }
        return prev + 1;
      });
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [isPlaying, maxFrames, labMode]);

  const handleTogglePlay = () => {
    if (isPlaying) {
      setIsPlaying(false);
      return;
    }
    if (activeIndex >= maxFrames) {
      setCursorIndex(0);
    }
    setIsPlaying(true);
  };

  const handleGenerateQuizAssessment = async () => {
    setGeneratingQuiz(true);
    setLabError('');
    setLabStatus('');
    try {
      const res = await apiFetch<{ quizId: string; title: string; questionCount: number }>(
        '/api/simulations/generate-quiz',
        {
          method: 'POST',
          body: JSON.stringify({
            simType: labMode,
            projectileParams: { velocityMps: velocity, angleDeg: angle, gravityMps2: gravity, dragCoeff: drag },
            pendulumParams: {
              lengthM: pendLength,
              gravityMps2: pendGravity,
              initialAngleDeg: pendAngle,
              damping: pendDamping,
            },
            calculusParams: { presetId: calcPreset, xMax: calcMax, steps: calcSteps },
            chemistryParams: { reactionId, massAGrams, massBGrams },
            algorithmParams: { algorithmId, inputArray: parsedAlgoArray, startNode: algoStartNode },
          }),
        },
      );
      setLabStatus(`Generated "${res.title}" (${res.questionCount} items) from live telemetry.`);
      if (onStartQuiz) {
        onStartQuiz(res.quizId);
      }
    } catch (err) {
      setLabError(
        err instanceof Error
          ? err.message
          : 'Sign in first to generate a live QuizEngine assessment from simulation data.',
      );
    } finally {
      setGeneratingQuiz(false);
    }
  };

  // Projectile SVG mapping
  const maxX = Math.max(20, projectile.rangeM * 1.08);
  const maxY = Math.max(10, projectile.maxHeightM * 1.25);
  const projSvgPoints = projectile.points
    .map((p) => {
      const sx = 32 + (p.x / maxX) * 448;
      const sy = 196 - (p.y / maxY) * 168;
      return `${sx.toFixed(1)},${sy.toFixed(1)}`;
    })
    .join(' ');
  const activeProjPoint = projectile.points[activeIndex] || projectile.points[projectile.points.length - 1];
  const projDotX = 32 + (activeProjPoint.x / maxX) * 448;
  const projDotY = 196 - (activeProjPoint.y / maxY) * 168;

  // Pendulum SVG mapping
  const activePendPoint = pendulum.points[activeIndex] || pendulum.points[pendulum.points.length - 1];
  const thetaRad = (activePendPoint.thetaDeg * Math.PI) / 180;
  const pivotX = 250;
  const pivotY = 26;
  const rodPx = 86 + (pendLength / 4) * 58;
  const bobX = pivotX + Math.sin(thetaRad) * rodPx;
  const bobY = pivotY + Math.cos(thetaRad) * rodPx;

  // Calculus SVG mapping
  const calcMaxY = Math.max(1, ...calculus.samples.map((s) => Math.abs(s.fx))) * 1.15;
  const calcSvgPoints = calculus.samples
    .map((s) => {
      const sx = 32 + (s.x / Math.max(0.5, calcMax)) * 448;
      const sy = 190 - (s.fx / calcMaxY) * 155;
      return `${sx.toFixed(1)},${sy.toFixed(1)}`;
    })
    .join(' ');
  const activeCalcPoint = calculus.samples[activeIndex] || calculus.samples[calculus.samples.length - 1];
  const calcDotX = 32 + (activeCalcPoint.x / Math.max(0.5, calcMax)) * 448;
  const calcDotY = 190 - (activeCalcPoint.fx / calcMaxY) * 155;

  const activeAlgoFrame =
    algorithmTrace.frames[activeIndex] || algorithmTrace.frames[algorithmTrace.frames.length - 1];
  const chemProgress = activeIndex / Math.max(1, maxFrames);

  // Telemetry window rows around activeIndex
  const telemetryRows = useMemo(() => {
    const start = Math.max(0, activeIndex - 2);
    const end = Math.min(maxFrames + 1, start + 5);
    if (labMode === 'projectile') {
      return projectile.points.slice(start, end).map((p) => ({
        col1: `${p.t.toFixed(2)}s`,
        col2: `${p.x.toFixed(1)} m`,
        col3: `${p.y.toFixed(1)} m`,
        col4: `${Math.hypot(p.vx, p.vy).toFixed(1)} m/s`,
      }));
    }
    if (labMode === 'pendulum') {
      return pendulum.points.slice(start, end).map((p) => ({
        col1: `${p.t.toFixed(2)}s`,
        col2: `${p.thetaDeg.toFixed(1)}°`,
        col3: `${p.kineticEnergyJ.toFixed(2)} J`,
        col4: `${p.potentialEnergyJ.toFixed(2)} J`,
      }));
    }
    if (labMode === 'chemistry') {
      const stages = [0, 0.25, 0.5, 0.75, 1];
      return stages.map((frac, idx) => ({
        col1: `${Math.round(frac * 100)}% (${idx === activeIndex ? 'Active' : 'Step'})`,
        col2: `${(chemistry.molesConsumedA * frac).toFixed(3)} mol ${chemistry.reactantA.formula}`,
        col3: `${(chemistry.molesConsumedB * frac).toFixed(3)} mol ${chemistry.reactantB.formula}`,
        col4: `${(chemistry.theoreticalYieldGrams * frac).toFixed(2)} g ${chemistry.product.formula}`,
      }));
    }
    if (labMode === 'algorithm') {
      return algorithmTrace.frames.slice(start, end).map((fr) => ({
        col1: `#${fr.step}`,
        col2: `${fr.comparisons} ops`,
        col3: algorithmTrace.kind === 'sorting' ? `${fr.swaps} swaps` : `${fr.visitedNodes.length} visited`,
        col4: fr.description,
      }));
    }
    return calculus.samples.slice(start, end).map((s) => ({
      col1: `${s.x.toFixed(2)}`,
      col2: `${s.fx.toFixed(3)}`,
      col3: `${s.dfx.toFixed(3)}`,
      col4: `${(s.fx * (calcMax / Math.max(1, calcSteps))).toFixed(3)}`,
    }));
  }, [
    labMode,
    activeIndex,
    maxFrames,
    projectile.points,
    pendulum.points,
    calculus.samples,
    calcMax,
    calcSteps,
    chemistry,
    algorithmTrace,
  ]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <FlaskConical className="w-4 h-4 text-blue-500" />
            Nexus Science Lab — Live Simulation Telemetry &amp; Assessment Synthesis
          </h3>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Run interactive physics, calculus, chemistry stoichiometry, and CS algorithm traces, then convert live data into a QuizEngine exam.
          </p>
        </div>

        <div className="flex flex-wrap rounded-lg border border-slate-300 dark:border-slate-700 p-0.5 text-xs gap-0.5">
          {[
            { id: 'projectile', label: 'Kinematics & Drag' },
            { id: 'pendulum', label: 'Damped Pendulum' },
            { id: 'calculus', label: 'Calculus Lab' },
            { id: 'chemistry', label: 'Chemistry Stoichiometry' },
            { id: 'algorithm', label: 'CS Algorithm Visualizer' },
          ].map((mode) => (
            <button
              key={mode.id}
              type="button"
              onClick={() => setLabMode(mode.id as typeof labMode)}
              className={`rounded-md px-2.5 py-1 font-medium whitespace-nowrap shrink-0 ${
                labMode === mode.id ? 'bg-blue-600 text-white' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {mode.label}
            </button>
          ))}
        </div>
      </div>

      {labError && (
        <p role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-300">
          {labError}
        </p>
      )}
      {labStatus && (
        <p className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
          {labStatus}
        </p>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Controls Column */}
        <div className="lg:col-span-4 space-y-3 rounded-lg border border-slate-200 dark:border-slate-800 p-4 text-xs">
          {labMode === 'projectile' && (
            <>
              <div>
                <label className="flex justify-between font-medium mb-1">
                  <span>Launch Velocity</span>
                  <span className="font-mono-tabular">{velocity} m/s</span>
                </label>
                <input
                  type="range"
                  min={5}
                  max={80}
                  value={velocity}
                  onChange={(e) => setVelocity(Number(e.target.value))}
                  className="w-full accent-blue-600"
                />
              </div>
              <div>
                <label className="flex justify-between font-medium mb-1">
                  <span>Launch Angle</span>
                  <span className="font-mono-tabular">{angle}°</span>
                </label>
                <input
                  type="range"
                  min={10}
                  max={80}
                  value={angle}
                  onChange={(e) => setAngle(Number(e.target.value))}
                  className="w-full accent-blue-600"
                />
              </div>
              <div>
                <label className="flex justify-between font-medium mb-1">
                  <span>Gravity (g)</span>
                  <span className="font-mono-tabular">{gravity} m/s²</span>
                </label>
                <input
                  type="range"
                  min={1.6}
                  max={20}
                  step={0.1}
                  value={gravity}
                  onChange={(e) => setGravity(Number(e.target.value))}
                  className="w-full accent-blue-600"
                />
                <div className="mt-1.5 flex gap-1.5">
                  {[
                    { label: 'Moon (1.62)', val: 1.62 },
                    { label: 'Mars (3.72)', val: 3.72 },
                    { label: 'Earth (9.81)', val: 9.81 },
                  ].map((gPreset) => (
                    <button
                      key={gPreset.label}
                      type="button"
                      onClick={() => setGravity(gPreset.val)}
                      className="rounded border border-slate-300 dark:border-slate-700 px-2 py-0.5 text-[10px] hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      {gPreset.label}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="flex justify-between font-medium mb-1">
                  <span>Aerodynamic Drag</span>
                  <span className="font-mono-tabular">{drag.toFixed(2)}</span>
                </label>
                <input
                  type="range"
                  min={0}
                  max={0.15}
                  step={0.01}
                  value={drag}
                  onChange={(e) => setDrag(Number(e.target.value))}
                  className="w-full accent-blue-600"
                />
              </div>
            </>
          )}

          {labMode === 'pendulum' && (
            <>
              <div>
                <label className="flex justify-between font-medium mb-1">
                  <span>Pendulum Length (L)</span>
                  <span className="font-mono-tabular">{pendLength.toFixed(2)} m</span>
                </label>
                <input
                  type="range"
                  min={0.4}
                  max={4.0}
                  step={0.1}
                  value={pendLength}
                  onChange={(e) => setPendLength(Number(e.target.value))}
                  className="w-full accent-blue-600"
                />
              </div>
              <div>
                <label className="flex justify-between font-medium mb-1">
                  <span>Release Angle (θ₀)</span>
                  <span className="font-mono-tabular">{pendAngle}°</span>
                </label>
                <input
                  type="range"
                  min={5}
                  max={70}
                  value={pendAngle}
                  onChange={(e) => setPendAngle(Number(e.target.value))}
                  className="w-full accent-blue-600"
                />
              </div>
              <div>
                <label className="flex justify-between font-medium mb-1">
                  <span>Gravity (g)</span>
                  <span className="font-mono-tabular">{pendGravity} m/s²</span>
                </label>
                <input
                  type="range"
                  min={1.6}
                  max={20}
                  step={0.1}
                  value={pendGravity}
                  onChange={(e) => setPendGravity(Number(e.target.value))}
                  className="w-full accent-blue-600"
                />
              </div>
              <div>
                <label className="flex justify-between font-medium mb-1">
                  <span>Viscous Damping (γ)</span>
                  <span className="font-mono-tabular">{pendDamping.toFixed(2)}</span>
                </label>
                <input
                  type="range"
                  min={0}
                  max={0.8}
                  step={0.02}
                  value={pendDamping}
                  onChange={(e) => setPendDamping(Number(e.target.value))}
                  className="w-full accent-blue-600"
                />
              </div>
            </>
          )}

          {labMode === 'calculus' && (
            <>
              <div>
                <label htmlFor="calc-preset" className="block font-medium mb-1">
                  Function Curve
                </label>
                <select
                  id="calc-preset"
                  value={calcPreset}
                  onChange={(e) => setCalcPreset(e.target.value as CalculusPresetId)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5"
                >
                  <option value="quadratic">f(x) = x²</option>
                  <option value="trig_wave">f(x) = sin(x) + 1.5</option>
                  <option value="cubic">f(x) = 0.25x³ - x + 2</option>
                  <option value="decay">f(x) = 4·exp(-0.35x)</option>
                </select>
              </div>
              <div>
                <label className="flex justify-between font-medium mb-1">
                  <span>Upper Bound [0, b]</span>
                  <span className="font-mono-tabular">b = {calcMax}</span>
                </label>
                <input
                  type="range"
                  min={1}
                  max={8}
                  step={0.5}
                  value={calcMax}
                  onChange={(e) => setCalcMax(Number(e.target.value))}
                  className="w-full accent-blue-600"
                />
              </div>
              <div>
                <label className="flex justify-between font-medium mb-1">
                  <span>Trapezoid Partitions (n)</span>
                  <span className="font-mono-tabular">{calcSteps}</span>
                </label>
                <input
                  type="range"
                  min={4}
                  max={40}
                  step={2}
                  value={calcSteps}
                  onChange={(e) => setCalcSteps(Number(e.target.value))}
                  className="w-full accent-blue-600"
                />
              </div>
            </>
          )}

          {labMode === 'chemistry' && (
            <>
              <div>
                <label htmlFor="chem-reaction" className="block font-medium mb-1">
                  Balanced Chemical Reaction
                </label>
                <select
                  id="chem-reaction"
                  value={reactionId}
                  onChange={(e) => setReactionId(e.target.value as ChemistryReactionId)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5"
                >
                  {Object.values(CHEMISTRY_REACTIONS).map((rxn) => (
                    <option key={rxn.id} value={rxn.id}>
                      {rxn.title}
                    </option>
                  ))}
                </select>
                <p className="mt-1 font-mono-tabular text-[11px] text-blue-600 dark:text-sky-400">
                  {chemistry.balancedEquation}
                </p>
              </div>
              <div>
                <label className="flex justify-between font-medium mb-1">
                  <span>{chemistry.reactantA.name} ({chemistry.reactantA.formula}) Mass</span>
                  <span className="font-mono-tabular">{massAGrams} g ({chemistry.molesA} mol)</span>
                </label>
                <input
                  type="range"
                  min={2}
                  max={180}
                  step={1}
                  value={massAGrams}
                  onChange={(e) => setMassAGrams(Number(e.target.value))}
                  className="w-full accent-blue-600"
                />
              </div>
              <div>
                <label className="flex justify-between font-medium mb-1">
                  <span>{chemistry.reactantB.name} ({chemistry.reactantB.formula}) Mass</span>
                  <span className="font-mono-tabular">{massBGrams} g ({chemistry.molesB} mol)</span>
                </label>
                <input
                  type="range"
                  min={2}
                  max={180}
                  step={1}
                  value={massBGrams}
                  onChange={(e) => setMassBGrams(Number(e.target.value))}
                  className="w-full accent-blue-600"
                />
              </div>
            </>
          )}

          {labMode === 'algorithm' && (
            <>
              <div>
                <label htmlFor="algo-select" className="block font-medium mb-1">
                  Algorithm Trace
                </label>
                <select
                  id="algo-select"
                  value={algorithmId}
                  onChange={(e) => setAlgorithmId(e.target.value as AlgorithmId)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5"
                >
                  <option value="bubble_sort">Bubble Sort (Array)</option>
                  <option value="quick_sort">Quick Sort (Lomuto Partition)</option>
                  <option value="bfs">Breadth-First Search (Graph BFS)</option>
                  <option value="dfs">Depth-First Search (Graph DFS)</option>
                </select>
              </div>
              {algorithmTrace.kind === 'sorting' ? (
                <div>
                  <label htmlFor="algo-array-input" className="block font-medium mb-1">
                    Input Integer Array (3–10 values)
                  </label>
                  <input
                    id="algo-array-input"
                    type="text"
                    value={algoArrayText}
                    onChange={(e) => setAlgoArrayText(e.target.value)}
                    placeholder="38, 12, 47, 5, 29, 18"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 font-mono-tabular"
                  />
                </div>
              ) : (
                <div>
                  <label htmlFor="algo-start-node" className="block font-medium mb-1">
                    Graph Start Vertex
                  </label>
                  <select
                    id="algo-start-node"
                    value={algoStartNode}
                    onChange={(e) => setAlgoStartNode(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5"
                  >
                    {['A', 'B', 'C', 'D', 'E', 'F'].map((node) => (
                      <option key={node} value={node}>
                        Vertex {node}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <p className="text-[11px] text-slate-600 dark:text-slate-400">
                {algorithmTrace.invariantNote}
              </p>
            </>
          )}

          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
            <button
              type="button"
              disabled={generatingQuiz}
              onClick={() => void handleGenerateQuizAssessment()}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 px-3.5 py-2.5 text-xs font-semibold text-white"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {generatingQuiz ? 'Synthesizing Questions...' : 'Generate QuizEngine Assessment'}
            </button>
            <p className="text-[11px] text-slate-500">
              Builds 4 telemetry-grounded Bloom questions from these exact parameters and launches QuizEngine.
            </p>
          </div>
        </div>

        {/* Visualization + Playback + Telemetry */}
        <div className="lg:col-span-8 space-y-3">
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3 space-y-2">
            {labMode === 'projectile' && (
              <svg viewBox="0 0 510 220" className="w-full h-52" role="img" aria-label="Projectile trajectory curve">
                <line x1="32" y1="196" x2="486" y2="196" stroke="#64748b" strokeWidth="1" />
                <line x1="32" y1="20" x2="32" y2="196" stroke="#64748b" strokeWidth="1" />
                <polyline fill="none" stroke="#38bdf8" strokeWidth="2.5" points={projSvgPoints} />
                <circle cx={projDotX} cy={projDotY} r="5.5" fill="#10b981" stroke="#ffffff" strokeWidth="1.5" />
                <text x="40" y="24" fill="#94a3b8" fontSize="10">
                  Max Height: {projectile.maxHeightM}m · t={activeProjPoint.t.toFixed(2)}s
                </text>
                <text x="360" y="212" fill="#94a3b8" fontSize="10">
                  Range: {projectile.rangeM}m
                </text>
              </svg>
            )}

            {labMode === 'pendulum' && (
              <svg viewBox="0 0 510 220" className="w-full h-52" role="img" aria-label="Damped harmonic pendulum simulation">
                <line x1="160" y1={pivotY} x2="340" y2={pivotY} stroke="#475569" strokeWidth="3" strokeLinecap="round" />
                <line x1={pivotX} y1={pivotY} x2={pivotX} y2="190" stroke="#334155" strokeDasharray="4,4" strokeWidth="1" />
                <line x1={pivotX} y1={pivotY} x2={bobX} y2={bobY} stroke="#38bdf8" strokeWidth="2.5" />
                <circle cx={pivotX} cy={pivotY} r="4" fill="#94a3b8" />
                <circle cx={bobX} cy={bobY} r="12" fill="#2563eb" stroke="#93c5fd" strokeWidth="2" />
                {/* Energy bars */}
                <text x="20" y="28" fill="#94a3b8" fontSize="10">
                  θ = {activePendPoint.thetaDeg.toFixed(1)}° · t = {activePendPoint.t.toFixed(2)}s
                </text>
                <text x="20" y="182" fill="#10b981" fontSize="10">
                  KE: {activePendPoint.kineticEnergyJ.toFixed(2)} J
                </text>
                <text x="20" y="198" fill="#f59e0b" fontSize="10">
                  PE: {activePendPoint.potentialEnergyJ.toFixed(2)} J
                </text>
                <text x="355" y="28" fill="#94a3b8" fontSize="10">
                  Period T ≈ {pendulum.periodSec}s
                </text>
              </svg>
            )}

            {labMode === 'calculus' && (
              <svg viewBox="0 0 510 220" className="w-full h-52" role="img" aria-label="Riemann integral and derivative curve">
                <line x1="32" y1="190" x2="486" y2="190" stroke="#64748b" strokeWidth="1" />
                <line x1="32" y1="20" x2="32" y2="190" stroke="#64748b" strokeWidth="1" />
                {calculus.samples.slice(0, -1).map((s, idx) => {
                  const next = calculus.samples[idx + 1];
                  const x1 = 32 + (s.x / Math.max(0.5, calcMax)) * 448;
                  const x2 = 32 + (next.x / Math.max(0.5, calcMax)) * 448;
                  const y1 = 190 - (s.fx / calcMaxY) * 155;
                  const y2 = 190 - (next.fx / calcMaxY) * 155;
                  const activeTrap = idx <= activeIndex;
                  return (
                    <polygon
                      key={s.x}
                      points={`${x1},190 ${x1},${y1} ${x2},${y2} ${x2},190`}
                      fill={activeTrap ? 'rgba(37, 99, 235, 0.28)' : 'rgba(148, 163, 184, 0.12)'}
                      stroke="rgba(56, 189, 248, 0.45)"
                      strokeWidth="0.8"
                    />
                  );
                })}
                <polyline fill="none" stroke="#10b981" strokeWidth="2.5" points={calcSvgPoints} />
                <circle cx={calcDotX} cy={calcDotY} r="5" fill="#f59e0b" stroke="#ffffff" strokeWidth="1.5" />
                <text x="40" y="24" fill="#94a3b8" fontSize="10">
                  {calculus.label} · x={activeCalcPoint.x.toFixed(2)} · f&apos;(x)={activeCalcPoint.dfx.toFixed(2)}
                </text>
              </svg>
            )}

            {labMode === 'chemistry' && (
              <svg viewBox="0 0 510 220" className="w-full h-52" role="img" aria-label="Stoichiometric reaction mass and mole balance">
                <text x="20" y="24" fill="#94a3b8" fontSize="11" fontWeight="600">
                  {chemistry.balancedEquation} · Extent {Math.round(chemProgress * 100)}%
                </text>
                {(() => {
                  const maxGrams = Math.max(massAGrams, massBGrams, chemistry.theoreticalYieldGrams, 10);
                  const consumedAGrams = chemistry.molesConsumedA * chemistry.reactantA.molarMassG * chemProgress;
                  const consumedBGrams = chemistry.molesConsumedB * chemistry.reactantB.molarMassG * chemProgress;
                  const formedProductGrams = chemistry.theoreticalYieldGrams * chemProgress;
                  const bars = [
                    {
                      label: `${chemistry.reactantA.formula} Remaining`,
                      value: Math.max(0, massAGrams - consumedAGrams),
                      color: '#38bdf8',
                      y: 48,
                    },
                    {
                      label: `${chemistry.reactantB.formula} Remaining`,
                      value: Math.max(0, massBGrams - consumedBGrams),
                      color: '#818cf8',
                      y: 94,
                    },
                    {
                      label: `${chemistry.product.formula} Yield`,
                      value: formedProductGrams,
                      color: '#10b981',
                      y: 140,
                    },
                  ];
                  return bars.map((b) => {
                    const w = Math.max(4, (b.value / maxGrams) * 290);
                    return (
                      <g key={b.label}>
                        <text x="20" y={b.y + 15} fill="#cbd5e1" fontSize="11">
                          {b.label}
                        </text>
                        <rect x="145" y={b.y} width="290" height="22" rx="4" fill="rgba(100,116,139,0.16)" />
                        <rect x="145" y={b.y} width={w} height="22" rx="4" fill={b.color} />
                        <text x="444" y={b.y + 15} fill="#94a3b8" fontSize="11">
                          {b.value.toFixed(1)} g
                        </text>
                      </g>
                    );
                  });
                })()}
                <text x="20" y="196" fill="#f59e0b" fontSize="11">
                  Limiting: {chemistry.limitingReagent} · Excess Leftover: {chemistry.excessRemainingGrams} g ({chemistry.excessReagent})
                </text>
              </svg>
            )}

            {labMode === 'algorithm' && activeAlgoFrame && (
              <svg viewBox="0 0 510 220" className="w-full h-52" role="img" aria-label="Algorithm execution trace visualizer">
                {algorithmTrace.kind === 'sorting' ? (
                  <>
                    <text x="20" y="22" fill="#94a3b8" fontSize="10.5">
                      {activeAlgoFrame.description}
                    </text>
                    {activeAlgoFrame.arrayState.map((val, idx) => {
                      const count = activeAlgoFrame.arrayState.length;
                      const maxV = Math.max(1, ...activeAlgoFrame.arrayState);
                      const slotW = 450 / Math.max(1, count);
                      const barW = Math.max(18, slotW - 10);
                      const x = 30 + idx * slotW + (slotW - barW) / 2;
                      const h = Math.max(14, (val / maxV) * 135);
                      const y = 186 - h;
                      const isActive = activeAlgoFrame.activeIndices.includes(idx);
                      const isSorted = activeAlgoFrame.sortedIndices.includes(idx);
                      const fill = isActive ? '#f59e0b' : isSorted ? '#10b981' : '#3b82f6';
                      return (
                        <g key={`${idx}-${val}`}>
                          <rect x={x} y={y} width={barW} height={h} rx="4" fill={fill} />
                          <text x={x + barW / 2} y={y - 5} textAnchor="middle" fill="#cbd5e1" fontSize="11">
                            {val}
                          </text>
                          <text x={x + barW / 2} y={204} textAnchor="middle" fill="#64748b" fontSize="10">
                            [{idx}]
                          </text>
                        </g>
                      );
                    })}
                  </>
                ) : (
                  <>
                    <text x="20" y="22" fill="#94a3b8" fontSize="10.5">
                      {activeAlgoFrame.description}
                    </text>
                    {algorithmTrace.graphEdges.map(([u, v]) => {
                      const c1 = GRAPH_COORDS[u];
                      const c2 = GRAPH_COORDS[v];
                      if (!c1 || !c2) return null;
                      return (
                        <line
                          key={`${u}-${v}`}
                          x1={c1.x}
                          y1={c1.y}
                          x2={c2.x}
                          y2={c2.y}
                          stroke="#475569"
                          strokeWidth="2"
                        />
                      );
                    })}
                    {algorithmTrace.graphNodes.map((node) => {
                      const pos = GRAPH_COORDS[node];
                      if (!pos) return null;
                      const visited = activeAlgoFrame.visitedNodes.includes(node);
                      const frontier = activeAlgoFrame.frontierNodes.includes(node);
                      const fill = visited ? '#10b981' : frontier ? '#f59e0b' : '#1e293b';
                      return (
                        <g key={node}>
                          <circle cx={pos.x} cy={pos.y} r="18" fill={fill} stroke="#94a3b8" strokeWidth="2" />
                          <text x={pos.x} y={pos.y + 4} textAnchor="middle" fill="#ffffff" fontSize="12" fontWeight="700">
                            {node}
                          </text>
                        </g>
                      );
                    })}
                    <text x="20" y="206" fill="#94a3b8" fontSize="10.5">
                      Visited: [{activeAlgoFrame.visitedNodes.join(' → ') || 'none'}] · Frontier: [{activeAlgoFrame.frontierNodes.join(', ') || 'empty'}]
                    </text>
                  </>
                )}
              </svg>
            )}

            {/* Playback Toolbar */}
            <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-200 dark:border-slate-800 text-xs">
              <button
                type="button"
                onClick={handleTogglePlay}
                className="inline-flex items-center gap-1 rounded-md bg-blue-600 hover:bg-blue-700 px-2.5 py-1 text-xs font-semibold text-white"
              >
                {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                {isPlaying ? 'Pause' : 'Play'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsPlaying(false);
                  setCursorIndex((prev) => Math.min(maxFrames, prev + 1));
                }}
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 dark:border-slate-700 px-2 py-1 text-xs font-medium"
              >
                <StepForward className="w-3.5 h-3.5" />
                Step
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsPlaying(false);
                  setCursorIndex(0);
                }}
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 dark:border-slate-700 px-2 py-1 text-xs font-medium"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset
              </button>
              <input
                type="range"
                aria-label="Simulation Playback Frame"
                min={0}
                max={maxFrames}
                value={activeIndex}
                onChange={(e) => {
                  setIsPlaying(false);
                  setCursorIndex(Number(e.target.value));
                }}
                className="flex-1 min-w-28 accent-blue-600"
              />
              <span className="font-mono-tabular text-[11px] text-slate-500">
                Frame {activeIndex}/{maxFrames}
              </span>
            </div>
          </div>

          {/* Summary KPI Strip */}
          {labMode === 'projectile' && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                <p className="text-slate-500">Horizontal Range</p>
                <p className="mt-1 font-mono-tabular text-base font-bold text-slate-900 dark:text-slate-100">
                  {projectile.rangeM} m
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                <p className="text-slate-500">Max Altitude</p>
                <p className="mt-1 font-mono-tabular text-base font-bold text-slate-900 dark:text-slate-100">
                  {projectile.maxHeightM} m
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                <p className="text-slate-500">Flight Time</p>
                <p className="mt-1 font-mono-tabular text-base font-bold text-slate-900 dark:text-slate-100">
                  {projectile.flightTimeSec} s
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                <p className="text-slate-500">Impact Speed</p>
                <p className="mt-1 font-mono-tabular text-base font-bold text-slate-900 dark:text-slate-100">
                  {projectile.impactSpeedMps} m/s
                </p>
              </div>
            </div>
          )}

          {labMode === 'pendulum' && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                <p className="text-slate-500">Oscillation Period</p>
                <p className="mt-1 font-mono-tabular text-base font-bold text-slate-900 dark:text-slate-100">
                  {pendulum.periodSec} s
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                <p className="text-slate-500">Peak Tangential Speed</p>
                <p className="mt-1 font-mono-tabular text-base font-bold text-slate-900 dark:text-slate-100">
                  {pendulum.maxSpeedMps} m/s
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                <p className="text-slate-500">Initial Energy</p>
                <p className="mt-1 font-mono-tabular text-base font-bold text-slate-900 dark:text-slate-100">
                  {pendulum.initialEnergyJ} J
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                <p className="text-slate-500">Dissipated Energy</p>
                <p className="mt-1 font-mono-tabular text-base font-bold text-amber-600 dark:text-amber-400">
                  {pendulum.energyLossPct}%
                </p>
              </div>
            </div>
          )}

          {labMode === 'calculus' && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                <p className="text-slate-500">Trapezoidal Integral</p>
                <p className="mt-1 font-mono-tabular text-base font-bold text-blue-600 dark:text-sky-400">
                  {calculus.trapezoidalIntegral}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                <p className="text-slate-500">Exact Integral</p>
                <p className="mt-1 font-mono-tabular text-base font-bold text-emerald-600 dark:text-emerald-400">
                  {calculus.exactIntegral}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                <p className="text-slate-500">Discretization Error</p>
                <p className="mt-1 font-mono-tabular text-base font-bold text-amber-600 dark:text-amber-400">
                  ±{calculus.absError}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                <p className="text-slate-500">Subintervals (n)</p>
                <p className="mt-1 font-mono-tabular text-base font-bold text-slate-900 dark:text-slate-100">
                  {calcSteps}
                </p>
              </div>
            </div>
          )}

          {labMode === 'chemistry' && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                <p className="text-slate-500">Limiting Reagent</p>
                <p className="mt-1 font-mono-tabular text-base font-bold text-blue-600 dark:text-sky-400">
                  {chemistry.limitingReagent}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                <p className="text-slate-500">Theoretical Yield</p>
                <p className="mt-1 font-mono-tabular text-base font-bold text-emerald-600 dark:text-emerald-400">
                  {chemistry.theoreticalYieldGrams} g
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                <p className="text-slate-500">Unreacted Excess</p>
                <p className="mt-1 font-mono-tabular text-base font-bold text-amber-600 dark:text-amber-400">
                  {chemistry.excessRemainingGrams} g
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                <p className="text-slate-500">Heat Released</p>
                <p className="mt-1 font-mono-tabular text-base font-bold text-slate-900 dark:text-slate-100">
                  {chemistry.heatReleasedKj} kJ
                </p>
              </div>
            </div>
          )}

          {labMode === 'algorithm' && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                <p className="text-slate-500">Time Complexity</p>
                <p className="mt-1 font-mono-tabular text-base font-bold text-blue-600 dark:text-sky-400">
                  {algorithmTrace.timeComplexity}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                <p className="text-slate-500">Space Complexity</p>
                <p className="mt-1 font-mono-tabular text-base font-bold text-slate-900 dark:text-slate-100">
                  {algorithmTrace.spaceComplexity}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                <p className="text-slate-500">Comparisons / Ops</p>
                <p className="mt-1 font-mono-tabular text-base font-bold text-emerald-600 dark:text-emerald-400">
                  {algorithmTrace.totalComparisons}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                <p className="text-slate-500">Total Frames</p>
                <p className="mt-1 font-mono-tabular text-base font-bold text-slate-900 dark:text-slate-100">
                  {algorithmTrace.frames.length}
                </p>
              </div>
            </div>
          )}

          {/* Live Data Output Table */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden text-xs">
            <div className="bg-slate-100 dark:bg-slate-900 px-3 py-1.5 font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
              <Atom className="w-3.5 h-3.5 text-blue-500" />
              Real-Time Telemetry Stream
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left font-mono-tabular">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500">
                    <th className="px-3 py-1.5">
                      {labMode === 'calculus'
                        ? 'x'
                        : labMode === 'chemistry'
                          ? 'Extent'
                          : labMode === 'algorithm'
                            ? 'Step'
                            : 'Time'}
                    </th>
                    <th className="px-3 py-1.5">
                      {labMode === 'projectile'
                        ? 'x (m)'
                        : labMode === 'pendulum'
                          ? 'Angle θ'
                          : labMode === 'chemistry'
                            ? `${chemistry.reactantA.formula} Consumed`
                            : labMode === 'algorithm'
                              ? 'Comparisons'
                              : 'f(x)'}
                    </th>
                    <th className="px-3 py-1.5">
                      {labMode === 'projectile'
                        ? 'y (m)'
                        : labMode === 'pendulum'
                          ? 'KE (J)'
                          : labMode === 'chemistry'
                            ? `${chemistry.reactantB.formula} Consumed`
                            : labMode === 'algorithm'
                              ? algorithmTrace.kind === 'sorting'
                                ? 'Swaps'
                                : 'Visited'
                              : "Slope f'(x)"}
                    </th>
                    <th className="px-3 py-1.5">
                      {labMode === 'projectile'
                        ? 'Speed'
                        : labMode === 'pendulum'
                          ? 'PE (J)'
                          : labMode === 'chemistry'
                            ? `${chemistry.product.formula} Formed`
                            : labMode === 'algorithm'
                              ? 'Trace Transition'
                              : 'Slice Area'}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-[11px]">
                  {telemetryRows.map((row, idx) => (
                    <tr key={`${row.col1}-${idx}`}>
                      <td className="px-3 py-1.5">{row.col1}</td>
                      <td className="px-3 py-1.5">{row.col2}</td>
                      <td className="px-3 py-1.5">{row.col3}</td>
                      <td className="px-3 py-1.5">{row.col4}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
