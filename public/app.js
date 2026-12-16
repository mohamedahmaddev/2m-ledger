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
        var on = el.getAttribute('data-when').split(' ').indexOf(kind) >= 0;
        el.style.display = on ? '' : 'none';
        // الخانات المخفية لازم تتعطل، وإلا بتتبعت بقيمها الافتراضية
        // (زي التصنيف «شنط» أو الشريك الأول) على أنواع مش بتخصها
        el.querySelectorAll('input, select, textarea').forEach(function (f) { f.disabled = !on; });
      });
      if (window.__refreshPickers) window.__refreshPickers();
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

    var onTotal = function () {};

    // ---------- أصناف الحركة ----------
    var itemsBox = document.getElementById('items');
    if (itemsBox) {
      var amountInput = form.querySelector('input[name="amount"]');
      var amountLabel = document.getElementById('amountLabel');
      var countEl = document.getElementById('itemsCount');
      var wasPriced = false;
      var num = function (v) { var n = parseFloat(String(v == null ? '' : v).replace(/[^\d.]/g, '')); return isFinite(n) ? n : 0; };
      var money = function (n) { return (Math.round(n * 100) / 100).toLocaleString('en-US'); };
      var rows = function () { return Array.prototype.slice.call(itemsBox.querySelectorAll('.item-row')); };
      var clearRow = function (row) {
        row.querySelectorAll('input').forEach(function (i) { i.value = ''; });
        row.querySelector('.i-total').textContent = '—';
      };
      var recalc = function () {
        var sum = 0, priced = false, count = 0;
        rows().forEach(function (r) {
          var q = num(r.querySelector('.i-qty').value) || 1;
          var p = num(r.querySelector('.i-price').value);
          var name = r.querySelector('.i-name').value.trim();
          var tot = Math.round(q * p * 100) / 100;
          r.querySelector('.i-total').textContent = tot ? '= ' + money(tot) : '—';
          if (p > 0) { priced = true; sum += tot; }
          if (name || p > 0) count++;
        });
        var kind = (form.querySelector('input[name="kind"]:checked') || {}).value || 'sale';
        var fromItems = (kind === 'sale' || kind === 'purchase') && priced;
        if (fromItems) {
          amountInput.value = money(sum);
          amountInput.readOnly = true;
          if (amountLabel) amountLabel.textContent = 'الإجمالي من الأصناف (جنيه)';
        } else {
          if (wasPriced) amountInput.value = '';
          amountInput.readOnly = false;
          if (amountLabel) amountLabel.textContent = 'المبلغ (جنيه)';
        }
        wasPriced = fromItems;
        if (countEl) countEl.textContent = count ? '(' + count + ' صنف)' : '';
        onTotal();
      };
      itemsBox.addEventListener('input', recalc);
      itemsBox.addEventListener('click', function (e) {
        var btn = e.target && e.target.closest ? e.target.closest('.i-del') : null;
        if (!btn) return;
        var row = btn.closest('.item-row');
        if (rows().length > 1) row.remove(); else clearRow(row);
        recalc();
      });
      var addBtn = document.getElementById('addItem');
      if (addBtn) addBtn.addEventListener('click', function () {
        var t = rows()[0].cloneNode(true);
        clearRow(t);
        itemsBox.appendChild(t);
        recalc();
        var n = t.querySelector('.i-name');
        if (n) n.focus();
      });
      form.querySelectorAll('input[name="kind"]').forEach(function (r) { r.addEventListener('change', recalc); });

      // ---------- ربط الصنف بالمخزن: أول ما تكتب الاسم، النظام يلاقيه ويطلب الكمية بس ----------
      var stock = (window.STOCK_PRODUCTS || []);
      var norm = function (v) {
        return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().toLowerCase();
      };
      var byName = {};
      stock.forEach(function (p) { byName[norm(p.name)] = p; });
      var kindNow = function () { return (form.querySelector('input[name="kind"]:checked') || {}).value || 'sale'; };
      var syncStockLine = function (row) {
        var line = row.querySelector('.stock-line');
        var prodField = row.querySelector('.i-prod');
        var newField = row.querySelector('.i-new');
        if (!line || !prodField || !newField) return;
        var kind = kindNow();
        var name = row.querySelector('.i-name').value;
        var p = byName[norm(name)];
        line.className = 'stock-line';
        if (kind !== 'sale' && kind !== 'purchase') { line.textContent = ''; prodField.value = ''; newField.value = ''; return; }
        if (p) {
          prodField.value = String(p.id);
          newField.value = '';
          line.classList.add('ok');
          line.textContent = '✓ ' + p.name + ' موجود في المخزن' + (p.qty > 0 ? ' — فاضل ' + p.qty : ' — الكمية صفر') + ' · الكمية اللي في السطر هي اللي هتتحرك في المخزن';
          return;
        }
        prodField.value = '';
        if (!norm(name)) { newField.value = ''; line.textContent = ''; return; }
        if (kind === 'purchase') {
          line.classList.add('miss');
          line.innerHTML = '<label><input type="checkbox" class="i-add"' + (newField.value === '1' ? ' checked' : '') + '> مش في المخزن — ضيفه للمخزن بالكمية دي</label>';
          var cb = line.querySelector('.i-add');
          if (cb) cb.addEventListener('change', function () { newField.value = cb.checked ? '1' : ''; });
          if (cb && cb.checked) newField.value = '1';
        } else {
          line.classList.add('miss');
          line.textContent = 'مش في المخزن — البيع مش هيخصم من صنف';
        }
      };
      var syncAllStock = function () { rows().forEach(syncStockLine); };
      itemsBox.addEventListener('input', syncAllStock);
      itemsBox.addEventListener('change', syncAllStock);
      form.querySelectorAll('input[name="kind"]').forEach(function (r) { r.addEventListener('change', syncAllStock); });
      syncAllStock();

      // كمية المخزن مالهاش لازمة إلا لو اختار صنف من المخزن
      var prodSel = form.querySelector('select[name="product_id"]');
      var stockQty = document.getElementById('stockQtyField');
      var syncStock = function () {
        if (!prodSel || !stockQty) return;
        var kind = (form.querySelector('input[name="kind"]:checked') || {}).value || 'sale';
        var show = (kind === 'sale' || kind === 'purchase') && !!prodSel.value;
        stockQty.style.display = show ? '' : 'none';
      };
      if (prodSel) prodSel.addEventListener('change', syncStock);
      form.querySelectorAll('input[name="kind"]').forEach(function (r) { r.addEventListener('change', syncStock); });
      syncStock();
      recalc();
    }

    // ---------- المدفوع والباقي ----------
    var paidInput = document.getElementById('paidAmount');
    if (paidInput) {
      var remainLine = document.getElementById('remainLine');
      var payAll = document.getElementById('payAll');
      var amountBox = form.querySelector('input[name="amount"]');
      var toNum = function (v) { var n = parseFloat(String(v == null ? '' : v).replace(/[^\d.]/g, '')); return isFinite(n) ? n : 0; };
      var fmtNum = function (n) { return (Math.round(n * 100) / 100).toLocaleString('en-US'); };
      var touched = String(paidInput.value || '').trim() !== '';
      var totalNow = function () { return toNum(amountBox ? amountBox.value : ''); };
      var showRemain = function () {
        if (!remainLine) return;
        var t = totalNow();
        var p = Math.min(toNum(paidInput.value), t);
        var left = Math.max(0, Math.round((t - p) * 100) / 100);
        if (!t) { remainLine.textContent = 'اكتب المبلغ الأول.'; return; }
        remainLine.innerHTML = left > 0
          ? 'الباقي على العميل: <b>' + fmtNum(left) + '</b> جنيه · هيتحسب آجل'
          : 'مدفوع بالكامل ✓';
      };
      var syncPaid = function () {
        if (!touched) paidInput.value = totalNow() ? fmtNum(totalNow()) : '';
        showRemain();
      };
      paidInput.addEventListener('input', function () {
        touched = String(paidInput.value || '').trim() !== '';
        showRemain();
      });
      if (payAll) payAll.addEventListener('click', function () {
        paidInput.value = fmtNum(totalNow());
        touched = true;
        showRemain();
      });
      if (amountBox) amountBox.addEventListener('input', function () { if (!touched) syncPaid(); else showRemain(); });
      onTotal = syncPaid;
      syncPaid();
    }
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

