/**
 * GiftDrop — visual effects.
 *
 *  - initGalaxy(): seeds the twinkling starfield (pure transform / opacity).
 *  - initProximityGlow(): binds a pointer-driven border glow to real clickable
 *    controls only. The outer glass / modal containers never receive listeners.
 *  - supernovaBurst(x, y): mini supernova fixed to the Claim click coordinates.
 */

let effectsStarted = false;
let glowStarted = false;

// ---------------------------------------------------------------------------
// Galaxy starfield
// ---------------------------------------------------------------------------

function makeRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export function initGalaxy(container = document.getElementById('stars')) {
  if (!container || container.childElementCount > 0) return;
  const rand = makeRandom(20261224);
  const colors = ['#ffffff', '#ffffff', '#e9e3ff', '#d8ccff', '#fde8ff', '#cfefff', '#fff3c4'];
  const width = window.innerWidth || 1440;
  const count = width >= 1700 ? 170 : width >= 1280 ? 140 : 105;
  const fragment = document.createDocumentFragment();

  for (let i = 0; i < count; i += 1) {
    const star = document.createElement('span');
    const bright = rand() > 0.88;
    const size = bright ? 2.2 + rand() * 1.7 : 0.8 + rand() * 1.5;
    const opacity = bright ? 0.72 + rand() * 0.25 : 0.22 + rand() * 0.55;
    const duration = 2.6 + rand() * 5.8;
    const delay = -rand() * 8;
    star.className = bright ? 'star star--bright' : 'star';
    star.style.left = `${(rand() * 100).toFixed(2)}%`;
    star.style.top = `${(rand() * 100).toFixed(2)}%`;
    star.style.setProperty('--s', `${size.toFixed(2)}px`);
    star.style.setProperty('--o', opacity.toFixed(2));
    star.style.setProperty('--dur', `${duration.toFixed(2)}s`);
    star.style.setProperty('--delay', `${delay.toFixed(2)}s`);
    star.style.setProperty('--c', colors[Math.floor(rand() * colors.length)]);
    fragment.appendChild(star);
  }

  // A few brighter sparkle crosses for depth.
  for (let i = 0; i < 7; i += 1) {
    const spark = document.createElement('span');
    spark.className = 'star-sparkle';
    spark.style.left = `${(5 + rand() * 90).toFixed(2)}%`;
    spark.style.top = `${(4 + rand() * 88).toFixed(2)}%`;
    spark.style.setProperty('--dur', `${(4 + rand() * 4).toFixed(2)}s`);
    spark.style.setProperty('--delay', `${(-rand() * 6).toFixed(2)}s`);
    spark.style.setProperty('--scale', (0.5 + rand() * 0.7).toFixed(2));
    fragment.appendChild(spark);
  }

  container.appendChild(fragment);
}

// ---------------------------------------------------------------------------
// Proximity Border Glow — clickable controls only
// ---------------------------------------------------------------------------

const GLOW_CLASS = 'glow-target';
const GLOW_ANCHOR_CLASS = 'glow-anchor';
const GLOW_OFF_CLASS = 'is-glow-off';
const GLOW_MAX = 1;

// Only real controls can glow. Decorative containers, glass screens and modal
// chrome are deliberately absent from this list even when they carry a
// data-action attribute or a dialog role.
const INTERACTIVE_SELECTOR = [
  'button:not(:disabled):not([aria-disabled="true"])',
  'a[href]:not([aria-disabled="true"])',
  '[role="button"]:not([aria-disabled="true"])',
  '[role="switch"]:not(:disabled):not([aria-disabled="true"])',
  '.toggle:not(:disabled):not([aria-disabled="true"])',
  '.game-card:not([aria-disabled="true"])',
  'input[type="button"]:not(:disabled):not([aria-disabled="true"])',
  'input[type="submit"]:not(:disabled):not([aria-disabled="true"])',
  'input[type="checkbox"]:not(:disabled):not([aria-disabled="true"])',
].join(',');

// A matching element is never a glow target. Descendants that are real
// controls (for example buttons inside the island dialog) are still eligible;
// only the outer glass / dialog container itself is rejected.
const GLOW_EXCLUDE_SELECTOR = [
  '.island',
  '.island-backdrop',
  '.island-content',
  '.glass-screen',
  '.modal-container',
  '[role="dialog"]',
  '[aria-modal="true"]',
].join(',');

function isGlowCandidate(el) {
  if (!(el instanceof HTMLElement)) return false;
  if (!el.isConnected) return false;
  if (el.matches(GLOW_EXCLUDE_SELECTOR)) return false;
  if (el.disabled) return false;
  if (el.getAttribute('aria-disabled') === 'true') return false;
  if (el.hidden) return false;
  if (el.closest('[hidden], [inert], [aria-hidden="true"]')) return false;
  return true;
}

