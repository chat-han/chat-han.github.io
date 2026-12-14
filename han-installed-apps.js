(() => {
  const waitForDb = async () => {
    for (let i = 0; i < 80 && !window.rangersSupabase; i++) await new Promise(resolve => setTimeout(resolve, 100));
    return window.rangersSupabase || null;
  };
  const iconUrl = async (db, path) => { if (!path) return ''; const { data, error } = await db.storage.from('han-store-icons').createSignedUrl(path, 3600); return error ? '' : data?.signedUrl || ''; };
  const safeSource = source => {
    const csp = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data: blob:; font-src data:; connect-src \'none\'; form-action \'none\'; base-uri \'none\'; object-src \'none\'">';
    const html = String(source || '').trim();
    if (/<html(?:\s|>)/i.test(html)) return /<head(?:\s|>)/i.test(html) ? html.replace(/<head([^>]*)>/i, match => match + csp) : html.replace(/<html([^>]*)>/i, match => match + '<head>' + csp + '</head>');
    return '<!doctype html><html><head><meta charset="utf-8">' + csp + '</head><body>' + html + '</body></html>';
  };
  const openApp = (app, source) => {
    const windowEl = document.getElementById('appWindow');
    const tabBar = windowEl?.querySelector('.ai-tabs');
    const body = windowEl?.querySelector('.ai-window-body');
    if (!windowEl || !tabBar || !body) return;
    const key = 'installed-' + app.id;
    let tab = tabBar.querySelector('[data-installed-app="' + CSS.escape(app.id) + '"]');
    let frame = body.querySelector('[data-installed-frame="' + CSS.escape(app.id) + '"]');
    if (!tab) {
      tab = document.createElement('button');
      tab.className = 'ai-tab app-tab'; tab.type = 'button'; tab.dataset.appTab = key; tab.dataset.installedApp = app.id;
      tabBar.append(tab);
      tab.addEventListener('click', () => select());
    }
    if (!frame) {
      frame = document.createElement('iframe'); frame.className = 'app-frame'; frame.dataset.installedFrame = app.id;
      frame.title = app.title; frame.setAttribute('sandbox', 'allow-scripts'); body.append(frame);
    }
    if (window.hanAppWindowFrames) window.hanAppWindowFrames[key] = frame;
    tab.textContent = app.title;
    frame.title = app.title;
    frame.srcdoc = safeSource(source);
    function select() {
      Object.entries(window.hanAppWindowFrames || {}).forEach(([name, item]) => item.classList.toggle('active', name === key));
      document.querySelectorAll('[data-app-tab]').forEach(item => item.classList.toggle('active', item.dataset.appTab === key));
      windowEl.classList.add('open'); windowEl.classList.remove('fullscreen'); windowEl.setAttribute('aria-hidden', 'false'); windowEl.style.zIndex = '19';
    }
    // The desktop controller keeps its frame map private; update every frame in this window directly.
    body.querySelectorAll('iframe').forEach(item => item.classList.toggle('active', item === frame));
    document.querySelectorAll('[data-app-tab]').forEach(item => item.classList.toggle('active', item === tab));
    windowEl.classList.add('open'); windowEl.classList.remove('fullscreen'); windowEl.setAttribute('aria-hidden', 'false'); windowEl.style.zIndex = '19';
  };
  async function refresh() {
    const db = await waitForDb();
    if (!db) return;
    const { data: sessionData } = await db.auth.getSession();
    const desktop = document.querySelector('.desktop');
    if (!desktop) return;
    desktop.querySelectorAll('[data-installed-han-app]').forEach(el => el.remove());
    const removeUnavailable = (installedSet) => {
      document.querySelectorAll('[data-installed-app]').forEach(tab => {
        if (installedSet.has(tab.dataset.installedApp)) return;
        const key = 'installed-' + tab.dataset.installedApp;
        const frame = document.querySelector('[data-installed-frame="' + CSS.escape(tab.dataset.installedApp) + '"]');
        const wasActive = frame?.classList.contains('active'); frame?.remove();
        delete window.hanAppWindowFrames?.[key]; tab.remove();
        if (wasActive) document.querySelector('[data-app-tab="store"]')?.click();
      });
    };
    if (!sessionData.session) { removeUnavailable(new Set()); return; }
    const userId = sessionData.session.user.id;
    const { data: installs, error: installError } = await db.from('han_installed_apps').select('app_id').eq('user_id', userId);
    if (installError) return;
    const installedSet = new Set((installs || []).map(row => row.app_id)); removeUnavailable(installedSet);
    if (!installs?.length) return;
    const { data: apps, error } = await db.from('han_store_apps').select('id,title,icon_path').eq('status', 'approved').in('id', installs.map(row => row.app_id)).order('title');
    if (error || !apps) return;
    for (const app of apps) {
      const button = document.createElement('button'); button.type = 'button'; button.className = 'desktop-icon'; button.dataset.installedHanApp = app.id;
      const art = document.createElement('span'); art.className = 'icon-art';
      if (app.icon_path) { const image = document.createElement('img'); image.alt = ''; art.append(image); iconUrl(db, app.icon_path).then(url => { if (url) image.src = url; else art.textContent = String(app.title || 'A').trim().slice(0, 1).toUpperCase(); }); }
      else art.textContent = String(app.title || 'A').trim().slice(0, 1).toUpperCase();
      const label = document.createElement('span'); label.textContent = app.title;
      button.append(art, label); button.addEventListener('click', async () => {
        const { data, error: sourceError } = await db.from('han_store_apps').select('id,title,source_code,status').eq('id', app.id).eq('status', 'approved').single();
        if (sourceError || !data) { button.title = 'This app is no longer available.'; return; }
        openApp(data, data.source_code);
      });
      desktop.append(button);
    }
  }
  window.HanInstalledApps = { refresh };
  window.addEventListener('han-auth-state', refresh);
  window.addEventListener('message', event => { if (event.origin === location.origin && event.data?.type === 'han-store-installed-change') refresh(); });
  refresh();
})();

