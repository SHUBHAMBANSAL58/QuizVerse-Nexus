import * as d3 from 'd3';
import { AlertTriangle, Compass, Radar, ShieldCheck } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  buildCategoryRadarSummary,
  type CategoryMasteryItem,
  type CategoryRadarAxis,
} from '../lib/categoryRadar';

interface CategoryMasteryRadarProps {
  categoryMastery: CategoryMasteryItem[];
  availableCategories?: string[];
  onExploreCategory?: (category: string) => void;
}

export function CategoryMasteryRadar({
  categoryMastery,
  availableCategories = [],
  onExploreCategory,
}: CategoryMasteryRadarProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const summary = useMemo(
    () => buildCategoryRadarSummary(categoryMastery, availableCategories, 8),
    [categoryMastery, availableCategories],
  );
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);

  const activeAxis: CategoryRadarAxis | null = useMemo(() => {
    if (summary.axes.length === 0) return null;
    if (selectedCategory) {
      const found = summary.axes.find((a) => a.category === selectedCategory);
      if (found) return found;
    }
    return summary.axes.find((a) => a.attempted) ?? summary.axes[0];
  }, [summary.axes, selectedCategory]);

  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl || summary.attemptedCount === 0 || summary.axes.length < 3) return;

    const axes = summary.axes;
    const count = axes.length;
    const width = 460;
    const height = 350;
    const cx = width / 2;
    const cy = height / 2 + 4;
    const radius = 108;
    const levels = [20, 40, 60, 80, 100];
    const angleSlice = (Math.PI * 2) / count;

    const rScale = d3.scaleLinear().domain([0, 100]).range([0, radius]);

    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();
    svg.attr('viewBox', `0 0 ${width} ${height}`);

    const root = svg.append('g').attr('transform', `translate(${cx},${cy})`);

    // Concentric grid polygons for clean radar geometry
    for (const lvl of levels) {
      const r = rScale(lvl);
      const ringPoints: Array<[number, number]> = axes.map((_, idx) => {
        const angle = idx * angleSlice - Math.PI / 2;
        return [Math.cos(angle) * r, Math.sin(angle) * r];
      });

      const ringLine = d3
        .line<[number, number]>()
        .x((d) => d[0])
        .y((d) => d[1])
        .curve(d3.curveLinearClosed);

      root
        .append('path')
        .datum(ringPoints)
        .attr('d', ringLine)
        .attr('fill', lvl === 100 ? 'rgba(59, 130, 246, 0.04)' : 'none')
        .attr('stroke', 'rgba(148, 163, 184, 0.28)')
        .attr('stroke-width', lvl === 100 ? 1.2 : 1)
        .attr('stroke-dasharray', lvl === 60 ? '3,3' : null);

      root
        .append('text')
        .attr('x', 4)
        .attr('y', -r - 2)
        .attr('fill', 'rgba(148, 163, 184, 0.85)')
        .style('font-size', '9px')
        .style('font-family', 'ui-monospace, SFMono-Regular, monospace')
        .text(`${lvl}%`);
    }

    // Radial spokes + outer category axis labels
    axes.forEach((axis, idx) => {
      const angle = idx * angleSlice - Math.PI / 2;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const x2 = cos * radius;
      const y2 = sin * radius;

      root
        .append('line')
        .attr('x1', 0)
        .attr('y1', 0)
        .attr('x2', x2)
        .attr('y2', y2)
        .attr('stroke', 'rgba(148, 163, 184, 0.3)')
        .attr('stroke-width', 1);

      const labelRadius = radius + 24;
      const lx = cos * labelRadius;
      const ly = sin * labelRadius;
      const anchor = Math.abs(cos) < 0.18 ? 'middle' : cos > 0 ? 'start' : 'end';

      const labelGroup = root
        .append('g')
        .attr('transform', `translate(${lx},${ly})`)
        .style('cursor', 'pointer')
        .on('click', () => setSelectedCategory(axis.category))
        .on('mouseenter', () => setSelectedCategory(axis.category));

      labelGroup
        .append('text')
        .attr('text-anchor', anchor)
        .attr('dy', '-0.15em')
        .attr('fill', 'currentColor')
        .style('font-size', '11px')
        .style('font-weight', activeAxis?.category === axis.category ? '700' : '600')
        .text(axis.shortLabel);

      labelGroup
        .append('text')
        .attr('text-anchor', anchor)
        .attr('dy', '1.05em')
        .attr(
          'fill',
          !axis.attempted
            ? 'rgba(148, 163, 184, 0.85)'
            : axis.masteryPct >= 75
              ? '#10b981'
              : axis.masteryPct >= 60
                ? '#38bdf8'
                : '#f59e0b',
        )
        .style('font-size', '10px')
        .style('font-family', 'ui-monospace, SFMono-Regular, monospace')
        .text(axis.attempted ? `${axis.masteryPct}%` : '—');
    });

    // User mastery radar polygon
    const valuePoints: Array<[number, number]> = axes.map((axis, idx) => {
      const angle = idx * angleSlice - Math.PI / 2;
      const r = rScale(axis.attempted ? Math.max(6, axis.masteryPct) : 0);
      return [Math.cos(angle) * r, Math.sin(angle) * r];
    });

    const areaLine = d3
      .line<[number, number]>()
      .x((d) => d[0])
      .y((d) => d[1])
      .curve(d3.curveLinearClosed);

    root
      .append('path')
      .datum(valuePoints)
      .attr('d', areaLine)
      .attr('fill', 'rgba(56, 189, 248, 0.24)')
      .attr('stroke', '#38bdf8')
      .attr('stroke-width', 2.25);

    // Interactive vertex points
    axes.forEach((axis, idx) => {
      const [px, py] = valuePoints[idx];
      const isSelected = activeAxis?.category === axis.category;
      const dotColor = !axis.attempted
        ? '#64748b'
        : axis.masteryPct >= 75
          ? '#10b981'
          : axis.masteryPct >= 60
            ? '#3b82f6'
            : '#f59e0b';

      root
        .append('circle')
        .attr('cx', px)
        .attr('cy', py)
        .attr('r', isSelected ? 6 : 4.5)
        .attr('fill', dotColor)
        .attr('stroke', '#ffffff')
        .attr('stroke-width', 1.5)
        .style('cursor', 'pointer')
        .on('mouseenter', () => setSelectedCategory(axis.category))
        .on('click', () => setSelectedCategory(axis.category))
        .append('title')
        .text(
          axis.attempted
            ? `${axis.category}: ${axis.masteryPct}% (${axis.attempts} attempt${axis.attempts === 1 ? '' : 's'})`
            : `${axis.category}: Not attempted yet`,
        );
    });
  }, [summary, activeAxis?.category]);

  const unattemptedAxes = useMemo(
    () => summary.axes.filter((a) => !a.attempted),
    [summary.axes],
  );

  return (
    <section
      aria-label="Category Mastery Radar"
      className="scroll-mt-20 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div className="space-y-1">
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Radar className="w-5 h-5 text-sky-500" />
            Category Mastery Radar
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            D3 multi-axis mastery profile across assessment categories highlighting top strengths and areas for focused review.
          </p>
        </div>

        {summary.attemptedCount > 0 && (
          <div className="flex items-center gap-3 text-xs font-mono-tabular">
            <span className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-slate-700 dark:text-slate-300">
              {summary.attemptedCount} / {summary.axes.length} Categories Active
            </span>
            <span className="rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-1.5 font-semibold text-sky-700 dark:text-sky-300">
              Mean Category Score: {summary.overallCategoryAvg}%
            </span>
          </div>
        )}
      </div>

      {summary.attemptedCount === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-200 dark:border-slate-800 py-10 px-4 text-center space-y-2">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Complete at least one quiz to map your category strengths and weaknesses across the D3 Radar Chart.
          </p>
          {onExploreCategory && (
            <button
              type="button"
              onClick={() => onExploreCategory('All')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 px-3.5 py-1.5 text-xs font-semibold text-white"
            >
              <Compass className="w-3.5 h-3.5" />
              Browse Quiz Categories
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          <div className="lg:col-span-7 flex flex-col items-center">
            <svg
              ref={svgRef}
              className="w-full max-w-[460px] h-auto text-slate-700 dark:text-slate-200"
              role="img"
              aria-label="Category mastery radar chart"
            />
            {/* Accessible interactive category selector pills for keyboard/screen-reader inspection */}
            <div className="mt-2 flex flex-wrap justify-center gap-1.5">
              {summary.axes.map((axis) => {
                const selected = activeAxis?.category === axis.category;
                return (
                  <button
                    key={axis.category}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setSelectedCategory(axis.category)}
                    className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      selected
                        ? 'border-sky-500 bg-sky-500/10 text-sky-700 dark:text-sky-300'
                        : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {axis.category} ·{' '}
                    <span className="font-mono-tabular">
                      {axis.attempted ? `${axis.masteryPct}%` : '0%'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-5 space-y-4">
            {activeAxis && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-4 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Selected Axis
                  </span>
                  <span
                    className={`text-[11px] font-semibold ${
                      activeAxis.status === 'strength'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : activeAxis.status === 'weakness'
                          ? 'text-amber-600 dark:text-amber-400'
                          : activeAxis.status === 'developing'
                            ? 'text-sky-600 dark:text-sky-400'
                            : 'text-slate-500'
                    }`}
                  >
                    {activeAxis.status === 'strength'
                      ? 'Strength (>=75%)'
                      : activeAxis.status === 'weakness'
                        ? 'Needs Focus (<60%)'
                        : activeAxis.status === 'developing'
                          ? 'Developing'
                          : 'Unattempted'}
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                    {activeAxis.category}
                  </h3>
                  <span className="font-mono-tabular text-lg font-bold text-sky-600 dark:text-sky-400">
                    {activeAxis.attempted ? `${activeAxis.masteryPct}%` : '—'}
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {activeAxis.attempted
                    ? `Measured across ${activeAxis.attempts} completed ${activeAxis.attempts === 1 ? 'assessment' : 'assessments'}.`
                    : 'No assessments completed in this category yet.'}
                </p>
              </div>
            )}

            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4 space-y-2.5">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4" />
                Strongest Categories ({summary.strengths.length})
              </h3>
              {summary.strengths.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Score 75%+ in any category to establish your primary domain strength.
                </p>
              ) : (
                <ul className="space-y-1.5">
                  {summary.strengths.map((s) => (
                    <li key={s.category} className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-800 dark:text-slate-200">{s.category}</span>
                      <span className="font-mono-tabular font-semibold text-emerald-600 dark:text-emerald-400">
                        {s.masteryPct}% ({s.attempts}x)
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 space-y-2.5">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4" />
                Growth Areas & Unexplored ({summary.weaknesses.length + unattemptedAxes.length})
              </h3>
              {summary.weaknesses.length === 0 && unattemptedAxes.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Balanced mastery across every active category on your radar!
                </p>
              ) : (
                <ul className="space-y-1.5">
                  {summary.weaknesses.map((w) => (
                    <li key={w.category} className="flex items-center justify-between text-xs gap-2">
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        {w.category} <span className="text-amber-600 dark:text-amber-400">· {w.masteryPct}%</span>
                      </span>
                      {onExploreCategory && (
                        <button
                          type="button"
                          onClick={() => onExploreCategory(w.category)}
                          className="text-[11px] font-semibold text-blue-600 dark:text-sky-400 hover:underline shrink-0"
                        >
                          Practice
                        </button>
                      )}
                    </li>
                  ))}
                  {unattemptedAxes.slice(0, 3).map((u) => (
                    <li key={u.category} className="flex items-center justify-between text-xs gap-2">
                      <span className="text-slate-600 dark:text-slate-400">
                        {u.category} · Not attempted
                      </span>
                      {onExploreCategory && (
                        <button
                          type="button"
                          onClick={() => onExploreCategory(u.category)}
                          className="text-[11px] font-semibold text-blue-600 dark:text-sky-400 hover:underline shrink-0"
                        >
                          Explore
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
