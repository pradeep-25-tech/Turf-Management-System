/**
 * Clean Explore Arenas View: Uncluttered Hero + Unified Simple Search Bar + Wrapping Sport Pills.
 */
(function (root) {
  'use strict';

  const { format, dom, api, store, components, seed, icons } = root.TurfGrid;

  const SPORTS = ['All', ...seed.SPORTS_CATALOG.map((s) => s.name)];

  async function renderExploreView(rootEl) {
    const state = store.getState();
    const data = await api.TurfService.listTurfs({
      ...state.filters,
      date: state.selectedDate,
    });
    const allCatalog = await api.TurfService.listTurfs({ date: state.selectedDate });
    const featured = allCatalog.turfs.find((t) => t.featured) || allCatalog.turfs[0];

    rootEl.innerHTML = `
      <section class="hero-section">
        <div class="container hero-grid">
          <div>
            <div class="hero-eyebrow">
              ${icons.ui('sparkles', 14)}
              <span>${data.totalOpenTonight} Slots Open Across 7 Championship Sports</span>
            </div>
            <h1 class="hero-title">
              Play Under the Lights. <span class="accent-word">Book Elite Turfs</span> in Seconds.
            </h1>
            <p class="hero-subtitle">
              Reserve championship turf pitches and floodlit courts across Football, Cricket, Badminton, Tennis, Basketball, Volleyball &amp; Kabaddi.
            </p>

            <div class="hero-actions">
              <button type="button" class="btn btn-primary btn-lg" id="hero-browse-btn">
                ${icons.ui('search', 17)}
                <span>Search &amp; Browse Arenas</span>
              </button>
              ${featured ? `
                <a href="#/turf/${dom.escapeHtml(featured.id)}" class="btn btn-secondary btn-lg">
                  Book Featured Pitch →
                </a>
              ` : ''}
            </div>

            <div class="hero-stats">
              <div class="hero-stat-item">
                <span class="hero-stat-value mono">${allCatalog.totalCatalogCount}</span>
                <span class="hero-stat-label">Flagship Arenas</span>
              </div>
              <div class="hero-stat-item">
                <span class="hero-stat-value mono">7 Sports</span>
                <span class="hero-stat-label">Turf &amp; Court Disciplines</span>
              </div>
              <div class="hero-stat-item">
                <span class="hero-stat-value mono" style="color:var(--accent-gold);">Black VIP</span>
                <span class="hero-stat-label">-12% Member Slots + Series</span>
              </div>
            </div>
          </div>

          ${featured ? `
            <aside class="spotlight-card" aria-label="Featured Arena">
              <div class="spotlight-img-wrap">
                <img src="${dom.escapeHtml(featured.image)}" alt="${dom.escapeHtml(featured.name)}" />
                <div class="spotlight-overlay-badge">
                  <span class="badge badge-gold">${icons.ui('crown', 12)} Featured Pitch · ${icons.ui('star', 11, true)} ${featured.rating.toFixed(1)}</span>
                </div>
              </div>
              <div class="spotlight-body">
                <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:0.75rem;">
                  <div>
                    <h2 style="font-size:1.2rem;">${dom.escapeHtml(featured.name)}</h2>
                    <p style="font-size:0.84rem; color:var(--text-secondary);">
                      ${dom.escapeHtml(featured.neighborhood)}, ${dom.escapeHtml(featured.city)} · ${dom.escapeHtml(featured.lightingLux)}
                    </p>
                  </div>
                  <span class="mono" style="font-weight:700; color:var(--accent-primary);">
                    ${format.formatINR(state.vipMember ? Math.round(featured.baseRate * 0.88) : featured.baseRate)}/hr
                  </span>
                </div>

                <div>
                  <div style="font-size:0.76rem; color:var(--text-secondary); margin-bottom:0.4rem;">
                    Next open slots for ${dom.escapeHtml(format.formatDateHuman(state.selectedDate))}:
                  </div>
                  <div class="spotlight-mini-slots">
                    ${featured.nextAvailableHours.length
                      ? featured.nextAvailableHours.map((h) => `<span class="mini-slot-chip">${format.formatHourLabel(h)}</span>`).join('')
                      : '<span class="badge badge-amber">Limited availability</span>'}
                  </div>
                </div>

                <a href="#/turf/${dom.escapeHtml(featured.id)}" class="btn btn-primary" style="width:100%;">
                  Reserve ${dom.escapeHtml(featured.sport)} Slots →
                </a>
              </div>
            </aside>
          ` : ''}
        </div>
      </section>

      <section class="container" id="arenas-catalog" style="padding-top:0.5rem;">
        <div class="simple-search-bar">
          <div class="simple-search-row">
            <div class="search-input-wrap">
              <span class="search-input-icon">${icons.ui('search', 16)}</span>
              <input
                type="search"
                class="input"
                id="filter-search-input"
                placeholder="Search by arena name, sport, or city..."
                value="${dom.escapeHtml(state.filters.search)}"
                aria-label="Search arenas by name, sport, or city"
              />
            </div>

            <select class="select" id="filter-city-select" aria-label="Filter by city">
              <option value="All" ${state.filters.city === 'All' ? 'selected' : ''}>All Cities</option>
              ${allCatalog.cities.map((c) => `<option value="${dom.escapeHtml(c)}" ${state.filters.city === c ? 'selected' : ''}>${dom.escapeHtml(c)}</option>`).join('')}
            </select>

            <select class="select" id="filter-sort-select" aria-label="Sort arenas">
              <option value="recommended" ${state.filters.sortBy === 'recommended' ? 'selected' : ''}>Sort: Recommended</option>
              <option value="price-asc" ${state.filters.sortBy === 'price-asc' ? 'selected' : ''}>Price: Low to High</option>
              <option value="price-desc" ${state.filters.sortBy === 'price-desc' ? 'selected' : ''}>Price: High to Low</option>
              <option value="rating" ${state.filters.sortBy === 'rating' ? 'selected' : ''}>Highest Rated</option>
              <option value="availability" ${state.filters.sortBy === 'availability' ? 'selected' : ''}>Most Slots Open</option>
            </select>

            <div class="search-meta-actions">
              <span class="mono" id="results-count-label" style="font-size:0.82rem; color:var(--text-secondary);">
                ${data.turfs.length} arenas
              </span>
              <button type="button" class="btn btn-ghost btn-sm" id="reset-filters-btn">Reset</button>
            </div>
          </div>

          <div class="sport-chips" role="group" aria-label="Filter by sport">
            ${SPORTS.map((sport) => {
              const count = sport === 'All' ? allCatalog.totalCatalogCount : (allCatalog.sportCounts[sport] || 0);
              return `
                <button
                  type="button"
                  class="chip-btn ${state.filters.sport === sport ? 'is-active' : ''}"
                  data-filter-sport="${dom.escapeHtml(sport)}"
                >
                  ${sport === 'All' ? icons.ui('compass', 14) : icons.getSportIcon(sport, 14)}
                  <span>${dom.escapeHtml(sport === 'All' ? 'All Sports' : sport)}</span>
                  <span style="font-size:0.74rem; font-weight:500;">(${count})</span>
                </button>
              `;
            }).join('')}
          </div>
        </div>

        <div id="explore-results-grid"></div>
      </section>

      <div id="compare-tray-slot"></div>
    `;

    const refreshResultsGridOnly = async () => {
      const currentState = store.getState();
      const latest = await api.TurfService.listTurfs({
        ...currentState.filters,
        date: currentState.selectedDate,
      });

      const countEl = rootEl.querySelector('#results-count-label');
      const gridWrap = rootEl.querySelector('#explore-results-grid');

      if (countEl) countEl.textContent = `${latest.turfs.length} ${latest.turfs.length === 1 ? 'arena' : 'arenas'}`;

      if (latest.turfs.length === 0) {
        gridWrap.innerHTML = `
          <div class="empty-state" style="margin-top:1.5rem;">
            <h3 style="color:var(--text-primary); margin-bottom:0.4rem;">No arenas match your search</h3>
            <p>Try a different keyword, city, or sport filter.</p>
            <button type="button" class="btn btn-secondary btn-sm" id="empty-reset-btn" style="margin-top:1rem;">
              Clear Search &amp; Filters
            </button>
          </div>
        `;
        const emptyReset = gridWrap.querySelector('#empty-reset-btn');
        if (emptyReset) {
          emptyReset.addEventListener('click', () => {
            store.resetFilters();
            renderExploreView(rootEl);
          });
        }
      } else {
        gridWrap.innerHTML = `
          <div class="turf-grid">
            ${latest.turfs.map((turf, idx) => components.turfCard.renderTurfCard(turf, currentState.compareIds, idx)).join('')}
          </div>
        `;
      }

      gridWrap.querySelectorAll('[data-action="toggle-favorite"]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const id = btn.getAttribute('data-turf-id');
          const res = await api.TurfService.toggleFavorite(id);
          dom.showToast(res.isFavorite ? 'Added to Saved Arenas.' : 'Removed from Saved Arenas.', 'info');
          refreshResultsGridOnly();
        });
      });

      gridWrap.querySelectorAll('[data-action="toggle-compare"]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.getAttribute('data-turf-id');
          const res = store.toggleCompare(id);
          if (res.limitReached) {
            dom.showToast('You can compare up to 3 turfs side-by-side.', 'error');
            return;
          }
          refreshResultsGridOnly();
          renderCompareTray();
        });
      });
    };

    const renderCompareTray = async () => {
      const traySlot = rootEl.querySelector('#compare-tray-slot');
      const ids = store.getState().compareIds;
      if (!ids.length) {
        traySlot.innerHTML = '';
        return;
      }

      const catalog = await api.TurfService.listTurfs({ date: store.getState().selectedDate });
      const selectedTurfs = catalog.turfs.filter((t) => ids.includes(t.id));

      traySlot.innerHTML = `
        <div class="compare-tray" role="region" aria-label="Arena Comparison">
          <div style="display:flex; flex-wrap:wrap; align-items:center; gap:0.5rem;">
            <span style="font-size:0.84rem; font-weight:700;">Compare (${selectedTurfs.length}/3):</span>
            ${selectedTurfs.map((t) => `<span class="badge badge-emerald">${dom.escapeHtml(t.name)}</span>`).join('')}
          </div>
          <div style="display:flex; gap:0.5rem;">
            <button type="button" class="btn btn-ghost btn-sm" id="compare-clear-btn">Clear</button>
            <button type="button" class="btn btn-primary btn-sm" id="compare-open-btn" ${selectedTurfs.length < 2 ? 'disabled' : ''}>
              Compare Side-by-Side
            </button>
          </div>
        </div>
      `;

      traySlot.querySelector('#compare-clear-btn').addEventListener('click', () => {
        store.clearCompare();
        refreshResultsGridOnly();
        renderCompareTray();
      });

      const openBtn = traySlot.querySelector('#compare-open-btn');
      if (openBtn) {
        openBtn.addEventListener('click', () => openCompareModal(selectedTurfs));
      }
    };

    const openCompareModal = (selectedTurfs) => {
      const rows = [
        ['Sport', (t) => t.sport],
        ['Location', (t) => `${t.neighborhood}, ${t.city}`],
        ['Certification', (t) => t.certification || 'Club Pro'],
        ['Dimensions', (t) => t.dimensions],
        ['Surface', (t) => t.surface],
        ['Shock Absorption', (t) => t.shockAbsorption || 'Pro Cushion'],
        ['Lighting', (t) => t.lightingLux],
        ['Daylight Rate', (t) => `${format.formatINR(t.baseRate)}/hr`],
        ['Prime Night Rate', (t) => `${format.formatINR(t.primeRate)}/hr`],
        ['Rating', (t) => `${t.rating.toFixed(1)} (${t.reviewCount})`],
        ['Open Slots', (t) => `${t.openSlotCount} slots`],
      ];

      const tableHtml = `
        <div class="table-scroll">
          <table class="data-table">
            <thead>
              <tr>
                <th>Spec</th>
                ${selectedTurfs.map((t) => `<th>${dom.escapeHtml(t.name)}</th>`).join('')}
              </tr>
            </thead>
            <tbody>
              ${rows.map(([label, getter]) => `
                <tr>
                  <td style="font-weight:600; color:var(--text-secondary);">${dom.escapeHtml(label)}</td>
                  ${selectedTurfs.map((t) => `<td>${dom.escapeHtml(getter(t))}</td>`).join('')}
                </tr>
              `).join('')}
              <tr>
                <td></td>
                ${selectedTurfs.map((t) => `
                  <td>
                    <a href="#/turf/${dom.escapeHtml(t.id)}" class="btn btn-primary btn-sm" data-compare-go="true">
                      Book Slots
                    </a>
                  </td>
                `).join('')}
              </tr>
            </tbody>
          </table>
        </div>
      `;

      dom.openModal({
        title: 'Side-by-Side Arena Comparison',
        subtitle: 'Compare certifications, dimensions, shock absorption, lighting & rates.',
        contentHtml: tableHtml,
        wide: true,
        onMount: (dialog) => {
          dialog.querySelectorAll('[data-compare-go]').forEach((link) => {
            link.addEventListener('click', () => dom.closeModal());
          });
        },
      });
    };

    rootEl.querySelector('#hero-browse-btn').addEventListener('click', () => {
      const catalogEl = document.getElementById('arenas-catalog');
      const searchEl = rootEl.querySelector('#filter-search-input');
      if (catalogEl) catalogEl.scrollIntoView({ behavior: 'smooth' });
      if (searchEl) searchEl.focus({ preventScroll: true });
    });

    rootEl.querySelectorAll('[data-filter-sport]').forEach((chip) => {
      chip.addEventListener('click', () => {
        store.updateFilters({ sport: chip.getAttribute('data-filter-sport') });
        renderExploreView(rootEl);
      });
    });

    rootEl.querySelector('#reset-filters-btn').addEventListener('click', () => {
      store.resetFilters();
      renderExploreView(rootEl);
    });

    rootEl.querySelector('#filter-search-input').addEventListener('input', (e) => {
      store.updateFilters({ search: e.target.value });
      refreshResultsGridOnly();
    });

    rootEl.querySelector('#filter-city-select').addEventListener('change', (e) => {
      store.updateFilters({ city: e.target.value });
      refreshResultsGridOnly();
    });

    rootEl.querySelector('#filter-sort-select').addEventListener('change', (e) => {
      store.updateFilters({ sortBy: e.target.value });
      refreshResultsGridOnly();
    });

    await refreshResultsGridOnly();
    await renderCompareTray();
  }

  root.TurfGrid = root.TurfGrid || {};
  root.TurfGrid.views = root.TurfGrid.views || {};
  root.TurfGrid.views.explore = { renderExploreView };
})(window);
