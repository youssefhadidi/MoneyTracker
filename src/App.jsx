/** @format */

import { useState, useRef, useCallback } from 'react';
import './App.css';

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function getMonths(startDate) {
  const months = [];
  const now = new Date();
  const current = new Date(startDate.getFullYear(), startDate.getMonth(), 1);
  while (current.getFullYear() < now.getFullYear() || (current.getFullYear() === now.getFullYear() && current.getMonth() <= now.getMonth())) {
    months.push({
      key: `${current.getFullYear()}-${String(current.getMonth() + 1).padStart(2, '0')}`,
      label: `${MONTH_NAMES[current.getMonth()]} ${current.getFullYear()}`,
      shortLabel: `${MONTH_NAMES[current.getMonth()].slice(0, 3)} ${String(current.getFullYear()).slice(2)}`,
    });
    current.setMonth(current.getMonth() + 1);
  }
  return months.reverse(); // newest first in the form
}

// Shared computation: average yearly growth + last full year, used by both WageChart and YearlySummary
function computeGrowth(wages) {
  const byYear = {};
  for (const [key, val] of Object.entries(wages)) {
    const year = parseInt(key);
    if (!byYear[year]) byYear[year] = { total: 0, count: 0 };
    byYear[year].total += val;
    byYear[year].count++;
  }
  const sortedYears = Object.keys(byYear).map(Number).sort();
  if (sortedYears.length === 0) return { avgGrowth: null, lastFullYear: null };
  const fullYears = sortedYears.filter((y) => byYear[y].count === 12);
  const firstYearIsPartial = byYear[sortedYears[0]].count < 12;
  const deltas = [];
  for (let i = 1; i < fullYears.length; i++) {
    const prev = fullYears[i - 1];
    const curr = fullYears[i];
    if (firstYearIsPartial && prev === sortedYears[0]) continue;
    if (curr - prev === 1) {
      deltas.push(((byYear[curr].total - byYear[prev].total) / byYear[prev].total) * 100);
    }
  }
  const avgGrowth = deltas.length > 0 ? deltas.reduce((s, v) => s + v, 0) / deltas.length : null;
  const lastFullYear = fullYears[fullYears.length - 1] ?? null;
  return { avgGrowth, lastFullYear };
}

