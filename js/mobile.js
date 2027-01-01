(function () {
  window.MemePK = window.MemePK || {};

  // ========================================================
  // DYNAMIC / FLOATING JOYSTICK SENSITIVITY CONFIG
  // ========================================================
  const JOYSTICK_CFG = {
    MAX_RADIUS: 44,         // Bán kính kéo tối đa của núm tròn (px logic)
    MOVE_DEADZONE: 0.18,    // Ngưỡng đi bộ trái/phải (~18%)

    // LƯỚT (Double-flick trái/phải, KHÔNG hồi chiêu)
    FLICK_TRIGGER: 0.58,    // Ngưỡng gạt mạnh để tính 1 lần flick (>58%)
    FLICK_RESET: 0.26,      // Ngưỡng thả về gần tâm để reset flick (<26%)
    DOUBLE_FLICK_MS: 320,   // Thời gian tối đa giữa 2 lần gạt cùng hướng (<=320ms)
    DASH_DEBOUNCE_MS: 40,   // Chống nhiễu cực ngắn (~2 frame), KHÔNG khóa hồi chiêu

    // NHẢY & NHẢY CHÉO (edge-trigger, không hồi chiêu)
    UP_TRIGGER: -0.34,      // Thành phần hướng lên (ny <= -34%) là kích hoạt nhảy
    UP_RESET: -0.16,        // Hạ nhẹ về gần giữa để mở khóa gạt nhảy bậc 2
    UP_AXIS_RATIO: 0.32,    // |ny| >= |nx| * 0.32 (lệch tối đa ~72° khỏi trục dọc = >=18° trên phương ngang)

    // RƠI NHANH (chỉ kích hoạt khi đang trên không, KHÔNG còn kích hoạt Né)
    DOWN_TRIGGER: 0.48,     // Ngưỡng gạt xuống để rơi nhanh (ny >= 48%)
    DOWN_RESET: 0.22,       // Ngưỡng thả về vùng giữa sau khi gạt xuống
    DOWN_AXIS_RATIO: 0.55,  // |ny| >= |nx| * 0.55

    // Vùng loại trừ an toàn quanh nút ĐỠ để không spawn joystick nhầm
    BLOCK_EXCLUSION_PAD: 14
  };

  function detectTouchDevice() {
    if (typeof window === 'undefined') return false;
    const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    const hasTouch = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);
    const mobileUA = /Android|iPhone|iPad|iPod|Mobile|webOS|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent || '');
    return !!(coarse || mobileUA || (hasTouch && Math.min(window.innerWidth, window.innerHeight) <= 900));
  }

  window.MemePK.IS_MOBILE = detectTouchDevice();
  window.MemePK.JOYSTICK_CFG = JOYSTICK_CFG;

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

      // Dynamic floating joystick state (isolated per pointerId for true multi-touch)
      this.joyPointerId = null;
      this.joyCenterX = 0;
      this.joyCenterY = 0;
      this.joyUpLatched = false;
      this.joyDownLatched = false;
      this.joyActiveFlickDir = 0;   // -1 | 0 | 1 while stick is pushed past FLICK_TRIGGER
      this.joyLastFlickDir = 0;     // -1 | 0 | 1 waiting for second flick
      this.joyLastFlickAt = 0;      // timestamp when first flick returned near center
      this.joyLastDashAt = 0;       // ultra-short anti-glitch timestamp (40ms)
      this.joyFlashTimer = null;

      this.blockPointerIds = new Set();

      this.ui = {
        page: document.querySelector('.page'),
        arenaShell: document.getElementById('arenaShell'),
        mobileControls: document.getElementById('mobileControls'),
        btnToggleTouch: document.getElementById('btnToggleTouch'),
        joyZone: document.getElementById('mcJoyZone'),
        joystick: document.getElementById('mcJoystick'),
        joyKnob: document.getElementById('mcJoyKnob'),
        joyUp: document.getElementById('mcJoyUp'),
        joyDown: document.getElementById('mcJoyDown'),
        joyLeft: document.getElementById('mcJoyLeft'),
        joyRight: document.getElementById('mcJoyRight'),
        btnBlock: document.getElementById('mc_block'),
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

    _haptic(ms) {
      if (navigator && typeof navigator.vibrate === 'function') {
        try { navigator.vibrate(ms || 10); } catch (_) {}
      }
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

    _initUtilityIcons() {
      const lib = window.MemePK.SkillIcons;
      if (!lib) return;
      const setIcon = (btn, key) => {
        if (!btn) return;
        const el = btn.querySelector('.mc-icon');
        if (el) el.innerHTML = lib.getUtility(key);
      };
      setIcon(this.ui.btnTag, 'tag');
      setIcon(this.ui.btnDodge, 'dodge');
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

    _flashJoystick(cls) {
      const j = this.ui.joystick;
      if (!j) return;
      j.classList.remove('flash-dash', 'flash-jump', 'flash-dodge');
      void j.offsetWidth;
      j.classList.add(cls);
      clearTimeout(this.joyFlashTimer);
      this.joyFlashTimer = setTimeout(() => {
        j.classList.remove('flash-dash', 'flash-jump', 'flash-dodge');
      }, 180);
    }

    _isInBlockExclusion(clientX, clientY) {
      const btn = this.ui.btnBlock;
      if (!btn) return false;
      const r = btn.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return false;
      const pad = JOYSTICK_CFG.BLOCK_EXCLUSION_PAD;
      return clientX >= r.left - pad && clientX <= r.right + pad &&
             clientY >= r.top - pad && clientY <= r.bottom + pad;
    }

    _placeFloatingJoystick(clientX, clientY) {
      const j = this.ui.joystick;
      if (!j) return;
      const vv = window.visualViewport;
      const viewLeft = vv ? (vv.offsetLeft || 0) : 0;
      const viewTop = vv ? (vv.offsetTop || 0) : 0;
      const viewW = vv ? vv.width : window.innerWidth;
      const viewH = vv ? vv.height : window.innerHeight;

      const halfSize = (j.offsetWidth || 118) / 2;
      const margin = halfSize + 10;
      const cx = Math.max(viewLeft + margin, Math.min(viewLeft + viewW * 0.48 - halfSize * 0.5, clientX));
      const cy = Math.max(viewTop + viewH * 0.24 + halfSize, Math.min(viewTop + viewH - margin, clientY));

      this.joyCenterX = cx;
      this.joyCenterY = cy;
      j.style.left = cx.toFixed(1) + 'px';
      j.style.top = cy.toFixed(1) + 'px';
      j.classList.add('visible', 'dragging');
    }

    _hideFloatingJoystick() {
      const j = this.ui.joystick;
      if (!j) return;
      j.classList.remove('visible', 'dragging', 'flash-dash', 'flash-jump', 'flash-dodge');
    }

    _setKnobVisual(dxPx, dyPx, dragging, upActive, downActive) {
      const j = this.ui.joystick;
      if (j && dragging) j.classList.add('dragging');
      if (this.ui.joyKnob) {
        this.ui.joyKnob.style.transform =
          'translate(calc(-50% + ' + dxPx.toFixed(1) + 'px), calc(-50% + ' + dyPx.toFixed(1) + 'px))';
      }
      if (this.ui.joyLeft) this.ui.joyLeft.classList.toggle('active', this.state.left);
      if (this.ui.joyRight) this.ui.joyRight.classList.toggle('active', this.state.right);
      if (this.ui.joyUp) this.ui.joyUp.classList.toggle('active', !!upActive);
      if (this.ui.joyDown) this.ui.joyDown.classList.toggle('active', !!downActive);
    }

    _triggerJump() {
      const g = this.game;
      if (!g || g.phase !== 'fighting' || g.paused) return;
      this._flashJoystick('flash-jump');
      this._haptic(9);
      if (g.mode === 'online') g.net.sendInput({ jumpPressed: true });
      else g.queuedJump = true;
    }

    _triggerDash(dir) {
      const g = this.game;
      if (!g || g.phase !== 'fighting' || g.paused) return;
      // No dash cooldown: only guard against overlapping inside an active blink animation via fighter.canDash()
      this._flashJoystick('flash-dash');
      this._haptic(14);
      if (g.mode === 'online') g.net.sendInput({ dash: true, dashDir: dir });
      else { g.queuedDash = true; g.queuedDashDir = dir; }
    }

    _triggerFastFall() {
      const g = this.game;
      if (!g || g.phase !== 'fighting' || g.paused) return;
      const lf = g._getLocalFighter();
      if (!lf) return;
      const groundY = g.cfg.ARENA.GROUND_Y;
      // Down flick ONLY triggers fast-fall when airborne (never triggers Dodge!)
      if (lf.y < groundY - 2) {
        this._flashJoystick('flash-dodge');
        this._haptic(8);
        if (g.mode === 'online') g.net.sendInput({ fastFall: true });
        else g.queuedFastFall = true;
      }
    }

    _processJoystickPoint(clientX, clientY) {
      const j = this.ui.joystick;
      if (!j) return;
      const cfg = JOYSTICK_CFG;
      const joyWidth = j.offsetWidth || 118;
      const maxR = cfg.MAX_RADIUS * (joyWidth / 118);

      let rx = clientX - this.joyCenterX;
      let ry = clientY - this.joyCenterY;
      const dist = Math.hypot(rx, ry);
      if (dist > maxR && dist > 0) {
        const s = maxR / dist;
        rx *= s;
        ry *= s;
      }

      // Normalized axes in [-1, 1]
      const nx = maxR > 0 ? (rx / maxR) : 0;
      const ny = maxR > 0 ? (ry / maxR) : 0;
      const absX = Math.abs(nx);
      const absY = Math.abs(ny);
      const now = performance.now();

      // 1) Horizontal walk (works simultaneously with diagonal jump!)
      const newLeft = nx <= -cfg.MOVE_DEADZONE;
      const newRight = nx >= cfg.MOVE_DEADZONE;
      const horizChanged = newLeft !== this.state.left || newRight !== this.state.right;
      this.state.left = newLeft;
      this.state.right = newRight;

      // 2) Up & Diagonal-Up -> Jump / Double Jump (edge-triggered, no cooldown)
      const isUp = ny <= cfg.UP_TRIGGER && absY >= absX * cfg.UP_AXIS_RATIO;
      if (isUp && !this.joyUpLatched) {
        this.joyUpLatched = true;
        this._triggerJump();
      } else if (ny >= cfg.UP_RESET) {
        this.joyUpLatched = false;
      }

      // 3) Down -> Fast-Fall ONLY when airborne (NO dodge here!)
      const isDown = ny >= cfg.DOWN_TRIGGER && absY >= absX * cfg.DOWN_AXIS_RATIO;
      if (isDown && !this.joyDownLatched) {
        this.joyDownLatched = true;
        this._triggerFastFall();
      } else if (ny <= cfg.DOWN_RESET) {
        this.joyDownLatched = false;
      }

      // 4) Double-flick Left/Right -> Continuous Dash (no cooldown, ultra-short anti-glitch)
      const isHorizDominant = !isUp && !isDown && absX >= absY * 1.25;
      if (absX >= cfg.FLICK_TRIGGER && isHorizDominant) {
        const dir = nx > 0 ? 1 : -1;
        if (this.joyActiveFlickDir === 0) {
          if (
            this.joyLastFlickDir === dir &&
            (now - this.joyLastFlickAt) <= cfg.DOUBLE_FLICK_MS &&
            (now - this.joyLastDashAt) >= cfg.DASH_DEBOUNCE_MS
          ) {
            this.joyLastDashAt = now;
            this.joyLastFlickDir = 0;
            this.joyLastFlickAt = 0;
            this.joyActiveFlickDir = dir; // stay latched until stick returns near neutral / lifts
            this._triggerDash(dir);
          } else {
            this.joyActiveFlickDir = dir;
          }
        } else if (this.joyActiveFlickDir !== dir) {
          this.joyActiveFlickDir = dir;
          this.joyLastFlickDir = 0;
          this.joyLastFlickAt = 0;
        }
      } else if (absX <= cfg.FLICK_RESET) {
        if (this.joyActiveFlickDir !== 0) {
          this.joyLastFlickDir = this.joyActiveFlickDir;
          this.joyLastFlickAt = now;
          this.joyActiveFlickDir = 0;
        }
      }

      this._setKnobVisual(rx, ry, true, isUp, isDown);

      if (horizChanged && this.game && this.game.mode === 'online' && this.game.screen === 'playing' && this.game.phase === 'fighting') {
        this.game._syncOnlineHeld(false);
      }
    }

    _releaseJoystick(recordFlick) {
      const now = performance.now();
      this.joyPointerId = null;
      this.state.left = false;
      this.state.right = false;
      this.joyUpLatched = false;
      this.joyDownLatched = false;

      if (recordFlick && this.joyActiveFlickDir !== 0) {
        this.joyLastFlickDir = this.joyActiveFlickDir;
        this.joyLastFlickAt = now;
      }
      this.joyActiveFlickDir = 0;

      this._setKnobVisual(0, 0, false, false, false);
      this._hideFloatingJoystick();

      if (this.game && this.game.mode === 'online' && this.game.screen === 'playing' && this.game.phase === 'fighting') {
        this.game._syncOnlineHeld(false);
      }
    }

    clearHeld() {
      this.joyPointerId = null;
      this.blockPointerIds.clear();
      this.state.left = false;
      this.state.right = false;
      this.state.block = false;
      this.joyUpLatched = false;
      this.joyDownLatched = false;
      this.joyActiveFlickDir = 0;
      this._setKnobVisual(0, 0, false, false, false);
      this._hideFloatingJoystick();
      if (this.ui.btnBlock) this.ui.btnBlock.classList.remove('pressed');
      if (this.game && this.game.mode === 'online' && this.game.screen === 'playing' && this.game.phase === 'fighting') {
        this.game._syncOnlineHeld(true);
      }
    }

    clearBlockHeld() {
      if (!this.state.block && this.blockPointerIds.size === 0) return;
      this.blockPointerIds.clear();
      this.state.block = false;
      if (this.ui.btnBlock) this.ui.btnBlock.classList.remove('pressed');
      if (this.game && this.game.mode === 'online' && this.game.screen === 'playing' && this.game.phase === 'fighting') {
        this.game._syncOnlineHeld(true);
      }
    }

    _bindEvents() {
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

      const stopGesture = (e) => { e.preventDefault(); };
      document.addEventListener('gesturestart', stopGesture, { passive: false });
      document.addEventListener('gesturechange', stopGesture, { passive: false });
      document.addEventListener('gestureend', stopGesture, { passive: false });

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

      document.addEventListener('focusout', (e) => {
        const tag = e.target && e.target.tagName ? e.target.tagName.toLowerCase() : '';
        if (tag === 'input' || tag === 'textarea') {
          setTimeout(() => this._resetViewportZoom(), 120);
        }
      });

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

      const titleStartBtn = document.getElementById('btnTitleStart');
      if (titleStartBtn) {
        titleStartBtn.addEventListener('click', () => {
          if (this.hasTouch && !this._isStandalone()) {
            this.requestFullscreenLandscape();
          }
          setTimeout(() => this._resetViewportZoom(), 150);
        });
      }

      if (window.visualViewport) {
        window.visualViewport.addEventListener('resize', () => this._syncViewportBox());
        window.visualViewport.addEventListener('scroll', () => this._syncViewportBox());
      }
      window.addEventListener('pageshow', () => {
        setTimeout(() => this._resetViewportZoom(), 80);
      });

      if (this.ui.btnToggleTouch) {
        this.ui.btnToggleTouch.addEventListener('click', () => {
          this.userTouchOverride = !this.touchEnabled;
          this._syncTouchMode();
          this.clearHeld();
        });
      }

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

      if (this.ui.mobileControls) {
        this.ui.mobileControls.addEventListener('contextmenu', (e) => e.preventDefault());
      }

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
        setTimeout(() => { this._resetViewportZoom(); onResize(); }, 160);
        setTimeout(() => { this._resetViewportZoom(); onResize(); }, 420);
      });

      window.addEventListener('blur', () => this.clearHeld());
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) this.clearHeld();
      });

      // ---- DYNAMIC FLOATING JOYSTICK ZONE (Pointer Events + pointerId capture) ----
      const zone = this.ui.joyZone;
      if (zone) {
        zone.addEventListener('pointerdown', (e) => {
          if (this.joyPointerId !== null) return;
          if (e.target && e.target.closest && e.target.closest('#mc_block')) return;
          if (this._isInBlockExclusion(e.clientX, e.clientY)) return;
          e.preventDefault();
          if (this.game && this.game.audio) this.game.audio.unlock();
          this.joyPointerId = e.pointerId;
          try { zone.setPointerCapture(e.pointerId); } catch (_) {}
          this._placeFloatingJoystick(e.clientX, e.clientY);
          this._processJoystickPoint(e.clientX, e.clientY);
        });
        zone.addEventListener('pointermove', (e) => {
          if (e.pointerId !== this.joyPointerId) return;
          e.preventDefault();
          this._processJoystickPoint(e.clientX, e.clientY);
        });
        const endJoy = (e) => {
          if (e.pointerId !== this.joyPointerId) return;
          e.preventDefault();
          this._releaseJoystick(e.type === 'pointerup');
        };
        zone.addEventListener('pointerup', endJoy);
        zone.addEventListener('pointercancel', endJoy);
        zone.addEventListener('lostpointercapture', endJoy);
      }

      // ---- BLOCK BUTTON (Hold, exact original block behavior, independent pointerIds) ----
      const blockBtn = this.ui.btnBlock;
      if (blockBtn) {
        const startBlock = (pointerId, e) => {
          if (e) { e.preventDefault(); e.stopPropagation(); }
          if (this.game && this.game.audio) this.game.audio.unlock();
          if (this.game && (this.game.phase !== 'fighting' || this.game.paused)) return;
          this.blockPointerIds.add(pointerId);
          if (e && e.type === 'pointerdown') {
            try { blockBtn.setPointerCapture(pointerId); } catch (_) {}
          }
          if (!this.state.block) {
            this.state.block = true;
            blockBtn.classList.add('pressed');
            this._haptic(8);
            if (this.game && this.game.mode === 'online' && this.game.screen === 'playing' && this.game.phase === 'fighting') {
              this.game._syncOnlineHeld(false);
            }
          }
        };
        const endBlock = (e) => {
          const pid = e && typeof e.pointerId === 'number' ? e.pointerId : null;
          if (pid !== null && !this.blockPointerIds.has(pid)) return;
          if (e) e.preventDefault();
          if (pid !== null) this.blockPointerIds.delete(pid);
          else this.blockPointerIds.clear();
          if (this.blockPointerIds.size === 0 && this.state.block) {
            this.state.block = false;
            blockBtn.classList.remove('pressed');
            if (this.game && this.game.mode === 'online' && this.game.screen === 'playing' && this.game.phase === 'fighting') {
              this.game._syncOnlineHeld(false);
            }
          }
        };
        blockBtn.addEventListener('pointerdown', (e) => startBlock(e.pointerId, e));
        blockBtn.addEventListener('pointerup', endBlock);
        blockBtn.addEventListener('pointercancel', endBlock);
        blockBtn.addEventListener('pointerleave', endBlock);
        blockBtn.addEventListener('lostpointercapture', endBlock);
      }

      // ---- ZERO-DELAY RIGHT-SIDE ACTION BUTTONS ----
      const bindTap = (btn, onPress, hapticMs) => {
        if (!btn) return;
        btn.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          e.stopPropagation();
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

      // Dodge button (NÉ - restored on the right side)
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

      // Tag switch (ĐỔI)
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

      if (this.ui.energyFill && this.ui.energyText) {
        const pct = Math.max(0, Math.min(100, (lf.energy / maxEn) * 100));
        this.ui.energyFill.style.width = pct + '%';
        this.ui.energyFill.classList.toggle('ult-ready', lf.energy >= 75);
        this.ui.energyText.textContent = Math.floor(lf.energy) + ' / ' + maxEn + ' NỘ';
      }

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

      const applyCd = (btn, cd, maxCd) => {
        if (!btn) return;
        btn.classList.toggle('on-cd', cd > 0);
        const sweep = btn.querySelector('.mc-cd-sweep');
        const textEl = btn.querySelector('.mc-cd-text');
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

      if (this.ui.btnDodge) {
        applyCd(this.ui.btnDodge, lf.dodgeCooldown || 0, cfg.DODGE.COOLDOWN);
        this.ui.btnDodge.classList.toggle('combo-ready', (lf.dodgeWindow || 0) > 0);
      }

      if (this.ui.btnTag) {
        applyCd(this.ui.btnTag, tagCd || 0, cfg.TAG.COOLDOWN);
      }
    }
  }

  window.MemePK.MobileController = MobileController;
})();
