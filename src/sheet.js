/**
 * Responsive controller for the inspector panel:
 * - Mobile (< 900px): draggable & tap-cycling 3-snap bottom sheet ('peek' | 'half' | 'full')
 * - Desktop (>= 900px): docked right panel with collapse/expand toggle
 */

const MOBILE_BREAKPOINT = 900;
const SNAP_ORDER = ['peek', 'half', 'full'];

export function createSheetController({
  sheetEl,
  handleEl,
  desktopToggleEl,
  onLayoutChange,
}) {
  let currentSnap = sheetEl?.dataset?.snap || 'peek';
  let dragging = false;
  let startY = 0;
  let startHeight = 0;
  let moved = false;

  const isMobile = () => window.innerWidth < MOBILE_BREAKPOINT;

  function notifyResizeSoon() {
    if (typeof onLayoutChange !== 'function') return;
    requestAnimationFrame(() => onLayoutChange());
    setTimeout(() => onLayoutChange(), 240);
  }

  function setSnap(snap) {
    if (!sheetEl) return;
    const valid = SNAP_ORDER.includes(snap) ? snap : 'peek';
    currentSnap = valid;
    sheetEl.style.height = '';
    sheetEl.dataset.snap = valid;
    if (handleEl) {
      handleEl.setAttribute('aria-expanded', String(valid !== 'peek'));
    }
    if (isMobile()) {
      notifyResizeSoon();
    }
  }

  function cycleSnap() {
    const idx = SNAP_ORDER.indexOf(currentSnap);
    setSnap(SNAP_ORDER[(idx + 1) % SNAP_ORDER.length]);
  }

  function setDesktopCollapsed(collapsed) {
    document.body.classList.toggle('panel-collapsed', Boolean(collapsed));
    if (desktopToggleEl) {
      desktopToggleEl.textContent = collapsed ? '◀ Panel' : '▶';
      desktopToggleEl.setAttribute('aria-expanded', String(!collapsed));
      desktopToggleEl.title = collapsed ? 'Show inspector panel' : 'Collapse inspector panel';
    }
    notifyResizeSoon();
  }

  function toggleDesktopCollapsed() {
    const isCollapsed = document.body.classList.contains('panel-collapsed');
    setDesktopCollapsed(!isCollapsed);
  }

  if (handleEl && sheetEl) {
    handleEl.addEventListener('pointerdown', (e) => {
      if (!isMobile()) return;
      dragging = true;
      moved = false;
      startY = e.clientY;
      startHeight = sheetEl.getBoundingClientRect().height;
      sheetEl.classList.add('is-dragging');
      handleEl.setPointerCapture(e.pointerId);
    });

    handleEl.addEventListener('pointermove', (e) => {
      if (!dragging || !isMobile()) return;
      const dy = startY - e.clientY;
      if (Math.abs(dy) > 5) moved = true;
      if (!moved) return;
      const minH = 92;
      const maxH = Math.round(window.innerHeight * 0.84);
      const nextH = Math.max(minH, Math.min(maxH, startHeight + dy));
      sheetEl.style.height = `${nextH}px`;
    });

    const endDrag = (e) => {
      if (!dragging) return;
      dragging = false;
      sheetEl.classList.remove('is-dragging');
      try {
        handleEl.releasePointerCapture(e.pointerId);
      } catch {
        // ignore if already released
      }

      if (!moved) {
        cycleSnap();
        return;
      }

      const h = sheetEl.getBoundingClientRect().height;
      const vh = window.innerHeight || 800;
      const ratio = h / vh;
      if (ratio < 0.27) setSnap('peek');
      else if (ratio < 0.62) setSnap('half');
      else setSnap('full');
    };

    handleEl.addEventListener('pointerup', endDrag);
    handleEl.addEventListener('pointercancel', endDrag);
  }

  if (desktopToggleEl) {
    desktopToggleEl.addEventListener('click', () => {
      toggleDesktopCollapsed();
    });
  }

  window.addEventListener('resize', () => {
    if (!isMobile() && sheetEl) {
      sheetEl.style.height = '';
    }
    notifyResizeSoon();
  });

  return {
    isMobile,
    getSnap: () => currentSnap,
    setSnap,
    cycleSnap,
    setDesktopCollapsed,
    toggleDesktopCollapsed,
  };
}
