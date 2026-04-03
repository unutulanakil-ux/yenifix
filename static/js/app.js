(function(){
  'use strict';

  var nav = new TVSpatialNavigator();
  window.navigatorInstance = nav;
  var searchDrawer = document.getElementById('searchDrawer');
  var searchInput = document.getElementById('searchInputDrawer');
  var searchResults = document.getElementById('searchResults');
  var currentPanel = null;
  var searchTimer = null;
  var lastQuery = '';
  var imageObserver = null;
  var touchState = { startX:0, startY:0, moved:false, touchedAt:0, suppressClickUntil:0, resetTimer:null };
  var posterFallback = 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 450"><rect width="100%" height="100%" fill="%23111111"/><text x="50%" y="50%" fill="%23ffffff" font-family="Arial" font-size="22" text-anchor="middle" dominant-baseline="middle">Poster Yok</text></svg>';

  function q(sel, root){ return (root || document).querySelector(sel); }
  function qa(sel, root){ return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function isVisible(el){ return !!(el && !el.hidden && el.offsetParent !== null && !el.disabled); }
  function allSelectors(root){
    return qa('.selector', root || document).filter(function(el){
      if(!isVisible(el)) return false;
      if(el.matches('input, textarea')) return false;
      return true;
    });
  }

  function normalizeImageUrl(url){
    if(!url) return '';
    var value = String(url).trim();
    if(value.indexOf('//') === 0) return 'https:' + value;
    if(value.toLowerCase().indexOf('http://') === 0) return 'https://' + value.substr(7);
    return value;
  }

  function attachImageFallback(img){
    if(!img) return;
    var src = img.getAttribute('data-src') || img.getAttribute('src') || '';
    src = normalizeImageUrl(src) || posterFallback;
    if(!img.getAttribute('data-src') && !img.getAttribute('src')) img.src = src;
    img.onerror = function(){
      this.onerror = null;
      this.src = posterFallback;
    };
  }

  function initLazyImages(){
    var imgs = qa('img[data-src]');
    if('IntersectionObserver' in window){
      imageObserver = new IntersectionObserver(function(entries){
        entries.forEach(function(entry){
          if(!entry.isIntersecting) return;
          var img = entry.target;
          attachImageFallback(img);
          img.src = normalizeImageUrl(img.getAttribute('data-src')) || posterFallback;
          imageObserver.unobserve(img);
        });
      }, { rootMargin: '180px' });
      imgs.forEach(function(img){ imageObserver.observe(img); });
    } else {
      imgs.forEach(function(img){
        attachImageFallback(img);
        img.src = normalizeImageUrl(img.getAttribute('data-src')) || posterFallback;
      });
    }
  }

  function refreshNavigation(scope, preferred){
    var nodes = allSelectors(scope || document);
    nav.setCollection(nodes);
    if(preferred && nodes.indexOf(preferred) !== -1){
      nav.focus(preferred);
      return;
    }
    if(nodes.length){
      var active = document.activeElement;
      if(active && nodes.indexOf(active) !== -1){
        nav.focus(active);
      } else {
        nav.focus(nodes[0]);
      }
    }
  }

  nav.on('focus', function(e){
    if(!e.elem) return;
    e.elem.classList.add('focus');
    if(typeof e.elem.focus === 'function' && !e.elem.matches('input,textarea')){
      try{ e.elem.focus({ preventScroll:true }); }catch(err){}
    }
    try{ e.elem.scrollIntoView({ block:'nearest', inline:'nearest', behavior:'smooth' }); }catch(err){}
  });
  nav.on('unfocus', function(e){ if(e.elem) e.elem.classList.remove('focus'); });

  function navigateTo(el){
    if(!el) return;
    var href = el.getAttribute('href') || el.dataset.href;
    if(!href) return;
    if(href.indexOf('/player?mode=live') !== -1){
      try{ sessionStorage.setItem('liveReturnUrl', window.location.href); }catch(err){}
    }
    window.location.href = href;
  }

  function closeSearch(){
    if(!searchDrawer) return;
    searchDrawer.hidden = true;
    searchDrawer.classList.remove('is-open');
    currentPanel = null;
    refreshNavigation(document, q('[data-open-search]') || q('.app-nav__btn.is-active'));
  }

  function openSearch(){
    if(!searchDrawer) return;
    searchDrawer.hidden = false;
    searchDrawer.classList.add('is-open');
    currentPanel = searchDrawer;
    if(searchInput){
      searchInput.focus();
      searchInput.select();
    }
    refreshNavigation(searchDrawer, q('[data-close-search]', searchDrawer));
  }

  function createResultCard(item){
    var href = item.mode === 'live'
      ? '/player?mode=live&id=' + encodeURIComponent(item.id || '') + '&title=' + encodeURIComponent(item.title || '') + '&url=' + encodeURIComponent(item.url || '')
      : '/item/' + encodeURIComponent(item.mode || 'movies') + '/' + encodeURIComponent(item.id || '');
    var meta = [item.year || '', item.genre || '', item.mode === 'live' ? 'Canlı' : ''].filter(Boolean).join(' · ');
    var card = document.createElement('a');
    card.className = 'search-result selector';
    card.href = href;
    card.innerHTML = '<img alt=""><div><div class="search-result__title"></div><div class="search-result__meta"></div></div>';
    card.querySelector('img').src = normalizeImageUrl(item.img) || posterFallback;
    card.querySelector('img').onerror = function(){ this.onerror=null; this.src=posterFallback; };
    card.querySelector('.search-result__title').textContent = item.title || 'İçerik';
    card.querySelector('.search-result__meta').textContent = meta || 'İçerik';
    return card;
  }

  function renderSearchResults(results){
    if(!searchResults) return;
    searchResults.innerHTML = '';
    if(!results || !results.length){
      searchResults.innerHTML = '<div class="search-empty">Sonuç bulunamadı.</div>';
      return;
    }
    results.forEach(function(item){ searchResults.appendChild(createResultCard(item)); });
  }

  function performSearch(force){
    if(!searchInput || !searchResults) return;
    var term = (searchInput.value || '').trim();
    if(term.length < 4){
      lastQuery = '';
      searchResults.innerHTML = '<div class="search-empty">Arama için en az 4 harf yaz.</div>';
      return;
    }
    if(!force && term === lastQuery) return;
    lastQuery = term;
    searchResults.innerHTML = '<div class="search-empty">Aranıyor...</div>';
    fetch('/search?q=' + encodeURIComponent(term))
      .then(function(r){ return r.json(); })
      .then(function(data){
        renderSearchResults((data && data.results) || []);
        if(document.activeElement === searchInput){
          setTimeout(function(){ searchInput.focus(); }, 0);
        } else {
          refreshNavigation(searchDrawer);
        }
      })
      .catch(function(){
        searchResults.innerHTML = '<div class="search-empty">Arama yapılamadı.</div>';
      });
  }

  function bindSearch(){
    if(!searchInput) return;
    searchInput.addEventListener('input', function(){
      var term = (searchInput.value || '').trim();
      clearTimeout(searchTimer);
      if(term.length < 4){
        lastQuery = '';
        searchResults.innerHTML = '<div class="search-empty">Arama için en az 4 harf yaz.</div>';
        return;
      }
      searchTimer = setTimeout(function(){ performSearch(false); }, 380);
    });
    searchInput.addEventListener('keydown', function(e){
      if(e.key === 'Escape'){
        e.preventDefault();
        closeSearch();
        return;
      }
      if(e.key === 'Enter'){
        e.preventDefault();
        performSearch(true);
        return;
      }
      if(e.key === 'ArrowDown'){
        var first = q('.search-result.selector', searchResults);
        if(first){
          e.preventDefault();
          refreshNavigation(searchDrawer, first);
        }
      }
    });
  }

  function bindSeriesPanel(){
    var opener = q('#openSeriesPanel');
    var side = q('#seriesSide');
    if(!opener || !side) return;
    opener.addEventListener('click', function(){
      side.scrollIntoView({ behavior:'smooth', block:'start' });
      var first = q('.season-btn', side) || q('.episode-card.selector', side);
      if(first) refreshNavigation(document, first);
    });

    qa('.season-btn', side).forEach(function(btn){
      btn.addEventListener('click', function(){
        qa('.season-btn', side).forEach(function(x){ x.classList.remove('is-active'); });
        qa('.episode-list', side).forEach(function(x){ x.classList.remove('is-active'); });
        btn.classList.add('is-active');
        var target = q('#' + btn.dataset.seasonTarget, side);
        if(target) target.classList.add('is-active');
        refreshNavigation(document, btn);
      });
    });
  }

  function bindTouchScrollFix(){
    document.addEventListener('touchstart', function(e){
      var t = e.changedTouches && e.changedTouches[0];
      if(!t) return;
      touchState.startX = t.clientX;
      touchState.startY = t.clientY;
      touchState.moved = false;
      touchState.touchedAt = Date.now();
      if(touchState.resetTimer) clearTimeout(touchState.resetTimer);
    }, { passive:true });

    document.addEventListener('touchmove', function(e){
      var t = e.changedTouches && e.changedTouches[0];
      if(!t) return;
      if(Math.abs(t.clientX - touchState.startX) > 10 || Math.abs(t.clientY - touchState.startY) > 10){
        touchState.moved = true;
        touchState.suppressClickUntil = Date.now() + 420;
        document.body.classList.add('is-touch-scrolling');
      }
    }, { passive:true });

    document.addEventListener('touchend', function(){
      touchState.resetTimer = setTimeout(function(){
        touchState.moved = false;
        document.body.classList.remove('is-touch-scrolling');
      }, 140);
    }, { passive:true });

    document.addEventListener('touchcancel', function(){
      touchState.moved = false;
      document.body.classList.remove('is-touch-scrolling');
    }, { passive:true });
  }

  function bindClicks(){
    document.addEventListener('click', function(e){
      if(touchState.moved || Date.now() < touchState.suppressClickUntil){
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      var actionEl = e.target.closest('.selector, [data-open-search], [data-close-search]');
      if(!actionEl) return;

      if(actionEl.matches('[data-open-search]')){
        e.preventDefault();
        openSearch();
        return;
      }
      if(actionEl.matches('[data-close-search]')){
        e.preventDefault();
        closeSearch();
        return;
      }
      if(actionEl.classList && actionEl.classList.contains('selector')){
        var href = actionEl.getAttribute('href') || actionEl.dataset.href;
        if(href){
          e.preventDefault();
          navigateTo(actionEl);
        }
      }
    });
  }

  function bindRemote(){
    if(!window.TVRemote || window.__ffRemoteBound) return;
    window.__ffRemoteBound = true;
    TVRemote.bind(function(action){
      if(currentPanel === searchDrawer && searchDrawer && !searchDrawer.hidden){
        if(action === 'back'){
          closeSearch();
          return;
        }
        if(document.activeElement === searchInput){
          if(action === 'down'){
            var first = q('.search-result.selector', searchResults);
            if(first){ refreshNavigation(searchDrawer, first); }
            return;
          }
          return;
        }
      }

      if(action === 'left' || action === 'right' || action === 'up' || action === 'down'){
        nav.move(action);
        return;
      }
      if(action === 'enter'){
        var focused = nav.getFocusedElement();
        if(focused) focused.click();
        return;
      }
      if(action === 'back'){
        if(searchDrawer && !searchDrawer.hidden){ closeSearch(); return; }
        if(window.pageMode === 'landing') return;
        window.history.back();
      }
    });
  }

  document.addEventListener('DOMContentLoaded', function(){
    initLazyImages();
    bindTouchScrollFix();
    bindClicks();
    bindSearch();
    bindSeriesPanel();
    bindRemote();
    refreshNavigation(document);
  });
})();
