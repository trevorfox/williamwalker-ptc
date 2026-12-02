/* =========================================================================
   Grant round pages (/grants/<round>) — Present mode.

   Present (button or "F") turns the page into a fullscreen deck: one
   application per screen, stepped with arrow keys, Page Up/Down, space, or
   a presentation clicker (which sends Page Up/Down). Esc or Exit leaves.
   Outside Present mode the page is an ordinary scrolling stack of cards.
   ========================================================================= */
(function () {
  var deck = document.querySelector('[data-deck]');
  if (!deck) return;
  var root = document.documentElement;
  var slides = Array.prototype.slice.call(deck.querySelectorAll('[data-slide]'));
  var counter = deck.querySelector('[data-counter]');
  var current = 0;

  function presenting() { return root.classList.contains('presenting'); }

  function updateCounter() {
    if (counter) counter.textContent = current === 0 ? 'Overview' : current + ' / ' + (slides.length - 1);
  }

  function go(i) {
    current = Math.max(0, Math.min(slides.length - 1, i));
    slides[current].scrollIntoView({ block: 'start', behavior: 'smooth' });
    updateCounter();
  }

  // Track which slide is on screen, whether it was reached by key or by scroll.
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) { current = slides.indexOf(e.target); updateCounter(); }
      });
    }, { root: null, threshold: 0.55 });
    slides.forEach(function (s) { io.observe(s); });
  }

  function enter() {
    var start = current;
    root.classList.add('presenting');
    if (root.requestFullscreen) root.requestFullscreen().catch(function () {});
    go(start);
  }

  function exit() {
    root.classList.remove('presenting');
    slides.forEach(function (s) {
      var d = s.querySelector('details');
      if (d) d.open = false;
    });
    if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(function () {});
    slides[current].scrollIntoView({ block: 'start' });
  }

  Array.prototype.forEach.call(document.querySelectorAll('[data-present]'), function (b) {
    b.addEventListener('click', enter);
  });
  var exitBtn = deck.querySelector('[data-exit]');
  if (exitBtn) exitBtn.addEventListener('click', exit);

  // Leaving fullscreen with the browser's own Esc also leaves Present mode.
  document.addEventListener('fullscreenchange', function () {
    if (!document.fullscreenElement && presenting()) exit();
  });

  document.addEventListener('keydown', function (e) {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    var t = e.target;
    var typing = t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
    if (typing) return;

    if (!presenting()) {
      if (e.key === 'f' || e.key === 'F') { e.preventDefault(); enter(); }
      return;
    }
    // Space and Enter on a focused control (Read the full application) keep
    // their normal meaning.
    var onControl = t && /^(SUMMARY|A|BUTTON)$/.test(t.tagName);
    switch (e.key) {
      case 'ArrowRight': case 'ArrowDown': case 'PageDown':
        e.preventDefault(); go(current + 1); break;
      case ' ':
        if (onControl) return;
        e.preventDefault(); go(current + (e.shiftKey ? -1 : 1)); break;
      case 'ArrowLeft': case 'ArrowUp': case 'PageUp':
        e.preventDefault(); go(current - 1); break;
      case 'Home': e.preventDefault(); go(0); break;
      case 'End': e.preventDefault(); go(slides.length - 1); break;
      case 'Escape': e.preventDefault(); exit(); break;
      case 'f': case 'F': e.preventDefault(); exit(); break;
    }
  });

  updateCounter();
})();