// ---------- قائمة قابلة للبحث لكل خانة اختيار ----------
// كل <select> في التطبيق بيتحول لزرار بيفتح شيت فيه خانة بحث، وكذلك خانة العميل
// اللي بتقترح أسماء من <datalist>. الاختيار بيكتب القيمة في العنصر الأصلي ويطلق change،
// فباقي الكود اللي بيسمع على العناصر دي يفضل شغال زي ما هو.
(function () {
  var diacritics = /[\u064B-\u0652\u0670\u0640]/g;
  function norm(s) {
    return String(s == null ? '' : s)
      .toLowerCase()
      .replace(diacritics, '')
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/ى/g, 'ي')
      .replace(/ة/g, 'ه')
      .replace(/ؤ/g, 'و')
      .replace(/ئ/g, 'ي')
      .replace(/\s+/g, ' ')
      .trim();
  }

  var sheet = null;
  var input = null;
  var list = null;
  var state = { items: [], onPick: null, extra: null };

  function el(tag, cls, txt) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (txt != null) n.textContent = txt;
    return n;
  }

  function ensureSheet() {
    if (sheet) return sheet;
    sheet = el('div', 'picker');
    sheet.hidden = true;
    var back = el('div', 'picker-back');
    var panel = el('div', 'picker-panel');
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    var head = el('div', 'picker-head');
    input = el('input', 'picker-input');
    input.type = 'search';
    input.placeholder = 'اكتب للبحث…';
    input.autocomplete = 'off';
    input.setAttribute('enterkeyhint', 'search');
    var close = el('button', 'picker-close', '✕');
    close.type = 'button';
    close.setAttribute('aria-label', 'إغلاق');
    head.appendChild(input);
    head.appendChild(close);
    list = el('div', 'picker-list');
    panel.appendChild(head);
    panel.appendChild(list);
    sheet.appendChild(back);
    sheet.appendChild(panel);
    document.body.appendChild(sheet);

    close.addEventListener('click', hide);
    back.addEventListener('click', hide);
    input.addEventListener('input', render);
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        var first = list.querySelector('.picker-row:not([disabled])');
        if (first) first.click();
      }
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !sheet.hidden) hide();
    });
    return sheet;
  }

  function hide() {
    if (!sheet) return;
    sheet.hidden = true;
    document.body.classList.remove('picker-open');
    state.items = [];
    state.onPick = null;
    state.extra = null;
  }

  function render() {
    if (!list) return;
    var q = norm(input.value);
    list.innerHTML = '';
    var shown = 0;
    state.items.forEach(function (it) {
      if (q && norm(it.label).indexOf(q) < 0 && norm(it.value).indexOf(q) < 0) return;
      shown += 1;
      var row = el('button', 'picker-row');
      row.type = 'button';
      if (it.selected) row.classList.add('on');
      var t = el('span', 'picker-row-t', it.label);
      row.appendChild(t);
      if (it.meta) row.appendChild(el('span', 'picker-row-m', it.meta));
      row.addEventListener('click', function () {
        state.onPick(it);
        hide();
      });
      list.appendChild(row);
    });
    if (state.extra && input.value.trim()) {
      var made = state.extra(input.value.trim());
      if (made) {
        var er = el('button', 'picker-row new');
        er.type = 'button';
        er.appendChild(el('span', 'picker-row-t', made.label));
        er.addEventListener('click', function () {
          made.pick();
          hide();
        });
        list.appendChild(er);
      }
    }
    if (!list.children.length) {
      list.appendChild(el('div', 'picker-empty', 'مفيش حاجة بالاسم ده. جرّب كلمة تانية.'));
    }
  }

  function open(opts) {
    ensureSheet();
    state.items = opts.items || [];
    state.onPick = opts.onPick;
    state.extra = opts.extra || null;
    input.value = opts.query || '';
    sheet.hidden = false;
    document.body.classList.add('picker-open');
    render();
    setTimeout(function () { try { input.focus(); } catch (e) {} }, 60);
  }

  function labelFor(select) {
    var o = select.options[select.selectedIndex];
    var text = o ? String(o.textContent || '').trim() : '';
    return text || 'اختار…';
  }

  function enhanceSelect(select) {
    if (select.dataset.pickerReady) return;
    if (select.options.length < 2) return;
    select.dataset.pickerReady = '1';
    var btn = el('button', 'sel-btn');
    btn.type = 'button';
    var lab = el('span', 'sel-btn-t', labelFor(select));
    var car = el('span', 'sel-btn-c', '⌄');
    btn.appendChild(lab);
    btn.appendChild(car);
    select.parentNode.insertBefore(btn, select.nextSibling);
    select.classList.add('sel-native');
    var sync = function () {
      lab.textContent = labelFor(select);
      btn.disabled = select.disabled;
      var sel = select.options[select.selectedIndex];
      btn.classList.toggle('placeholder', !sel || String(sel.value) === '');
    };
    select.addEventListener('change', sync);
    btn.addEventListener('click', function () {
      if (select.disabled) return;
      var items = [];
      for (var i = 0; i < select.options.length; i += 1) {
        var o = select.options[i];
        items.push({ value: o.value, label: String(o.textContent || '').trim(), selected: o.selected });
      }
      open({
        items: items,
        onPick: function (it) {
          select.value = it.value;
          select.dispatchEvent(new Event('change', { bubbles: true }));
          sync();
        },
      });
    });
    sync();
  }

  function enhanceSuggestField(field) {
    // input list="..." — نفس الشيت بس بيسمح بكتابة اسم جديد
    if (field.dataset.pickerReady) return;
    var listId = field.getAttribute('list');
    if (!listId) return;
    var dl = document.getElementById(listId);
    if (!dl) return;
    field.dataset.pickerReady = '1';
    field.classList.add('suggest-native');
    var btn = el('button', 'sel-btn suggest-btn');
    btn.type = 'button';
    var lab = el('span', 'sel-btn-t', field.value || field.placeholder || 'اختار…');
    btn.appendChild(lab);
    btn.appendChild(el('span', 'sel-btn-c', '⌄'));
    field.parentNode.insertBefore(btn, field.nextSibling);
    var sync = function () {
      lab.textContent = String(field.value || '').trim() || field.placeholder || 'اختار…';
      btn.classList.toggle('placeholder', !String(field.value || '').trim());
      btn.disabled = field.disabled;
    };
    field.addEventListener('input', sync);
    field.addEventListener('change', sync);
    btn.addEventListener('click', function () {
      if (field.disabled) return;
      var items = [];
      var seen = {};
      Array.prototype.forEach.call(dl.options, function (o) {
        var v = String(o.value || '').trim();
        if (!v || seen[v]) return;
        seen[v] = 1;
        items.push({ value: v, label: v, selected: v === String(field.value || '').trim() });
      });
      open({
        items: items,
        query: '',
        onPick: function (it) {
          field.value = it.value;
          field.dispatchEvent(new Event('input', { bubbles: true }));
          field.dispatchEvent(new Event('change', { bubbles: true }));
          sync();
        },
        extra: function (text) {
          if (seen[text]) return null;
          return {
            label: 'عميل جديد: ' + text,
            pick: function () {
              field.value = text;
              field.dispatchEvent(new Event('input', { bubbles: true }));
              field.dispatchEvent(new Event('change', { bubbles: true }));
              sync();
            },
          };
        },
      });
    });
    sync();
  }

  function enhanceAll(scope) {
    (scope || document).querySelectorAll('select:not([data-no-picker])').forEach(enhanceSelect);
    (scope || document).querySelectorAll('input[list]:not([data-no-picker])').forEach(enhanceSuggestField);
  }

  window.__refreshPickers = function () {
    document.querySelectorAll('select[data-picker-ready]').forEach(function (s) {
      var btn = s.parentNode && s.parentNode.querySelector('.sel-btn');
      if (!btn) return;
      btn.disabled = s.disabled;
    });
    document.querySelectorAll('input[data-picker-ready]').forEach(function (f) {
      var btn = f.parentNode && f.parentNode.querySelector('.sel-btn');
      if (btn) btn.disabled = f.disabled;
    });
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { enhanceAll(); });
  else enhanceAll();
})();

