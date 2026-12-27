(function () {
  'use strict';
  const API = 'https://api.audius.co/v1';
  const APP = 'dalga';
  const $ = (s) => document.querySelector(s);

  const I18N = {
    az: { search_ph: 'Mahnı, ifaçı…', home: 'Əsas', likes: 'Bəyəndiklərim', playlists: 'Playlistlər', loading: 'Yüklənir…', trending: 'Bu həftənin trendləri', results: 'Axtarış nəticələri', empty: 'Hələ heç nə yoxdur.', none: 'Nəticə tapılmadı.', err: 'Yükləmək alınmadı. İnternetə baxıb yenidən cəhd edin.', newpl: 'Yeni playlist', plname: 'Playlist adı', create: 'Yarat', add_to: 'Playlistə əlavə et', download: 'Yüklə', nodl: 'Müəllif yükləməyə icazə verməyib', legal: 'Musiqi Audius platformasından, müəlliflərin icazəsi ilə verilir. Yükləmə yalnız müəllifin icazə verdiyi mahnılarda var.', play_all: 'Hamısını oxut', del: 'Sil', tracks: 'mahnı' },
    tr: { search_ph: 'Şarkı, sanatçı…', home: 'Ana sayfa', likes: 'Beğendiklerim', playlists: 'Çalma listeleri', loading: 'Yükleniyor…', trending: 'Bu haftanın trendleri', results: 'Arama sonuçları', empty: 'Henüz hiçbir şey yok.', none: 'Sonuç bulunamadı.', err: 'Yüklenemedi. İnternetinizi kontrol edip tekrar deneyin.', newpl: 'Yeni liste', plname: 'Liste adı', create: 'Oluştur', add_to: 'Listeye ekle', download: 'İndir', nodl: 'Sanatçı indirmeye izin vermemiş', legal: 'Müzik Audius platformundan, sanatçıların izniyle sunulur. İndirme yalnızca izin verilen şarkılarda vardır.', play_all: 'Hepsini çal', del: 'Sil', tracks: 'şarkı' },
    ru: { search_ph: 'Трек, исполнитель…', home: 'Главная', likes: 'Понравившиеся', playlists: 'Плейлисты', loading: 'Загрузка…', trending: 'Тренды недели', results: 'Результаты поиска', empty: 'Пока ничего нет.', none: 'Ничего не найдено.', err: 'Не удалось загрузить. Проверьте интернет и повторите.', newpl: 'Новый плейлист', plname: 'Название плейлиста', create: 'Создать', add_to: 'Добавить в плейлист', download: 'Скачать', nodl: 'Автор не разрешил скачивание', legal: 'Музыка предоставляется платформой Audius с разрешения авторов. Скачивание доступно только для разрешённых треков.', play_all: 'Играть все', del: 'Удалить', tracks: 'треков' },
    en: { search_ph: 'Song, artist…', home: 'Home', likes: 'Liked', playlists: 'Playlists', loading: 'Loading…', trending: 'Trending this week', results: 'Search results', empty: 'Nothing here yet.', none: 'No results.', err: 'Could not load. Check your connection and retry.', newpl: 'New playlist', plname: 'Playlist name', create: 'Create', add_to: 'Add to playlist', download: 'Download', nodl: 'The artist has not allowed downloads', legal: 'Music is provided by Audius with the artists\' permission. Downloads are only available for tracks the artist allows.', play_all: 'Play all', del: 'Delete', tracks: 'tracks' }
  };

  const store = {
    get(k, d) { try { const v = localStorage.getItem('dalga:' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('dalga:' + k, JSON.stringify(v)); } catch (e) { /* ignore */ } }
  };

  let lang = store.get('lang', null) || (({ az: 'az', tr: 'tr', ru: 'ru' })[(navigator.language || 'en').slice(0, 2)] || 'en');
  let likes = store.get('likes', []);          // [track]
  let playlists = store.get('playlists', []);  // [{id,name,tracks:[]}]
  let queue = [], qi = -1, view = 'home', lastQuery = '';
  const t = (k) => (I18N[lang] && I18N[lang][k]) || I18N.en[k] || k;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (s) => { s = Math.max(0, Math.floor(s || 0)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

  function slim(x) {
    const a = x.artwork || {};
    return { id: x.id, title: x.title, artist: (x.user && x.user.name) || '', cover: a['480x480'] || a['150x150'] || '', thumb: a['150x150'] || a['480x480'] || '', duration: x.duration || 0, dl: !!x.is_downloadable, ok: x.is_streamable !== false, link: x.permalink ? 'https://audius.co' + x.permalink : '' };
  }
  async function api(path) {
    const sep = path.includes('?') ? '&' : '?';
    const r = await fetch(API + path + sep + 'app_name=' + APP);
    if (!r.ok) throw new Error('http ' + r.status);
    return (await r.json()).data || [];
  }

  function applyLang() {
    document.documentElement.lang = lang;
    document.querySelectorAll('[data-i18n]').forEach((e) => { e.textContent = t(e.dataset.i18n); });
    document.querySelectorAll('[data-i18n-ph]').forEach((e) => { e.placeholder = t(e.dataset.i18nPh); });
    $('#lang').value = lang;
  }

  const isLiked = (id) => likes.some((x) => x.id === id);
  function toggleLike(tr) {
    likes = isLiked(tr.id) ? likes.filter((x) => x.id !== tr.id) : [tr].concat(likes);
    store.set('likes', likes); syncPlayer();
    if (view === 'likes') render();
  }

  /* ---------- görünüşlər ---------- */
  function trackRows(list) {
    return '<div class="list">' + list.map((tr, i) => `
      <div class="row${queue[qi] && queue[qi].id === tr.id ? ' now' : ''}">
        <img src="${esc(tr.thumb)}" alt="" loading="lazy">
        <button class="t" data-play="${i}"><b>${esc(tr.title)}</b><span>${esc(tr.artist)}</span></button>
        <span class="d">${fmt(tr.duration)}</span>
        <span class="act">
          <button data-like="${i}" title="♥">${isLiked(tr.id) ? '♥' : '♡'}</button>
          <button data-add="${i}" title="${esc(t('add_to'))}">＋</button>
          ${tr.dl ? `<button data-dl="${i}" title="${esc(t('download'))}">⬇</button>` : ''}
        </span>
      </div>`).join('') + '</div>';
  }
  let shown = [];
  function setList(list) { shown = list; }

  async function renderHome() {
    const m = $('#main');
    m.innerHTML = '<p class="muted">' + t('loading') + '</p>';
    try {
      const list = (await api('/tracks/trending?time=week&limit=30')).map(slim).filter((x) => x.ok);
      setList(list);
      m.innerHTML = `<h2>${t('trending')}</h2><button class="pill" data-playall>▶ ${t('play_all')}</button>` + trackRows(list);
    } catch (e) { m.innerHTML = `<p class="muted">${t('err')}</p>`; }
  }
  async function renderSearch(q) {
    const m = $('#main');
    m.innerHTML = '<p class="muted">' + t('loading') + '</p>';
    try {
      const list = (await api('/tracks/search?limit=30&query=' + encodeURIComponent(q))).map(slim).filter((x) => x.ok);
      setList(list);
      m.innerHTML = `<h2>${t('results')}: ${esc(q)}</h2>` + (list.length ? `<button class="pill" data-playall>▶ ${t('play_all')}</button>` + trackRows(list) : `<p class="muted">${t('none')}</p>`);
    } catch (e) { m.innerHTML = `<p class="muted">${t('err')}</p>`; }
  }
  function renderLikes() {
    setList(likes);
    $('#main').innerHTML = `<h2>${t('likes')}</h2>` + (likes.length ? `<button class="pill" data-playall>▶ ${t('play_all')}</button>` + trackRows(likes) : `<p class="muted">${t('empty')}</p>`);
  }
  function renderPlaylists(openId) {
    const m = $('#main');
    if (openId) {
      const pl = playlists.find((p) => p.id === openId);
      if (!pl) return renderPlaylists();
      setList(pl.tracks);
      m.innerHTML = `<h2>${esc(pl.name)}</h2><button class="pill ghost" data-back>←</button><button class="pill" data-playall>▶ ${t('play_all')}</button><button class="pill ghost" data-delpl="${pl.id}">${t('del')}</button>` + (pl.tracks.length ? trackRows(pl.tracks) : `<p class="muted">${t('empty')}</p>`);
      return;
    }
    setList([]);
    m.innerHTML = `<h2>${t('playlists')}</h2><button class="pill" data-newpl>＋ ${t('newpl')}</button>` +
      (playlists.length ? '<div class="grid" style="margin-top:14px">' + playlists.map((p) => `<button class="card" data-openpl="${p.id}"><img src="${esc((p.tracks[0] && p.tracks[0].cover) || '')}" alt=""><b>${esc(p.name)}</b><span>${p.tracks.length} ${t('tracks')}</span></button>`).join('') + '</div>' : `<p class="muted">${t('empty')}</p>`);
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
    audio.src = API + '/tracks/' + tr.id + '/stream?app_name=' + APP;
    audio.play().catch(() => {});
    $('#player').hidden = false;
    $('#pCover').src = tr.cover; $('#pTitle').textContent = tr.title; $('#pArtist').textContent = tr.artist;
    document.title = tr.title + ' — Dalğa';
    syncPlayer();
    if ('mediaSession' in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({ title: tr.title, artist: tr.artist, artwork: [{ src: tr.cover, sizes: '480x480' }] });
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
  function prev() { if (audio.currentTime > 4 || qi === 0) { audio.currentTime = 0; } else { qi--; load(); } }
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
    box.innerHTML = `<h2 style="margin-top:0">${t('add_to')}</h2>` +
      playlists.map((p) => `<button class="opt" data-pick="${p.id}">${esc(p.name)} <span class="muted">· ${p.tracks.length}</span></button>`).join('') +
      `<input id="newName" placeholder="${esc(t('plname'))}"><button class="pill" id="mk">${t('create')}</button>`;
    $('#sheet').hidden = false;
    box.onclick = (e) => {
      const pick = e.target.closest('[data-pick]');
      if (pick) { const p = playlists.find((x) => x.id === pick.dataset.pick); if (p && !p.tracks.some((x) => x.id === tr.id)) p.tracks.push(tr); store.set('playlists', playlists); closeSheet(); }
      if (e.target.id === 'mk') { const n = $('#newName').value.trim(); if (!n) return; playlists.push({ id: 'p' + Date.now(), name: n, tracks: [tr] }); store.set('playlists', playlists); closeSheet(); }
    };
  }
  function openNewPlaylist() {
    const box = $('#sheetBox');
    box.innerHTML = `<h2 style="margin-top:0">${t('newpl')}</h2><input id="newName" placeholder="${esc(t('plname'))}"><button class="pill" id="mk">${t('create')}</button>`;
    $('#sheet').hidden = false;
    box.onclick = (e) => { if (e.target.id === 'mk') { const n = $('#newName').value.trim(); if (!n) return; playlists.push({ id: 'p' + Date.now(), name: n, tracks: [] }); store.set('playlists', playlists); closeSheet(); renderPlaylists(); } };
  }

  /* ---------- hadisələr ---------- */
  let openPl = null;
  $('#main').addEventListener('click', (e) => {
    const g = (a) => { const el = e.target.closest('[' + a + ']'); return el ? el.getAttribute(a) : null; };
    let v;
    if ((v = g('data-play')) !== null) playQueue(shown, +v);
    else if (g('data-playall') !== null) { if (shown.length) playQueue(shown, 0); }
    else if ((v = g('data-like')) !== null) { toggleLike(shown[+v]); if (view !== 'likes') render0(); }
    else if ((v = g('data-add')) !== null) openAddSheet(shown[+v]);
    else if ((v = g('data-dl')) !== null) { const tr = shown[+v]; window.open(API + '/tracks/' + tr.id + '/download?app_name=' + APP + '&filename=' + encodeURIComponent(tr.title + '.mp3'), '_blank', 'noopener'); }
    else if (g('data-newpl') !== null) openNewPlaylist();
    else if ((v = g('data-openpl')) !== null) { openPl = v; renderPlaylists(v); }
    else if (g('data-back') !== null) { openPl = null; renderPlaylists(); }
    else if ((v = g('data-delpl')) !== null) { playlists = playlists.filter((p) => p.id !== v); store.set('playlists', playlists); openPl = null; renderPlaylists(); }
  });
  function render0() { document.querySelectorAll('[data-like]').forEach((b) => { const tr = shown[+b.dataset.like]; if (tr) b.textContent = isLiked(tr.id) ? '♥' : '♡'; }); }
  document.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', (e) => { e.preventDefault(); view = b.dataset.view; openPl = null; render(); }));
  $('#searchForm').addEventListener('submit', (e) => { e.preventDefault(); const q = $('#q').value.trim(); if (!q) return; lastQuery = q; view = 'search'; render(); });
  $('#lang').addEventListener('change', (e) => { lang = e.target.value; store.set('lang', lang); applyLang(); render(); });
  document.addEventListener('keydown', (e) => { if (e.code === 'Space' && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName) && queue[qi]) { e.preventDefault(); audio.paused ? audio.play() : audio.pause(); } });

  applyLang(); render();
})();
