/**
 * Modular Turf Owner Console Modal Workflows:
 * Slot Blocker / Walk-In, Arena Portfolio Editor, Gate PIN Check-In, Categories & Add-Ons.
 */
(function (root) {
  'use strict';

  const { format, dom, api, store, seed } = root.TurfGrid;

  function openSlotActionModal({ turf, dateStr, slot, currentUser, onDone }) {
    dom.openModal({
      title: `Manage ${slot.label} Slot`,
      subtitle: `${turf.name} · ${format.formatDateHuman(dateStr)}`,
      contentHtml: `
        <div style="display:flex; flex-direction:column; gap:1.1rem;">
          <form id="block-slot-form" class="surface-elevated" style="padding:1rem; display:flex; flex-direction:column; gap:0.65rem;">
            <strong>Option 1: Block for Maintenance / Private Event</strong>
            <input type="text" class="input" id="block-reason-input" value="Turf maintenance & brushing" />
            <button type="submit" class="btn btn-secondary btn-sm" style="align-self:flex-start;">Block This Slot</button>
          </form>

          <form id="walkin-slot-form" class="surface-elevated" style="padding:1rem; display:flex; flex-direction:column; gap:0.65rem;">
            <strong>Option 2: Log Walk-In Cash Booking (${format.formatINR(slot.price)} + 5% GST)</strong>
            <div style="display:grid; grid-template-columns:1fr 1fr; gap:0.6rem;">
              <input type="text" class="input" id="walkin-name" placeholder="Customer Name" required />
              <input type="tel" class="input mono" id="walkin-phone" placeholder="10-digit Mobile" maxlength="10" pattern="[0-9]{10}" required />
            </div>
            <button type="submit" class="btn btn-primary btn-sm" style="align-self:flex-start;">Confirm Walk-In Booking</button>
          </form>
        </div>
      `,
      onMount: (dialog) => {
        dialog.querySelector('#block-slot-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            await api.OwnerService.toggleSlotBlock(
              turf.id,
              dateStr,
              slot.hour,
              dialog.querySelector('#block-reason-input').value,
              currentUser
            );
            dom.closeModal();
            store.bumpRevision();
            dom.showToast(`Blocked ${slot.label} on ${dateStr}.`, 'info');
            if (typeof onDone === 'function') onDone();
          } catch (err) {
            dom.showToast(err.message, 'error');
          }
        });

        dialog.querySelector('#walkin-slot-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            const { booking } = await api.BookingService.createBooking(
              {
                turfId: turf.id,
                date: dateStr,
                hours: [slot.hour],
                playerName: dialog.querySelector('#walkin-name').value,
                playerPhone: dialog.querySelector('#walkin-phone').value,
                paymentMethod: 'Cash at Desk',
                paymentMode: 'full',
                source: 'walk-in',
              },
              undefined,
              currentUser
            );
            dom.closeModal();
            store.bumpRevision();
            dom.showToast(`Walk-in ${booking.id} confirmed!`, 'success');
            if (typeof onDone === 'function') onDone();
          } catch (err) {
            dom.showToast(err.message, 'error');
          }
        });
      },
    });
  }

  function openTurfEditorModal({ existingTurf, activeCategory, categories, currentUser, onDone }) {
    const isEdit = Boolean(existingTurf);
    const t = existingTurf || {
      name: '',
      sport: 'Football',
      category: activeCategory && activeCategory !== 'All' ? activeCategory : '',
      neighborhood: '',
      city: (currentUser && currentUser.businessCity) || 'Bengaluru',
      address: '',
      mapUrl: '',
      image: '',
      gallery: [],
      priceOverrides: {},
      baseRate: 1400,
      primeRate: 1850,
      status: 'active',
    };

    const allSports = seed.SPORTS_CATALOG.map((s) => s.name);
    const sportCats = (categories && categories.sportCategories) || [];
    const existingOverrides = t.priceOverrides || {};
    const firstOverrideDate = Object.keys(existingOverrides)[0] || '';
    const firstOverrideVal = firstOverrideDate ? existingOverrides[firstOverrideDate] : null;
    let uploadedUrls = [...(Array.isArray(t.gallery) && t.gallery.length ? t.gallery : t.image ? [t.image] : [])];

    dom.openModal({
      title: isEdit ? `Edit ${t.name}` : 'Add New Turf Arena',
      subtitle: 'Configure sports, custom gallery photos, Google Maps directions, and optional holiday rates.',
      wide: true,
      contentHtml: `
        <form id="turf-editor-form" style="display:flex; flex-direction:column; gap:0.82rem;">
          <label class="field">
            <span class="field-label">Arena / Pitch Name *</span>
            <input type="text" class="input" id="turf-ed-name" value="${dom.escapeHtml(t.name)}" placeholder="e.g. Emerald Kabaddi Pro Mat" required />
          </label>

          <div style="display:grid; grid-template-columns:1fr 1fr; gap:0.75rem;">
            <label class="field">
              <span class="field-label">Sport</span>
              <select class="select" id="turf-ed-sport">
                ${allSports.map((s) => `<option value="${s}" ${t.sport === s ? 'selected' : ''}>${s}</option>`).join('')}
              </select>
            </label>
            <label class="field">
              <span class="field-label">Facility Category</span>
              <select class="select" id="turf-ed-cat">
                <option value="">Auto-resolve from Sport</option>
                ${sportCats.map((c) => `<option value="${dom.escapeHtml(c.name)}" ${t.category === c.name ? 'selected' : ''}>${dom.escapeHtml(c.name)}</option>`).join('')}
              </select>
            </label>
          </div>

          <div style="display:grid; grid-template-columns:1fr 1fr 1fr; gap:0.65rem;">
            <label class="field">
              <span class="field-label">Status</span>
              <select class="select" id="turf-ed-status">
                <option value="active" ${t.status === 'active' ? 'selected' : ''}>Active</option>
                <option value="maintenance" ${t.status === 'maintenance' ? 'selected' : ''}>Maintenance</option>
              </select>
            </label>
            <label class="field">
              <span class="field-label">Neighborhood</span>
              <input type="text" class="input" id="turf-ed-hood" value="${dom.escapeHtml(t.neighborhood)}" placeholder="HSR Layout" required />
            </label>
            <label class="field">
              <span class="field-label">City</span>
              <input type="text" class="input" id="turf-ed-city" value="${dom.escapeHtml(t.city)}" required />
            </label>
          </div>

          <div style="display:grid; grid-template-columns:1fr 1fr; gap:0.75rem;">
            <label class="field">
              <span class="field-label">Full Street Address</span>
              <input type="text" class="input" id="turf-ed-address" value="${dom.escapeHtml(t.address || '')}" placeholder="100 Feet Road, Indiranagar, Bengaluru" />
            </label>
            <label class="field">
              <span class="field-label">Google Maps / Directions URL</span>
              <input type="url" class="input" id="turf-ed-map-url" value="${dom.escapeHtml(t.mapUrl || '')}" placeholder="https://maps.google.com/?q=..." />
            </label>
          </div>

          <div style="display:grid; grid-template-columns:1fr 1fr; gap:0.75rem;">
            <label class="field">
              <span class="field-label">Daylight Rate (₹/hr)</span>
              <input type="number" class="input mono" id="turf-ed-base" min="400" step="50" value="${t.baseRate}" required />
            </label>
            <label class="field">
              <span class="field-label">Prime Floodlit Rate (₹/hr)</span>
              <input type="number" class="input mono" id="turf-ed-prime" min="400" step="50" value="${t.primeRate}" required />
            </label>
          </div>

          <div class="surface-elevated" style="padding:0.75rem 0.85rem; display:flex; flex-direction:column; gap:0.55rem;">
            <span class="field-label">Arena Photo Upload &amp; Multi-Photo Gallery</span>
            <div style="display:flex; flex-wrap:wrap; align-items:center; gap:0.55rem;">
              <input type="file" id="turf-ed-file" accept="image/png,image/jpeg,image/webp" class="input" style="max-width:260px; padding:0.35rem;" />
              <span id="turf-upload-status" style="font-size:0.78rem; color:var(--text-secondary);">${uploadedUrls.length} photo(s) attached</span>
            </div>
            <input type="text" class="input" id="turf-ed-image" value="${dom.escapeHtml(t.image || '')}" placeholder="Primary photo path or URL (auto-filled on upload)" />
          </div>

          <div class="surface-elevated" style="padding:0.75rem 0.85rem; display:flex; flex-direction:column; gap:0.45rem;">
            <span class="field-label">Special Date / Tournament Rate Override (Optional)</span>
            <div style="display:grid; grid-template-columns:1fr 1fr 1fr; gap:0.55rem;">
              <input type="date" class="input" id="turf-ed-ov-date" value="${dom.escapeHtml(firstOverrideDate)}" />
              <input type="number" class="input mono" id="turf-ed-ov-base" min="400" step="50" value="${firstOverrideVal ? firstOverrideVal.baseRate : ''}" placeholder="Override Day ₹" />
              <input type="number" class="input mono" id="turf-ed-ov-prime" min="400" step="50" value="${firstOverrideVal ? firstOverrideVal.primeRate : ''}" placeholder="Override Prime ₹" />
            </div>
          </div>

          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.6rem; margin-top:0.3rem;">
            ${isEdit ? `<button type="button" class="btn btn-danger btn-sm" id="turf-ed-archive">Archive Arena</button>` : '<span></span>'}
            <div style="display:flex; gap:0.6rem;">
              <button type="button" class="btn btn-ghost" id="turf-ed-cancel">Cancel</button>
              <button type="submit" class="btn btn-primary">${isEdit ? 'Save Changes' : 'Create Arena'}</button>
            </div>
          </div>
        </form>
      `,
      onMount: (dialog) => {
        dialog.querySelector('#turf-ed-cancel').addEventListener('click', dom.closeModal);

        const fileInput = dialog.querySelector('#turf-ed-file');
        const imgInput = dialog.querySelector('#turf-ed-image');
        const statusEl = dialog.querySelector('#turf-upload-status');
        const compressImageToDataUrl = (file) =>
          new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onerror = () => reject(new Error('Failed to read selected image file.'));
            reader.onload = () => {
              const rawUrl = reader.result;
              if (file.size <= 350 * 1024) {
                resolve(rawUrl);
                return;
              }
              const img = new Image();
              img.onerror = () => resolve(rawUrl);
              img.onload = () => {
                const maxDim = 1400;
                const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
                const w = Math.max(1, Math.round((img.width || 800) * scale));
                const h = Math.max(1, Math.round((img.height || 600) * scale));
                const canvas = document.createElement('canvas');
                canvas.width = w;
                canvas.height = h;
                const ctx = canvas.getContext('2d');
                if (!ctx) {
                  resolve(rawUrl);
                  return;
                }
                ctx.drawImage(img, 0, 0, w, h);
                resolve(canvas.toDataURL('image/jpeg', 0.84));
              };
              img.src = rawUrl;
            };
            reader.readAsDataURL(file);
          });

        if (fileInput) {
          fileInput.addEventListener('change', async (e) => {
            const file = e.target.files && e.target.files[0];
            if (!file) return;
            try {
              statusEl.textContent = 'Optimizing & uploading image...';
              const optimizedDataUrl = await compressImageToDataUrl(file);
              const res = await api.OwnerService.uploadArenaImage(
                { filename: file.name, dataUrl: optimizedDataUrl },
                currentUser
              );
              if (!imgInput.value.trim()) imgInput.value = res.url;
              uploadedUrls = [res.url, ...uploadedUrls.filter((u) => u !== res.url)];
              statusEl.textContent = `Uploaded! ${uploadedUrls.length} photo(s) attached.`;
              dom.showToast('Arena photo uploaded cleanly.', 'success');
            } catch (err) {
              statusEl.textContent = err.message;
              dom.showToast(err.message, 'error');
            }
          });
        }

        const archBtn = dialog.querySelector('#turf-ed-archive');
        if (archBtn) {
          archBtn.addEventListener('click', async () => {
            try {
              await api.OwnerService.archiveTurf(existingTurf.id, currentUser);
              dom.closeModal();
              store.bumpRevision();
              dom.showToast(`${existingTurf.name} archived safely.`, 'info');
              if (typeof onDone === 'function') onDone();
            } catch (err) {
              dom.showToast(err.message, 'error');
            }
          });
        }

        dialog.querySelector('#turf-editor-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            const nextImg = imgInput.value.trim();
            if (nextImg && !uploadedUrls.includes(nextImg)) {
              uploadedUrls = [nextImg, ...uploadedUrls];
            }
            const ovDate = dialog.querySelector('#turf-ed-ov-date').value;
            const ovBase = Number(dialog.querySelector('#turf-ed-ov-base').value);
            const ovPrime = Number(dialog.querySelector('#turf-ed-ov-prime').value);
            const priceOverrides = { ...(t.priceOverrides || {}) };
            if (ovDate && (ovBase >= 400 || ovPrime >= 400)) {
              priceOverrides[ovDate] = {
                baseRate: ovBase >= 400 ? ovBase : Number(dialog.querySelector('#turf-ed-base').value),
                primeRate: ovPrime >= 400 ? ovPrime : Number(dialog.querySelector('#turf-ed-prime').value),
              };
            }
            await api.OwnerService.upsertTurf(
              {
                id: existingTurf ? existingTurf.id : undefined,
                name: dialog.querySelector('#turf-ed-name').value,
                sport: dialog.querySelector('#turf-ed-sport').value,
                category: dialog.querySelector('#turf-ed-cat').value || undefined,
                status: dialog.querySelector('#turf-ed-status').value,
                neighborhood: dialog.querySelector('#turf-ed-hood').value,
                city: dialog.querySelector('#turf-ed-city').value,
                address: dialog.querySelector('#turf-ed-address').value,
                mapUrl: dialog.querySelector('#turf-ed-map-url').value,
                image: nextImg || undefined,
                gallery: uploadedUrls.length ? uploadedUrls : undefined,
                priceOverrides,
                baseRate: Number(dialog.querySelector('#turf-ed-base').value),
                primeRate: Number(dialog.querySelector('#turf-ed-prime').value),
              },
              currentUser
            );
            dom.closeModal();
            store.bumpRevision();
            dom.showToast(isEdit ? 'Arena updated.' : 'New turf arena published!', 'success');
            if (typeof onDone === 'function') onDone();
          } catch (err) {
            dom.showToast(err.message, 'error');
          }
        });
      },
    });
  }

  function openBulkBlockModal({ turf, currentUser, onDone }) {
    const today = format.getTodayIso();
    const dates = [0, 1, 2, 3, 4, 5, 6].map((d) => format.addDaysIso(today, d));
    const hours = [6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22];

    dom.openModal({
      title: `Bulk Schedule Manager · ${turf.name}`,
      subtitle: 'Block or reopen multiple days & hourly windows for tournaments or turf resurfacing.',
      wide: true,
      contentHtml: `
        <form id="bulk-block-form" style="display:flex; flex-direction:column; gap:0.9rem;">
          <div>
            <span class="field-label">Select Dates</span>
            <div style="display:flex; flex-wrap:wrap; gap:0.4rem; margin-top:0.35rem;">
              ${dates.map((d, i) => `
                <label class="chip-btn" style="font-size:0.74rem; padding:0.25rem 0.55rem; cursor:pointer;">
                  <input type="checkbox" data-bulk-date="${d}" ${i === 0 ? 'checked' : ''} />
                  <span>${dom.escapeHtml(format.formatDateShort(d))}</span>
                </label>
              `).join('')}
            </div>
          </div>

          <div>
            <span class="field-label">Select Hourly Slots</span>
            <div style="display:flex; flex-wrap:wrap; gap:0.35rem; margin-top:0.35rem;">
              ${hours.map((h) => `
                <label class="chip-btn" style="font-size:0.72rem; padding:0.2rem 0.45rem; cursor:pointer;">
                  <input type="checkbox" data-bulk-hour="${h}" />
                  <span class="mono">${dom.escapeHtml(format.formatHourLabel(h))}</span>
                </label>
              `).join('')}
            </div>
          </div>

          <div style="display:grid; grid-template-columns:160px 1fr; gap:0.65rem;">
            <label class="field">
              <span class="field-label">Action</span>
              <select class="select" id="bulk-action">
                <option value="block">Block Slots</option>
                <option value="unblock">Reopen Slots</option>
              </select>
            </label>
            <label class="field">
              <span class="field-label">Maintenance / Tournament Reason</span>
              <input type="text" class="input" id="bulk-reason" value="Championship / Maintenance Window" />
            </label>
          </div>

          <button type="submit" class="btn btn-primary" style="align-self:flex-end;">Apply Bulk Update</button>
        </form>
      `,
      onMount: (dialog) => {
        dialog.querySelector('#bulk-block-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            const selDates = [...dialog.querySelectorAll('[data-bulk-date]:checked')].map((el) => el.getAttribute('data-bulk-date'));
            const selHours = [...dialog.querySelectorAll('[data-bulk-hour]:checked')].map((el) => Number(el.getAttribute('data-bulk-hour')));
            const action = dialog.querySelector('#bulk-action').value;
            const reason = dialog.querySelector('#bulk-reason').value;
            const res = await api.OwnerService.bulkBlockSlots(
              { turfId: turf.id, dates: selDates, hours: selHours, action, reason },
              currentUser
            );
            dom.closeModal();
            store.bumpRevision();
            dom.showToast(`Updated ${res.updatedCount} slot(s)${res.skippedCount ? ` (${res.skippedCount} booked skipped)` : ''}.`, 'success');
            if (typeof onDone === 'function') onDone();
          } catch (err) {
            dom.showToast(err.message, 'error');
          }
        });
      },
    });
  }

  function openCheckInModal({ bookingId, expectedPin, balanceAtVenue = 0, playerName = '', currentUser, onDone }) {
    const due = Number(balanceAtVenue) || 0;
    dom.openModal({
      title: `Gate Check-In · ${bookingId}`,
      subtitle: playerName
        ? `${playerName} · Verify 4-digit PIN (Pass PIN: ${expectedPin})`
        : `Verify customer's 4-digit check-in PIN (Pass PIN: ${expectedPin})`,
      compact: true,
      contentHtml: `
        <form id="checkin-pin-form" style="display:flex; flex-direction:column; gap:0.9rem;">
          ${
            due > 0
              ? `
                <div class="badge badge-amber" style="padding:0.55rem 0.75rem;">Collect Venue Balance at Gate: ${format.formatINR(due)}</div>
                <label class="field">
                  <span class="field-label">Gate Balance Collection Method</span>
                  <select class="select" id="checkin-gate-method">
                    <option value="UPI">UPI Scan at Gate</option>
                    <option value="Cash">Cash at Reception</option>
                  </select>
                </label>
              `
              : `<div class="badge badge-emerald" style="padding:0.5rem 0.75rem;">100% Paid Online · Ready for Gate Entry</div>`
          }
          <label class="field">
            <span class="field-label">4-Digit Gate PIN</span>
            <input type="text" class="input mono" id="checkin-pin-input" value="${dom.escapeHtml(expectedPin)}" maxlength="4" required />
          </label>
          <button type="submit" class="btn btn-primary">Verify &amp; Mark Checked-In</button>
        </form>
      `,
      onMount: (dialog) => {
        dialog.querySelector('#checkin-pin-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            const gateMethodEl = dialog.querySelector('#checkin-gate-method');
            await api.OwnerService.checkInBooking(
              bookingId,
              dialog.querySelector('#checkin-pin-input').value,
              currentUser,
              { gatePaymentMethod: gateMethodEl ? gateMethodEl.value : 'Paid Online' }
            );
            dom.closeModal();
            store.bumpRevision();
            dom.showToast(`Customer checked in${due > 0 ? ' and gate balance settled' : ''} for ${bookingId}.`, 'success');
            if (typeof onDone === 'function') onDone();
          } catch (err) {
            dom.showToast(err.message, 'error');
          }
        });
      },
    });
  }

  function openCategoryModal({ kind, existingCat, currentUser, onDone }) {
    const isEdit = Boolean(existingCat);
    const c = existingCat || { name: '', color: '#10b981', description: '', sports: [] };
    const titleMap = {
      sport: isEdit ? 'Edit Sport Category' : 'New Sport Category',
      addon: isEdit ? 'Edit Gear Category' : 'New Gear / Concierge Category',
      tag: isEdit ? 'Edit Booking Tag' : 'New Booking Tag',
    };
    const allSports = seed.SPORTS_CATALOG.map((s) => s.name);

    dom.openModal({
      title: titleMap[kind] || 'Category',
      subtitle: 'Changes immediately update filtering, charts, and catalog dropdowns.',
      compact: true,
      contentHtml: `
        <form id="cat-editor-form" style="display:flex; flex-direction:column; gap:0.85rem;">
          <label class="field">
            <span class="field-label">Category Name *</span>
            <input type="text" class="input" id="cat-ed-name" value="${dom.escapeHtml(c.name)}" placeholder="e.g. Indoor Leagues" required />
          </label>
          <div style="display:grid; grid-template-columns:1fr 90px; gap:0.65rem;">
            <label class="field">
              <span class="field-label">Description</span>
              <input type="text" class="input" id="cat-ed-desc" value="${dom.escapeHtml(c.description)}" placeholder="Short purpose note" />
            </label>
            <label class="field">
              <span class="field-label">Accent</span>
              <select class="select" id="cat-ed-color">
                <option value="#10b981" ${c.color === '#10b981' ? 'selected' : ''}>Emerald</option>
                <option value="#e5c158" ${c.color === '#e5c158' ? 'selected' : ''}>Gold</option>
                <option value="#38bdf8" ${c.color === '#38bdf8' ? 'selected' : ''}>Sky</option>
                <option value="#a3e635" ${c.color === '#a3e635' ? 'selected' : ''}>Lime</option>
              </select>
            </label>
          </div>
          ${kind === 'sport' ? `
            <div>
              <span class="field-label">Mapped Sports (Optional)</span>
              <div style="display:flex; flex-wrap:wrap; gap:0.4rem; margin-top:0.35rem;">
                ${allSports.map((sp) => `
                  <label class="chip-btn" style="font-size:0.74rem; padding:0.25rem 0.55rem; cursor:pointer;">
                    <input type="checkbox" data-cat-sport="${dom.escapeHtml(sp)}" ${(c.sports || []).includes(sp) ? 'checked' : ''} />
                    <span>${dom.escapeHtml(sp)}</span>
                  </label>
                `).join('')}
              </div>
            </div>
          ` : ''}
          <button type="submit" class="btn btn-primary" style="width:100%;">
            ${isEdit ? 'Save Category' : 'Create Category'}
          </button>
        </form>
      `,
      onMount: (dialog) => {
        dialog.querySelector('#cat-editor-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            const mappedSports = kind === 'sport'
              ? [...dialog.querySelectorAll('[data-cat-sport]:checked')].map((el) => el.getAttribute('data-cat-sport'))
              : undefined;
            await api.OwnerService.upsertCategory(
              kind,
              {
                id: existingCat ? existingCat.id : undefined,
                name: dialog.querySelector('#cat-ed-name').value,
                description: dialog.querySelector('#cat-ed-desc').value,
                color: dialog.querySelector('#cat-ed-color').value,
                sports: mappedSports,
              },
              currentUser
            );
            dom.closeModal();
            store.bumpRevision();
            dom.showToast('Category saved.', 'success');
            if (typeof onDone === 'function') onDone();
          } catch (err) {
            dom.showToast(err.message, 'error');
          }
        });
      },
    });
  }

  function openAddonModal({ existingItem, categories, currentUser, onDone }) {
    const isEdit = Boolean(existingItem);
    const item = existingItem || { name: '', price: 300, categoryId: 'acat-equipment', sports: ['all'] };
    const addonCats = (categories && categories.addonCategories) || [];

    dom.openModal({
      title: isEdit ? 'Edit Gear / Concierge Item' : 'New Gear / Concierge Item',
      subtitle: 'Categorized items appear automatically in Customer Checkout.',
      compact: true,
      contentHtml: `
        <form id="addon-editor-form" style="display:flex; flex-direction:column; gap:0.85rem;">
          <label class="field">
            <span class="field-label">Item Name *</span>
            <input type="text" class="input" id="addon-ed-name" value="${dom.escapeHtml(item.name)}" placeholder="e.g. Ball Boy & Towels Pack" required />
          </label>
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:0.65rem;">
            <label class="field">
              <span class="field-label">Category</span>
              <select class="select" id="addon-ed-cat">
                ${addonCats.map((c) => `<option value="${dom.escapeHtml(c.id)}" ${item.categoryId === c.id ? 'selected' : ''}>${dom.escapeHtml(c.name)}</option>`).join('')}
              </select>
            </label>
            <label class="field">
              <span class="field-label">Price (₹)</span>
              <input type="number" class="input mono" id="addon-ed-price" min="50" step="10" value="${item.price}" required />
            </label>
          </div>
          <label class="field">
            <span class="field-label">Applies To</span>
            <select class="select" id="addon-ed-sport">
              <option value="all" ${(item.sports || []).includes('all') ? 'selected' : ''}>All 7 Sports</option>
              ${seed.SPORTS_CATALOG.map((s) => `<option value="${dom.escapeHtml(s.name)}" ${(item.sports || []).includes(s.name) ? 'selected' : ''}>${dom.escapeHtml(s.name)}</option>`).join('')}
            </select>
          </label>
          <button type="submit" class="btn btn-primary" style="width:100%;">
            ${isEdit ? 'Save Item' : 'Add Catalog Item'}
          </button>
        </form>
      `,
      onMount: (dialog) => {
        dialog.querySelector('#addon-editor-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            await api.OwnerService.upsertAddon(
              {
                id: existingItem ? existingItem.id : undefined,
                name: dialog.querySelector('#addon-ed-name').value,
                categoryId: dialog.querySelector('#addon-ed-cat').value,
                price: Number(dialog.querySelector('#addon-ed-price').value),
                sports: [dialog.querySelector('#addon-ed-sport').value],
              },
              currentUser
            );
            dom.closeModal();
            store.bumpRevision();
            dom.showToast('Catalog item saved.', 'success');
            if (typeof onDone === 'function') onDone();
          } catch (err) {
            dom.showToast(err.message, 'error');
          }
        });
      },
    });
  }

  root.TurfGrid = root.TurfGrid || {};
  root.TurfGrid.views = root.TurfGrid.views || {};
  root.TurfGrid.views.ownerModals = {
    openSlotActionModal,
    openBulkBlockModal,
    openTurfEditorModal,
    openCheckInModal,
    openCategoryModal,
    openAddonModal,
  };
})(window);