// ---------- تعديل اسم الصنف/التكلفة/سعر البيع من غير ما الصفحة تتعمل لها reload ----------
(function () {
  function money(n) {
    var v = Math.round(Number(n) * 100) / 100;
    return (Math.round(v) === v ? String(v) : v.toFixed(2)) + ' ج.م';
  }
  function num(n) {
    var v = Math.round(Number(n) * 100) / 100;
    return (Math.round(v) === v ? String(v) : v.toFixed(2)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  function setRow(kv, label, html) {
    var li = [].slice.call(kv.children).filter(function (n) { return n.firstElementChild && n.firstElementChild.textContent.trim() === label; })[0];
    if (!li) return null;
    li.lastElementChild.innerHTML = html;
    return li;
  }
  function paint(card, p) {
    var h2 = card.querySelector('.card-head h2');
    if (h2) h2.textContent = p.name;
    var kv = card.querySelector('.kv');
    if (!kv) return;
    setRow(kv, 'فاضل', p.qty + ' ' + p.unit);
    setRow(kv, 'تكلفة الوحدة', money(p.unit_cost));
    var priceRow = setRow(kv, 'سعر البيع', money(p.price || 0));
    var hasPrice = p.price && p.price > 0;
    if (priceRow) priceRow.style.display = hasPrice ? '' : 'none';
    var marginRow = setRow(kv, 'الهامش للوحدة', '');
    if (!marginRow && hasPrice && p.unit_cost) {
      // مفيش سطر هامش قبل كده — نضيفه قبل «قيمته»
      var valueRow = [].slice.call(kv.children).filter(function (n) { return n.firstElementChild && n.firstElementChild.textContent.trim() === 'قيمته'; })[0];
      marginRow = document.createElement('li');
      marginRow.innerHTML = '<span>الهامش للوحدة</span><b></b>';
      if (valueRow) kv.insertBefore(marginRow, valueRow); else kv.appendChild(marginRow);
    }
    if (marginRow) {
      if (hasPrice && p.unit_cost) {
        var m = p.price - p.unit_cost;
        marginRow.style.display = '';
        marginRow.lastElementChild.className = m >= 0 ? 'in' : 'out';
        marginRow.lastElementChild.textContent = money(m) + ' (' + Math.round((m / p.price) * 100) + '%)';
      } else {
        marginRow.style.display = 'none';
      }
    }
    setRow(kv, 'قيمته', money(p.qty * p.unit_cost));
  }
  // رسالة قصيرة جنب الزرار اللي اتضغط عليه
  function note(card, form, text, ok) {
    var n = form ? form.querySelector('.inline-saved') : (card ? card.querySelector('.inline-saved') : null);
    if (!n) {
      n = document.createElement('div');
      n.className = 'inline-saved';
      if (form) form.appendChild(n);
      else if (card) card.insertBefore(n, card.firstChild);
      else return;
    }
    n.textContent = text;
    n.classList.toggle('bad', !ok);
    clearTimeout(n._t);
    n._t = setTimeout(function () { n.textContent = ''; }, 5000);
  }
  // رسالة طايرة فوق الناف بار: بتبان مهما كان مكان الزرار، ومش بتختفي بسرعة
  function toast(text, ok) {
    var el = document.getElementById('saveToast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'saveToast';
      el.className = 'save-toast';
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      document.body.appendChild(el);
    }
    el.textContent = text;
    el.classList.toggle('bad', !ok);
    el.classList.add('show');
    clearTimeout(el._t);
    el._t = setTimeout(function () { el.classList.remove('show'); }, 4200);
  }
  function val(input) { return input ? Number(input.defaultValue || 0) || 0 : 0; }
  // بنقول بالظبط إيه اللي اتغيّر، وبالاسم الجديد
  function message(oldVals, p) {
    var parts = [];
    if (String(oldVals.name || '').trim() !== String(p.name || '').trim()) {
      parts.push('تم تغيير الاسم إلى «' + p.name + '»');
    }
    if (Math.abs(oldVals.cost - (Number(p.unit_cost) || 0)) > 0.004) {
      parts.push('تكلفة الوحدة بقت ' + money(p.unit_cost));
    }
    if (Math.abs(oldVals.price - (Number(p.price) || 0)) > 0.004) {
      parts.push(Number(p.price) > 0 ? 'سعر البيع بقى ' + money(p.price) : 'اتشال سعر البيع');
    }
    return parts.length ? parts.join(' · ') : 'اتحفظ ✓';
  }
  document.addEventListener('submit', function (e) {
    var form = e.target;
    if (!form || !form.matches || !form.matches('form[action$="/edit"]')) return;
    if (!/\/stock\/\d+\/edit$/.test(form.getAttribute('action') || '')) return;
    e.preventDefault();
    var card = form.closest('section.card');
    var btn = form.querySelector('button[type="submit"]');
    var nameInput = form.querySelector('input[name="name"]');
    var costInput = form.querySelector('input[name="unit_cost"]');
    var priceInput = form.querySelector('input[name="price"]');
    var oldVals = { name: nameInput ? nameInput.defaultValue : '', cost: val(costInput), price: val(priceInput) };
    var label = btn ? btn.textContent : '';
    if (btn) { btn.disabled = true; btn.textContent = 'بيحفظ…'; btn.classList.add('busy'); }
    var done = function () {
      if (btn) { btn.disabled = false; btn.textContent = label; btn.classList.remove('busy'); }
    };
    fetch(form.getAttribute('action'), {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: new URLSearchParams(new FormData(form)).toString(),
      credentials: 'same-origin',
    }).then(function (r) { return r.json(); }).then(function (j) {
      done();
      if (!j || !j.ok) {
        var errText = (j && j.error) || 'مش اتحفظ — جرّب تاني';
        note(card, form, errText, false);
        toast(errText, false);
        return;
      }
      if (card) paint(card, j);
      var text = message(oldVals, j);
      note(card, form, text, true);
      toast(text, true);
      if (nameInput) { nameInput.value = j.name; nameInput.defaultValue = j.name; }
      if (costInput) { costInput.value = j.unit_cost; costInput.defaultValue = j.unit_cost; }
      if (priceInput) {
        var pv = j.price === null || j.price === undefined ? '' : j.price;
        priceInput.value = pv;
        priceInput.defaultValue = pv;
      }
    }).catch(function () {
      done();
      note(card, form, 'مش اتحفظ — جرّب تاني', false);
      toast('مش اتحفظ — جرّب تاني', false);
    });
  }, true);
})();