function hideGlow(el) {
  if (!el) return;
  el.classList.add(GLOW_OFF_CLASS);
  el.style.setProperty('--glow', '0');
  el.style.setProperty('--glow-x', '0px');
  el.style.setProperty('--glow-y', '0px');
}

function clearGlowElement(el, removeClass = true) {
  if (!el) return;
  hideGlow(el);
  el.classList.remove(GLOW_ANCHOR_CLASS);
  if (removeClass) el.classList.remove(GLOW_CLASS);
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function initProximityGlow() {
  if (glowStarted) return () => {};
  glowStarted = true;

  const cleanups = new Map(); // Element -> cleanup fn
  let refreshQueued = false;
  let refreshFrame = 0;

  const bindElement = (el) => {
    const onMove = (event) => {
      if (event.pointerType === 'touch') return;
      // Reject synthetic events without usable viewport coordinates.
      if (!Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) return;
      if (!isGlowCandidate(el)) return;

      const rect = event.currentTarget.getBoundingClientRect();
      if (rect.width <= 1 || rect.height <= 1) return;

      // Pointer capture can keep delivering events after the cursor leaves.
      if (
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      ) {
        hideGlow(el);
        return;
      }

      // The inner control handles its own pointer movement. Nothing bubbles up
      // to the glass screen / modal container, so it can never pick up a glow.
      if (typeof event.stopPropagation === 'function') event.stopPropagation();

      const localX = clamp(event.clientX - rect.left, 0, rect.width);
      const localY = clamp(event.clientY - rect.top, 0, rect.height);
      el.classList.remove(GLOW_OFF_CLASS);
      el.style.setProperty('--glow-x', `${localX.toFixed(1)}px`);
      el.style.setProperty('--glow-y', `${localY.toFixed(1)}px`);
      el.style.setProperty('--glow', String(GLOW_MAX));
    };

    const onLeave = (event) => {
      if (event && typeof event.stopPropagation === 'function') event.stopPropagation();
      hideGlow(el);
    };

    const onCancel = () => hideGlow(el);

    // If this element was not positioned, its absolutely positioned ::after
    // would otherwise anchor to the nearest positioned ancestor (the glass
    // screen). Anchor it to the control itself instead.
    let addedAnchor = false;
    try {
      if (window.getComputedStyle(el).position === 'static') {
        el.classList.add(GLOW_ANCHOR_CLASS);
        addedAnchor = true;
      }
    } catch {
      // getComputedStyle can fail for detached nodes; the glow still works.
    }

    el.addEventListener('pointermove', onMove, { passive: true });
    el.addEventListener('mousemove', onMove, { passive: true });
    el.addEventListener('pointerleave', onLeave, { passive: true });
    el.addEventListener('mouseleave', onLeave, { passive: true });
    el.addEventListener('pointercancel', onCancel, { passive: true });
    el.addEventListener('blur', onCancel);

    el.classList.remove(GLOW_OFF_CLASS);
    el.style.setProperty('--glow', '0');
    el.classList.add(GLOW_CLASS);

    return () => {
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('mousemove', onMove);
      el.removeEventListener('pointerleave', onLeave);
      el.removeEventListener('mouseleave', onLeave);
      el.removeEventListener('pointercancel', onCancel);
      el.removeEventListener('blur', onCancel);
      clearGlowElement(el, true);
      if (addedAnchor) el.classList.remove(GLOW_ANCHOR_CLASS);
    };
  };

  const refreshTargets = () => {
    refreshQueued = false;
    refreshFrame = 0;
    const next = new Set(Array.from(document.querySelectorAll(INTERACTIVE_SELECTOR)).filter(isGlowCandidate));

    // Detach controls that were removed, disabled, hidden or made inert.
    for (const [el, cleanup] of cleanups) {
      if (!next.has(el) || !el.isConnected) {
        cleanup();
        cleanups.delete(el);
      }
    }

    // Strip stale glow classes from anything that is not a real control now,
    // including the outer glass screen, modal chrome and non-clickable toasts.
    for (const el of document.querySelectorAll(`.${GLOW_CLASS}`)) {
      if (!next.has(el)) clearGlowElement(el, true);
    }

    for (const el of next) {
      if (!cleanups.has(el)) cleanups.set(el, bindElement(el));
    }
  };

  const queueRefresh = () => {
    if (refreshQueued) return;
    refreshQueued = true;
    refreshFrame = requestAnimationFrame(refreshTargets);
  };

  const onWindowBlur = () => {
    for (const el of cleanups.keys()) hideGlow(el);
  };

  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      if (mutation.type === 'attributes' || mutation.addedNodes.length || mutation.removedNodes.length) {
        queueRefresh();
        return;
      }
    }
  });
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['disabled', 'aria-disabled', 'hidden', 'aria-hidden', 'inert', 'class', 'role', 'href', 'tabindex'],
  });
  window.addEventListener('blur', onWindowBlur);
  // Late-loading widget islands re-render their controls after this script runs.
  document.addEventListener('DOMContentLoaded', queueRefresh, { once: true });

  refreshTargets();

  return () => {
    if (refreshFrame) cancelAnimationFrame(refreshFrame);
    refreshQueued = false;
    observer.disconnect();
    window.removeEventListener('blur', onWindowBlur);
    document.removeEventListener('DOMContentLoaded', queueRefresh);
    for (const cleanup of cleanups.values()) cleanup();
    cleanups.clear();
    glowStarted = false;
  };
}

