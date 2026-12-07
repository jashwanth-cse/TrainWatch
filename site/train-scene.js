(() => {
  const world = document.querySelector('.rail-world');
  const video = world?.querySelector('.rail-video');
  const poster = world?.querySelector('.rail-poster');
  const header = document.querySelector('.site-header');
  if (!world || !video || !poster || !header) return;

  const desktop = window.matchMedia('(min-width: 901px)');
  const large = window.matchMedia('(min-width: 1600px)');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const posterSource = poster.getAttribute('src');
  const base = video.dataset.base;
  const connection = navigator.connection;
  let scheduled = false;
  let started = false;
  let finished = false;
  let pending = false;

  function useStill() {
    return !desktop.matches || reducedMotion.matches || connection?.saveData ||
      ['slow-2g', '2g', '3g'].includes(connection?.effectiveType) ||
      (navigator.deviceMemory && navigator.deviceMemory <= 4) ||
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
    if (document.hidden || useStill() || finished || pending) return;
    pending = true;
    video.play().catch(() => { world.dataset.playing = 'false'; })
      .finally(() => { pending = false; });
  }

  function begin() {
    scheduled = false;
    if (started || finished || document.hidden || useStill()) return;
    started = true;
    const highResolution = large.matches && (!navigator.deviceMemory || navigator.deviceMemory >= 8);
    video.src = `${base}train-arrival-${highResolution ? '1440' : '1080'}.mp4`;
    video.load();
    play();
  }

  function schedule() {
    if (scheduled || started || finished || document.hidden || useStill()) return;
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
    poster.setAttribute('src', still && desktop.matches ? `${base}train-still-1080.webp` : posterSource);
    if (still) {
      world.dataset.playing = 'false';
      video.pause();
      if (video.hasAttribute('src')) {
        video.removeAttribute('src');
        video.load();
        started = false;
      }
      return;
    }
    if (started) play();
    else if (document.readyState === 'complete') schedule();
  }

  video.addEventListener('playing', revealVideo);
  video.addEventListener('ended', () => { finished = true; });
  video.addEventListener('error', () => { world.dataset.playing = 'false'; });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) video.pause();
    else sync();
  });
  for (const query of [desktop, large, reducedMotion]) query.addEventListener('change', sync);
  connection?.addEventListener?.('change', sync);
  if ('ResizeObserver' in window) new ResizeObserver(sync).observe(header);
  window.addEventListener('pointerdown', play, { once: true });
  if (document.readyState === 'complete') schedule();
  else window.addEventListener('load', schedule, { once: true });
  sync();
})();