function WageChart({ wages, avgGrowth, lastFullYear, allMonths, projectionYears }) {
  const svgRef = useRef(null);
  const [hovered, setHovered] = useState(null);

  const chronological = allMonths.slice().reverse();
  const actualPoints = chronological.map((m) => ({ ...m, wage: wages[m.key] })).filter((m) => m.wage != null);

  // Build projected months: mirror each calendar month from lastFullYear with compound growth
  const projectedPoints = [];
  if (avgGrowth != null && lastFullYear != null && actualPoints.length > 0) {
    const lastKey = actualPoints[actualPoints.length - 1].key;
    let [yr, mo] = lastKey.split('-').map(Number);
    for (let i = 0; i < projectionYears * 12; i++) {
      mo++;
      if (mo > 12) {
        mo = 1;
        yr++;
      }
      const refKey = `${lastFullYear}-${String(mo).padStart(2, '0')}`;
      const baseWage = wages[refKey];
      if (baseWage != null) {
        projectedPoints.push({
          key: `proj-${yr}-${String(mo).padStart(2, '0')}`,
          label: `${MONTH_NAMES[mo - 1]} ${yr}`,
          shortLabel: `${MONTH_NAMES[mo - 1].slice(0, 3)} ${String(yr).slice(2)}`,
          wage: baseWage * Math.pow(1 + avgGrowth / 100, yr - lastFullYear),
        });
      }
    }
  }

  const allPoints = [...actualPoints, ...projectedPoints];

  if (allPoints.length < 2) {
    return <div className="chart-empty">Enter wages for at least 2 months to see the evolution chart.</div>;
  }

  const W = 800;
  const H = 260;
  const PAD = { top: 24, right: 24, bottom: 44, left: 64 };
  const chartW = W - PAD.left - PAD.right;
  const chartH = H - PAD.top - PAD.bottom;

  const wageValues = allPoints.map((d) => d.wage);
  const minWage = Math.min(...wageValues);
  const maxWage = Math.max(...wageValues);
  const wageRange = maxWage - minWage || maxWage * 0.1 || 1;

  const toX = (i) => PAD.left + (i / (allPoints.length - 1)) * chartW;
  const toY = (w) => PAD.top + chartH - ((w - minWage) / wageRange) * chartH * 0.85 - chartH * 0.075;

  const lastActualIdx = actualPoints.length - 1;

  const actualLinePoints = actualPoints.map((d, i) => `${toX(i)},${toY(d.wage)}`).join(' ');
  const actualAreaPath = [
    `M ${PAD.left} ${PAD.top + chartH}`,
    ...actualPoints.map((d, i) => `L ${toX(i)} ${toY(d.wage)}`),
    `L ${toX(lastActualIdx)} ${PAD.top + chartH}`,
    'Z',
  ].join(' ');

  const projLinePoints =
    projectedPoints.length > 0
      ? [`${toX(lastActualIdx)},${toY(actualPoints[lastActualIdx].wage)}`, ...projectedPoints.map((d, i) => `${toX(lastActualIdx + 1 + i)},${toY(d.wage)}`)].join(' ')
      : '';

  const TICK_COUNT = 4;
  const yTicks = Array.from({ length: TICK_COUNT }, (_, i) => {
    const val = minWage + (wageRange * i) / (TICK_COUNT - 1);
    return { val, y: toY(val) };
  });

  const maxLabels = 10;
  const labelStep = Math.ceil(allPoints.length / maxLabels);
  const xLabelIndices = new Set(allPoints.map((_, i) => i).filter((i) => i % labelStep === 0));
  xLabelIndices.add(allPoints.length - 1);

  const dividerX = toX(lastActualIdx);

  // Mouse → SVG coordinate conversion, snap to nearest data point
  const handleMouseMove = (e) => {
    const svg = svgRef.current;
    if (!svg) return;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const { x: svgX } = pt.matrixTransform(svg.getScreenCTM().inverse());
    const idx = Math.max(0, Math.min(allPoints.length - 1, Math.round(((svgX - PAD.left) / chartW) * (allPoints.length - 1))));
    setHovered({ idx, isProjected: idx > lastActualIdx });
  };

  // Tooltip geometry
  let tooltip = null;
  if (hovered) {
    const { idx, isProjected } = hovered;
    const pt = allPoints[idx];
    const x = toX(idx);
    const y = toY(pt.wage);
    const ttW = 140;
    const ttH = isProjected ? 54 : 44;
    const ttX = x + chartW * 0.4 > W - PAD.right ? x - ttW - 10 : x + 10;
    const ttY = Math.max(PAD.top, Math.min(y - ttH / 2, PAD.top + chartH - ttH));

    tooltip = { x, y, ttX, ttY, ttW, ttH, pt, isProjected };
  }

  return (
    <div className="chart-wrapper">
      <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="wage-chart" style={{ cursor: 'crosshair' }} onMouseMove={handleMouseMove} onMouseLeave={() => setHovered(null)}>
        <defs>
          <linearGradient id="areaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.25" />
            <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {/* Grid lines + Y labels */}
        {yTicks.map((tick, i) => (
          <g key={i}>
            <line x1={PAD.left} y1={tick.y} x2={W - PAD.right} y2={tick.y} stroke="var(--border)" strokeWidth="1" />
            <text x={PAD.left - 10} y={tick.y + 4} textAnchor="end" fontSize="11" fill="var(--text)">
              {Math.round(tick.val).toLocaleString()}
            </text>
          </g>
        ))}

        {/* Actual area fill */}
        <path d={actualAreaPath} fill="url(#areaGrad)" />

        {/* Actual line */}
        <polyline points={actualLinePoints} fill="none" stroke="var(--accent)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />

        {/* Projected line — dashed, slightly faded */}
        {projectedPoints.length > 0 && (
          <polyline points={projLinePoints} fill="none" stroke="var(--accent)" strokeWidth="2" strokeDasharray="6 4" strokeLinejoin="round" strokeLinecap="round" opacity="0.5" />
        )}

        {/* Vertical divider between actual and projected */}
        {projectedPoints.length > 0 && <line x1={dividerX} y1={PAD.top} x2={dividerX} y2={PAD.top + chartH} stroke="var(--border)" strokeWidth="1" strokeDasharray="4 3" />}

        {/* Dots on actual data points */}
        {actualPoints.map((d, i) => (
          <circle key={d.key} cx={toX(i)} cy={toY(d.wage)} r="3" fill="var(--accent)" stroke="var(--bg)" strokeWidth="2" />
        ))}

        {/* X-axis labels spanning all points */}
        {allPoints.map((d, i) =>
          xLabelIndices.has(i) ? (
            <text key={d.key} x={toX(i)} y={H - 8} textAnchor="middle" fontSize="11" fill="var(--text)">
              {d.shortLabel}
            </text>
          ) : null,
        )}

        {/* Hover tooltip */}
        {tooltip && (
          <g>
            {/* Crosshair */}
            <line x1={tooltip.x} y1={PAD.top} x2={tooltip.x} y2={PAD.top + chartH} stroke="var(--text-h)" strokeWidth="1" opacity="0.2" />
            {/* Highlighted dot */}
            <circle cx={tooltip.x} cy={tooltip.y} r="5" fill="var(--bg)" stroke="var(--accent)" strokeWidth="2.5" />
            {/* Box */}
            <rect x={tooltip.ttX} y={tooltip.ttY} width={tooltip.ttW} height={tooltip.ttH} rx="6" fill="var(--bg)" stroke="var(--border)" strokeWidth="1" />
            {/* Month label */}
            <text x={tooltip.ttX + 10} y={tooltip.ttY + 16} fontSize="11" fill="var(--text)">
              {tooltip.pt.label}
            </text>
            {/* Wage value */}
            <text x={tooltip.ttX + 10} y={tooltip.ttY + 34} fontSize="14" fontWeight="600" fill="var(--accent)" fontFamily="monospace">
              {Math.round(tooltip.pt.wage).toLocaleString()} €
            </text>
            {/* Projected badge */}
            {tooltip.isProjected && (
              <text x={tooltip.ttX + 10} y={tooltip.ttY + 48} fontSize="10" fill="var(--text)" opacity="0.6">
                projected
              </text>
            )}
          </g>
        )}
      </svg>
    </div>
  );
}

