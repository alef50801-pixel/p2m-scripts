(function () {
  'use strict';
  const AUDIUS = 'https://api.audius.co/v1';
  const APP = 'dalga';
  const ITUNES = 'https://itunes.apple.com/search';
  const $ = (s) => document.querySelector(s);

  const store = {
    get(k, d) { try { const v = localStorage.getItem('dalga:' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('dalga:' + k, JSON.stringify(v)); } catch (e) { /* ignore */ } }
  };
  let likes = store.get('likes', []);
  let playlists = store.get('playlists', []);
  let queue = [], qi = -1, view = 'home', lastQuery = '', srcMode = 'all', shown = [];
  const shelfData = {};

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (s) => { s = Math.max(0, Math.floor(s || 0)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

  /* ---------- mənbələr ---------- */
  function fromAudius(x) {
    const a = x.artwork || {};
    return { id: 'a' + x.id, aid: x.id, kind: 'full', title: x.title, artist: (x.user && x.user.name) || '',
      cover: a['480x480'] || a['150x150'] || '', thumb: a['150x150'] || a['480x480'] || '', duration: x.duration || 0,
      dl: !!x.is_downloadable, ok: x.is_streamable !== false,
      src: AUDIUS + '/tracks/' + x.id + '/stream?app_name=' + APP,
      link: x.permalink ? 'https://audius.co' + x.permalink : '' };
  }
  function fromItunes(x) {
    const u = x.artworkUrl100 || '';
    return { id: 'i' + x.trackId, kind: 'preview', title: x.trackName, artist: x.artistName,
      cover: u.replace('100x100', '400x400'), thumb: u, duration: 30, dl: false, ok: !!x.previewUrl,
      src: x.previewUrl, link: x.trackViewUrl || '' };
  }
  const JID = (window.JAMENDO_ID || '').trim();
  function fromJamendo(x) {
    return { id: 'j' + x.id, kind: 'full', title: x.name, artist: x.artist_name, cover: (x.image || '').replace('width=300', 'width=400'),
      thumb: x.image || '', duration: Number(x.duration) || 0, dl: !!x.audiodownload_allowed && !!x.audiodownload, ok: !!x.audio,
      src: x.audio, dlUrl: x.audiodownload || '', link: x.shareurl || '' };
  }
  async function jamendo(params) {
    if (!JID) return [];
    const r = await fetch('https://api.jamendo.com/v3.0/tracks/?format=json&imagesize=300&audiodlformat=mp32&client_id=' + JID + '&' + params);
    if (!r.ok) throw new Error('jamendo ' + r.status);
    return ((await r.json()).results || []).map(fromJamendo).filter((x) => x.ok);
  }
  const srcOf = (tr) => tr.src || (AUDIUS + '/tracks/' + String(tr.id).replace(/^a/, '') + '/stream?app_name=' + APP);

  async function audius(path) {
    const r = await fetch(AUDIUS + path + (path.includes('?') ? '&' : '?') + 'app_name=' + APP);
    if (!r.ok) throw new Error('audius ' + r.status);
    return ((await r.json()).data || []).map(fromAudius).filter((x) => x.ok);
  }
  function jsonp(url) {
    return new Promise((resolve, reject) => {
      const cb = 'cb' + Math.random().toString(36).slice(2);
      const s = document.createElement('script');
      const done = () => { delete window[cb]; s.remove(); };
      window[cb] = (d) => { done(); resolve(d); };
      s.onerror = () => { done(); reject(new Error('jsonp')); };
      s.src = url + '&callback=' + cb;
      document.head.appendChild(s);
    });
  }
  async function itunes(term, country, limit) {
    const url = ITUNES + '?media=music&entity=song&limit=' + (limit || 25) + '&country=' + (country || 'az') + '&term=' + encodeURIComponent(term);
    let data;
    try { const r = await fetch(url); if (!r.ok) throw new Error(); data = await r.json(); }
    catch (e) { data = await jsonp(url); }
    return (data.results || []).map(fromItunes).filter((x) => x.ok);
  }

  /* ---------- bəyənmə ---------- */
  const isLiked = (id) => likes.some((x) => x.id === id);
  function toggleLike(tr) {
    likes = isLiked(tr.id) ? likes.filter((x) => x.id !== tr.id) : [tr].concat(likes);
    store.set('likes', likes); syncPlayer();
    document.querySelectorAll('[data-like]').forEach((b) => { const x = shown[+b.dataset.like]; if (x) b.textContent = isLiked(x.id) ? '♥' : '♡'; });
    if (view === 'likes') render();
  }

  /* ---------- görünüşlər ---------- */
  const tag = (tr) => tr.kind === 'preview' ? '<i class="tag pv">30 san.</i>' : '<i class="tag">tam</i>';
  function trackRows(list) {
    return '<div class="list">' + list.map((tr, i) => `
      <div class="row${queue[qi] && queue[qi].id === tr.id ? ' now' : ''}">
        <img src="${esc(tr.thumb)}" alt="" loading="lazy">
        <button class="t" data-play="${i}"><b>${esc(tr.title)}</b><span>${esc(tr.artist)}${tag(tr)}</span></button>
        <span class="d">${fmt(tr.duration)}</span>
        <span class="act">
          <button data-like="${i}" title="Bəyən">${isLiked(tr.id) ? '♥' : '♡'}</button>
          <button data-add="${i}" title="Playlistə əlavə et">＋</button>
          ${tr.dl ? `<button data-dl="${i}" title="Yüklə">⬇</button>` : ''}
          ${tr.kind === 'preview' && tr.link ? `<a href="${esc(tr.link)}" target="_blank" rel="noopener" title="Apple Music-də aç">↗</a>` : ''}
        </span>
      </div>`).join('') + '</div>';
  }
  const SHELVES = [
    { key: 'jtop', title: 'Jamendo: bu həftənin ən çox dinlənənləri', get: () => jamendo('limit=24&order=popularity_week') },
    { key: 'jpop', title: 'Pop', get: () => jamendo('limit=20&order=popularity_month&tags=pop') },
    { key: 'jchill', title: 'Sakit və qış əhvalı', get: () => jamendo('limit=20&order=popularity_month&tags=chillout+ambient') },
    { key: 'aelec', title: 'Elektron', get: () => audius('/tracks/trending?time=week&genre=Electronic&limit=20') },
    { key: 'ahip', title: 'Hip-hop', get: () => audius('/tracks/trending?time=week&genre=Hip-Hop/Rap&limit=20') }
  ];
  function shelfHtml(key, title, list) {
    if (!list || !list.length) return '';
    shelfData[key] = list;
    return `<h2>${esc(title)}</h2><div class="shelf">` + list.map((tr, i) => `<button class="card" data-shelf="${key}" data-i="${i}"><img src="${esc(tr.cover)}" alt="" loading="lazy"><b>${esc(tr.title)}</b><span>${esc(tr.artist)}</span></button>`).join('') + '</div>';
  }
  async function renderHome() {
    const m = $('#main');
    m.innerHTML = '<p class="muted">Yüklənir…</p>';
    const jobs = [audius('/tracks/trending?time=week&limit=24').catch(() => []), ...SHELVES.map((s) => s.get().catch(() => []))];
    const res = await Promise.all(jobs);
    if (view !== 'home') return;
    let html = shelfHtml('trend', 'Audius: bu həftənin trendləri', res[0]);
    SHELVES.forEach((s, i) => { html += shelfHtml(s.key, s.title, res[i + 1]); });
    m.innerHTML = html || '<p class="muted">Yüklənmədi. İnternetə baxıb səhifəni yeniləyin.</p>';
  }
  async function renderSearch(q) {
    const m = $('#main');
    m.innerHTML = '<p class="muted">Axtarılır…</p>';
    const [a, jm] = await Promise.all([
      audius('/tracks/search?limit=25&query=' + encodeURIComponent(q)).catch(() => []),
      jamendo('limit=25&search=' + encodeURIComponent(q)).catch(() => [])
    ]);
    if (view !== 'search') return;
    const list = jm.concat(a);
    shown = list;
    m.innerHTML = `<h2>“${esc(q)}”</h2>` + (list.length ? `<button class="pill" data-playall>▶ Hamısını oxut</button>` + trackRows(list) : '<p class="muted">Nəticə tapılmadı. Başqa yazılışla (ingiliscə ad, ifaçı adı) yoxlayın. Sayt yalnız pulsuz lisenziyalı tam mahnıları göstərir.</p>');
  }
  function renderLikes() {
    shown = likes;
    $('#main').innerHTML = '<h2>Bəyəndiklərim</h2>' + (likes.length ? `<button class="pill" data-playall>▶ Hamısını oxut</button>` + trackRows(likes) : '<p class="muted">Hələ heç nə yoxdur. Mahnının yanındakı ♡ düyməsinə basın.</p>');
  }
  function renderPlaylists(openId) {
    const m = $('#main');
    if (openId) {
      const pl = playlists.find((p) => p.id === openId);
      if (!pl) return renderPlaylists();
      shown = pl.tracks;
      m.innerHTML = `<h2>${esc(pl.name)}</h2><button class="pill ghost" data-back>← Geri</button><button class="pill" data-playall>▶ Hamısını oxut</button><button class="pill ghost" data-delpl="${pl.id}">Sil</button>` + (pl.tracks.length ? trackRows(pl.tracks) : '<p class="muted">Playlist boşdur.</p>');
      return;
    }
    shown = [];
    m.innerHTML = '<h2>Playlistlər</h2><button class="pill" data-newpl>＋ Yeni playlist</button>' +
      (playlists.length ? '<div class="grid" style="margin-top:16px">' + playlists.map((p) => `<button class="card" data-openpl="${p.id}" style="flex:none"><img src="${esc((p.tracks[0] && p.tracks[0].cover) || '')}" alt=""><b>${esc(p.name)}</b><span>${p.tracks.length} mahnı</span></button>`).join('') + '</div>' : '<p class="muted">Hələ playlist yoxdur.</p>');
  }
  function render() {
    document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.view === view));
    if (view === 'home') renderHome();
    else if (view === 'likes') renderLikes();
    else if (view === 'playlists') renderPlaylists();
    else if (view === 'search') renderSearch(lastQuery);
  }

  /* ---------- pleyer ---------- */
  const audio = $('#audio');
  function playQueue(list, i) { queue = list.slice(); qi = i; load(); }
  function load() {
    const tr = queue[qi]; if (!tr) return;
    audio.src = srcOf(tr);
    audio.play().catch(() => {});
    $('#player').hidden = false;
    $('#pCover').src = tr.cover; $('#pTitle').textContent = tr.title; $('#pArtist').textContent = tr.artist;
    $('#pTag').textContent = tr.kind === 'preview' ? '30 saniyəlik önizləmə' : '';
    document.title = tr.title + ' — Dalğa';
    syncPlayer();
    if ('mediaSession' in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({ title: tr.title, artist: tr.artist, artwork: [{ src: tr.cover, sizes: '400x400' }] });
      navigator.mediaSession.setActionHandler('previoustrack', prev);
      navigator.mediaSession.setActionHandler('nexttrack', next);
    }
    document.querySelectorAll('.row').forEach((r) => r.classList.remove('now'));
  }
  function syncPlayer() {
    const tr = queue[qi]; if (!tr) return;
    $('#pLike').textContent = isLiked(tr.id) ? '♥' : '♡';
    $('#pLike').classList.toggle('on', isLiked(tr.id));
    $('#pPlay').textContent = audio.paused ? '▶' : '⏸';
  }
  function next() { if (qi < queue.length - 1) { qi++; load(); } }
  function prev() { if (audio.currentTime > 4 || qi === 0) audio.currentTime = 0; else { qi--; load(); } }
  audio.addEventListener('play', syncPlayer); audio.addEventListener('pause', syncPlayer);
  audio.addEventListener('ended', next);
  audio.addEventListener('error', () => { if (queue.length > 1) next(); });
  audio.addEventListener('timeupdate', () => {
    if (!audio.duration) return;
    $('#pCur').textContent = fmt(audio.currentTime); $('#pDur').textContent = fmt(audio.duration);
    $('#pSeek').value = Math.floor(audio.currentTime / audio.duration * 1000);
  });
  $('#pSeek').addEventListener('input', (e) => { if (audio.duration) audio.currentTime = audio.duration * e.target.value / 1000; });
  $('#pPlay').onclick = () => { audio.paused ? audio.play() : audio.pause(); };
  $('#pNext').onclick = next; $('#pPrev').onclick = prev;
  $('#pLike').onclick = () => { if (queue[qi]) toggleLike(queue[qi]); };
  $('#pAdd').onclick = () => { if (queue[qi]) openAddSheet(queue[qi]); };

  /* ---------- playlist pəncərəsi ---------- */
  function closeSheet() { $('#sheet').hidden = true; }
  $('#sheet').addEventListener('click', (e) => { if (e.target.id === 'sheet') closeSheet(); });
  function openAddSheet(tr) {
    const box = $('#sheetBox');
    box.innerHTML = '<h2>Playlistə əlavə et</h2>' +
      playlists.map((p) => `<button class="opt" data-pick="${p.id}">${esc(p.name)} <span class="muted">· ${p.tracks.length}</span></button>`).join('') +
      '<input id="newName" placeholder="Yeni playlistin adı"><button class="pill" id="mk">Yarat</button>';
    $('#sheet').hidden = false;
    box.onclick = (e) => {
      const pick = e.target.closest('[data-pick]');
      if (pick) { const p = playlists.find((x) => x.id === pick.dataset.pick); if (p && !p.tracks.some((x) => x.id === tr.id)) p.tracks.push(tr); store.set('playlists', playlists); closeSheet(); }
      if (e.target.id === 'mk') { const n = $('#newName').value.trim(); if (!n) return; playlists.push({ id: 'p' + Date.now(), name: n, tracks: [tr] }); store.set('playlists', playlists); closeSheet(); }
    };
  }
  function openNewPlaylist() {
    const box = $('#sheetBox');
    box.innerHTML = '<h2>Yeni playlist</h2><input id="newName" placeholder="Playlistin adı"><button class="pill" id="mk">Yarat</button>';
    $('#sheet').hidden = false;
    box.onclick = (e) => { if (e.target.id === 'mk') { const n = $('#newName').value.trim(); if (!n) return; playlists.push({ id: 'p' + Date.now(), name: n, tracks: [] }); store.set('playlists', playlists); closeSheet(); renderPlaylists(); } };
  }

  /* ---------- hadisələr ---------- */
  $('#main').addEventListener('click', (e) => {
    const g = (a) => { const el = e.target.closest('[' + a + ']'); return el ? el.getAttribute(a) : null; };
    let v;
    if ((v = g('data-shelf')) !== null) { const list = shelfData[v]; const i = +e.target.closest('[data-i]').dataset.i; shown = list; playQueue(list, i); }
    else if ((v = g('data-play')) !== null) playQueue(shown, +v);
    else if (g('data-playall') !== null) { if (shown.length) playQueue(shown, 0); }
    else if ((v = g('data-like')) !== null) toggleLike(shown[+v]);
    else if ((v = g('data-add')) !== null) openAddSheet(shown[+v]);
    else if ((v = g('data-dl')) !== null) { const tr = shown[+v]; if (tr.dlUrl) { window.open(tr.dlUrl, '_blank', 'noopener'); return; } window.open(AUDIUS + '/tracks/' + tr.aid + '/download?app_name=' + APP + '&filename=' + encodeURIComponent(tr.title + '.mp3'), '_blank', 'noopener'); }
    else if (g('data-newpl') !== null) openNewPlaylist();
    else if ((v = g('data-openpl')) !== null) renderPlaylists(v);
    else if (g('data-back') !== null) renderPlaylists();
    else if ((v = g('data-delpl')) !== null) { playlists = playlists.filter((p) => p.id !== v); store.set('playlists', playlists); renderPlaylists(); }
  });
  document.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', (e) => { e.preventDefault(); view = b.dataset.view; render(); window.scrollTo({ top: 0 }); }));
  $('#searchForm').addEventListener('submit', (e) => { e.preventDefault(); const q = $('#q').value.trim(); if (!q) return; lastQuery = q; view = 'search'; render(); $('#main').scrollIntoView({ behavior: 'smooth' }); });
  document.addEventListener('keydown', (e) => { if (e.code === 'Space' && !/INPUT|TEXTAREA/.test(document.activeElement.tagName) && queue[qi]) { e.preventDefault(); audio.paused ? audio.play() : audio.pause(); } });

  /* ---------- qar (yüngül, hərəkət azaldılıbsa söndürülür) ---------- */
  (function snow() {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const c = $('#snow'), x = c.getContext('2d');
    let w, h, flakes = [];
    const size = () => { w = c.width = innerWidth; h = c.height = innerHeight; flakes = Array.from({ length: Math.min(90, Math.floor(w / 16)) }, () => ({ x: Math.random() * w, y: Math.random() * h, r: Math.random() * 2 + .6, s: Math.random() * .6 + .25, d: Math.random() * Math.PI * 2 })); };
    size(); addEventListener('resize', size);
    (function tick() {
      if (!document.hidden) {
        x.clearRect(0, 0, w, h); x.fillStyle = 'rgba(220,240,255,.75)';
        flakes.forEach((f) => { f.y += f.s; f.d += .01; f.x += Math.sin(f.d) * .4; if (f.y > h) { f.y = -5; f.x = Math.random() * w; } x.beginPath(); x.arc(f.x, f.y, f.r, 0, 6.283); x.fill(); });
      }
      requestAnimationFrame(tick);
    })();
  })();

  render();
})();
