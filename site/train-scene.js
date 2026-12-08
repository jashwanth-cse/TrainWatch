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
  let scheduled = false;
  let started = false;
  let pending = false;
  let retries = 0;
  let retryTimer = 0;

  function useStill() {
    return !desktop.matches || reducedMotion.matches || connection?.saveData ||
      ['slow-2g', '2g', '3g'].includes(connection?.effectiveType) ||
      (navigator.deviceMemory && navigator.deviceMemory <= 2) ||
      (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 2);
  }

  function revealVideo() {
    const reveal = () => {
      if (!useStill()) world.dataset.playing = 'true';
    };
    if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(reveal);
    else reveal();
  }

  function play() {
    if (document.hidden || useStill() || pending || !started || video.error) return;
    pending = true;
    video.play().catch(() => { world.dataset.playing = 'false'; })
      .finally(() => { pending = false; });
  }

  function begin() {
    scheduled = false;
    if (started || document.hidden || useStill()) return;
    started = true;
    video.src = `${base}train_4k.mp4`;
    video.load();
    play();
  }

  function schedule() {
    if (scheduled || started || document.hidden || useStill()) return;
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
  });
  video.addEventListener('error', () => {
    world.dataset.playing = 'false';
    if (retries >= 2 || useStill()) return;
    retries += 1;
    window.clearTimeout(retryTimer);
    retryTimer = window.setTimeout(() => {
      if (document.hidden || useStill()) return;
      video.removeAttribute('src');
      video.load();
      started = false;
      schedule();
    }, retries * 3000);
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
