(function () {
  // Mobile navigation menu
  var toggle = document.querySelector('.nav-toggle');
  var nav = document.querySelector('.nav');
  if (toggle && nav) {
    toggle.addEventListener('click', function () {
      var open = nav.classList.toggle('is-open');
      toggle.setAttribute('aria-expanded', String(open));
      toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
      toggle.innerHTML = open
        ? '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5 5 19"></path></svg>'
        : '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M3 12h18M3 18h18"></path></svg>';
    });
  }

  // Tabs (Live stores / By the numbers)
  var tabs = Array.prototype.slice.call(document.querySelectorAll('[role="tab"]'));
  tabs.forEach(function (tab) {
    tab.addEventListener('click', function () {
      tabs.forEach(function (t) {
        var selected = t === tab;
        t.setAttribute('aria-selected', String(selected));
        var panel = document.getElementById(t.getAttribute('aria-controls'));
        if (panel) panel.hidden = !selected;
      });
    });
  });

  // FAQ accordion
  var faqButtons = Array.prototype.slice.call(document.querySelectorAll('.faq-q'));
  faqButtons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      var item = btn.closest('.faq-item');
      var open = item.classList.toggle('is-open');
      btn.setAttribute('aria-expanded', String(open));
    });
  });

  // Hero rotating pill
  var stage = document.getElementById('pill-stage');
  if (stage) {
    var lines = Array.prototype.slice.call(stage.querySelectorAll('.pill-line'));
    var idx = lines.findIndex(function (el) { return el.classList.contains('is-active'); });
    if (idx < 0) idx = 0;
    setInterval(function () {
      var cur = lines[idx];
      cur.classList.remove('is-active');
      cur.classList.add('is-out');
      setTimeout(function () { cur.classList.remove('is-out'); }, 520);
      idx = (idx + 1) % lines.length;
      lines[idx].classList.add('is-active');
      stage.style.width = lines[idx].offsetWidth + 'px';
    }, 3200);
    function syncStageWidth() { stage.style.width = (lines[idx].offsetWidth + 8) + 'px'; }
    syncStageWidth();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(syncStageWidth);
    window.addEventListener('resize', syncStageWidth);
  }

  // Demo step controls
  var stepButtons = Array.prototype.slice.call(document.querySelectorAll('.dm-step'));
  var pause = document.querySelector('.dm-pause');
  stepButtons.forEach(function (btn, i) {
    btn.addEventListener('click', function () {
      stepButtons.forEach(function (b, j) {
        b.classList.toggle('is-on', i === j);
        b.setAttribute('aria-pressed', String(i === j));
        var bar = b.querySelector('.dm-step-bar b');
        if (bar) bar.style.width = i === j ? '35%' : '0%';
      });
    });
  });
  if (pause) {
    pause.addEventListener('click', function () {
      var paused = pause.classList.toggle('is-paused');
      pause.innerHTML = paused
        ? '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"></path></svg>Play'
        : '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5v14M15 5v14"></path></svg>Pause';
    });
  }

  // Theme toggle (dark style on the marketing wrapper)
  var themeBtn = document.querySelector('.theme-toggle');
  if (themeBtn) {
    themeBtn.addEventListener('click', function () {
      document.documentElement.classList.toggle('dark');
      document.documentElement.classList.toggle('light');
    });
  }

  // Shop name forms: go to the sign-in flow with the chosen name
  document.addEventListener('submit', function (e) {
    var form = e.target;
    if (form && form.tagName === 'FORM' && form.querySelector('input[name="shop"]')) {
      e.preventDefault();
      var input = form.querySelector('input[name="shop"]');
      var name = (input.value || '').trim();
      window.location.href = '/login' + (name ? '?shop=' + encodeURIComponent(name) : '');
    }
  });
})();
