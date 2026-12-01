/* ---------------------------------------------------------
     Shared state: one scroll value, one rAF loop.
     --------------------------------------------------------- */
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const finePointer  = window.matchMedia('(hover: hover) and (pointer: fine)').matches;

  const state = {
    scrollY: 0,
    progress: 0,
    launchT: -1,    // <0 waiting on the pad, 0 → 1 the launch, >1 in orbit
    clutter: 1,
    mouseX: 0,
    mouseY: 0
  };

  const root = document.documentElement;
  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp01 = v => v < 0 ? 0 : v > 1 ? 1 : v;
  const range = (v, from, to) => clamp01((v - from) / (to - from));

  /* ---------------------------------------------------------
     Inertia scrolling.
     We still move the real scroll position, so position:sticky,
     anchor links and the scrollbar all keep working.
     --------------------------------------------------------- */
  const smooth = {
    enabled: finePointer && !reduceMotion,
    target: 0, current: 0, ease: 0.09, lastSet: -1, running: false
  };

  function maxScroll() {
    return Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
  }

  function smoothTick() {
    const diff = smooth.target - smooth.current;
    if (Math.abs(diff) < 0.35) { smooth.current = smooth.target; smooth.running = false; }
    else smooth.current += diff * smooth.ease;
    smooth.lastSet = Math.round(smooth.current);
    window.scrollTo(0, smooth.current);
    if (smooth.running) requestAnimationFrame(smoothTick);
  }

  function startSmooth() {
    if (!smooth.running) { smooth.running = true; requestAnimationFrame(smoothTick); }
  }

  if (smooth.enabled) {
    smooth.target = smooth.current = window.scrollY;
    window.addEventListener('wheel', e => {
      if (e.ctrlKey) return;
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 18 : e.deltaMode === 2 ? window.innerHeight : 1;
      smooth.target = Math.min(maxScroll(), Math.max(0, smooth.target + e.deltaY * unit));
      startSmooth();
    }, { passive: false });

    window.addEventListener('scroll', () => {
      if (Math.abs(window.scrollY - smooth.lastSet) > 2) {
        smooth.target = smooth.current = window.scrollY;
      }
    }, { passive: true });
  }

  function scrollToY(y) {
    const dest = Math.min(maxScroll(), Math.max(0, y));
    if (smooth.enabled) { smooth.target = dest; startSmooth(); }
    else window.scrollTo({ top: dest, behavior: reduceMotion ? 'auto' : 'smooth' });
  }

  document.querySelectorAll('a[href^="#"]').forEach(a => {
    a.addEventListener('click', e => {
      const el = document.querySelector(a.getAttribute('href'));
      if (!el) return;
      e.preventDefault();
      scrollToY(el.getBoundingClientRect().top + window.scrollY - 10);
    });
  });

  /* ---------------------------------------------------------
     Cursor: a reticle that snaps onto whatever you point at.
     The dot tracks the pointer exactly (no lag at all); the
     brackets chase it fast, then lock onto a target's box.
     --------------------------------------------------------- */
  if (finePointer) {
    const dot = document.getElementById('cursor-dot');
    const ret = document.getElementById('reticle');

    const R = { x: 0, y: 0, w: 26, h: 26 };     // current
    const T = { x: 0, y: 0, w: 26, h: 26 };     // target
    let locked = null;

    // everything the reticle can lock onto
    const TARGETS = 'a, button, .record-row, .contact-kicker, .contact-lead, ' +
      '.contact-form input, .contact-form textarea';

    window.addEventListener('pointermove', e => {
      dot.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
      document.body.classList.add('cursor-on');
      if (!locked) { T.x = e.clientX; T.y = e.clientY; T.w = 26; T.h = 26; }
    });

    document.addEventListener('pointerover', e => {
      const hit = e.target.closest(TARGETS);
      if (!hit) return;
      locked = hit;
      ret.classList.add('locked');
    });

    document.addEventListener('pointerout', e => {
      if (locked && !e.relatedTarget?.closest?.(TARGETS)) {
        locked = null;
        ret.classList.remove('locked');
      }
    });

    document.addEventListener('pointerleave', () => document.body.classList.remove('cursor-on'));

    (function reticleTick() {
      if (locked) {
        // re-read every frame so it tracks elements that move or scroll
        const b = locked.getBoundingClientRect();
        T.x = b.left + b.width / 2;
        T.y = b.top + b.height / 2;
        T.w = b.width + 16;
        T.h = b.height + 16;
      }
      // fast: 0.34 reads as responsive, not floaty
      R.x = lerp(R.x, T.x, 0.34);
      R.y = lerp(R.y, T.y, 0.34);
      R.w = lerp(R.w, T.w, 0.28);
      R.h = lerp(R.h, T.h, 0.28);

      ret.style.width = R.w + 'px';
      ret.style.height = R.h + 'px';
      ret.style.transform = `translate(${R.x - R.w / 2}px, ${R.y - R.h / 2}px)`;
      requestAnimationFrame(reticleTick);
    })();
  }

  window.addEventListener('pointermove', e => {
    state.mouseX = (e.clientX / window.innerWidth) * 2 - 1;
    state.mouseY = (e.clientY / window.innerHeight) * 2 - 1;
  }, { passive: true });

  /* ---------------------------------------------------------
     Hero name, one letter at a time out of the dark
     --------------------------------------------------------- */
  const heroName = document.getElementById('hero-name');
  (function buildName() {
    heroName.dataset.text.split('').forEach((c, i) => {
      const span = document.createElement('span');
      span.className = c === ' ' ? 'sp' : 'ch';
      span.textContent = c === ' ' ? ' ' : c;
      span.style.transitionDelay = (i * 0.045).toFixed(3) + 's';
      heroName.appendChild(span);
    });
  })();

  /* ---------------------------------------------------------
     A satellite in orbit around the name. It passes behind the
     letters on the far half of the ellipse.
     --------------------------------------------------------- */
  const nameWrap = document.getElementById('hero-name-wrap');
  const nameSat = document.getElementById('name-sat');

  function renderNameSat(t) {
    if (!nameWrap.offsetWidth) return;
    const w = nameWrap.offsetWidth, h = nameWrap.offsetHeight;
    const a = t * 0.5;
    const depth = (Math.cos(a) + 1) / 2;              // 1 = nearest the viewer
    const x = w / 2 + Math.sin(a) * (w * 0.56);
    const y = h / 2 + Math.cos(a) * (h * 0.62);
    const scale = 0.65 + depth * 0.5;

    nameSat.style.transform =
      `translate(${x}px, ${y}px) scale(${scale.toFixed(3)}) rotate(${(Math.sin(a) * 16).toFixed(2)}deg)`;
    nameSat.style.zIndex = depth > 0.5 ? 3 : 1;       // 1 = behind the letters
    nameSat.style.filter = `brightness(${(0.55 + depth * 0.45).toFixed(2)})`;
  }

  if (finePointer) {
    const wrap = document.getElementById('porthole-wrap');
    const port = document.getElementById('porthole');
    wrap.addEventListener('pointermove', e => {
      const r = wrap.getBoundingClientRect();
      const px = (e.clientX - r.left) / r.width - 0.5;
      const py = (e.clientY - r.top) / r.height - 0.5;
      port.style.transform = `rotateX(${(-py * 13).toFixed(2)}deg) rotateY(${(px * 13).toFixed(2)}deg)`;
    });
    wrap.addEventListener('pointerleave', () => { port.style.transform = ''; });
  }

  /* ---------------------------------------------------------
     Reveal on scroll.
     An IntersectionObserver only fires on threshold crossings: a fast
     scroll can move an element from below the viewport to above it between
     two checks, so it never intersects, never fires, and stays invisible
     for good. A sweep can't miss.
     --------------------------------------------------------- */
  let pendingReveals = Array.from(document.querySelectorAll('.reveal'));

  function sweepReveals() {
    if (!pendingReveals.length) return;
    const line = window.innerHeight * 0.88;
    pendingReveals = pendingReveals.filter(el => {
      if (el.getBoundingClientRect().top > line) return true;
      el.classList.add('show');
      return false;
    });
  }

  /* ---------------------------------------------------------
     Reports: the signal trace on each downlink row.

     Each trace is drawn twice, end to end, inside an SVG that is twice the
     width of its container. Sliding it left by half its own width lands the
     second copy exactly where the first started, so the scroll never seams.
     A small seeded PRNG keeps every row's noise different but stable across
     reloads — a fresh Math.random() each paint would make the panel jitter.
     --------------------------------------------------------- */
  document.querySelectorAll('.dsn-wave').forEach((wave, i) => {
    const STEP = 2, HALF = 100, MID = 11;

    let seed = (i + 1) * 9301;
    const rand = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;

    // mostly a low noise floor, with the occasional burst of traffic
    const vals = [];
    for (let x = 0; x <= HALF - STEP; x += STEP) {
      const burst = rand() > 0.86 ? 1 : 0.28;
      vals.push(MID + (rand() - 0.5) * 17 * burst);
    }

    const pts = [];
    for (let copy = 0; copy < 2; copy++) {
      vals.forEach((v, k) => pts.push((copy * HALF + k * STEP) + ',' + v.toFixed(1)));
    }
    // close the second copy on the first copy's opening value
    pts.push((2 * HALF) + ',' + vals[0].toFixed(1));

    wave.innerHTML =
      '<svg viewBox="0 0 200 22" preserveAspectRatio="none">' +
        '<polyline points="' + pts.join(' ') + '"/>' +
      '</svg>';
  });

  /* ---------------------------------------------------------
     Skills constellation — a draggable sphere of tags.
     Positions are projected by hand so hit-testing stays sane.
     --------------------------------------------------------- */
  const stage = document.getElementById('cloud-stage');
  const tags = Array.from(document.querySelectorAll('.cloud-tag'));
  const cloud = {
    rx: 200, ry: 200, maxHalf: 110, angleX: -0.25, angleY: 0,
    velX: 0.0012, velY: 0.0028,
    dragging: false, flat: false, lastX: 0, lastY: 0, points: []
  };

  const FONT = { 3: 0.9, 2: 0.7, 1: 0.56 };

  function buildCloud() {
    const n = tags.length;
    cloud.points = tags.map((tag, i) => {
      // Fibonacci sphere — even spacing, no clumping
      const phi = Math.acos(-1 + (2 * i + 1) / n);
      const theta = Math.sqrt(n * Math.PI) * phi;
      tag.style.fontSize = FONT[tag.dataset.weight] + 'rem';
      return { el: tag, x: Math.cos(theta) * Math.sin(phi), y: Math.sin(theta) * Math.sin(phi), z: Math.cos(phi) };
    });
    // widest label decides how far the sphere may spread before something
    // gets clipped at the stage edge
    cloud.maxHalf = Math.max(...tags.map(t => t.offsetWidth)) / 2;
    sizeCloud();
  }

  function sizeCloud() {
    // Below this the longest labels are wider than the sphere itself, so the
    // whole thing degrades to a flat wrapped list. Kept low so a merely
    // narrow desktop window still gets the ball.
    cloud.flat = stage.clientWidth < 560;
    stage.classList.toggle('flat', cloud.flat);
    if (cloud.flat) {
      for (const p of cloud.points) p.el.style.cssText = 'font-size:' + FONT[p.el.dataset.weight] + 'rem';
      return;
    }
    const r = stage.getBoundingClientRect();
    /* A true sphere: rx and ry are equal, so it reads as a ball rather than
       the squashed oval the ellipsoid gave.

       Perspective pushes tags outward past the raw radius. For focal length
       f = 1.9r the furthest a projected point can land is 1.175r (maximise
       r·sinθ·f/(f + r·cosθ) — it peaks at cosθ = -1/1.9, not at the equator).
       Clamping to 1.2r on BOTH axes is what stops the sphere being cut off;
       the previous clamp only guarded the horizontal and the top was being
       sliced by the stage's overflow. */
    const K = 1.2;
    const OVAL = 1.18;                  // a little wider than tall
    const roomX = (r.width / 2 - (cloud.maxHalf || 110) - 8) / (K * OVAL);
    const roomY = (r.height / 2 - 16) / K;
    const rad = Math.max(110, Math.min(r.width * 0.36, roomX, roomY));
    cloud.rx = rad * OVAL;
    cloud.ry = rad;
  }

  let cloudOnScreen = false;
  new IntersectionObserver(([e]) => { cloudOnScreen = e.isIntersecting; },
    { rootMargin: '15% 0px' }).observe(stage);

  function renderCloud() {
    if (!cloudOnScreen || cloud.flat) return;
    const w = stage.clientWidth, h = stage.clientHeight;
    const cx = w / 2, cy = h / 2;
    // Shorter focal length = stronger near/far size difference, which is
    // what actually makes the eye read a sphere instead of a flat scatter.
    const fov = cloud.rx * 1.9;

    if (!cloud.dragging) {
      cloud.angleY += cloud.velY;
      cloud.angleX += cloud.velX;
      cloud.velY = lerp(cloud.velY, 0.0028, 0.02);
      cloud.velX = lerp(cloud.velX, 0.0012, 0.02);
    }

    const cosY = Math.cos(cloud.angleY), sinY = Math.sin(cloud.angleY);
    const cosX = Math.cos(cloud.angleX), sinX = Math.sin(cloud.angleX);

    for (const p of cloud.points) {
      const x1 = p.x * cosY - p.z * sinY;
      const z1 = p.x * sinY + p.z * cosY;
      const y2 = p.y * cosX - z1 * sinX;
      const z2 = p.y * sinX + z1 * cosX;
      const X = x1 * cloud.rx, Y = y2 * cloud.ry, Z = z2 * cloud.rx;
      const scale = fov / (fov + Z);

      p.el.style.left = (cx + X * scale) + 'px';
      p.el.style.top  = (cy + Y * scale) + 'px';
      p.el.style.transform = `translate(-50%, -50%) scale(${scale.toFixed(3)})`;
      p.el.style.zIndex = Math.round(scale * 200);
      if (!p.el.classList.contains('dim')) {
        const depth = clamp01((scale - 0.5) / 0.85);
        p.el.style.opacity = (0.12 + 0.88 * depth * depth).toFixed(3);
      }
    }
  }

  (function cloudInput() {
    stage.addEventListener('pointerdown', e => {
      if (cloud.flat) return;
      cloud.dragging = true;
      cloud.lastX = e.clientX; cloud.lastY = e.clientY;
      stage.setPointerCapture(e.pointerId);
    });
    stage.addEventListener('pointermove', e => {
      if (!cloud.dragging) return;
      const dx = e.clientX - cloud.lastX, dy = e.clientY - cloud.lastY;
      cloud.lastX = e.clientX; cloud.lastY = e.clientY;
      cloud.angleY += dx * 0.005;
      cloud.angleX -= dy * 0.005;
      cloud.velY = dx * 0.0016;
      cloud.velX = -dy * 0.0016;
    });
    const stop = () => { cloud.dragging = false; };
    stage.addEventListener('pointerup', stop);
    stage.addEventListener('pointercancel', stop);
    stage.addEventListener('pointerleave', stop);
  })();

  document.querySelectorAll('.skills-filter').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.skills-filter').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      const cat = btn.dataset.filter;
      tags.forEach(tag => {
        const matches = cat === 'all' || tag.dataset.cat === cat;
        tag.classList.toggle('dim', !matches);
        tag.classList.toggle('match', matches && cat !== 'all');
      });
    });
  });

  /* ---------------------------------------------------------
     The one scroll loop
     --------------------------------------------------------- */
  const heroPin = document.getElementById('hero-pin');
  const skillsSection = document.getElementById('skills');
  let skyUpdate = null;

  function tick() {
    state.scrollY = window.scrollY;
    const max = maxScroll();
    state.progress = max > 0 ? clamp01(state.scrollY / max) : 0;
    root.style.setProperty('--p', state.progress.toFixed(4));

    const hp = heroPin.getBoundingClientRect();
    root.style.setProperty('--hero-out',
      clamp01(-hp.top / (hp.height - window.innerHeight || 1)).toFixed(4));

    // clear the scenery out before Skills so it doesn't fight the tag sphere
    const skillsTop = skillsSection.getBoundingClientRect().top + state.scrollY;
    state.clutter = 1 - range(state.scrollY,
                              skillsTop - window.innerHeight * 1.4,
                              skillsTop - window.innerHeight * 0.35);

    renderNameSat(performance.now() * 0.00042);
    sweepReveals();
    renderCloud();
    if (skyUpdate) skyUpdate(state);

    requestAnimationFrame(tick);
  }

  window.addEventListener('resize', () => {
    sizeCloud();
  }, { passive: true });

  /* ---------------------------------------------------------
     Launch sequence. The loading screen is the blast off: the counter
     runs on real load progress, then we ignite and fly, and the site is
     revealed as we make orbit.
     --------------------------------------------------------- */
  const preloader = document.getElementById('preloader');
  const preFill = document.getElementById('pre-bar-fill');
  const preCount = document.getElementById('pre-count');
  const preStatus = document.getElementById('pre-status');

  let loaded = 0, shown = 0;
  const bump = () => { loaded = Math.min(100, loaded + 100 / 3); };

  (document.fonts ? document.fonts.ready : Promise.resolve()).then(bump);
  Promise.all(
    Array.from(document.images).map(img =>
      img.complete ? Promise.resolve() : new Promise(res => {
        img.addEventListener('load', res, { once: true });
        img.addEventListener('error', res, { once: true });
      })
    )
  ).then(bump);
  window.addEventListener('sky-ready', bump, { once: true });
  setTimeout(() => { loaded = 100; }, 6000);   // never trap anyone behind a hung CDN

  const LAUNCH_MS = 2600;
  let counting = true;

  function beginLaunch() {
    counting = false;
    const t0 = performance.now();
    preCount.textContent = '100';
    preStatus.textContent = 'Ignition';

    requestAnimationFrame(function fly(now) {
      const t = Math.min(1, (now - t0) / LAUNCH_MS);
      state.launchT = t;
      if (t > 0.12 && preStatus.textContent !== 'Liftoff') preStatus.textContent = 'Liftoff';
      if (t > 0.5) {
        preloader.classList.add('done');
        document.body.classList.remove('loading');
        // start the name assembling while we're still climbing, so the
        // two motions overlap instead of queuing up
        heroName.classList.add('lit');
      }
      if (t < 1) requestAnimationFrame(fly);
      else { state.launchT = 1; preloader.style.display = 'none'; }
    });
  }

  (function preTick() {
    if (!counting) return;
    shown = lerp(shown, loaded, 0.08);
    if (loaded >= 100 && shown > 99) shown = 100;
    preFill.style.right = (100 - shown) + '%';
    // the load counter doubles as the countdown
    preCount.textContent = String(Math.min(99, Math.round(shown))).padStart(2, '0');
    if (shown >= 99.5) setTimeout(beginLaunch, 220);
    else requestAnimationFrame(preTick);
  })();

  (document.fonts ? document.fonts.ready : Promise.resolve()).then(() => {
    buildCloud();
    tick();
  });