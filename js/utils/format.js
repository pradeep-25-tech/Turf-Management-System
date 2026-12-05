/**
 * Formatting, calendar (.ics), CSV export, and local date utilities.
 */
(function (root) {
  'use strict';

  const pad2 = (num) => String(num).padStart(2, '0');

  /**
   * Formats a numeric amount in Indian Rupees (e.g. ₹1,600).
   */
  function formatINR(amount) {
    const safe = Math.round(Number(amount) || 0);
    return '₹' + safe.toLocaleString('en-IN');
  }

  /**
   * Converts a Date object into a local YYYY-MM-DD string (avoids UTC midnight drift).
   */
  function toLocalIsoDate(date) {
    const d = date instanceof Date ? date : new Date(date);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  /**
   * Returns today's local YYYY-MM-DD string.
   */
  function getTodayIso(refDate) {
    return toLocalIsoDate(refDate || new Date());
  }

  /**
   * Parses YYYY-MM-DD into a local Date at midday to avoid DST edge anomalies.
   */
  function parseIsoDateLocal(isoDate) {
    const [y, m, d] = String(isoDate).split('-').map(Number);
    return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0);
  }

  /**
   * Adds offsetDays to a YYYY-MM-DD string and returns a new YYYY-MM-DD string.
   */
  function addDaysIso(baseIso, offsetDays) {
    const dt = parseIsoDateLocal(baseIso);
    dt.setDate(dt.getDate() + offsetDays);
    return toLocalIsoDate(dt);
  }

  /**
   * Returns N rolling days starting from refDate.
   */
  function getNextNDates(count, refDate) {
    const baseIso = getTodayIso(refDate);
    const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const result = [];

    for (let i = 0; i < count; i += 1) {
      const iso = addDaysIso(baseIso, i);
      const dt = parseIsoDateLocal(iso);
      result.push({
        iso,
        dayShort: i === 0 ? 'Today' : days[dt.getDay()],
        dayNum: pad2(dt.getDate()),
        monthShort: months[dt.getMonth()],
        isToday: i === 0,
      });
    }
    return result;
  }

  /**
   * Human-readable date label (e.g. "Fri, 27 Nov").
   */
  function formatDateHuman(isoDate, refDate) {
    const today = getTodayIso(refDate);
    const dt = parseIsoDateLocal(isoDate);
    const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const base = `${days[dt.getDay()]}, ${dt.getDate()} ${months[dt.getMonth()]}`;
    return isoDate === today ? `Today · ${dt.getDate()} ${months[dt.getMonth()]}` : base;
  }

  /**
   * Compact short date label (e.g. "27 Nov" or "Today, 27 Nov").
   */
  function formatDateShort(isoDate, refDate) {
    const today = getTodayIso(refDate);
    const dt = parseIsoDateLocal(isoDate);
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    if (isoDate === today) return `Today, ${dt.getDate()} ${months[dt.getMonth()]}`;
    return `${dt.getDate()} ${months[dt.getMonth()]}`;
  }

  /**
   * Formats an integer 24-hour index (e.g. 19 -> "07:00 PM").
   */
  function formatHourLabel(hour) {
    const h = Number(hour);
    const suffix = h >= 12 ? 'PM' : 'AM';
    const hour12 = h % 12 === 0 ? 12 : h % 12;
    return `${pad2(hour12)}:00 ${suffix}`;
  }

  /**
   * Formats a 1-hour slot range (e.g. 19 -> "07:00 PM - 08:00 PM").
   */
  function formatHourRange(hour) {
    return `${formatHourLabel(hour)} - ${formatHourLabel(Number(hour) + 1)}`;
  }

  /**
   * Summarizes selected hours cleanly, merging contiguous ranges.
   */
  function formatHoursSummary(hours) {
    if (!Array.isArray(hours) || hours.length === 0) return 'No slots selected';
    const sorted = [...new Set(hours.map(Number))].sort((a, b) => a - b);
    const segments = [];
    let start = sorted[0];
    let prev = sorted[0];

    for (let i = 1; i < sorted.length; i += 1) {
      if (sorted[i] === prev + 1) {
        prev = sorted[i];
      } else {
        segments.push(`${formatHourLabel(start)} - ${formatHourLabel(prev + 1)}`);
        start = sorted[i];
        prev = sorted[i];
      }
    }
    segments.push(`${formatHourLabel(start)} - ${formatHourLabel(prev + 1)}`);
    const unit = sorted.length === 1 ? 'hr' : 'hrs';
    return `${segments.join(', ')} (${sorted.length} ${unit})`;
  }

  function generateBookingId() {
    const year = new Date().getFullYear();
    const tsPart = Date.now().toString(36).slice(-4).toUpperCase();
    const randPart = Math.floor(1000 + Math.random() * 9000);
    return `TG-${year}-${tsPart}${randPart}`;
  }

  function generateCheckInPin() {
    return String(Math.floor(1000 + Math.random() * 9000));
  }

  /**
   * Builds RFC 5545 iCalendar content for a confirmed turf booking.
   */
  function buildIcsContent(booking, turf) {
    const sortedHours = [...booking.hours].sort((a, b) => a - b);
    const startHour = sortedHours[0];
    const endHour = sortedHours[sortedHours.length - 1] + 1;
    const dateCompact = booking.date.replace(/-/g, '');
    const dtStart = `${dateCompact}T${pad2(startHour)}0000`;
    const dtEnd = `${dateCompact}T${pad2(endHour)}0000`;
    const venueName = turf ? turf.name : booking.turfName;
    const venueLocation = turf ? `${turf.neighborhood}, ${turf.city}` : 'TurfGrid Arena';

    return [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//TurfGrid//Arena Booking//EN',
      'BEGIN:VEVENT',
      `UID:${booking.id}@turfgrid.local`,
      `DTSTART:${dtStart}`,
      `DTEND:${dtEnd}`,
      `SUMMARY:${venueName} (${booking.sport}) - TurfGrid`,
      `DESCRIPTION:Booking ID: ${booking.id}\\nCheck-in PIN: ${booking.checkInPin}\\nSlots: ${formatHoursSummary(booking.hours)}`,
      `LOCATION:${venueLocation}`,
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');
  }

  /**
   * Escapes a single CSV field according to RFC 4180.
   */
  function escapeCsvCell(value) {
    const text = value === null || value === undefined ? '' : String(value);
    if (/[",\r\n]/.test(text)) {
      return `"${text.replace(/"/g, '""')}"`;
    }
    return text;
  }

  function buildCsvContent(headers, rows) {
    const lines = [headers.map(escapeCsvCell).join(',')];
    rows.forEach((row) => {
      lines.push(row.map(escapeCsvCell).join(','));
    });
    return lines.join('\r\n');
  }

  function downloadTextFile(filename, content, mimeType) {
    if (typeof document === 'undefined') return;
    const blob = new Blob([content], { type: mimeType || 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const exported = {
    formatINR,
    toLocalIsoDate,
    getTodayIso,
    parseIsoDateLocal,
    addDaysIso,
    getNextNDates,
    formatDateHuman,
    formatDateShort,
    formatHourLabel,
    formatHourRange,
    formatHoursSummary,
    generateBookingId,
    generateCheckInPin,
    buildIcsContent,
    buildCsvContent,
    downloadTextFile,
  };

  root.TurfGrid = root.TurfGrid || {};
  root.TurfGrid.format = exported;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
})(typeof window !== 'undefined' ? window : globalThis);
