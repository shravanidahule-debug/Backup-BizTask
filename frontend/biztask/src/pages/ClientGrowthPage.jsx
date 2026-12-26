import { useEffect, useMemo, useState } from 'react';
import KpiCard from '../components/dashboard/KpiCard';
import StatusBadge from '../components/dashboard/StatusBadge';
import { IconGrowthAnalytics } from '../components/icons/NavIcons';
import { fetchGrowthAnalytics } from '../services/growthAnalyticsService';

const PERIODS = [
  { id: 'month', label: 'Month' },
  { id: 'quarter', label: 'Quarter' },
  { id: 'year', label: 'Year' },
];

function computeGrowthSummary(baseline, current, unit) {
  const abs = current - baseline;
  const pct =
    baseline === 0 ? null : Math.round(((current - baseline) / baseline) * 1000) / 10;
  const sign = abs > 0 ? '+' : '';
  const suffix = unit === '%' ? ' pts' : ` ${unit || ''}`;
  return {
    absLabel: `${sign}${abs}${suffix}`,
    pctLabel: pct === null ? 'Unavailable (0 baseline)' : `${pct > 0 ? '+' : ''}${pct}%`,
  };
}

/**
 * Portal 05 — Client Growth Analytics Module (Task 5.6).
 * Read-only client-specific before/after comparisons, absolute change, and growth %.
 * Never exposes edit controls or organization-wide financial/employee metrics.
 */
