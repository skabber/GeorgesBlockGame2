/* ============================================================
   George's Block Game — an 8x8 three.js block puzzler
   ------------------------------------------------------------
   - 8x8 playfield pre-seeded with random shapes
   - Tray of 3 random shapes; drag one onto the board at a time
   - No overlapping allowed; refills when all 3 are placed
   - Full rows/columns explode (+20 each); blocks score +3 each
   - Game over when no tray shape fits anywhere
   - High scores persisted in localStorage
   ============================================================ */

(function () {
  'use strict';

  // ------------------------- Config -------------------------

  var GRID = 8;             // 8x8 playfield
  var CELL = 1;             // world units per cell
  var BLOCK = 0.94;         // block footprint size
  var BLOCK_H = 0.9;        // block height
  var TRAY_SCALE = 0.8;     // shapes render smaller in the tray
  var TRAY_Z = 7.3;         // tray row position (below the board)
  var TRAY_SLOTS_X = [-5.7, 0, 5.7];
  var PRESEED_COUNT = 4;    // random shapes seeded before start
  var PTS_BLOCK = 3;        // points per placed block
  var PTS_LINE = 20;        // points per cleared row/column

  var LS_SCORES = 'georgeBlockGame.scores.v1';
  var LS_NAME = 'georgeBlockGame.lastName.v1';
  var LS_MUTE = 'georgeBlockGame.muted.v1';

  // ---------------------- Shape library ----------------------
  // cells are [col, row] offsets inside the shape's bounding box.

  var SHAPES = [
    { id: 'sq3',  label: '3×3',  color: 0x9b59b6,
      cells: [[0,0],[1,0],[2,0],[0,1],[1,1],[2,1],[0,2],[1,2],[2,2]] },
    { id: 'sq2',  label: '2×2',  color: 0x3498db,
      cells: [[0,0],[1,0],[0,1],[1,1]] },
    { id: 'ell',  label: 'L',    color: 0xe67e22,
      cells: [[0,0],[0,1],[0,2],[1,2]] },
    { id: 'bar4', label: '4×1',  color: 0x2ecc71,
      cells: [[0,0],[1,0],[2,0],[3,0]] },
    { id: 'bar5', label: '5×1',  color: 0xe74c3c,
      cells: [[0,0],[1,0],[2,0],[3,0],[4,0]] },
    { id: 'rect', label: '3×2',  color: 0x1abc9c,
      cells: [[0,0],[1,0],[2,0],[0,1],[1,1],[2,1]] },
    { id: 'diag', label: 'diag', color: 0xf1c40f,
      cells: [[0,0],[1,1]] },
    { id: 'bar6', label: '6×1',  color: 0xe84393,
      cells: [[0,0],[1,0],[2,0],[3,0],[4,0],[5,0]] }
  ];

  // Precompute bounding-box metadata for every shape.
  SHAPES.forEach(function (s) {
    var minC = Infinity, maxC = -Infinity, minR = Infinity, maxR = -Infinity;
    s.cells.forEach(function (cell) {
      minC = Math.min(minC, cell[0]); maxC = Math.max(maxC, cell[0]);
      minR = Math.min(minR, cell[1]); maxR = Math.max(maxR, cell[1]);
    });
    s.meta = {
      minC: minC, maxC: maxC, minR: minR, maxR: maxR,
      cw: (minC + maxC) / 2, ch: (minR + maxR) / 2,
      w: maxC - minC + 1, h: maxR - minR + 1
    };
  });

  // ------------------------- Storage -------------------------

  function loadJSON(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) { return fallback; }
  }

  function saveJSON(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* ignore */ }
  }

  function loadScores() {
    var s = loadJSON(LS_SCORES, []);
    return Array.isArray(s) ? s : [];
  }

  function saveScore(name, score) {
    var scores = loadScores();
    var entry = { name: name, score: score, ts: Date.now() };
    scores.push(entry);
    scores.sort(function (a, b) { return b.score - a.score || a.ts - b.ts; });
    var top = scores.slice(0, 10);
    saveJSON(LS_SCORES, top);
    return entry;
  }

  function bestScore() {
    var scores = loadScores();
    return scores.length ? scores[0].score : 0;
  }

  // ------------------------- Sound ---------------------------
  // Tiny synthesized SFX via WebAudio — no assets needed.

  var SFX = {
    ctx: null,
    muted: !!loadJSON(LS_MUTE, false),

    ensure: function () {
      if (!this.ctx) {
        try {
          var AC = window.AudioContext || window.webkitAudioContext;
          if (AC) this.ctx = new AC();
        } catch (e) { /* no audio */ }
      }
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
    },

    tone: function (freq, opts) {
      if (!this.ctx || this.muted) return;
      opts = opts || {};
      var end = opts.end || freq;
      var dur = opts.dur || 0.12;
      var type = opts.type || 'sine';
      var vol = opts.vol || 0.15;
      var delay = opts.delay || 0;
      try {
        var t0 = this.ctx.currentTime + delay;
        var o = this.ctx.createOscillator();
        var g = this.ctx.createGain();
        o.type = type;
        o.frequency.setValueAtTime(freq, t0);
        if (end !== freq) o.frequency.exponentialRampToValueAtTime(Math.max(1, end), t0 + dur);
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(vol, t0 + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        o.connect(g); g.connect(this.ctx.destination);
        o.start(t0); o.stop(t0 + dur + 0.05);
      } catch (e) { /* ignore */ }
    },

    pickup:  function () { this.tone(520, { end: 760, dur: 0.07, type: 'triangle', vol: 0.1 }); },
    place:   function () { this.tone(240, { end: 130, dur: 0.13, type: 'square', vol: 0.08 });
                           this.tone(500, { end: 320, dur: 0.09, type: 'triangle', vol: 0.1 }); },
    invalid: function () { this.tone(150, { end: 90, dur: 0.18, type: 'sawtooth', vol: 0.09 }); },
    spawn:   function () { this.tone(340, { end: 560, dur: 0.1, type: 'sine', vol: 0.07 }); },
    save:    function () { this.tone(660, { dur: 0.12, type: 'triangle', vol: 0.12 });
                           this.tone(880, { dur: 0.16, type: 'triangle', vol: 0.12, delay: 0.09 }); },
    clear: function (n) {
      var notes = [523, 659, 784, 1047];
      for (var i = 0; i < Math.min(4, n + 1); i++) {
        this.tone(notes[i], { dur: 0.15, type: 'triangle', vol: 0.13, delay: i * 0.06 });
      }
      this.tone(95, { end: 40, dur: 0.32, type: 'sine', vol: 0.22 });
    },
    over: function () {
      [330, 262, 208, 156].forEach(function (f, i) {
        SFX.tone(f, { dur: 0.3, type: 'triangle', vol: 0.13, delay: i * 0.19 });
      });
    }
  };

  // --------------------- DOM references ----------------------

  var container = document.getElementById('scene-container');
  var hudEl = document.getElementById('hud');
  var hintEl = document.getElementById('hint');
  var menuEl = document.getElementById('menu');
  var overEl = document.getElementById('gameover');
  var scoreEl = document.getElementById('score');
  var bestEl = document.getElementById('best');
  var finalScoreEl = document.getElementById('final-score');
  var scoreFormEl = document.getElementById('score-form');
  var savedMsgEl = document.getElementById('saved-msg');
  var nameInput = document.getElementById('player-name');
  var menuScoresEl = document.getElementById('menu-scores');
  var overScoresEl = document.getElementById('over-scores');
  var legendEl = document.getElementById('shape-legend');
  var btnStart = document.getElementById('btn-start');
  var btnAgain = document.getElementById('btn-again');
  var btnNew = document.getElementById('btn-new');
  var btnMute = document.getElementById('btn-mute');
  var btnSave = document.getElementById('btn-save');

  // ------------------- Three.js scene setup ------------------

  var scene, camera, renderer, raycaster;
  var staticGroup, boardGroup, trayGroup, fxGroup;
  var blockGeo, particleGeo;
  var matCache = {};
  var baseCamPos, camTarget;
  var dragPlane, dragPoint, pointerNDC;

  function blockMaterial(color) {
    if (!matCache[color]) {
      matCache[color] = new THREE.MeshStandardMaterial({
        color: color, roughness: 0.38, metalness: 0.12
      });
    }
    return matCache[color];
  }

  function cellWorldPos(col, row) {
    return new THREE.Vector3(
      (col - GRID / 2 + 0.5) * CELL,
      BLOCK_H / 2,
      (row - GRID / 2 + 0.5) * CELL
    );
  }

  function initThree() {
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0d1021);
    scene.fog = new THREE.Fog(0x0d1021, 32, 80);

    camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.1, 250);

    renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    raycaster = new THREE.Raycaster();
    pointerNDC = new THREE.Vector2();
    dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    dragPoint = new THREE.Vector3();

    // Lights
    var hemi = new THREE.HemisphereLight(0x8fa3ff, 0x1b1430, 0.75);
    scene.add(hemi);

    var dir = new THREE.DirectionalLight(0xffffff, 0.95);
    dir.position.set(7, 14, 5);
    dir.castShadow = true;
    dir.shadow.camera.left = -13;
    dir.shadow.camera.right = 13;
    dir.shadow.camera.top = 13;
    dir.shadow.camera.bottom = -13;
    dir.shadow.camera.near = 2;
    dir.shadow.camera.far = 45;
    dir.shadow.mapSize.set(2048, 2048);
    dir.shadow.bias = -0.0004;
    dir.target.position.set(0, 0, 2);
    scene.add(dir);
    scene.add(dir.target);

    var fill = new THREE.DirectionalLight(0x88aaff, 0.22);
    fill.position.set(-8, 6, -6);
    scene.add(fill);

    // Groups
    staticGroup = new THREE.Group();
    boardGroup = new THREE.Group();   // placed blocks only (wiped on reset)
    trayGroup = new THREE.Group();    // tray shapes only (wiped on reset)
    fxGroup = new THREE.Group();      // particles + drag ghosts
    scene.add(staticGroup, boardGroup, trayGroup, fxGroup);

    blockGeo = new THREE.BoxGeometry(BLOCK, BLOCK_H, BLOCK);
    particleGeo = new THREE.BoxGeometry(0.16, 0.16, 0.16);

    buildStaticScene();
    fitCamera();
  }

  function buildStaticScene() {
    // Ground
    var ground = new THREE.Mesh(
      new THREE.PlaneGeometry(160, 160),
      new THREE.MeshStandardMaterial({ color: 0x0a0d1d, roughness: 1 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.62;
    ground.receiveShadow = true;
    staticGroup.add(ground);

    // Board rim + plate
    var rim = new THREE.Mesh(
      new THREE.BoxGeometry(9.9, 0.34, 9.9),
      new THREE.MeshStandardMaterial({ color: 0x11152e, roughness: 0.9 })
    );
    rim.position.y = -0.44;
    rim.receiveShadow = true;
    staticGroup.add(rim);

    var plate = new THREE.Mesh(
      new THREE.BoxGeometry(9.0, 0.5, 9.0),
      new THREE.MeshStandardMaterial({ color: 0x1b2140, roughness: 0.85 })
    );
    plate.position.y = -0.25;
    plate.receiveShadow = true;
    staticGroup.add(plate);

    // 8x8 cell sockets (the visible grid of squares)
    var socketGeo = new THREE.PlaneGeometry(0.94, 0.94);
    socketGeo.rotateX(-Math.PI / 2);
    var socketMat = new THREE.MeshStandardMaterial({ color: 0x101430, roughness: 0.95 });
    for (var r = 0; r < GRID; r++) {
      for (var c = 0; c < GRID; c++) {
        var sock = new THREE.Mesh(socketGeo, socketMat);
        var p = cellWorldPos(c, r);
        sock.position.set(p.x, 0.006, p.z);
        sock.receiveShadow = true;
        staticGroup.add(sock);
      }
    }

    // Grid lines
    var linePts = [];
    var half = (GRID / 2) * CELL;
    for (var i = 0; i <= GRID; i++) {
      var t = (i - GRID / 2) * CELL;
      linePts.push(-half, 0.012, t, half, 0.012, t);
      linePts.push(t, 0.012, -half, t, 0.012, half);
    }
    var lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(linePts, 3));
    var gridLines = new THREE.LineSegments(lineGeo, new THREE.LineBasicMaterial({
      color: 0x4a5aa0, transparent: true, opacity: 0.45
    }));
    staticGroup.add(gridLines);

    // Tray shelf + rim
    var shelfRim = new THREE.Mesh(
      new THREE.BoxGeometry(19.3, 0.3, 5.5),
      new THREE.MeshStandardMaterial({ color: 0x11152e, roughness: 0.9 })
    );
    shelfRim.position.set(0, -0.42, TRAY_Z);
    shelfRim.receiveShadow = true;
    staticGroup.add(shelfRim);

    var shelf = new THREE.Mesh(
      new THREE.BoxGeometry(18.6, 0.4, 4.8),
      new THREE.MeshStandardMaterial({ color: 0x1b2140, roughness: 0.85 })
    );
    shelf.position.set(0, -0.2, TRAY_Z);
    shelf.receiveShadow = true;
    staticGroup.add(shelf);

    // Slot outlines
    var outlineMat = new THREE.LineBasicMaterial({
      color: 0x39466f, transparent: true, opacity: 0.8
    });
    TRAY_SLOTS_X.forEach(function (x) {
      var hw = 2.65, hh = 1.8;
      var pts = [
        new THREE.Vector3(x - hw, 0.015, TRAY_Z - hh),
        new THREE.Vector3(x + hw, 0.015, TRAY_Z - hh),
        new THREE.Vector3(x + hw, 0.015, TRAY_Z + hh),
        new THREE.Vector3(x - hw, 0.015, TRAY_Z + hh)
      ];
      var g = new THREE.BufferGeometry().setFromPoints(pts);
      staticGroup.add(new THREE.LineLoop(g, outlineMat));
    });
  }

  // Fit the camera so the whole board + tray are always visible.
  function fitCamera() {
    var pts = [];
    [-9.9, 9.9].forEach(function (x) {
      [0, 1.6].forEach(function (y) {
        [-5.2, TRAY_Z + 3.0].forEach(function (z) {
          pts.push(new THREE.Vector3(x, y, z));
        });
      });
    });

    camTarget = new THREE.Vector3(0, 0, 2.5);
    var dirV = new THREE.Vector3(0, 1.55, 1).normalize();
    var dist = 26;
    var v = new THREE.Vector3();

    camera.aspect = window.innerWidth / window.innerHeight;
    for (var iter = 0; iter < 60; iter++) {
      camera.position.copy(camTarget).addScaledVector(dirV, dist);
      camera.lookAt(camTarget);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      var worst = 0;
      for (var i = 0; i < pts.length; i++) {
        v.copy(pts[i]).project(camera);
        worst = Math.max(worst, Math.abs(v.x) / 0.94, Math.abs(v.y) / 0.88);
      }
      if (worst <= 1) break;
      dist *= Math.min(1.5, worst);
    }
    baseCamPos = camera.position.clone();
  }

  // ----------------------- Shape builders --------------------

  // Builds a group of block meshes for a shape. Group origin sits at
  // the shape's bounding-box center. Ghost mode = translucent preview.
  function buildShapeGroup(shape, opts) {
    opts = opts || {};
    var m = shape.meta;
    var g = new THREE.Group();
    g.userData = { minC: m.minC, minR: m.minR, cw: m.cw, ch: m.ch, w: m.w, h: m.h };

    shape.cells.forEach(function (cell, i) {
      var c = cell[0], r = cell[1];
      var mat;
      if (opts.ghost) {
        mat = new THREE.MeshStandardMaterial({
          color: shape.color, roughness: 0.4, metalness: 0.1,
          transparent: true, opacity: 0.72,
          emissive: shape.color, emissiveIntensity: 0.25,
          depthWrite: false
        });
      } else {
        mat = blockMaterial(shape.color);
      }
      var mesh = new THREE.Mesh(blockGeo, mat);
      mesh.position.set((c - m.cw) * CELL, BLOCK_H / 2, (r - m.ch) * CELL);
      if (opts.ghost) {
        mesh.renderOrder = 2;
      } else {
        mesh.castShadow = true;
        mesh.receiveShadow = true;
      }
      if (opts.slot !== undefined) mesh.userData.slot = opts.slot;
      g.add(mesh);
    });
    return g;
  }

  function discardGhost(ghost) {
    if (!ghost) return;
    // Remove from the scene graph FIRST, then dispose materials.
    // (r149 raycasts against invisible objects too — a lingering ghost
    // would swallow pointer rays aimed at the tray.)
    if (ghost.parent) ghost.parent.remove(ghost);
    ghost.traverse(function (o) {
      if (o.isMesh && o.material && o.material.dispose) o.material.dispose();
    });
  }

  // ------------------------ Game state -----------------------

  var state = 'menu';        // 'menu' | 'playing' | 'over'
  var board = [];            // board[row][col] = null | { mesh }
  var traySlots = [null, null, null]; // { shape, group } | null
  var score = 0;
  var drag = null;           // { slot, shape, ghost, valid, ac, ar }
  var hoverSlot = -1;
  var anims = [];            // { t, dur, delay, update, done }
  var particles = [];        // { mesh, vel, rot, t, dur }
  var elapsed = 0;
  var shakeTime = 0, shakeDur = 0, shakeAmp = 0;

  function randInt(a, b) { return a + Math.floor(Math.random() * (b - a + 1)); }
  function randomShape() { return SHAPES[randInt(0, SHAPES.length - 1)]; }

  // ---------------------- Animation system -------------------

  function addAnim(dur, update, done, delay) {
    anims.push({ t: 0, dur: dur, delay: delay || 0, update: update, done: done || null });
  }

  function easeOutBack(k) {
    var c1 = 1.70158, c3 = c1 + 1;
    return 1 + c3 * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2);
  }

  function popIn(obj, dur, delay, base) {
    obj.scale.setScalar(0.0001);
    addAnim(dur, function (k) {
      obj.scale.setScalar(base * easeOutBack(k));
    }, null, delay);
  }

  function shake(dur, amp) {
    shakeDur = dur; shakeAmp = amp; shakeTime = 0;
  }

  function spawnBurst(pos, colorHex) {
    if (particles.length > 260) return;
    var n = 4 + randInt(0, 2);
    for (var i = 0; i < n; i++) {
      var mat = new THREE.MeshStandardMaterial({
        color: colorHex, roughness: 0.5, metalness: 0.1, transparent: true, opacity: 1
      });
      var mesh = new THREE.Mesh(particleGeo, mat);
      mesh.position.set(
        pos.x + (Math.random() - 0.5) * 0.6,
        pos.y + (Math.random() - 0.5) * 0.4,
        pos.z + (Math.random() - 0.5) * 0.6
      );
      var a = Math.random() * Math.PI * 2;
      var sp = 1.5 + Math.random() * 3.5;
      particles.push({
        mesh: mesh,
        vel: new THREE.Vector3(Math.cos(a) * sp, 2.5 + Math.random() * 4.5, Math.sin(a) * sp),
        rot: new THREE.Vector3((Math.random() - 0.5) * 10, (Math.random() - 0.5) * 10, (Math.random() - 0.5) * 10),
        t: 0,
        dur: 0.5 + Math.random() * 0.35
      });
      fxGroup.add(mesh);
    }
  }

  // ------------------------ Core logic -----------------------

  function isPlaceable(shape, ac, ar) {
    var m = shape.meta;
    for (var i = 0; i < shape.cells.length; i++) {
      var col = ac + shape.cells[i][0] - m.minC;
      var row = ar + shape.cells[i][1] - m.minR;
      if (col < 0 || col >= GRID || row < 0 || row >= GRID) return false;
      if (board[row][col]) return false;
    }
    return true;
  }

  function canPlaceAny(shape) {
    var m = shape.meta;
    for (var ac = 0; ac <= GRID - m.w; ac++) {
      for (var ar = 0; ar <= GRID - m.h; ar++) {
        if (isPlaceable(shape, ac, ar)) return true;
      }
    }
    return false;
  }

  function anyMove() {
    return traySlots.some(function (s) { return s && canPlaceAny(s.shape); });
  }

  // Would placing this shape complete a full row/column? (used by pre-seed)
  function completesLine(shape, ac, ar) {
    var m = shape.meta;
    var rowAdd = {}, colAdd = {};
    shape.cells.forEach(function (cell) {
      var row = ar + cell[1] - m.minR;
      var col = ac + cell[0] - m.minC;
      rowAdd[row] = (rowAdd[row] || 0) + 1;
      colAdd[col] = (colAdd[col] || 0) + 1;
    });
    var r, c, filled;
    for (r in rowAdd) {
      filled = 0;
      for (c = 0; c < GRID; c++) if (board[r][c]) filled++;
      if (filled + rowAdd[r] === GRID) return true;
    }
    for (c in colAdd) {
      filled = 0;
      for (r = 0; r < GRID; r++) if (board[r][c]) filled++;
      if (filled + colAdd[c] === GRID) return true;
    }
    return false;
  }

  function placeMeshes(shape, ac, ar, delayBase) {
    var m = shape.meta;
    shape.cells.forEach(function (cell, i) {
      var col = ac + cell[0] - m.minC;
      var row = ar + cell[1] - m.minR;
      var mesh = new THREE.Mesh(blockGeo, blockMaterial(shape.color));
      mesh.position.copy(cellWorldPos(col, row));
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      boardGroup.add(mesh);
      board[row][col] = { mesh: mesh };
      popIn(mesh, 0.2, (delayBase || 0) + i * 0.02, 1);
    });
  }

  function resolveLines() {
    var rows = [], cols = [], r, c;
    for (r = 0; r < GRID; r++) {
      var rowFull = true;
      for (c = 0; c < GRID; c++) if (!board[r][c]) { rowFull = false; break; }
      if (rowFull) rows.push(r);
    }
    for (c = 0; c < GRID; c++) {
      var colFull = true;
      for (r = 0; r < GRID; r++) if (!board[r][c]) { colFull = false; break; }
      if (colFull) cols.push(c);
    }
    var n = rows.length + cols.length;
    if (!n) return;

    addScore(PTS_LINE * n);
    SFX.clear(n);
    shake(0.32, 0.16);

    var cleared = {};
    rows.forEach(function (rr) {
      for (var cc = 0; cc < GRID; cc++) cleared[rr * GRID + cc] = true;
    });
    cols.forEach(function (cc) {
      for (var rr2 = 0; rr2 < GRID; rr2++) cleared[rr2 * GRID + cc] = true;
    });

    Object.keys(cleared).forEach(function (key) {
      var k = parseInt(key, 10);
      var rr = Math.floor(k / GRID), cc = k % GRID;
      var cell = board[rr][cc];
      board[rr][cc] = null;
      if (cell) clearCellAnim(cell.mesh);
    });
  }

  function clearCellAnim(mesh) {
    var colorHex = mesh.material.color.getHex();
    var mat = mesh.material.clone();
    mat.emissive = new THREE.Color(0xffffff);
    mat.emissiveIntensity = 1.4;
    mesh.material = mat;
    spawnBurst(mesh.position, colorHex);

    addAnim(0.3, function (k) {
      mat.emissiveIntensity = 1.4 * (1 - k);
      mesh.scale.setScalar(Math.max(0.001, 1 - k));
    }, function () {
      boardGroup.remove(mesh);
      mat.dispose();
    });
  }

  function refillTray() {
    for (var i = 0; i < 3; i++) {
      var shape = randomShape();
      var group = buildShapeGroup(shape, { slot: i });
      group.position.set(TRAY_SLOTS_X[i], 0, TRAY_Z);
      group.scale.setScalar(TRAY_SCALE);
      trayGroup.add(group);
      traySlots[i] = { shape: shape, group: group };
      popIn(group, 0.25, 0.07 * i, TRAY_SCALE);
    }
    SFX.spawn();
  }

  function preSeed() {
    for (var n = 0; n < PRESEED_COUNT; n++) {
      var shape = randomShape();
      var placed = false;
      for (var attempt = 0; attempt < 400 && !placed; attempt++) {
        var ac = randInt(0, GRID - shape.meta.w);
        var ar = randInt(0, GRID - shape.meta.h);
        if (!isPlaceable(shape, ac, ar)) continue;
        // Prefer spots that don't instantly complete a line.
        if (attempt < 350 && completesLine(shape, ac, ar)) continue;
        placeMeshes(shape, ac, ar, n * 0.09);
        placed = true;
      }
    }
  }

  function scheduleGameOver() {
    if (state !== 'playing') return;
    state = 'over';
    SFX.over();
    setTimeout(showGameOver, 900);
  }

  // ------------------------- Drag & drop ---------------------

  function setPointer(e) {
    var rect = renderer.domElement.getBoundingClientRect();
    pointerNDC.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    pointerNDC.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  }

  function tintGhost(valid) {
    var color = valid ? drag.shape.color : 0xff4757;
    drag.ghost.traverse(function (o) {
      if (!o.isMesh) return;
      o.material.color.setHex(color);
      o.material.emissive.setHex(color);
      o.material.opacity = valid ? 0.72 : 0.55;
    });
  }

  function updateDrag() {
    if (!drag) return;
    raycaster.setFromCamera(pointerNDC, camera);
    if (!raycaster.ray.intersectPlane(dragPlane, dragPoint)) return;

    var ud = drag.ghost.userData;
    // Anchor = grid cell of the shape's min-corner, centered on pointer.
    var ac = Math.round(dragPoint.x / CELL + GRID / 2 - ud.minC - (ud.w - 1) / 2);
    var ar = Math.round(dragPoint.z / CELL + GRID / 2 - ud.minR - (ud.h - 1) / 2);
    drag.ac = ac;
    drag.ar = ar;

    drag.ghost.position.x = (ac - ud.minC - GRID / 2 + ud.cw) * CELL;
    drag.ghost.position.z = (ar - ud.minR - GRID / 2 + ud.ch) * CELL;

    var valid = isPlaceable(drag.shape, ac, ar);
    if (valid !== drag.valid) {
      drag.valid = valid;
      tintGhost(valid);
    }
  }

  function startDrag(slot, e) {
    var entry = traySlots[slot];
    if (!entry) return;
    var ghost = buildShapeGroup(entry.shape, { ghost: true });
    ghost.position.set(TRAY_SLOTS_X[slot], 0.4, TRAY_Z);
    fxGroup.add(ghost);
    entry.group.visible = false;

    drag = { slot: slot, shape: entry.shape, ghost: ghost, valid: false, ac: 0, ar: 0 };
    setPointer(e);
    updateDrag();
    tintGhost(drag.valid);
    container.style.cursor = 'grabbing';
    SFX.pickup();
  }

  function restoreDrag() {
    if (!drag) return;
    var entry = traySlots[drag.slot];
    if (entry) entry.group.visible = true;
    discardGhost(drag.ghost);
    drag = null;
    container.style.cursor = 'default';
  }

  function placeShape() {
    var d = drag;
    var ghost = d.ghost;
    discardGhost(ghost);
    placeMeshes(d.shape, d.ac, d.ar, 0);
    addScore(PTS_BLOCK * d.shape.cells.length);
    SFX.place();
    traySlots[d.slot] = null;
    drag = null;
    container.style.cursor = 'default';
    hideHint();
    resolveLines();
    if (traySlots.every(function (s) { return s === null; })) refillTray();
    if (!anyMove()) scheduleGameOver();
  }

  function onPointerDown(e) {
    SFX.ensure();
    if (state !== 'playing' || drag) return;
    setPointer(e);
    raycaster.setFromCamera(pointerNDC, camera);
    var hits = raycaster.intersectObjects(trayGroup.children, true);
    for (var i = 0; i < hits.length; i++) {
      var slot = hits[i].object.userData.slot;
      if (slot !== undefined) {
        try { renderer.domElement.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        startDrag(slot, e);
        break;
      }
    }
  }

  function onPointerMove(e) {
    setPointer(e);
    if (drag) { updateDrag(); return; }
    if (state !== 'playing') return;

    raycaster.setFromCamera(pointerNDC, camera);
    var hits = raycaster.intersectObjects(trayGroup.children, true);
    var slot = -1;
    for (var i = 0; i < hits.length; i++) {
      var s = hits[i].object.userData.slot;
      if (s !== undefined) { slot = s; break; }
    }
    if (slot !== hoverSlot) {
      hoverSlot = slot;
      container.style.cursor = slot >= 0 ? 'grab' : 'default';
    }
  }

  function onPointerUp() {
    if (!drag) return;
    if (drag.valid) {
      placeShape();
    } else {
      // Dropped near the board but invalid → buzz. Dropped elsewhere → silent.
      var nearBoard = Math.abs(dragPoint.x) <= 5.6 && dragPoint.z >= -5.6 && dragPoint.z <= 5.6;
      if (nearBoard) SFX.invalid();
      restoreDrag();
    }
  }

  // --------------------------- UI ----------------------------

  function addScore(n) {
    score += n;
    scoreEl.textContent = score;
    scoreEl.classList.remove('pulse');
    void scoreEl.offsetWidth; // restart CSS animation
    scoreEl.classList.add('pulse');
  }

  function updateBestUI() {
    bestEl.textContent = bestScore();
  }

  function showHint() {
    hintEl.classList.remove('hidden');
    // Restart the fade animation
    hintEl.style.animation = 'none';
    void hintEl.offsetWidth;
    hintEl.style.animation = '';
  }

  function hideHint() {
    hintEl.classList.add('hidden');
  }

  function cssColor(hex) {
    return '#' + hex.toString(16).padStart(6, '0');
  }

  function buildLegend() {
    SHAPES.forEach(function (shape) {
      var item = document.createElement('div');
      item.className = 'legend-item';

      var grid = document.createElement('div');
      grid.className = 'legend-grid';
      grid.style.gridTemplateColumns = 'repeat(' + shape.meta.w + ', 11px)';

      var set = {};
      shape.cells.forEach(function (cell) { set[cell[0] + ',' + cell[1]] = true; });

      for (var r = 0; r < shape.meta.h; r++) {
        for (var c = 0; c < shape.meta.w; c++) {
          var cellEl = document.createElement('div');
          var on = set[(shape.meta.minC + c) + ',' + (shape.meta.minR + r)];
          cellEl.className = 'legend-cell' + (on ? '' : ' off');
          if (on) cellEl.style.background = cssColor(shape.color);
          grid.appendChild(cellEl);
        }
      }

      var name = document.createElement('div');
      name.className = 'legend-name';
      name.textContent = shape.label;

      item.appendChild(grid);
      item.appendChild(name);
      legendEl.appendChild(item);
    });
  }

  function renderScores(el, highlightTs) {
    var scores = loadScores().slice(0, 8);
    el.innerHTML = '';
    if (!scores.length) {
      var li = document.createElement('li');
      li.className = 'empty';
      li.textContent = 'No scores yet — be the first!';
      el.appendChild(li);
      return;
    }
    scores.forEach(function (s, i) {
      var li = document.createElement('li');
      if (s.ts === highlightTs) li.classList.add('me');
      var rank = document.createElement('span');
      rank.className = 'rank';
      rank.textContent = i + 1;
      var name = document.createElement('span');
      name.className = 'name';
      name.textContent = s.name;
      var pts = document.createElement('span');
      pts.className = 'pts';
      pts.textContent = s.score;
      li.appendChild(rank); li.appendChild(name); li.appendChild(pts);
      el.appendChild(li);
    });
  }

  function showGameOver() {
    finalScoreEl.textContent = score;
    renderScores(overScoresEl);
    nameInput.value = loadJSON(LS_NAME, '') || '';
    scoreFormEl.classList.remove('hidden');
    savedMsgEl.classList.add('hidden');
    overEl.classList.remove('hidden');
  }

  function onSaveScore() {
    if (scoreFormEl.classList.contains('hidden')) return;
    var name = (nameInput.value.trim() || 'GEORGE').toUpperCase().slice(0, 16);
    saveJSON(LS_NAME, name);
    var entry = saveScore(name, score);
    renderScores(overScoresEl, entry.ts);
    renderScores(menuScoresEl);
    scoreFormEl.classList.add('hidden');
    savedMsgEl.classList.remove('hidden');
    updateBestUI();
    SFX.save();
  }

  function startGame() {
    // Cancel any in-flight drag / animations / particles
    if (drag) restoreDrag();
    anims.length = 0;
    particles.forEach(function (p) {
      fxGroup.remove(p.mesh);
      p.mesh.material.dispose();
    });
    particles.length = 0;
    if (shakeDur > 0) {
      shakeDur = 0;
      camera.position.copy(baseCamPos);
      camera.lookAt(camTarget);
    }

    while (boardGroup.children.length) boardGroup.remove(boardGroup.children[0]);
    while (trayGroup.children.length) trayGroup.remove(trayGroup.children[0]);

    board = [];
    for (var r = 0; r < GRID; r++) {
      board.push([]);
      for (var c = 0; c < GRID; c++) board[r].push(null);
    }
    traySlots = [null, null, null];
    hoverSlot = -1;
    score = 0;
    scoreEl.textContent = '0';
    updateBestUI();

    preSeed();
    refillTray();

    state = 'playing';
    if (!anyMove()) scheduleGameOver(); // practically never, but be safe
    menuEl.classList.add('hidden');
    overEl.classList.add('hidden');
    hudEl.classList.remove('hidden');
    showHint();
    SFX.ensure();
    SFX.spawn();
  }

  // ------------------------ Main loop ------------------------

  var clock = null;

  function animate() {
    requestAnimationFrame(animate);
    var dt = Math.min(clock.getDelta(), 0.05);
    elapsed += dt;

    // Animations
    for (var i = anims.length - 1; i >= 0; i--) {
      var a = anims[i];
      a.t += dt;
      if (a.t < a.delay) continue;
      var k = Math.min(1, (a.t - a.delay) / a.dur);
      a.update(k);
      if (k >= 1) {
        if (a.done) a.done();
        anims.splice(i, 1);
      }
    }

    // Particles
    for (var j = particles.length - 1; j >= 0; j--) {
      var p = particles[j];
      p.t += dt;
      var pk = p.t / p.dur;
      if (pk >= 1) {
        fxGroup.remove(p.mesh);
        p.mesh.material.dispose();
        particles.splice(j, 1);
        continue;
      }
      p.vel.y -= 20 * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.rotation.x += p.rot.x * dt;
      p.mesh.rotation.y += p.rot.y * dt;
      p.mesh.scale.setScalar(Math.max(0.001, 1 - pk));
      p.mesh.material.opacity = 1 - pk * pk;
    }

    // Tray hover lift
    traySlots.forEach(function (s, idx) {
      if (!s) return;
      var targetY = (hoverSlot === idx && !drag) ? 0.22 : 0;
      s.group.position.y += (targetY - s.group.position.y) * Math.min(1, dt * 12);
    });

    // Drag ghost bob
    if (drag) {
      drag.ghost.position.y = 0.32 + Math.sin(elapsed * 3.2) * 0.05;
    }

    // Camera shake
    if (shakeDur > 0) {
      shakeTime += dt;
      var sk = 1 - shakeTime / shakeDur;
      if (sk <= 0) {
        shakeDur = 0;
        camera.position.copy(baseCamPos);
        camera.lookAt(camTarget);
      } else {
        camera.position.copy(baseCamPos);
        camera.position.x += (Math.random() * 2 - 1) * shakeAmp * sk;
        camera.position.y += (Math.random() * 2 - 1) * shakeAmp * sk * 0.7;
        camera.lookAt(camTarget);
      }
    }

    renderer.render(scene, camera);
  }

  function onResize() {
    renderer.setSize(window.innerWidth, window.innerHeight);
    camera.aspect = window.innerWidth / window.innerHeight;
    fitCamera();
  }

  // -------------------------- Boot ---------------------------

  function bindUI() {
    btnStart.addEventListener('click', function () { SFX.ensure(); startGame(); });
    btnAgain.addEventListener('click', function () { SFX.ensure(); startGame(); });
    btnNew.addEventListener('click', function () { SFX.ensure(); startGame(); });
    btnSave.addEventListener('click', onSaveScore);
    nameInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') onSaveScore();
    });
    btnMute.addEventListener('click', function () {
      SFX.muted = !SFX.muted;
      saveJSON(LS_MUTE, SFX.muted);
      btnMute.textContent = SFX.muted ? '🔇' : '🔊';
    });
    btnMute.textContent = SFX.muted ? '🔇' : '🔊';

    var canvas = renderer.domElement;
    canvas.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', function () { restoreDrag(); });
    window.addEventListener('blur', function () { restoreDrag(); });
    canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    window.addEventListener('resize', onResize);
  }

  function boot() {
    try {
      initThree();
    } catch (e) {
      container.innerHTML = '<p style="padding:40px;text-align:center">WebGL is not available in this browser.</p>';
      return;
    }
    buildLegend();
    renderScores(menuScoresEl);
    updateBestUI();
    bindUI();
    clock = new THREE.Clock();
    animate();
  }

  // Minimal debug hooks (used by the automated smoke test; harmless in prod).
  window.__george = {
    project: function (x, y, z) {
      var v = new THREE.Vector3(x, y, z).project(camera);
      var rect = renderer.domElement.getBoundingClientRect();
      return {
        x: rect.left + (v.x + 1) / 2 * rect.width,
        y: rect.top + (1 - v.y) / 2 * rect.height
      };
    },
    // Screen position of a point guaranteed to be ON a tray mesh (not the
    // group origin, which can fall in a gap between cells).
    slotPos: function (i) {
      var entry = traySlots[i];
      if (!entry) return this.project(TRAY_SLOTS_X[i], 0.4, TRAY_Z);
      var mesh = null;
      entry.group.traverse(function (o) { if (!mesh && o.isMesh) mesh = o; });
      if (!mesh) return this.project(TRAY_SLOTS_X[i], 0.4, TRAY_Z);
      var wp = new THREE.Vector3();
      mesh.getWorldPosition(wp);
      wp.y += 0.2; // aim at the top face center
      return this.project(wp.x, wp.y, wp.z);
    },
    cellPos: function (col, row) {
      var p = cellWorldPos(col, row);
      return this.project(p.x, p.y, p.z);
    },
    getState: function () {
      var filled = 0;
      board.forEach(function (row) { row.forEach(function (cell) { if (cell) filled++; }); });
      return {
        state: state,
        score: score,
        filled: filled,
        tray: traySlots.map(function (s) { return s ? s.shape.id : null; }),
        dragging: !!drag
      };
    },
    startGame: startGame,

    // -- test helpers (not used by normal gameplay) --
    debugSetTray: function (ids) {
      while (trayGroup.children.length) trayGroup.remove(trayGroup.children[0]);
      traySlots = [null, null, null];
      ids.forEach(function (id, i) {
        if (i > 2) return;
        var shape = null;
        SHAPES.forEach(function (s) { if (s.id === id) shape = s; });
        if (!shape) return;
        var group = buildShapeGroup(shape, { slot: i });
        group.position.set(TRAY_SLOTS_X[i], 0, TRAY_Z);
        group.scale.setScalar(TRAY_SCALE);
        trayGroup.add(group);
        traySlots[i] = { shape: shape, group: group };
      });
    },
    debugClearBoard: function () {
      for (var r = 0; r < GRID; r++) {
        for (var c = 0; c < GRID; c++) {
          if (board[r][c]) {
            boardGroup.remove(board[r][c].mesh);
            board[r][c] = null;
          }
        }
      }
    },
    debugFillCells: function (cells) {
      cells.forEach(function (cr) {
        var c = cr[0], r = cr[1];
        if (board[r][c]) return;
        var mesh = new THREE.Mesh(blockGeo, blockMaterial(0x556688));
        mesh.position.copy(cellWorldPos(c, r));
        mesh.castShadow = true;
        boardGroup.add(mesh);
        board[r][c] = { mesh: mesh };
      });
    },
    debugFindSpot: function (id) {
      var shape = null;
      SHAPES.forEach(function (s) { if (s.id === id) shape = s; });
      if (!shape) return null;
      // Prefer a spot that does NOT complete a line (keeps deterministic
      // tests predictable); fall back to any placeable spot.
      var fallback = null;
      for (var ac = 0; ac <= GRID - shape.meta.w; ac++) {
        for (var ar = 0; ar <= GRID - shape.meta.h; ar++) {
          if (!isPlaceable(shape, ac, ar)) continue;
          var spot = {
            ac: ac, ar: ar, cells: shape.cells.length,
            minC: shape.meta.minC, minR: shape.meta.minR,
            w: shape.meta.w, h: shape.meta.h
          };
          if (!fallback) fallback = spot;
          var occ = [];
          for (var r = 0; r < GRID; r++) {
            for (var c = 0; c < GRID; c++) occ.push(board[r][c] !== null);
          }
          shape.cells.forEach(function (cell) {
            occ[(ar + cell[1]) * GRID + (ac + cell[0])] = true;
          });
          var clears = false;
          for (var rr = 0; rr < GRID && !clears; rr++) {
            var full = true;
            for (var cc = 0; cc < GRID; cc++) if (!occ[rr * GRID + cc]) { full = false; break; }
            if (full) clears = true;
          }
          for (var ccc = 0; ccc < GRID && !clears; ccc++) {
            var fullC = true;
            for (var rrr = 0; rrr < GRID; rrr++) if (!occ[rrr * GRID + ccc]) { fullC = false; break; }
            if (fullC) clears = true;
          }
          if (!clears) return spot;
        }
      }
      return fallback;
    },
    debugGameOver: scheduleGameOver
  };

  boot();
})();