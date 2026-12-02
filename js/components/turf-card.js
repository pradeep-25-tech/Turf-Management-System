/**
 * Luxury Turf Arena Card Component.
 */
(function (root) {
  'use strict';

  const { format, dom, icons, store } = root.TurfGrid;

  function renderTurfCard(turf, compareIds, index) {
    const isCompared = (compareIds || []).includes(turf.id);
    const isMaintenance = turf.status === 'maintenance';
    const vipMember = store.getState().vipMember;
    const effectiveBase = vipMember ? Math.round(turf.baseRate * 0.88) : turf.baseRate;
    const delayMs = Math.min(300, (Number(index) || 0) * 35);

    const nextSlotText = isMaintenance
      ? 'Maintenance'
      : turf.openSlotCount > 0
        ? `${turf.openSlotCount} slots free`
        : 'Sold out today';

    return `
      <article class="turf-card" data-turf-card="${dom.escapeHtml(turf.id)}" style="animation-delay:${delayMs}ms;">
        <div class="turf-card-media">
          <img
            src="${dom.escapeHtml(turf.image)}"
            alt="${dom.escapeHtml(turf.name)} — ${dom.escapeHtml(turf.sport)} arena"
            loading="lazy"
          />
          <div class="turf-media-top">
            <span class="badge ${isMaintenance ? 'badge-amber' : 'badge-emerald'}">
              ${icons.getSportIcon(turf.sport, 13)}
              <span>${dom.escapeHtml(turf.sport)}</span>
            </span>
            <button
              type="button"
              class="fav-btn ${turf.isFavorite ? 'is-saved' : ''}"
              data-action="toggle-favorite"
              data-turf-id="${dom.escapeHtml(turf.id)}"
              aria-label="${turf.isFavorite ? 'Remove from saved arenas' : 'Save arena to favorites'}"
              aria-pressed="${turf.isFavorite ? 'true' : 'false'}"
            >
              ${icons.ui('heart', 15, turf.isFavorite)}
            </button>
          </div>
          <div class="turf-media-bottom">
            <span class="live-slots-pill">
              <span class="live-dot" style="${isMaintenance || turf.openSlotCount === 0 ? 'background:var(--accent-amber); box-shadow:none;' : ''}"></span>
              <span>${dom.escapeHtml(nextSlotText)}</span>
            </span>
            ${turf.certification ? `<span class="badge badge-gold">${icons.ui('shield', 12)} ${dom.escapeHtml(turf.certification)}</span>` : `<span class="badge badge-neutral">${dom.escapeHtml(turf.dimensions)}</span>`}
          </div>
        </div>

        <div class="turf-card-body">
          <div class="turf-title-row">
            <div>
              <h3 class="turf-title">
                <a href="#/turf/${dom.escapeHtml(turf.id)}">${dom.escapeHtml(turf.name)}</a>
              </h3>
              <p class="turf-location">
                ${icons.ui('mapPin', 13)}
                <span>${dom.escapeHtml(turf.neighborhood)}, ${dom.escapeHtml(turf.city)}</span>
              </p>
            </div>
            <span class="rating-pill" title="${turf.reviewCount} verified reviews">
              ${icons.ui('star', 12, true)}
              <span>${turf.rating.toFixed(1)}</span>
            </span>
          </div>

          <div class="turf-specs-inline">
            <span class="badge badge-neutral">${dom.escapeHtml(turf.dimensions)}</span>
            <span class="badge badge-neutral">${dom.escapeHtml(turf.surface)}</span>
            ${turf.amenities.slice(0, 1).map((a) => `<span class="badge badge-neutral">${dom.escapeHtml(a)}</span>`).join('')}
          </div>

          <div class="turf-card-footer">
            <div class="turf-price-block">
              <span class="turf-price-main">
                ${format.formatINR(effectiveBase)}<span style="font-size:0.78rem; font-weight:500; color:var(--text-secondary);">/hr</span>
                ${vipMember ? `<span class="badge badge-gold" style="margin-left:0.35rem; font-size:0.68rem;">${icons.ui('crown', 10)} VIP</span>` : ''}
              </span>
              <span class="turf-price-sub">
                ${vipMember ? `<s style="opacity:0.65;">${format.formatINR(turf.baseRate)}</s> · ` : ''}Prime: ${format.formatINR(vipMember ? Math.round(turf.primeRate * 0.88) : turf.primeRate)}
              </span>
            </div>

            <div class="turf-card-actions">
              <button
                type="button"
                class="compare-toggle ${isCompared ? 'is-selected' : ''}"
                data-action="toggle-compare"
                data-turf-id="${dom.escapeHtml(turf.id)}"
                aria-pressed="${isCompared ? 'true' : 'false'}"
              >
                ${isCompared ? '✓ Compare' : '+ Compare'}
              </button>
              <a href="#/turf/${dom.escapeHtml(turf.id)}" class="btn btn-primary btn-sm">
                Select Slots
              </a>
            </div>
          </div>
        </div>
      </article>
    `;
  }

  root.TurfGrid = root.TurfGrid || {};
  root.TurfGrid.components = root.TurfGrid.components || {};
  root.TurfGrid.components.turfCard = { renderTurfCard };
})(window);