export default function ClientGrowthPage({
  user,
  clientMetrics = [],
  apiToken = '',
}) {
  const clientId = user?.clientId || '';
  const companyName = user?.companyName || user?.name || 'Client Workspace';
  const [period, setPeriod] = useState('month');
  const [apiAnalytics, setApiAnalytics] = useState(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [analyticsError, setAnalyticsError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!apiToken) {
      setApiAnalytics(null);
      setAnalyticsError('Authentication is required to load client growth analytics.');
      return undefined;
    }
    let cancelled = false;
    setAnalyticsLoading(true);
    setAnalyticsError('');
    fetchGrowthAnalytics(apiToken, period).then((result) => {
      if (!cancelled) setApiAnalytics(result);
    }).catch((err) => {
      if (!cancelled) {
        setApiAnalytics(null);
        setAnalyticsError(err.message || 'Failed to load client growth analytics.');
      }
    }).finally(() => {
      if (!cancelled) setAnalyticsLoading(false);
    });
    return () => { cancelled = true; };
  }, [apiToken, attempt, period]);

  const recordedMetrics = useMemo(
    () => {
      const startDate = apiAnalytics?.summary?.startDate || '';
      return clientMetrics.filter((metric) => metric.clientId === clientId && (!metric.currentEnd || metric.currentEnd >= startDate));
    },
    [clientMetrics, clientId, apiAnalytics],
  );
  const liveProjects = apiAnalytics?.projects || [];
  const liveSummary = apiAnalytics?.summary;

  return (
    <div className="flex flex-col gap-[16px] min-w-0">
      {/* Header & Period Switcher */}
      <section
        aria-label="Client Growth Analytics header"
        className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="min-w-0">
          <h2 className="text-[22px] sm:text-[24px] font-semibold leading-tight tracking-[-0.015em] text-[#292929]">
            Growth Analytics
          </h2>
          <p className="mt-1 text-[12px] text-[#666662]">
            Recorded business and campaign performance metrics for {companyName}.
          </p>
        </div>

        <div
          role="group"
          aria-label="Growth period filter"
          className="inline-flex rounded-[24px] border border-[#E4E1E0] bg-white p-1 self-start sm:self-auto"
        >
          {PERIODS.map((p) => (
            <button
              key={p.id}
              type="button"
              aria-pressed={period === p.id}
              onClick={() => setPeriod(p.id)}
              className={[
                'h-[30px] rounded-[8px] px-3.5 text-[12px] font-medium cursor-pointer',
                period === p.id
                  ? 'bg-[#292929] text-[#F5D66F]'
                  : 'text-[#52524E] hover:text-[#292929]',
              ].join(' ')}
            >
              {p.label}
            </button>
          ))}
        </div>
      </section>

      {/* Loading / Error / Live Summary KPI Cards */}
      {analyticsLoading ? (
        <div className="rounded-[14px] border border-[#E4E1E0] bg-white px-4 py-10 text-center text-[13px] text-[#52524E]" role="status">
          Loading client growth analytics...
        </div>
      ) : analyticsError ? (
        <div className="rounded-[14px] border border-[#E9C1C1] bg-[#FBE4E4]/50 px-5 py-8 text-center space-y-3" role="alert">
          <p className="text-[14px] font-semibold text-[#8E2A2A]">Unable to load Growth Analytics</p>
          <p className="text-[12px] text-[#52524E]">{analyticsError}</p>
          <button
            type="button"
            onClick={() => setAttempt((n) => n + 1)}
            className="h-[34px] rounded-[8px] bg-[#292929] px-4 text-[12px] font-medium text-white cursor-pointer"
          >
            Retry
          </button>
        </div>
      ) : liveSummary ? (
        <section aria-label="Live client project summary" className="grid grid-cols-1 min-[360px]:grid-cols-3 gap-[16px]">
          <KpiCard title="Active Projects" value={liveProjects.filter((project) => project.status !== 'Completed').length} subtitle="From your current task records" tone="blue" icon={<IconGrowthAnalytics className="w-[18px] h-[18px]" />} />
          <KpiCard title="Completed Tasks" value={liveSummary.completedTasks || 0} subtitle={`${liveSummary.totalTasks || 0} total tasks`} tone="green" icon={<IconGrowthAnalytics className="w-[18px] h-[18px]" />} />
          <KpiCard title="Task Completion" value={`${liveSummary.taskCompletionRate || 0}%`} subtitle="Across your projects" tone="lavender" icon={<IconGrowthAnalytics className="w-[18px] h-[18px]" />} />
        </section>
      ) : null}

      {apiAnalytics && (
        <section className="rounded-[16px] border border-[#E4E1E0] bg-white p-4 space-y-3">
          <div>
            <h3 className="text-[15px] font-semibold text-[#292929]">Live Project Progress</h3>
            <p className="text-[11px] text-[#666662]">Project status calculated from database task records.</p>
          </div>
          {liveProjects.length ? liveProjects.map((project) => (
            <div key={project.id} className="rounded-[12px] border border-[#E4E1E0] bg-[#F8F8F6] p-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                <span className="font-semibold text-[#292929]">{project.name}</span>
                <StatusBadge label={project.status} />
              </div>
              <p className="mt-1 text-[11px] text-[#666662]">{project.completedTasks} of {project.totalTasks} tasks completed</p>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-[#E4E1E0]"><div className="h-full rounded-full bg-[#292929]" style={{ width: `${project.progress}%` }} /></div>
            </div>
          )) : <p className="text-[12px] text-[#666662]">No project task records are available yet.</p>}
        </section>
      )}

      {!analyticsError && !analyticsLoading && (
        <div className="rounded-[14px] border border-[#E4E1E0] bg-white px-4 py-8 text-center">
          <p className="text-[13px] font-semibold text-[#292929]">
            No chart data recorded for {period} view
          </p>
          <p className="mt-1 text-[12px] text-[#666662]">
            Analytics appear once verified baseline and current measurements are recorded.
          </p>
        </div>
      )}

      {/* Recorded Before-and-After Metric Comparisons */}
      <section className="rounded-[16px] border border-[#E4E1E0] bg-white p-4 space-y-3">
        <div>
          <h3 className="text-[15px] font-semibold text-[#292929]">
            Before &amp; After Performance Comparison
          </h3>
          <p className="text-[11px] text-[#666662]">
            Factual comparisons from recorded client metrics. Zero-baseline growth percentages are shown as unavailable.
          </p>
        </div>

        {recordedMetrics.length === 0 ? (
          <p className="py-6 text-center text-[12px] text-[#666662]">
            No detailed client growth metrics have been recorded yet.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {recordedMetrics.map((m) => {
              const calc = computeGrowthSummary(m.baselineValue, m.currentValue, m.unit);
              return (
                <article
                  key={m.id}
                  className="rounded-[12px] border border-[#E4E1E0] bg-[#F8F8F6]/70 p-3.5 space-y-2 text-[12px]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h4 className="font-semibold text-[#292929]">{m.metricName}</h4>
                      <p className="text-[11px] text-[#666662]">
                        {m.projectName} · {m.category}
                      </p>
                    </div>
                    <StatusBadge
                      label={calc.pctLabel}
                      variant={m.currentValue >= m.baselineValue ? 'Approved' : 'Warning'}
                    />
                  </div>

                  <div className="grid grid-cols-3 gap-2 rounded-[10px] border border-[#E4E1E0] bg-white p-2.5 text-[11px]">
                    <div>
                      <span className="text-[#6E6E6B]">Before</span>
                      <p className="font-semibold text-[#292929]">
                        {m.baselineValue} {m.unit}
                      </p>
                    </div>
                    <div>
                      <span className="text-[#6E6E6B]">After</span>
                      <p className="font-semibold text-[#1F4A2E]">
                        {m.currentValue} {m.unit}
                      </p>
                    </div>
                    <div>
                      <span className="text-[#6E6E6B]">Change</span>
                      <p className="font-semibold text-[#292929]">{calc.absLabel}</p>
                    </div>
                  </div>

                  <p className="text-[10px] text-[#8A8A85]">
                    {m.baselinePeriod} → {m.currentPeriod} · Source: {m.dataSource}
                  </p>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
