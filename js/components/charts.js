/**
 * Pure SVG Executive Revenue, Sport-Mix Donut & Arena Utilization Charts.
 */
(function (root) {
  'use strict';

  const { format, dom } = root.TurfGrid;

  const DONUT_PALETTE = ['#10b981', '#e5c158', '#38bdf8', '#a3e635', '#f59e0b'];

  function formatCompactInr(val) {
    const n = Number(val) || 0;
    if (n >= 100000) return `₹${(n / 100000).toFixed(1).replace(/\.0$/, '')}L`;
    if (n >= 1000) return `₹${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
    return `₹${Math.round(n)}`;
  }

  function renderRevenueBarChart(dailySeries) {
    if (!Array.isArray(dailySeries) || dailySeries.length === 0) {
      return '<p style="color:var(--text-secondary);">No revenue data yet.</p>';
    }

    const width = 560;
    const height = 228;
    const padLeft = 52;
    const padRight = 18;
    const padTop = 28;
    const padBottom = 34;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;

    const maxRev = Math.max(2500, ...dailySeries.map((d) => d.revenue));
    const stepX = plotW / dailySeries.length;
    const barW = Math.min(34, stepX * 0.48);

    const gridLines = [0, 0.5, 1].map((ratio) => {
      const y = padTop + plotH * (1 - ratio);
      const val = Math.round(maxRev * ratio);
      return `
        <line x1="${padLeft}" y1="${y}" x2="${width - padRight}" y2="${y}" stroke="var(--border-subtle)" stroke-dasharray="3 3" />
        <text x="${padLeft - 8}" y="${y + 4}" text-anchor="end" fill="var(--text-muted)" font-size="10" font-family="monospace">${formatCompactInr(val)}</text>
      `;
    });

    const points = dailySeries.map((item, idx) => {
      const valH = Math.max(4, (item.revenue / maxRev) * plotH);
      const cx = padLeft + idx * stepX + stepX / 2;
      const y = padTop + plotH - valH;
      return { cx, y, valH, item };
    });

    // Smooth quadratic polyline + gradient area fill beneath revenue points
    let lineD = '';
    if (points.length) {
      lineD = `M ${points[0].cx} ${points[0].y}`;
      for (let i = 1; i < points.length; i += 1) {
        const prev = points[i - 1];
        const curr = points[i];
        const midX = (prev.cx + curr.cx) / 2;
        lineD += ` C ${midX} ${prev.y}, ${midX} ${curr.y}, ${curr.cx} ${curr.y}`;
      }
    }
    const baseLineY = padTop + plotH;
    const areaD = points.length
      ? `${lineD} L ${points[points.length - 1].cx} ${baseLineY} L ${points[0].cx} ${baseLineY} Z`
      : '';

    const bars = points.map(({ cx, y, valH, item }) => {
      const x = cx - barW / 2;
      const fill = item.isToday ? 'var(--accent-gold)' : 'var(--accent-primary)';

      return `
        <g>
          <rect
            class="chart-bar-rect"
            x="${x}"
            y="${y}"
            width="${barW}"
            height="${valH}"
            rx="6"
            fill="${fill}"
            opacity="${item.revenue === 0 ? '0.18' : item.isToday ? '0.88' : '0.42'}"
          >
            <title>${dom.escapeHtml(item.iso)}: ${format.formatINR(item.revenue)}</title>
          </rect>
          <circle
            cx="${cx}"
            cy="${y}"
            r="${item.isToday ? 4.5 : 3.2}"
            fill="${fill}"
            stroke="var(--bg-surface)"
            stroke-width="1.5"
          >
            <title>${dom.escapeHtml(item.iso)}: ${format.formatINR(item.revenue)}</title>
          </circle>
          <text x="${cx}" y="${y - 9}" text-anchor="middle" fill="${item.isToday ? 'var(--accent-gold)' : 'var(--text-secondary)'}" font-size="10" font-weight="${item.isToday ? '700' : '500'}" font-family="monospace">
            ${item.revenue > 0 ? formatCompactInr(item.revenue) : ''}
          </text>
          <text x="${cx}" y="${height - 10}" text-anchor="middle" fill="${item.isToday ? 'var(--accent-gold)' : 'var(--text-secondary)'}" font-size="11" font-weight="${item.isToday ? '700' : '500'}">
            ${dom.escapeHtml(item.label)}
          </text>
        </g>
      `;
    });

    return `
      <div class="chart-wrap">
        <svg viewBox="0 0 ${width} ${height}" style="min-width:440px; width:100%;" role="img" aria-label="7-Day Revenue Trend and Bar Chart">
          <defs>
            <linearGradient id="tg-rev-area-grad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="var(--accent-primary)" stop-opacity="0.28" />
              <stop offset="100%" stop-color="var(--accent-primary)" stop-opacity="0.01" />
            </linearGradient>
          </defs>
          ${gridLines.join('')}
          ${areaD ? `<path d="${areaD}" fill="url(#tg-rev-area-grad)" />` : ''}
          ${lineD ? `<path d="${lineD}" fill="none" stroke="var(--accent-primary)" stroke-width="2" opacity="0.85" />` : ''}
          ${bars.join('')}
        </svg>
      </div>
    `;
  }

  function renderSportMixDonut(sportMixSeries) {
    if (!Array.isArray(sportMixSeries) || sportMixSeries.length === 0) {
      return '<p style="color:var(--text-secondary);">No booking category data yet.</p>';
    }

    const total = sportMixSeries.reduce((sum, s) => sum + s.revenue, 0) || 1;
    const radius = 58;
    const circumference = 2 * Math.PI * radius;
    let offset = 0;

    const rings = sportMixSeries.map((item, idx) => {
      const fraction = item.revenue / total;
      const segLen = fraction * circumference;
      const color = DONUT_PALETTE[idx % DONUT_PALETTE.length];
      const strokeDasharray = `${segLen} ${circumference}`;
      const strokeDashoffset = -offset;
      offset += segLen;

      return `
        <circle
          cx="85"
          cy="85"
          r="${radius}"
          fill="none"
          stroke="${color}"
          stroke-width="20"
          stroke-dasharray="${strokeDasharray}"
          stroke-dashoffset="${strokeDashoffset}"
          transform="rotate(-90 85 85)"
        >
          <title>${dom.escapeHtml(item.category)}: ${format.formatINR(item.revenue)}</title>
        </circle>
      `;
    });

    return `
      <div class="donut-layout">
        <svg viewBox="0 0 170 170" width="170" height="170" style="margin-inline:auto;" role="img" aria-label="Sport Category Revenue Mix">
          <circle cx="85" cy="85" r="${radius}" fill="none" stroke="var(--bg-elevated)" stroke-width="20" />
          ${rings.join('')}
          <text x="85" y="80" text-anchor="middle" fill="var(--text-muted)" font-size="10" font-family="sans-serif">TOTAL GROSS</text>
          <text x="85" y="98" text-anchor="middle" fill="var(--text-primary)" font-size="13.5" font-weight="700" font-family="monospace">${format.formatINR(total)}</text>
        </svg>

        <div style="display:flex; flex-direction:column; gap:0.65rem;">
          ${sportMixSeries.map((item, idx) => {
            const pct = Math.round((item.revenue / total) * 100);
            const color = DONUT_PALETTE[idx % DONUT_PALETTE.length];
            return `
              <div style="display:flex; align-items:center; justify-content:space-between; gap:0.75rem; font-size:0.85rem;">
                <span style="display:inline-flex; align-items:center; gap:0.5rem;">
                  <span style="width:10px; height:10px; border-radius:3px; background:${color}; display:inline-block;"></span>
                  <strong>${dom.escapeHtml(item.category)}</strong>
                  <span style="color:var(--text-muted);">(${item.bookings})</span>
                </span>
                <span class="mono" style="font-weight:600;">${pct}% · ${format.formatINR(item.revenue)}</span>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;
  }

  function renderTurfOccupancyBars(turfUtilization) {
    if (!Array.isArray(turfUtilization) || turfUtilization.length === 0) {
      return '<p style="color:var(--text-secondary);">No arenas configured.</p>';
    }

    const maxRev = Math.max(1000, ...turfUtilization.map((t) => t.revenue));

    return `
      <div style="display:flex; flex-direction:column; gap:0.8rem;">
        ${turfUtilization.slice(0, 8).map((item) => {
          const pct = Math.min(100, Math.round((item.revenue / maxRev) * 100));
          return `
            <div>
              <div style="display:flex; justify-content:space-between; font-size:0.84rem; margin-bottom:0.28rem; gap:0.5rem;">
                <span style="font-weight:600; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${dom.escapeHtml(item.name)}</span>
                <span class="mono" style="color:var(--text-secondary); flex-shrink:0;">
                  ${item.hours} hrs · <strong style="color:var(--text-primary);">${format.formatINR(item.revenue)}</strong>
                </span>
              </div>
              <div style="height:8px; border-radius:999px; background:var(--bg-elevated); overflow:hidden;">
                <div style="width:${Math.max(4, pct)}%; height:100%; border-radius:999px; background:linear-gradient(90deg, var(--accent-primary), var(--accent-gold));"></div>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;
  }

  function renderBreakdownBars(items, emptyMessage) {
    if (!Array.isArray(items) || items.length === 0) {
      return `<p style="color:var(--text-secondary); font-size:0.86rem;">${dom.escapeHtml(emptyMessage || 'No data in this category.')}</p>`;
    }

    const maxRev = Math.max(100, ...items.map((x) => x.revenue || 0));
    return `
      <div style="display:flex; flex-direction:column; gap:0.75rem;">
        ${items.map((item, idx) => {
          const pct = Math.min(100, Math.round(((item.revenue || 0) / maxRev) * 100));
          const color = DONUT_PALETTE[idx % DONUT_PALETTE.length];
          return `
            <div>
              <div style="display:flex; justify-content:space-between; font-size:0.83rem; margin-bottom:0.25rem; gap:0.5rem;">
                <span style="font-weight:600; display:inline-flex; align-items:center; gap:0.45rem;">
                  <span class="cat-color-dot" style="background:${color};"></span>
                  <span>${dom.escapeHtml(item.label)}</span>
                  <span style="color:var(--text-muted); font-weight:500;">(${item.bookings})</span>
                </span>
                <span class="mono" style="font-weight:600;">${format.formatINR(item.revenue)}</span>
              </div>
              <div style="height:7px; border-radius:999px; background:var(--bg-elevated); overflow:hidden;">
                <div style="width:${item.revenue > 0 ? Math.max(4, pct) : 0}%; height:100%; border-radius:999px; background:${color};"></div>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;
  }

  root.TurfGrid = root.TurfGrid || {};
  root.TurfGrid.components = root.TurfGrid.components || {};
  root.TurfGrid.components.charts = {
    renderRevenueBarChart,
    renderSportMixDonut,
    renderTurfOccupancyBars,
    renderBreakdownBars,
  };
})(window);
