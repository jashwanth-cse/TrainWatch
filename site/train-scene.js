(() => {
  const world = document.querySelector('.rail-world');
  const video = world?.querySelector('.rail-video');
  const poster = world?.querySelector('.rail-poster');
  const header = document.querySelector('.site-header');
  if (!world || !video || !poster || !header) return;

  const desktop = window.matchMedia('(min-width: 901px)');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const posterSource = poster.getAttribute('src');
  const base = video.dataset.base;
  const connection = navigator.connection;
  const control = document.createElement('button');
  control.type = 'button';
  control.className = 'train-motion-control';
  document.body.append(control);
  let scheduled = false;
  let started = false;
  let pending = false;
  let userPaused = false;
  let retries = 0;
  let retryTimer = 0;

  function useStill() {
    return !desktop.matches || reducedMotion.matches || connection?.saveData ||
      ['slow-2g', '2g', '3g'].includes(connection?.effectiveType) ||
      (navigator.deviceMemory && navigator.deviceMemory <= 2) ||
      (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 2);
  }

  function updateControl() {
    control.hidden = useStill();
    control.textContent = video.error ? 'Retry train video' :
      (userPaused || (started && video.paused && !pending) ? 'Play train video' : 'Pause train video');
    control.setAttribute('aria-pressed', String(userPaused));
  }

  function revealVideo() {
    const reveal = () => {
      if (!useStill()) world.dataset.playing = 'true';
    };
    if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(reveal);
    else reveal();
  }

  function play() {
    if (document.hidden || useStill() || userPaused || pending || !started || video.error) return;
    pending = true;
    video.play().catch(() => { world.dataset.playing = 'false'; })
      .finally(() => { pending = false; updateControl(); });
  }

  function begin() {
    scheduled = false;
    if (started || document.hidden || useStill() || userPaused) return;
    started = true;
    video.src = `${base}train_4k.mp4`;
    video.load();
    play();
  }

  function schedule() {
    if (scheduled || started || document.hidden || useStill() || userPaused) return;
    scheduled = true;
    window.setTimeout(() => {
      if ('requestIdleCallback' in window) window.requestIdleCallback(begin, { timeout: 2500 });
      else begin();
    }, 700);
  }

  function sync() {
    world.style.setProperty('--header-height', `${header.offsetHeight}px`);
    const still = useStill();
    world.dataset.static = still ? 'true' : 'false';
    const wantedPoster = still && desktop.matches ? `${base}train-still-1080.webp` : posterSource;
    if (poster.getAttribute('src') !== wantedPoster) poster.setAttribute('src', wantedPoster);
    updateControl();
    if (still) {
      world.dataset.playing = 'false';
      video.pause();
      if (started) {
        video.removeAttribute('src');
        video.load();
        started = false;
      }
      return;
    }
    if (started) play();
    else if (document.readyState === 'complete') schedule();
  }

  video.loop = true;
  video.addEventListener('playing', () => {
    retries = 0;
    revealVideo();
    updateControl();
  });
  video.addEventListener('error', () => {
    world.dataset.playing = 'false';
    updateControl();
    if (retries >= 2 || useStill()) return;
    retries += 1;
    window.clearTimeout(retryTimer);
    retryTimer = window.setTimeout(() => {
      if (document.hidden || useStill() || userPaused) return;
      video.removeAttribute('src');
      video.load();
      started = false;
      schedule();
    }, retries * 3000);
  });
  control.addEventListener('click', () => {
    if (video.error) {
      window.clearTimeout(retryTimer);
      retries = 0;
      video.removeAttribute('src');
      video.load();
      started = false;
      userPaused = false;
      schedule();
    } else if (!video.paused && !userPaused) {
      userPaused = true;
      video.pause();
    } else {
      userPaused = false;
      if (started) play();
      else schedule();
    }
    updateControl();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) video.pause();
    else sync();
  });
  window.addEventListener('online', () => {
    if (!video.error) return;
    window.clearTimeout(retryTimer);
    retries = 0;
    video.removeAttribute('src');
    video.load();
    started = false;
    sync();
  });
  for (const query of [desktop, reducedMotion]) query.addEventListener('change', sync);
  connection?.addEventListener?.('change', sync);
  if ('ResizeObserver' in window) new ResizeObserver(sync).observe(header);
  window.addEventListener('pointerdown', () => {
    if (started && video.paused && !userPaused) play();
  });
  if (document.readyState === 'complete') schedule();
  else window.addEventListener('load', schedule, { once: true });
  sync();
})();
