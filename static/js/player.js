(function(){
  'use strict';

  var cfg = window.playerConfig || {};
  var video = document.getElementById('video');
  if(!video) return;

  var shell = document.getElementById('playerShell');
  var playPause = document.getElementById('playPause');
  var seekBack = document.getElementById('seekBack');
  var seekForward = document.getElementById('seekForward');
  var muteBtn = document.getElementById('muteBtn');
  var audioBtn = document.getElementById('audioBtn');
  var speedBtn = document.getElementById('speedBtn');
  var nextEpisodeBtn = document.getElementById('nextEpisodeBtn');
  var fsBtn = document.getElementById('fsBtn');
  var playerBack = document.getElementById('playerBack');
  var playerTop = document.getElementById('playerTop');
  var playerPanel = document.getElementById('playerPanel');
  var playerStatus = document.getElementById('playerStatus');
  var playerBar = document.getElementById('playerBar');
  var playerBuffer = document.getElementById('playerBuffer');
  var currentTimeEl = document.getElementById('currentTime');
  var durationTimeEl = document.getElementById('durationTime');
  var playerTimeline = document.getElementById('playerTimeline');
  var sourceHealth = document.getElementById('sourceHealth');
  var playerError = document.getElementById('playerError');
  var playerErrorText = document.getElementById('playerErrorText');
  var retryBtn = document.getElementById('retryBtn');
  var speedModal = document.getElementById('speedModal');
  var speedList = document.getElementById('speedList');
  var audioModal = document.getElementById('audioModal');
  var audioList = document.getElementById('audioList');

  var focusNav = new TVSpatialNavigator();
  var hideTimer = null;
  var waitingTimer = null;
  var hls = null;
  var sources = [];
  var sourceIndex = 0;
  var resumeAfterReload = 0;
  var freezeWallAt = Date.now();
  var lastVideoTime = 0;
  var nativeAudioReady = false;

  function q(sel, root){ return (root || document).querySelector(sel); }
  function qa(sel, root){ return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function setStatus(msg){ if(playerStatus) playerStatus.textContent = msg || ''; }
  function setHealth(msg){ if(sourceHealth) sourceHealth.textContent = msg || ''; }
  function fmt(sec){
    if(!isFinite(sec) || sec < 0) sec = 0;
    sec = Math.floor(sec);
    var h = Math.floor(sec / 3600);
    var m = Math.floor((sec % 3600) / 60);
    var s = sec % 60;
    if(h) return String(h).padStart(2,'0') + ':' + String(m).padStart(2,'0') + ':' + String(s).padStart(2,'0');
    return String(m).padStart(2,'0') + ':' + String(s).padStart(2,'0');
  }
  function allSelectors(root){
    return qa('.selector', root || document).filter(function(el){
      return !el.hidden && el.offsetParent !== null && !el.disabled;
    });
  }
  function refreshNav(scope, preferred){
    var nodes = allSelectors(scope || document);
    focusNav.setCollection(nodes);
    if(preferred && nodes.indexOf(preferred) !== -1){ focusNav.focus(preferred); return; }
    if(nodes.length) focusNav.focus(nodes[0]);
  }
  focusNav.on('focus', function(e){ if(e.elem) e.elem.classList.add('focus'); });
  focusNav.on('unfocus', function(e){ if(e.elem) e.elem.classList.remove('focus'); });

  function showUi(){ document.body.classList.remove('hide-player-ui'); }
  function hideUiLater(){
    clearTimeout(hideTimer);
    hideTimer = setTimeout(function(){
      if(!video.paused && !video.ended && (!speedModal || speedModal.hidden) && (!audioModal || audioModal.hidden)){
        document.body.classList.add('hide-player-ui');
      }
    }, 3500);
  }

  function closeModal(modal){ if(!modal) return; modal.hidden = true; refreshNav(document); }
  function openModal(modal){ if(!modal) return; modal.hidden = false; refreshNav(modal); }
  document.addEventListener('click', function(e){
    var btn = e.target.closest('[data-close-modal]');
    if(btn){ closeModal(document.getElementById(btn.dataset.closeModal)); }
  });

  function buildSources(){
    var list = [];
    [cfg.playbackUrl, cfg.rawUrl].forEach(function(url){
      if(url && list.indexOf(url) === -1) list.push(url);
    });
    sources = list.map(function(url){ return { url:url }; });
    if(!sources.length) sources = [{ url: cfg.rawUrl || cfg.playbackUrl || '' }];
  }

  function destroyHls(){ if(hls){ try{ hls.destroy(); }catch(err){} hls = null; } }

  function preferTurkishAudio(){
    if(hls && hls.audioTracks && hls.audioTracks.length){
      var idx = hls.audioTracks.findIndex(function(t){
        var lang = (t.lang || '').toLowerCase();
        var name = (t.name || '').toLowerCase();
        return lang === 'tr' || lang === 'tur' || name.indexOf('turk') !== -1 || name.indexOf('türk') !== -1;
      });
      if(idx >= 0 && hls.audioTrack !== idx){
        hls.audioTrack = idx;
        setStatus('Ses: Türkçe');
      }
      renderAudioOptions();
      return;
    }
    if(video.audioTracks && video.audioTracks.length && !nativeAudioReady){
      nativeAudioReady = true;
      var pick = -1;
      for(var i=0;i<video.audioTracks.length;i++){
        var t = video.audioTracks[i];
        var lang = (t.language || '').toLowerCase();
        var label = (t.label || '').toLowerCase();
        if(lang === 'tr' || lang === 'tur' || label.indexOf('turk') !== -1 || label.indexOf('türk') !== -1){ pick = i; break; }
      }
      if(pick >= 0){
        for(var j=0;j<video.audioTracks.length;j++) video.audioTracks[j].enabled = j === pick;
        setStatus('Ses: Türkçe');
      }
      renderAudioOptions();
    }
  }

  function attachSource(url){
    if(!url){ showError('Geçerli kaynak bulunamadı'); return; }
    hideError();
    destroyHls();
    var isHls = /\.m3u8(\?|$)/i.test(url);
    setHealth('Kaynak bağlanıyor');
    setStatus('Kaynak yükleniyor');

    try{ video.pause(); }catch(err){}
    try{ video.removeAttribute('src'); video.load(); }catch(err){}

    if(isHls && window.Hls && window.Hls.isSupported()){
      hls = new Hls({ enableWorker:true, lowLatencyMode:false, backBufferLength:60 });
      hls.loadSource(url);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, function(){
        preferTurkishAudio();
        if(resumeAfterReload > 0){
          try{ video.currentTime = resumeAfterReload; }catch(err){}
          resumeAfterReload = 0;
        }
        video.play().catch(function(){});
        setHealth('HLS hazır');
        hideUiLater();
      });
      hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, function(){ preferTurkishAudio(); });
      hls.on(Hls.Events.ERROR, function(evt, data){
        if(data && data.fatal){ showError('HLS akış hatası'); }
      });
    } else {
      video.src = url;
      video.load();
      setHealth('Kaynak hazırlandı');
    }
  }

  function renderSpeedOptions(){
    if(!speedList) return;
    speedList.innerHTML = '';
    [0.5,0.75,1,1.25,1.5,1.75,2].forEach(function(v){
      var b = document.createElement('button');
      b.className = 'hero-btn selector';
      b.textContent = v + 'x' + (video.playbackRate === v ? ' (Aktif)' : '');
      b.addEventListener('click', function(){
        video.playbackRate = v;
        closeModal(speedModal);
        setStatus('Hız: ' + v + 'x');
      });
      speedList.appendChild(b);
    });
  }

  function renderAudioOptions(){
    if(!audioList) return;
    audioList.innerHTML = '';
    if(hls && hls.audioTracks && hls.audioTracks.length){
      hls.audioTracks.forEach(function(track, idx){
        var b = document.createElement('button');
        b.className = 'hero-btn selector';
        b.textContent = (track.name || track.lang || ('Ses ' + (idx+1))) + (hls.audioTrack === idx ? ' (Aktif)' : '');
        b.addEventListener('click', function(){ hls.audioTrack = idx; closeModal(audioModal); setStatus('Ses değiştirildi'); renderAudioOptions(); });
        audioList.appendChild(b);
      });
      return;
    }
    if(video.audioTracks && video.audioTracks.length){
      for(var i=0;i<video.audioTracks.length;i++){
        (function(track, idx){
          var b = document.createElement('button');
          b.className = 'hero-btn selector';
          b.textContent = (track.label || track.language || ('Ses ' + (idx+1))) + (track.enabled ? ' (Aktif)' : '');
          b.addEventListener('click', function(){
            for(var j=0;j<video.audioTracks.length;j++) video.audioTracks[j].enabled = j === idx;
            closeModal(audioModal);
            setStatus('Ses değiştirildi');
            renderAudioOptions();
          });
          audioList.appendChild(b);
        })(video.audioTracks[i], i);
      }
      return;
    }
    audioList.innerHTML = '<div class="search-empty">Ek ses izi bulunamadı.</div>';
  }

  function showError(msg){
    if(playerErrorText) playerErrorText.textContent = msg || 'Kaynak açılamadı';
    if(playerError) playerError.hidden = false;
    setStatus(msg || 'Hata');
    refreshNav(playerError, retryBtn);
  }
  function hideError(){ if(playerError) playerError.hidden = true; }

  function play(){ video.play().catch(function(){}); }
  function togglePlay(){ if(video.paused) play(); else video.pause(); }
  function updateButtons(){ if(playPause) playPause.textContent = video.paused ? 'PLAY' : 'PAUSE'; if(muteBtn) muteBtn.textContent = video.muted ? 'UNMUTE' : 'MUTE'; }

  function goBack(){
    if(cfg.mode === 'live'){
      var returnUrl = null;
      try{ returnUrl = sessionStorage.getItem('liveReturnUrl'); }catch(err){}
      window.location.href = returnUrl || '/browse?m=live';
      return;
    }
    window.history.back();
  }

  function zapTo(url, title){
    if(!url) return false;
    setStatus(title ? ('Kanal: ' + title) : 'Kanal değiştiriliyor');
    window.location.replace(url);
    return true;
  }

  function currentSource(){ return (sources[sourceIndex] || {}).url || cfg.playbackUrl || cfg.rawUrl || ''; }

  if(playPause) playPause.addEventListener('click', togglePlay);
  if(seekBack) seekBack.addEventListener('click', function(){ video.currentTime = Math.max(0, (video.currentTime || 0) - 10); });
  if(seekForward) seekForward.addEventListener('click', function(){ if(video.duration) video.currentTime = Math.min(video.duration, (video.currentTime || 0) + 10); });
  if(muteBtn) muteBtn.addEventListener('click', function(){ video.muted = !video.muted; updateButtons(); setStatus(video.muted ? 'Ses kapalı' : 'Ses açık'); });
  if(audioBtn) audioBtn.addEventListener('click', function(){ renderAudioOptions(); openModal(audioModal); });
  if(speedBtn) speedBtn.addEventListener('click', function(){ renderSpeedOptions(); openModal(speedModal); });
  if(fsBtn) fsBtn.addEventListener('click', function(){
    if(document.fullscreenElement) document.exitFullscreen().catch(function(){});
    else if(shell.requestFullscreen) shell.requestFullscreen().catch(function(){});
  });
  if(playerBack) playerBack.addEventListener('click', goBack);
  if(retryBtn) retryBtn.addEventListener('click', function(){ hideError(); attachSource(currentSource()); });
  if(nextEpisodeBtn) nextEpisodeBtn.addEventListener('click', function(){ if(cfg.nextEpisodeUrl) window.location.href = cfg.nextEpisodeUrl; });

  if(playerTimeline) playerTimeline.addEventListener('click', function(e){
    if(!video.duration) return;
    var rect = playerTimeline.getBoundingClientRect();
    var pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    video.currentTime = pct * video.duration;
    showUi(); hideUiLater();
  });

  video.addEventListener('loadedmetadata', function(){
    if(resumeAfterReload > 0){
      try{ video.currentTime = resumeAfterReload; }catch(err){}
      resumeAfterReload = 0;
    }
    preferTurkishAudio();
    updateButtons();
    setStatus('Kaynak hazır');
  });
  video.addEventListener('canplay', function(){ if(video.paused && video.currentTime === 0) play(); });
  video.addEventListener('playing', function(){ updateButtons(); setStatus('Oynatılıyor'); hideUiLater(); freezeWallAt = Date.now(); lastVideoTime = video.currentTime || 0; });
  video.addEventListener('pause', function(){ updateButtons(); showUi(); setStatus(video.ended ? 'Bitti' : 'Duraklatıldı'); });
  video.addEventListener('timeupdate', function(){
    currentTimeEl.textContent = fmt(video.currentTime || 0);
    durationTimeEl.textContent = fmt(video.duration || 0);
    if(video.duration) playerBar.style.width = ((video.currentTime / video.duration) * 100) + '%';
  });
  video.addEventListener('progress', function(){
    try{
      if(video.duration && video.buffered.length){
        var end = video.buffered.end(video.buffered.length - 1);
        playerBuffer.style.width = Math.min(100, (end / video.duration) * 100) + '%';
      }
    }catch(err){}
  });
  video.addEventListener('waiting', function(){
    setStatus('Önbellekleniyor');
    clearTimeout(waitingTimer);
    waitingTimer = setTimeout(function(){
      if(video.paused) return;
      showError('Bağlantı yavaşladı');
    }, 6500);
  });
  video.addEventListener('stalled', function(){ setStatus('Akış bekliyor'); });
  video.addEventListener('error', function(){ showError('Akış bağlantısı koptu'); });
  video.addEventListener('ended', function(){ setStatus('Bitti'); if(nextEpisodeBtn && cfg.nextEpisodeUrl) nextEpisodeBtn.hidden = false; });

  ['mousemove','keydown','click','touchstart'].forEach(function(evt){
    document.addEventListener(evt, function(){ showUi(); hideUiLater(); }, true);
  });

  setInterval(function(){
    if(video.paused || video.seeking || !video.currentTime) return;
    if(video.currentTime > lastVideoTime + 0.2){
      lastVideoTime = video.currentTime;
      freezeWallAt = Date.now();
      return;
    }
    if(Date.now() - freezeWallAt > 12000){
      resumeAfterReload = Math.max(0, (video.currentTime || 0) - 2);
      setStatus('Görüntü takıldı, yeniden bağlanıyor');
      attachSource(currentSource());
      freezeWallAt = Date.now();
    }
  }, 4000);

  TVRemote.bind(function(action){
    if((speedModal && !speedModal.hidden) || (audioModal && !audioModal.hidden) || (playerError && !playerError.hidden)){
      if(action === 'back'){
        closeModal(speedModal);
        closeModal(audioModal);
        hideError();
        return;
      }
      if(action === 'left' || action === 'right' || action === 'up' || action === 'down'){
        focusNav.move(action); return;
      }
      if(action === 'enter'){
        var focused = focusNav.getFocusedElement();
        if(focused) focused.click();
        return;
      }
    }

    if(action === 'channelup' && cfg.mode === 'live' && cfg.nextLiveUrl){ zapTo(cfg.nextLiveUrl, cfg.nextLiveTitle || ''); return; }
    if(action === 'channeldown' && cfg.mode === 'live' && cfg.prevLiveUrl){ zapTo(cfg.prevLiveUrl, cfg.prevLiveTitle || ''); return; }
    if(action === 'back'){ goBack(); return; }
    if(action === 'playpause'){ togglePlay(); return; }
    if(action === 'left'){ if(video.duration && focusNav.getFocusedElement() === playerTimeline){ video.currentTime = Math.max(0, video.currentTime - 10); } else focusNav.move('left'); showUi(); hideUiLater(); return; }
    if(action === 'right'){ if(video.duration && focusNav.getFocusedElement() === playerTimeline){ video.currentTime = Math.min(video.duration, video.currentTime + 10); } else focusNav.move('right'); showUi(); hideUiLater(); return; }
    if(action === 'up' || action === 'down'){ focusNav.move(action); showUi(); hideUiLater(); return; }
    if(action === 'enter'){ var focused = focusNav.getFocusedElement(); if(focused) focused.click(); }
  });

  buildSources();
  refreshNav(document, playPause || playerBack);
  attachSource(currentSource());
  updateButtons();
  showUi();
  hideUiLater();
})();
