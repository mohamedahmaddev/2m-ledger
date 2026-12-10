(function () {
  var root = document.documentElement;
  var saved = null;
  try { saved = localStorage.getItem('ledger-theme'); } catch (e) {}
  if (saved) root.setAttribute('data-theme', saved);
  var btn = document.getElementById('themeBtn');
  if (btn) {
    btn.addEventListener('click', function () {
      var next = root.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
      root.setAttribute('data-theme', next);
      try { localStorage.setItem('ledger-theme', next); } catch (e) {}
    });
  }

  var form = document.getElementById('entryForm');
  if (form) {
    var sync = function () {
      var kind = (form.querySelector('input[name="kind"]:checked') || {}).value || 'sale';
      form.querySelectorAll('[data-when]').forEach(function (el) {
        el.style.display = el.getAttribute('data-when').split(' ').indexOf(kind) >= 0 ? '' : 'none';
      });
    };
    form.querySelectorAll('input[name="kind"]').forEach(function (r) {
      r.addEventListener('change', function () {
        form.querySelectorAll('.pick .chip').forEach(function (c) {
          c.classList.toggle('on', c.querySelector('input') && c.querySelector('input').checked);
        });
        sync();
      });
    });
    form.querySelectorAll('input[name="method"]').forEach(function (r) {
      r.addEventListener('change', function () {
        form.querySelectorAll('.pick .chip').forEach(function (c) {
          c.classList.toggle('on', c.querySelector('input') && c.querySelector('input').checked);
        });
      });
    });
    sync();
  }
})();

// Netlify injects its free-tier badge as #nl-badge-frame (bottom-right); lift our nav above it.
(function () {
  var tries = 0;
  function check() {
    if (document.getElementById('nl-badge-frame') || document.getElementById('nl-hud-frame')) {
      document.body.classList.add('nf-badge');
    } else if (tries++ < 40) {
      setTimeout(check, 150);
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', check);
  else check();
})();
