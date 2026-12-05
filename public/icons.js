/* Repwise icons: small line pictograms for training categories, equipment and the interface. RWI.i('barbell', 24) returns an <svg>. */
(function (g) {
  'use strict';
  const P = {
    // training categories
    hypertrophy: '<path d="M6.5 6.5v11M17.5 6.5v11M3 9v6M21 9v6M6.5 12h11"/>',
    strength: '<path d="M2 12h20M5 7v10M8.5 9v6M19 7v10M15.5 9v6"/>',
    powerlifting: '<path d="M3 12h18M5.5 8v8M8.5 5.5v13M15.5 5.5v13M18.5 8v8"/>',
    calisthenics: '<path d="M4 4h16M8 4v3M16 4v3"/><circle cx="12" cy="9" r="2"/><path d="M12 11v5M9 21l3-5 3 5"/>',
    conditioning: '<path d="M12 3c.8 4 5 5.5 5 10a5 5 0 0 1-10 0c0-2 1-3.2 2-4 .4 1.8 1.2 2.6 2.4 2.6C11 8.6 11 5.4 12 3z"/>',
    athletic: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
    core: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r=".8" fill="currentColor"/>',
    home: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
    general: '<path d="M3 12h4l2.2-6 4 12 2.3-6H21"/>',
    mobility: '<path d="M20 12a8 8 0 1 1-2.6-5.9"/><path d="M20 4v5h-5"/>',
    // equipment
    dumbbell: '<path d="M6.5 6.5v11M17.5 6.5v11M3 9v6M21 9v6M6.5 12h11"/>',
    barbell: '<path d="M2 12h20M5 7v10M8.5 9v6M19 7v10M15.5 9v6"/>',
    kettlebell: '<path d="M8.6 9.6C7.6 4.4 16.4 4.4 15.4 9.6"/><circle cx="12" cy="15" r="6"/>',
    band: '<path d="M4 9c0-4 16-4 16 0v6c0 4-16 4-16 0z"/><path d="M8 7.3v9.4M16 7.3v9.4" opacity=".55"/>',
    cable: '<circle cx="12" cy="8" r="3"/><path d="M12 2v3M12 11v9M8 20h8"/>',
    machine: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>',
    none: '<circle cx="12" cy="5" r="2"/><path d="M12 8v6M6 10l6-2 6 2M12 14l-4 7M12 14l4 7"/>',
    // interface
    search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>',
    left: '<path d="M15 5l-7 7 7 7"/>', right: '<path d="M9 5l7 7-7 7"/>', close: '<path d="M6 6l12 12M18 6L6 18"/>',
    plus: '<path d="M12 5v14M5 12h14"/>', swap: '<path d="M4 8h13l-3-3M20 16H7l3 3"/>', up: '<path d="M6 14l6-6 6 6"/>', down: '<path d="M6 10l6 6 6-6"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>', check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>', print: '<path d="M7 9V3h10v6M7 17H4v-7h16v7h-3M7 14h10v7H7z"/>',
    plan: '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4"/>', video: '<rect x="3" y="6" width="13" height="12" rx="2"/><path d="M16 10l5-3v10l-5-3"/>',
    lock: '<rect x="4" y="10" width="16" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>', more: '<circle cx="5" cy="12" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/><circle cx="19" cy="12" r="1.3" fill="currentColor"/>', edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
    calendar: '<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>', clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>', card: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18"/>', sparkle: '<path d="M12 3l2 5 5 2-5 2-2 5-2-5-5-2 5-2z"/>', alert: '<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18v.5"/>',
    chat: '<path d="M4 5h16v11H9l-5 4z"/>', tag: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1"/>', user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7"/>', chart: '<path d="M3 3v18h18"/><path d="M7 15l4-4 3 3 5-6"/>', arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  };
  g.RWI = { i: (name, size = 20, cls = '') => `<svg class="ico ${cls}" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || P.none}</svg>` };
})(window);
