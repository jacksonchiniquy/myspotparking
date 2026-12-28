/*
 * view-as-bar.js — the banner shown when a LotHQ admin uses "Open as" to work in
 * someone else's portal (manager, resident or unit). It says whose account this is,
 * that changes are saved as the admin, and has an Exit button.
 *
 *   ViewAsBar.show({ who: 'Jane Smith', detail: 'jane@example.com', onExit: fn });
 *
 * The portals' top bars are fixed at the top, so the banner pushes them (and the
 * page) down by its own height, and keeps doing so if the window is resized.
 */
(function () {
  function show(opts) {
    opts = opts || {};
    var old = document.getElementById('view-as-bar');
    if (old) old.remove();
    var bar = document.createElement('div');
    bar.id = 'view-as-bar';
    bar.setAttribute('role', 'status');
    bar.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:700;display:flex;align-items:center;gap:12px;flex-wrap:wrap;' +
      'padding:9px 16px;background:#fef3c7;color:#78350f;border-bottom:1px solid #f59e0b;font-size:13px;line-height:1.4;' +
      'font-family:inherit;box-sizing:border-box;';
    bar.innerHTML =
      '<span style="flex:1;min-width:220px;"><b>Viewing as <span data-v="who"></span></b> <span data-v="detail" style="opacity:.8;"></span><br>' +
      'You\'re signed in as LotHQ admin. Changes you make are saved as you.</span>' +
      '<button type="button" data-v="exit" style="background:#78350f;color:#fff;border:0;border-radius:8px;padding:7px 14px;' +
      'font-weight:600;cursor:pointer;font-size:13px;font-family:inherit;">Exit</button>';
    bar.querySelector('[data-v="who"]').textContent = opts.who || 'this account';
    bar.querySelector('[data-v="detail"]').textContent = opts.detail ? '(' + opts.detail + ')' : '';
    bar.querySelector('[data-v="exit"]').addEventListener('click', function () { (opts.onExit || exit)(); });
    document.body.insertBefore(bar, document.body.firstChild);
    document.title = 'Viewing as ' + (opts.who || 'account') + ' · LotHQ';

    function fit() {
      var h = bar.offsetHeight;
      var nav = document.querySelector('.topnav');
      if (nav) nav.style.top = h + 'px';
      // Side menus that stick under the top bar (resident portal)
      var side = document.querySelector('.sidebar');
      if (side && getComputedStyle(side).position === 'sticky') side.style.top = (60 + h) + 'px';
      document.body.style.paddingTop = h + 'px';
    }
    fit();
    window.addEventListener('resize', fit);
    return bar;
  }

  // Close the tab the admin portal opened; if the browser won't, go back to the admin portal
  function exit() {
    window.close();
    setTimeout(function () { location.replace('/admin.html'); }, 200);
  }

  // A plain card for when "Open as" can't go ahead (not signed in as admin, account gone, ...)
  function stop(message) {
    var gate = document.getElementById('gate');
    if (gate) gate.style.display = 'none';
    var box = document.createElement('div');
    box.style.cssText = 'max-width:440px;margin:12vh auto;padding:28px;border:1px solid #e2e8f0;border-radius:14px;' +
      'background:#fff;font-family:inherit;text-align:center;position:relative;z-index:1000;';
    box.innerHTML = '<h2 style="margin:0 0 10px;font-size:20px;">Can\'t open this account</h2>' +
      '<p style="margin:0 0 20px;color:#475569;line-height:1.5;"></p>' +
      '<a href="/admin.html" style="display:inline-block;background:#2859a8;color:#fff;text-decoration:none;' +
      'padding:10px 18px;border-radius:9px;font-weight:600;">Go to the admin portal</a>';
    box.querySelector('p').textContent = message;
    document.body.appendChild(box);
  }

  window.ViewAsBar = { show: show, exit: exit, stop: stop };
})();
