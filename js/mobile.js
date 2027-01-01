(function () {
  window.MemePK = window.MemePK || {};

  function detectTouchDevice() {
    if (typeof window === 'undefined') return false;
    const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    const hasTouch = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);
    const mobileUA = /Android|iPhone|iPad|iPod|Mobile|webOS|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent || '');
    return !!(coarse || mobileUA || (hasTouch && Math.min(window.innerWidth, window.innerHeight) <= 900));
  }

  window.MemePK.IS_MOBILE = detectTouchDevice();

  class MobileController {
    constructor(game) {
      this.game = game;
      this.hasTouch = detectTouchDevice();
      this.userTouchOverride = null; // null = auto, true/false = manual toggle
      this.touchEnabled = this.hasTouch;
      this.rotateDismissed = false;

      // Held touch inputs (merged with keyboard in game.js)
      this.state = {
        left: false,
        right: false,
        block: false
      };

      this.movePointerId = null;
      this.blockPointerIds = new Set();

      this.ui = {
        page: document.querySelector('.page'),
        arenaShell: document.getElementById('arenaShell'),
        mobileControls: document.getElementById('mobileControls'),
        btnToggleTouch: document.getElementById('btnToggleTouch'),
        movePad: document.getElementById('mcMovePad'),
        dirLeft: document.getElementById('mcDirLeft'),
        dirRight: document.getElementById('mcDirRight'),
        padKnob: document.getElementById('mcPadKnob'),
        btnBlock: document.getElementById('mc_block'),
        btnJump: document.getElementById('mc_jump'),
        btnDash: document.getElementById('mc_dash'),
        btnDodge: document.getElementById('mc_dodge'),
        btnTag: document.getElementById('mc_tag'),
        energyFill: document.getElementById('mcEnergyFill'),
        energyText: document.getElementById('mcEnergyText'),
        rotateOverlay: document.getElementById('rotateOverlay'),
        btnRotateFullscreen: document.getElementById('btnRotateFullscreen'),
        btnRotateDismiss: document.getElementById('btnRotateDismiss'),
        iosFsTip: document.getElementById('iosFsTip'),
        btnCloseIosTip: document.getElementById('btnCloseIosTip'),
        zoomWarnBtn: document.getElementById('zoomWarnBtn'),
        skills: {}
      };
      this.autoFsDone = false;
      this.iosTipDismissed = false;
      this.lastTouchEnd = 0;

      ['punch', 'skill1', 'skill2', 'skill3', 'skill4'].forEach((k) => {
        const btn = document.getElementById('mc_' + k);
        if (btn) {
          this.ui.skills[k] = {
            btn,
            iconEl: btn.querySelector('.mc-icon'),
            cdSweep: btn.querySelector('.mc-cd-sweep'),
            cdText: btn.querySelector('.mc-cd-text')
          };
        }
      });

      this._initUtilityIcons();
      this._bindEvents();
      this._syncTouchMode();
      this._syncViewportBox();
      this._syncRotateOverlay();
      this._syncIosTip();
    }

    _isIOS() {
      const ua = navigator.userAgent || '';
      return /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    }

    _isStandalone() {
      return !!(window.navigator.standalone || (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || (window.matchMedia && window.matchMedia('(display-mode: fullscreen)').matches));
    }

    _syncIosTip() {
      if (!this.ui.iosFsTip) return;
      const isIPhone = /iPhone|iPod/i.test(navigator.userAgent || '');
      const show = isIPhone && !this._isStandalone() && !this.iosTipDismissed;
      this.ui.iosFsTip.style.display = show ? 'inline-flex' : 'none';
    }

    _resetViewportZoom() {
      const meta = document.querySelector('meta[name="viewport"]');
      if (meta) {
        meta.setAttribute('content', 'width=device-width, initial-scale=1.0, minimum-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover');
      }
      try { window.scrollTo(0, 0); } catch (_) {}
      if (document.documentElement) document.documentElement.scrollTop = 0;
      if (document.body) document.body.scrollTop = 0;
      this._syncViewportBox();
    }

    _syncViewportBox() {
      const page = this.ui.page;
      if (!page) return;
      const vv = window.visualViewport;
      if (vv) {
        const scale = vv.scale || 1;
        const w = Math.max(200, Math.round(vv.width));
        const h = Math.max(200, Math.round(vv.height));
        const top = Math.max(0, Math.round(vv.offsetTop || 0));
        const left = Math.max(0, Math.round(vv.offsetLeft || 0));

        // Keep .page locked strictly to the visible viewport box so top HUD & right buttons never hide!
        page.style.width = w + 'px';
        page.style.height = h + 'px';
        page.style.top = top + 'px';
        page.style.left = left + 'px';

        if (this.ui.zoomWarnBtn) {
          this.ui.zoomWarnBtn.style.display = scale > 1.08 ? 'inline-flex' : 'none';
        }
      } else {
        page.style.width = '100%';
        page.style.height = '100%';
        page.style.top = '0px';
        page.style.left = '0px';
      }
      if (this.game && typeof this.game._resizeCanvas === 'function') {
        this.game._resizeCanvas();
      }
    }

    _haptic(ms) {
      if (navigator && typeof navigator.vibrate === 'function') {
        try { navigator.vibrate(ms || 10); } catch (_) {}
      }
    }

    _initUtilityIcons() {
      const lib = window.MemePK.SkillIcons;
      if (!lib) return;
      const setIcon = (btn, key) => {
        if (!btn) return;
        const el = btn.querySelector('.mc-icon');
        if (el) el.innerHTML = lib.getUtility(key);
      };
      setIcon(this.ui.btnDash, 'dash');
      setIcon(this.ui.btnDodge, 'dodge');
      setIcon(this.ui.btnTag, 'tag');
    }

    _syncTouchMode() {
      const smallViewport = window.innerWidth <= 960 && window.innerHeight <= 560;
      const isTouch = this.hasTouch || smallViewport;
      if (this.userTouchOverride !== null) {
        this.touchEnabled = this.userTouchOverride;
      } else {
        this.touchEnabled = isTouch;
      }
      if (this.ui.arenaShell) {
        this.ui.arenaShell.classList.toggle('has-touch', isTouch);
        this.ui.arenaShell.classList.toggle('touch-mode', this.touchEnabled);
      }
      if (this.ui.btnToggleTouch) {
        this.ui.btnToggleTouch.classList.toggle('active', this.touchEnabled);
        this.ui.btnToggleTouch.title = this.touchEnabled ? 'Tắt phím cảm ứng' : 'Bật phím cảm ứng';
      }
    }

    _syncRotateOverlay() {
      if (!this.ui.rotateOverlay) return;
      const isPortrait = window.innerHeight > window.innerWidth * 1.05;
      const isPhoneSized = window.innerWidth <= 768;
      const show = (this.hasTouch || isPhoneSized) && isPortrait && !this.rotateDismissed;
      this.ui.rotateOverlay.classList.toggle('show', show);
    }

    requestFullscreenLandscape() {
      const el = this.ui.arenaShell || document.documentElement;
      const tryLock = () => {
        if (screen.orientation && typeof screen.orientation.lock === 'function') {
          screen.orientation.lock('landscape').catch(() => {});
        }
      };

      const req = el.requestFullscreen || el.webkitRequestFullscreen || el.mozRequestFullScreen || el.msRequestFullscreen;
      if (req && !document.fullscreenElement && !document.webkitFullscreenElement) {
        try {
          const p = req.call(el);
          if (p && typeof p.then === 'function') {
            p.then(tryLock).catch(() => {});
          } else {
            tryLock();
          }
        } catch (_) {
          tryLock();
        }
      } else {
        tryLock();
      }
    }

    toggleFullscreenLandscape() {
      const isFs = !!(document.fullscreenElement || document.webkitFullscreenElement);
      if (!isFs) {
        this.requestFullscreenLandscape();
      } else {
        const exit = document.exitFullscreen || document.webkitExitFullscreen || document.mozCancelFullScreen;
        if (exit) {
          try { exit.call(document); } catch (_) {}
        }
        if (screen.orientation && typeof screen.orientation.unlock === 'function') {
          try { screen.orientation.unlock(); } catch (_) {}
        }
      }
    }

    clearHeld() {
      this.movePointerId = null;
      this.blockPointerIds.clear();
      this.state.left = false;
      this.state.right = false;
      this.state.block = false;
      this._updatePadVisual(0, false);
      if (this.ui.btnBlock) this.ui.btnBlock.classList.remove('pressed');
      if (this.game && this.game.mode === 'online' && this.game.screen === 'playing' && this.game.phase === 'fighting') {
        this.game._syncOnlineHeld(true);
      }
    }

    _updatePadVisual(clientX, dragging) {
      if (!this.ui.movePad) return;
      this.ui.movePad.classList.toggle('dragging', !!dragging);
      if (this.ui.dirLeft) this.ui.dirLeft.classList.toggle('active', this.state.left);
      if (this.ui.dirRight) this.ui.dirRight.classList.toggle('active', this.state.right);
      if (this.ui.padKnob && dragging) {
        const rect = this.ui.movePad.getBoundingClientRect();
        const clampedX = Math.max(rect.left + 22, Math.min(rect.right - 22, clientX));
        const pct = ((clampedX - rect.left) / Math.max(1, rect.width)) * 100;
        this.ui.padKnob.style.left = pct.toFixed(1) + '%';
      }
    }

    _applyMoveFromX(clientX) {
      if (!this.ui.movePad) return;
      const rect = this.ui.movePad.getBoundingClientRect();
      const rel = (clientX - (rect.left + rect.width / 2)) / Math.max(1, rect.width / 2);
      const deadzone = 0.08;
      const newLeft = rel < -deadzone;
      const newRight = rel > deadzone;
      const changed = newLeft !== this.state.left || newRight !== this.state.right;
      this.state.left = newLeft;
      this.state.right = newRight;
      this._updatePadVisual(clientX, true);
      if (changed && this.game && this.game.mode === 'online' && this.game.screen === 'playing' && this.game.phase === 'fighting') {
        this.game._syncOnlineHeld(false);
      }
    }

    _bindEvents() {
      // Unlock audio + attempt fullscreen landscape on very first user gesture (allowed by Chrome/iPadOS)
      const firstInteract = (e) => {
        if (this.game && this.game.audio) this.game.audio.unlock();
        const tag = e && e.target && e.target.tagName ? e.target.tagName.toLowerCase() : '';
        if (!this.autoFsDone && this.hasTouch && tag !== 'input' && tag !== 'textarea' && !this._isStandalone()) {
          this.autoFsDone = true;
          this.requestFullscreenLandscape();
        }
      };
      window.addEventListener('touchstart', firstInteract, { passive: true, once: true });
      window.addEventListener('pointerdown', firstInteract, { passive: true, once: true });

      // Block iOS Safari pinch-zoom gestures
      const stopGesture = (e) => { e.preventDefault(); };
      document.addEventListener('gesturestart', stopGesture, { passive: false });
      document.addEventListener('gesturechange', stopGesture, { passive: false });
      document.addEventListener('gestureend', stopGesture, { passive: false });

      // Block multi-finger pinch zoom & rapid double-tap zoom outside inputs
      document.addEventListener('touchmove', (e) => {
        if (e.touches && e.touches.length > 1) {
          e.preventDefault();
        }
      }, { passive: false });

      document.addEventListener('touchend', (e) => {
        const el = e.target;
        const tag = el && el.tagName ? el.tagName.toLowerCase() : '';
        if (tag === 'input' || tag === 'textarea' || tag === 'select' || (el && el.closest && el.closest('button, a, .btn, .img-btn, .fc-btn, .cs-roster-card'))) return;
        const now = Date.now();
        if (now - this.lastTouchEnd <= 300) {
          e.preventDefault();
        }
        this.lastTouchEnd = now;
      }, { passive: false });

      // Snap viewport back to 1.0 after closing keyboard from name/room input
      document.addEventListener('focusout', (e) => {
        const tag = e.target && e.target.tagName ? e.target.tagName.toLowerCase() : '';
        if (tag === 'input' || tag === 'textarea') {
          setTimeout(() => this._resetViewportZoom(), 120);
        }
      });

      // iOS fullscreen tip close & zoom reset button
      if (this.ui.btnCloseIosTip) {
        this.ui.btnCloseIosTip.addEventListener('click', () => {
          this.iosTipDismissed = true;
          this._syncIosTip();
        });
      }
      if (this.ui.zoomWarnBtn) {
        this.ui.zoomWarnBtn.addEventListener('click', () => {
          this._resetViewportZoom();
          this.requestFullscreenLandscape();
        });
      }

      // Auto-reset viewport & enter fullscreen when clicking Start button
      const titleStartBtn = document.getElementById('btnTitleStart');
      if (titleStartBtn) {
        titleStartBtn.addEventListener('click', () => {
          if (this.hasTouch && !this._isStandalone()) {
            this.requestFullscreenLandscape();
          }
          setTimeout(() => this._resetViewportZoom(), 150);
        });
      }

      // Keep page box pinned to real visualViewport (fixes iOS Safari URL/tab bar clipping & zoom!)
      if (window.visualViewport) {
        window.visualViewport.addEventListener('resize', () => this._syncViewportBox());
        window.visualViewport.addEventListener('scroll', () => this._syncViewportBox());
      }
      window.addEventListener('pageshow', () => {
        setTimeout(() => this._resetViewportZoom(), 80);
      });

      // Manual touch toggle button
      if (this.ui.btnToggleTouch) {
        this.ui.btnToggleTouch.addEventListener('click', () => {
          this.userTouchOverride = !this.touchEnabled;
          this._syncTouchMode();
          this.clearHeld();
        });
      }

      // Rotate overlay buttons
      if (this.ui.btnRotateFullscreen) {
        this.ui.btnRotateFullscreen.addEventListener('click', () => {
          if (this.game && this.game.audio) this.game.audio.unlock();
          this.requestFullscreenLandscape();
          this.rotateDismissed = false;
          setTimeout(() => {
            this._syncRotateOverlay();
            if (this.game) this.game._resizeCanvas();
          }, 250);
        });
      }
      if (this.ui.btnRotateDismiss) {
        this.ui.btnRotateDismiss.addEventListener('click', () => {
          this.rotateDismissed = true;
          this._syncRotateOverlay();
        });
      }

      // Prevent stray context menus / scroll zoom inside mobile controls
      if (this.ui.mobileControls) {
        this.ui.mobileControls.addEventListener('contextmenu', (e) => e.preventDefault());
      }

      // Responsive & orientation listeners
      const onResize = () => {
        this.hasTouch = detectTouchDevice();
        window.MemePK.IS_MOBILE = this.hasTouch;
        this._syncTouchMode();
        this._syncViewportBox();
        this._syncRotateOverlay();
        this._syncIosTip();
      };
      window.addEventListener('resize', onResize);
      window.addEventListener('orientationchange', () => {
        setTimeout(() => {
          this._resetViewportZoom();
          onResize();
        }, 160);
        setTimeout(() => {
          this._resetViewportZoom();
          onResize();
        }, 420);
      });

      // Clear stuck touch inputs on background/blur
      window.addEventListener('blur', () => this.clearHeld());
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) this.clearHeld();
      });

      // Slideable Left/Right Move Pad (Pointer Events with capture)
      const pad = this.ui.movePad;
      if (pad) {
        pad.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          if (this.game && this.game.audio) this.game.audio.unlock();
          if (this.movePointerId !== null) return;
          this.movePointerId = e.pointerId;
          try { pad.setPointerCapture(e.pointerId); } catch (_) {}
          this._applyMoveFromX(e.clientX);
        });
        pad.addEventListener('pointermove', (e) => {
          if (e.pointerId !== this.movePointerId) return;
          e.preventDefault();
          this._applyMoveFromX(e.clientX);
        });
        const endMove = (e) => {
          if (e.pointerId !== this.movePointerId) return;
          e.preventDefault();
          this.movePointerId = null;
          this.state.left = false;
          this.state.right = false;
          this._updatePadVisual(0, false);
          if (this.game && this.game.mode === 'online' && this.game.screen === 'playing' && this.game.phase === 'fighting') {
            this.game._syncOnlineHeld(false);
          }
        };
        pad.addEventListener('pointerup', endMove);
        pad.addEventListener('pointercancel', endMove);
        pad.addEventListener('lostpointercapture', endMove);
      }

      // Block Button (Hold)
      const blockBtn = this.ui.btnBlock;
      if (blockBtn) {
        blockBtn.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          if (this.game && this.game.audio) this.game.audio.unlock();
          this.blockPointerIds.add(e.pointerId);
          try { blockBtn.setPointerCapture(e.pointerId); } catch (_) {}
          this.state.block = true;
          blockBtn.classList.add('pressed');
          this._haptic(8);
          if (this.game && this.game.mode === 'online' && this.game.screen === 'playing' && this.game.phase === 'fighting') {
            this.game._syncOnlineHeld(false);
          }
        });
        const endBlock = (e) => {
          if (!this.blockPointerIds.has(e.pointerId)) return;
          e.preventDefault();
          this.blockPointerIds.delete(e.pointerId);
          if (this.blockPointerIds.size === 0) {
            this.state.block = false;
            blockBtn.classList.remove('pressed');
            if (this.game && this.game.mode === 'online' && this.game.screen === 'playing' && this.game.phase === 'fighting') {
              this.game._syncOnlineHeld(false);
            }
          }
        };
        blockBtn.addEventListener('pointerup', endBlock);
        blockBtn.addEventListener('pointercancel', endBlock);
        blockBtn.addEventListener('lostpointercapture', endBlock);
      }

      // Helper for zero-delay tap buttons
      const bindTap = (btn, onPress, hapticMs) => {
        if (!btn) return;
        btn.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          btn.classList.add('pressed');
          if (this.game && this.game.audio) this.game.audio.unlock();
          this._haptic(hapticMs || 10);
          onPress();
        });
        const clear = () => btn.classList.remove('pressed');
        btn.addEventListener('pointerup', clear);
        btn.addEventListener('pointercancel', clear);
        btn.addEventListener('pointerleave', clear);
      };

      // Skill buttons (J, K, U, I, O)
      ['punch', 'skill1', 'skill2', 'skill3', 'skill4'].forEach((k) => {
        const entry = this.ui.skills[k];
        if (!entry) return;
        bindTap(entry.btn, () => {
          const g = this.game;
          if (!g || g.phase !== 'fighting' || g.paused) return;
          const lf = g._getLocalFighter();
          if (k !== 'punch' && lf) {
            const def = lf.getSkillDef(k);
            if (!def) return;
            if (lf.silenceTimer > 0 && (k === 'skill2' || k === 'skill3' || k === 'skill4')) {
              g.vfx.spawnFloatingText(lf.x, lf.y - 190, 'Đang bị khóa chiêu! 🔇', '#e879f9', 0.95);
              return;
            }
            if (lf.energy < def.cost) {
              g.vfx.spawnFloatingText(lf.x, lf.y - 190, 'Cần ' + def.cost + ' Nộ!', '#ffd166', 0.95);
              return;
            }
            if (lf.cooldowns[k] > 0) {
              g.vfx.spawnFloatingText(lf.x, lf.y - 190, 'Đang hồi!', '#ffd166', 0.9);
              return;
            }
          }
          const dir = g._getHeldHorizDir();
          if (g.mode === 'online') g.net.sendInput({ skill: k, skillDir: dir });
          else { g.queuedSkill = k; g.queuedSkillDir = dir; }
        }, k === 'skill4' ? 20 : 10);
      });

      // Jump
      bindTap(this.ui.btnJump, () => {
        const g = this.game;
        if (!g || g.phase !== 'fighting' || g.paused) return;
        if (g.mode === 'online') g.net.sendInput({ jumpPressed: true });
        else g.queuedJump = true;
      }, 9);

      // Dash
      bindTap(this.ui.btnDash, () => {
        const g = this.game;
        if (!g || g.phase !== 'fighting' || g.paused) return;
        if (g.mode === 'online') g.net.sendInput({ dash: true });
        else g.queuedDash = true;
      }, 12);

      // Dodge (Q)
      bindTap(this.ui.btnDodge, () => {
        const g = this.game;
        if (!g || g.phase !== 'fighting' || g.paused) return;
        const lf = g._getLocalFighter();
        if (lf && lf.dodgeCooldown > 0) {
          g.vfx.spawnFloatingText(lf.x, lf.y - 190, 'Hồi né ' + lf.dodgeCooldown.toFixed(1) + 's!', '#67e8f9', 0.9);
          return;
        }
        if (g.mode === 'online') g.net.sendInput({ dodge: true });
        else g.queuedDodge = true;
      }, 12);

      // Tag switch (C)
      bindTap(this.ui.btnTag, () => {
        const g = this.game;
        if (!g || g.phase !== 'fighting' || g.paused) return;
        const lf = g._getLocalFighter();
        const myTagCd = (g.mode === 'online' && g.mySide === 'p2') ? g.aiTagCd : g.p1TagCd;
        if (myTagCd > 0 && lf) {
          g.vfx.spawnFloatingText(lf.x, lf.y - 190, 'Hồi đổi ' + myTagCd.toFixed(1) + 's!', '#fde047', 0.9);
          return;
        }
        if (g.mode === 'online') g.net.sendInput({ tag: -1 });
        else g.queuedTag = -1;
      }, 14);
    }

    syncSkillIcons(lf) {
      if (!lf || !lf.charDef) return;
      const lib = window.MemePK.SkillIcons;
      const icons = lf.charDef.icons || { punch: '👊', skill1: '🏏', skill2: '⚡', skill3: '🔥', skill4: '💥' };
      ['punch', 'skill1', 'skill2', 'skill3', 'skill4'].forEach((k) => {
        const entry = this.ui.skills[k];
        if (!entry || !entry.iconEl) return;
        if (lib) {
          entry.iconEl.innerHTML = lib.get(lf.charDef.id, k);
          entry.iconEl.dataset.iconKey = lf.charDef.id + ':' + k;
        } else {
          entry.iconEl.textContent = icons[k] || '⚡';
        }
      });
    }

    syncHUD(lf, maxEn, tagCd, jKickPrimed, canCancelK) {
      if (!this.touchEnabled || !lf) return;
      const cfg = this.game.cfg;
      const lib = window.MemePK.SkillIcons;

      // Energy strip
      if (this.ui.energyFill && this.ui.energyText) {
        const pct = Math.max(0, Math.min(100, (lf.energy / maxEn) * 100));
        this.ui.energyFill.style.width = pct + '%';
        this.ui.energyFill.classList.toggle('ult-ready', lf.energy >= 75);
        this.ui.energyText.textContent = Math.floor(lf.energy) + ' / ' + maxEn + ' NỘ';
      }

      // Dynamic punch / kick icon swap
      const punchEntry = this.ui.skills.punch;
      if (punchEntry && punchEntry.iconEl) {
        const wantKey = jKickPrimed ? 'util:kick' : (lf.charDef.id + ':punch');
        if (punchEntry.iconEl.dataset.iconKey !== wantKey) {
          punchEntry.iconEl.dataset.iconKey = wantKey;
          if (lib) {
            punchEntry.iconEl.innerHTML = jKickPrimed ? lib.getUtility('kick') : lib.get(lf.charDef.id, 'punch');
          } else {
            punchEntry.iconEl.textContent = jKickPrimed ? '🦵' : ((lf.charDef.icons && lf.charDef.icons.punch) || '👊');
          }
        }
      }

      const applyCd = (btn, sweep, textEl, cd, maxCd) => {
        if (!btn) return;
        btn.classList.toggle('on-cd', cd > 0);
        if (cd > 0) {
          const deg = Math.min(360, (cd / Math.max(0.01, maxCd)) * 360);
          if (sweep) sweep.style.setProperty('--cd-deg', deg.toFixed(1) + 'deg');
          if (textEl) textEl.textContent = cd >= 1 ? Math.ceil(cd) : cd.toFixed(1);
        } else {
          if (sweep) sweep.style.setProperty('--cd-deg', '0deg');
          if (textEl) textEl.textContent = '';
        }
      };

      ['punch', 'skill1', 'skill2', 'skill3', 'skill4'].forEach((k) => {
        const def = lf.getSkillDef(k);
        const entry = this.ui.skills[k];
        if (!entry || !def) return;
        const cd = lf.cooldowns[k];
        const noEnergy = lf.energy < def.cost;
        const isSilenced = lf.silenceTimer > 0 && (k === 'skill2' || k === 'skill3' || k === 'skill4');
        entry.btn.classList.toggle('on-cd', cd > 0 && !(k === 'punch' && jKickPrimed));
        entry.btn.classList.toggle('oom', (noEnergy || isSilenced) && cd <= 0);
        entry.btn.classList.toggle('combo-ready', (k === 'skill1' && canCancelK) || (k === 'punch' && jKickPrimed));
        entry.btn.classList.toggle('ready-ult', def.isUltimate && cd <= 0 && !noEnergy && !isSilenced);
        if (cd > 0) {
          const deg = Math.min(360, (cd / def.cooldown) * 360);
          entry.cdSweep.style.setProperty('--cd-deg', deg.toFixed(1) + 'deg');
          entry.cdText.textContent = cd >= 1 ? Math.ceil(cd) : cd.toFixed(1);
        } else if (isSilenced) {
          entry.cdSweep.style.setProperty('--cd-deg', '360deg');
          entry.cdText.textContent = '🔇';
        } else {
          entry.cdSweep.style.setProperty('--cd-deg', '0deg');
          entry.cdText.textContent = '';
        }
      });

      if (this.ui.btnDash) {
        applyCd(
          this.ui.btnDash,
          this.ui.btnDash.querySelector('.mc-cd-sweep'),
          this.ui.btnDash.querySelector('.mc-cd-text'),
          lf.dashCooldown || 0,
          cfg.DASH.COOLDOWN
        );
      }

      if (this.ui.btnDodge) {
        applyCd(
          this.ui.btnDodge,
          this.ui.btnDodge.querySelector('.mc-cd-sweep'),
          this.ui.btnDodge.querySelector('.mc-cd-text'),
          lf.dodgeCooldown || 0,
          cfg.DODGE.COOLDOWN
        );
        this.ui.btnDodge.classList.toggle('combo-ready', (lf.dodgeWindow || 0) > 0);
      }

      if (this.ui.btnTag) {
        applyCd(
          this.ui.btnTag,
          this.ui.btnTag.querySelector('.mc-cd-sweep'),
          this.ui.btnTag.querySelector('.mc-cd-text'),
          tagCd || 0,
          cfg.TAG.COOLDOWN
        );
      }
    }
  }

  window.MemePK.MobileController = MobileController;
})();
