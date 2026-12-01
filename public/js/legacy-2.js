/*
 * Connect the Three.js launch scene to the original portfolio animation.
 * The React loader appends the Three.js module before this bridge script.
 * In that loading order, the module may already have dispatched sky-ready,
 * so checking only addEventListener misses the event and leaves skyUpdate null.
 */
(function connectSkyScene() {
  function connect() {
    if (typeof window.__skyUpdate === 'function') {
      skyUpdate = window.__skyUpdate;
      return true;
    }
    return false;
  }

  if (!connect()) {
    window.addEventListener('sky-ready', connect, { once: true });
  }

  setTimeout(() => {
    if (typeof window.__skyUpdate !== 'function') {
      document.body.classList.add('no-webgl');
    }
  }, 6500);
})();