const DEFAULT_PROJECTION_YEARS = 5;

function YearlySummary({ wages, projectionYears }) {
  const currentYear = new Date().getFullYear();

  // Group wages by year
  const byYear = {};
  for (const [key, val] of Object.entries(wages)) {
    const year = parseInt(key);
    if (!byYear[year]) byYear[year] = { total: 0, count: 0 };
    byYear[year].total += val;
    byYear[year].count++;
  }

  const sortedYears = Object.keys(byYear).map(Number).sort();
  if (sortedYears.length === 0) return null;

  // A year is "full" if it has 12 months of recorded data
  const fullYears = sortedYears.filter((y) => byYear[y].count === 12);
  const firstYearIsPartial = byYear[sortedYears[0]].count < 12;

  // YoY % changes for display — skip any change involving the current year or the partial first year
  const displayChanges = {};
  for (let i = 1; i < sortedYears.length; i++) {
    const prev = sortedYears[i - 1];
    const curr = sortedYears[i];
    if (curr === currentYear) continue;
    if (firstYearIsPartial && prev === sortedYears[0]) continue; // skip partial first year
    const pct = ((byYear[curr].total - byYear[prev].total) / byYear[prev].total) * 100;
    displayChanges[`${prev}-${curr}`] = { pct };
  }

  // Average growth using only consecutive full-year pairs, excluding the partial first year
  const fullYearDeltas = [];
  for (let i = 1; i < fullYears.length; i++) {
    const prev = fullYears[i - 1];
    const curr = fullYears[i];
    if (firstYearIsPartial && prev === sortedYears[0]) continue; // explicit guard
    if (curr - prev === 1) {
      fullYearDeltas.push(((byYear[curr].total - byYear[prev].total) / byYear[prev].total) * 100);
    }
  }
  const avgGrowth = fullYearDeltas.length > 0 ? fullYearDeltas.reduce((s, v) => s + v, 0) / fullYearDeltas.length : null;

  // Projections: projectionYears years starting right after the last full year
  const lastFull = fullYears[fullYears.length - 1];
  const projections = [];
  if (avgGrowth != null && lastFull) {
    let base = byYear[lastFull].total;
    for (let i = 1; i <= projectionYears; i++) {
      const year = lastFull + i;
      base *= 1 + avgGrowth / 100;
      projections.push({ year, total: base, isCurrent: year === currentYear });
    }
  }

  return (
    <div className="yearly-summary">
      <h2>Year Summary</h2>
      <div className="yearly-content">
        {/* Left: actual year rows */}
        <div className="year-rows">
          {sortedYears.map((year, idx) => {
            const data = byYear[year];
            const isCurrent = year === currentYear;
            const isPartial = data.count < 12;
            const nextYear = sortedYears[idx + 1];
            const change = nextYear ? displayChanges[`${year}-${nextYear}`] : null;

            return (
              <div key={year} className="year-group">
                <div className={`year-row${isCurrent ? ' current' : ''}${isPartial ? ' partial' : ''}`}>
                  <span className="year-name">{year}</span>
                  <span className="year-total">{Math.round(data.total).toLocaleString()} €</span>
                  {isPartial && (
                    <span className="year-tag">
                      {data.count} mo{isCurrent ? '' : '*'}
                    </span>
                  )}
                </div>
                {change && (
                  <div className={`year-delta ${change.pct >= 0 ? 'up' : 'down'}`}>
                    {change.pct >= 0 ? '↑' : '↓'} {change.pct >= 0 ? '+' : ''}
                    {change.pct.toFixed(1)}%
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Right: stats + projections */}
        <div className="yearly-aside">
          {avgGrowth != null && (
            <div className="avg-card">
              <span className="avg-label">Avg. yearly growth</span>
              <span className="avg-value">
                {avgGrowth >= 0 ? '+' : ''}
                {avgGrowth.toFixed(1)}%
              </span>
              <span className="avg-basis">
                over {fullYearDeltas.length} full-year pair{fullYearDeltas.length > 1 ? 's' : ''}
              </span>
            </div>
          )}

          {projections.length > 0 && (
            <div className="projections">
              <h3>Projections</h3>
              {projections.map((p) => (
                <div key={p.year} className={`proj-row${p.isCurrent ? ' proj-current' : ''}`}>
                  <span className="proj-year">{p.year}</span>
                  <span className="proj-total">~{Math.round(p.total).toLocaleString()} €</span>
                  {p.isCurrent && <span className="proj-tag">est.</span>}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

const DEFAULT_START = '2022-04';

function App() {
  const [startMonth, setStartMonth] = useState(() => {
    return localStorage.getItem('startMonth') || DEFAULT_START;
  });

  const [projectionYears, setProjectionYears] = useState(() => {
    const saved = localStorage.getItem('projectionYears');
    return saved ? parseInt(saved) : DEFAULT_PROJECTION_YEARS;
  });

  const startDate = new Date(parseInt(startMonth.split('-')[0]), parseInt(startMonth.split('-')[1]) - 1, 1);
  const allMonths = getMonths(startDate);

  const [wages, setWages] = useState(() => {
    try {
      const saved = localStorage.getItem('wages');
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });

  const { avgGrowth, lastFullYear } = computeGrowth(wages);

  const [inputs, setInputs] = useState(() => {
    try {
      const saved = localStorage.getItem('wages');
      const parsed = saved ? JSON.parse(saved) : {};
      return Object.fromEntries(Object.entries(parsed).map(([k, v]) => [k, String(v)]));
    } catch {
      return {};
    }
  });

  const handleChange = (key, value) => {
    setInputs((prev) => ({ ...prev, [key]: value }));
  };

  const handleSave = (key) => {
    const raw = inputs[key];
    if (raw === '' || raw == null) {
      const updated = { ...wages };
      delete updated[key];
      setWages(updated);
      localStorage.setItem('wages', JSON.stringify(updated));
      return;
    }
    const num = parseFloat(raw);
    if (!isNaN(num) && num >= 0) {
      const updated = { ...wages, [key]: num };
      setWages(updated);
      localStorage.setItem('wages', JSON.stringify(updated));
    }
  };

  const fileInputRef = useRef(null);

  const handleImportJSON = useCallback((e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const data = JSON.parse(evt.target.result);
        const validEntries = {};
        for (const [key, val] of Object.entries(data)) {
          if (/^\d{4}-\d{2}$/.test(key) && typeof val === 'number' && val >= 0) {
            validEntries[key] = val;
          }
        }
        const merged = { ...wages, ...validEntries };
        setWages(merged);
        setInputs(Object.fromEntries(Object.entries(merged).map(([k, v]) => [k, String(v)])));
        localStorage.setItem('wages', JSON.stringify(merged));
      } catch {
        alert('Invalid JSON file.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  }, [wages]);

  const filledCount = Object.keys(wages).length;

  return (
    <div id="wage-tracker">
      <header className="tracker-header">
        <h1>Wage Evolution</h1>
        <p className="subtitle">
          {filledCount} of {allMonths.length} months recorded
        </p>
        <input
          ref={fileInputRef}
          type="file"
          accept=".json"
          style={{ display: 'none' }}
          onChange={handleImportJSON}
        />
        <div className="header-actions">
          <label className="start-month-label">
            Start month
            <input
              type="month"
              value={startMonth}
              max={new Date().toISOString().slice(0, 7)}
              onChange={(e) => {
                const val = e.target.value;
                if (val) {
                  setStartMonth(val);
                  localStorage.setItem('startMonth', val);
                }
              }}
            />
          </label>
          <label className="start-month-label">
            Projection years
            <input
              type="number"
              min="1"
              max="30"
              value={projectionYears}
              onChange={(e) => {
                const val = Math.max(1, Math.min(30, parseInt(e.target.value) || 1));
                setProjectionYears(val);
                localStorage.setItem('projectionYears', String(val));
              }}
            />
          </label>
          <button className="import-btn" onClick={() => fileInputRef.current?.click()}>
            Import JSON
          </button>
        </div>
      </header>

      <WageChart wages={wages} avgGrowth={avgGrowth} lastFullYear={lastFullYear} allMonths={allMonths} projectionYears={projectionYears} />

      <YearlySummary wages={wages} projectionYears={projectionYears} />

      <div className="months-grid">
        {allMonths.map((month) => {
          const saved = wages[month.key];
          const inputVal = inputs[month.key] ?? (saved != null ? String(saved) : '');
          const isDirty = inputVal !== (saved != null ? String(saved) : '');

          return (
            <div key={month.key} className={`month-card${saved != null ? ' filled' : ''}`}>
              <span className="month-label">{month.label}</span>
              <div className="month-input-row">
                <input
                  type="number"
                  min="0"
                  step="100"
                  placeholder="—"
                  value={inputVal}
                  onChange={(e) => handleChange(month.key, e.target.value)}
                  onBlur={() => handleSave(month.key)}
                  onKeyDown={(e) => e.key === 'Enter' && handleSave(month.key)}
                  aria-label={`Wage for ${month.label}`}
                />
                <span className="currency">€</span>
                {isDirty && (
                  <button className="save-btn" onClick={() => handleSave(month.key)} aria-label="Save">
                    ✓
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default App;