// ---------------------------------------------------------------------------
// Mini Supernova Burst
// ---------------------------------------------------------------------------

const NOVA_COLORS = ['#ffffff', '#fef3c7', '#fde68a', '#f0abfc', '#c4b5fd', '#67e8f9', '#f9a8d4', '#a7f3d0'];

/**
 * Spawn a short-lived mini supernova centred on viewport coordinates.
 * Uses only transforms/opacity, and removes itself from the DOM afterwards.
 */
export function supernovaBurst(x, y, { intensity = 1 } = {}) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return null;

  const px = Number.isFinite(x) && x > 0 ? x : window.innerWidth / 2;
  const py = Number.isFinite(y) && y > 0 ? y : window.innerHeight / 2;
  const root = document.createElement('div');
  root.className = 'supernova';
  root.setAttribute('aria-hidden', 'true');
  root.style.setProperty('--nova-x', `${px.toFixed(1)}px`);
  root.style.setProperty('--nova-y', `${py.toFixed(1)}px`);

  const frag = document.createDocumentFragment();

  const core = document.createElement('span');
  core.className = 'supernova-core';
  frag.appendChild(core);

  const ring1 = document.createElement('span');
  ring1.className = 'supernova-ring';
  frag.appendChild(ring1);
  const ring2 = document.createElement('span');
  ring2.className = 'supernova-ring supernova-ring--late';
  frag.appendChild(ring2);

  // 12 radial rays.
  const rayCount = 12;
  for (let i = 0; i < rayCount; i += 1) {
    const ray = document.createElement('span');
    ray.className = 'supernova-ray';
    const angle = (360 / rayCount) * i + (Math.random() * 14 - 7);
    const rad = (angle * Math.PI) / 180;
    const distance = (44 + Math.random() * 58) * intensity;
    ray.style.setProperty('--angle', `${angle.toFixed(1)}deg`);
    ray.style.setProperty('--dx', `${(Math.cos(rad) * distance).toFixed(1)}px`);
    ray.style.setProperty('--dy', `${(Math.sin(rad) * distance).toFixed(1)}px`);
    ray.style.setProperty('--dur', `${(540 + Math.random() * 220).toFixed(0)}ms`);
    ray.style.setProperty('--delay', `${(Math.random() * 50).toFixed(0)}ms`);
    frag.appendChild(ray);
  }

  // 28 radial stardust particles.
  const particleCount = 28;
  for (let i = 0; i < particleCount; i += 1) {
    const particle = document.createElement('span');
    const star = i % 3 === 0;
    particle.className = star ? 'supernova-particle supernova-particle--star' : 'supernova-particle';
    const angle = Math.random() * Math.PI * 2;
    const distance = (26 + Math.random() * 138) * intensity;
    const size = (star ? 5 + Math.random() * 4 : 2.4 + Math.random() * 4.2) * Math.min(1.2, intensity);
    particle.style.setProperty('--dx', `${(Math.cos(angle) * distance).toFixed(1)}px`);
    particle.style.setProperty('--dy', `${(Math.sin(angle) * distance).toFixed(1)}px`);
    particle.style.setProperty('--size', `${size.toFixed(1)}px`);
    particle.style.setProperty('--color', NOVA_COLORS[Math.floor(Math.random() * NOVA_COLORS.length)]);
    particle.style.setProperty('--dur', `${(620 + Math.random() * 380).toFixed(0)}ms`);
    particle.style.setProperty('--delay', `${(Math.random() * 45).toFixed(0)}ms`);
    particle.style.setProperty('--spin', `${(Math.random() * 200 - 100).toFixed(0)}deg`);
    frag.appendChild(particle);
  }

  root.appendChild(frag);
  document.body.appendChild(root);
  window.setTimeout(() => {
    root.remove();
  }, 1250);
  return root;
}

export function initEffects() {
  if (effectsStarted) return;
  effectsStarted = true;
  initGalaxy();
  initProximityGlow();
}