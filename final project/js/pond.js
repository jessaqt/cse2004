(() => {
  'use strict';
  const DPR = Math.min(window.devicePixelRatio || 1, 1.5);
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const out = document.getElementById('pond');
  const scene = document.createElement('canvas'); const sc = scene.getContext('2d');
  const bed = document.createElement('canvas'); const bc = bed.getContext('2d');
  let W = 0, H = 0, PW = 0, PH = 0, S = 1, T = 0;

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const wrap = a => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };
  function rng(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

  /* ---------- WebGL ripple pass ---------- */
  let gl = null, prog, tex, uni = {};
  const MAXR = 24;
  const forceFlat = new URLSearchParams(location.search).has('flat'); // add ?flat to the URL to preview the 2D fallback
  for (const kind of forceFlat ? [] : ['webgl', 'experimental-webgl']) {
    try { gl = out.getContext(kind, { antialias: false, alpha: false }); } catch (e) { gl = null; }
    if (gl) break;
  }
  if (!gl) console.warn('Rooted: WebGL is not available in this browser/view (hardware acceleration may be off), so the water uses the flat 2D fallback.');
  let ctx2d = null;
  if (gl) {
    const vs = 'attribute vec2 a;varying vec2 v;void main(){v=a*.5+.5;gl_Position=vec4(a,0.,1.);}';
    const fs = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v;
uniform sampler2D tex;
uniform vec2 css;
uniform float time;
uniform float un;
uniform vec4 rp[${MAXR}];
float height(vec2 p){
  float h = 0.0;
  for (int i = 0; i < ${MAXR}; i++) {
    if (float(i) >= un) break;
    vec4 r = rp[i];
    vec2 dv = p - r.xy + vec2(0.001);
    float ang = atan(dv.y, dv.x);
    float len = length(dv);
    float calm = smoothstep(0.0, 90.0, len);
    float d = len + calm * (3.0 * sin(ang * 3.0 + r.z * 0.5 + r.x) + 2.0 * sin(ang * 5.0 - r.z * 0.3 - r.y * 0.1));
    float x = r.z * 115.0 - d;
    if (x > -90.0) {
      float env = exp(-max(x, 0.0) / 85.0) * smoothstep(-90.0, 30.0, x);
      float wv = sin(x * 0.07) + 0.12 * sin(x * 0.13 + 1.0);
      h += wv * env * calm * smoothstep(0.0, 0.3, r.z) * r.w * exp(-r.z * 0.9) / (1.0 + d * 0.011);
    }
  }
  h += 0.05 * sin(p.x * 0.045 + time * 0.9 + sin(p.y * 0.03 + time * 0.5) * 1.5);
  h += 0.04 * sin(p.y * 0.05 - time * 0.7 + sin(p.x * 0.025) * 2.0);
  return h;
}
void main(){
  vec2 p = vec2(v.x * css.x, (1.0 - v.y) * css.y);
  float h = height(p);
  float e = 1.5;
  float gx = (height(p + vec2(e, 0.0)) - h) / e;
  float gy = (height(p + vec2(0.0, e)) - h) / e;
  vec2 off = vec2(gx, -gy) * 110.0 / css;
  vec3 col;
  col.r = texture2D(tex, v + off * 1.06).r;
  col.g = texture2D(tex, v + off).g;
  col.b = texture2D(tex, v + off * 0.94).b;
  vec2 q = p * 0.011;
  float a = sin(q.x * 3.0 + time * 0.45 + sin(q.y * 2.0 + time * 0.3) * 2.0);
  float b = sin(q.y * 3.0 - time * 0.4 + sin(q.x * 2.5 - time * 0.25) * 2.0);
  float cs = pow(max(0.0, 1.0 - abs(a * b) * 1.6), 4.0);
  col += vec3(0.25, 0.6, 0.6) * cs * 0.05;
  vec3 n = normalize(vec3(-gx * 8.0, -gy * 8.0, 1.0));
  vec3 L = normalize(vec3(-0.4, 0.5, 0.75));
  float shade = dot(n, L) - L.z;
  col *= 1.0 + shade * 3.2;
  float spec = max(pow(max(dot(n, normalize(vec3(-0.3, 0.4, 0.85))), 0.0), 24.0) - 0.03, 0.0);
  float glint = pow(max(dot(n, normalize(vec3(-0.3, 0.4, 0.85))), 0.0), 90.0);
  col += vec3(0.6, 0.85, 0.95) * spec * 0.9 + vec3(0.95, 1.0, 1.0) * glint * 1.1;
  col += h * 0.04;
  vec2 c = v - 0.5;
  col *= 1.0 - dot(c, c) * 0.75;
  gl_FragColor = vec4(col, 1.0);
}`;
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    try {
      prog = gl.createProgram();
      gl.attachShader(prog, sh(gl.VERTEX_SHADER, vs));
      gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, fs));
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('link');
      gl.useProgram(prog);
      const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      const loc = gl.getAttribLocation(prog, 'a'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      ['tex', 'css', 'time', 'un', 'rp'].forEach(n => uni[n] = gl.getUniformLocation(prog, n));
      gl.uniform1i(uni.tex, 0);
    } catch (e) { console.warn('WebGL ripple pass unavailable, using 2D fallback', e); gl = null; }
  }
  if (!gl) ctx2d = out.getContext('2d');

  /* ---------- ripples ---------- */
  let ripples = [];
  function addRipple(x, y, amp) {
    ripples.push({ x, y, t: T, amp });
    if (ripples.length > MAXR) ripples.shift();
  }

  /* ---------- painterly pond bed ---------- */
  function buildBed() {
    bed.width = PW; bed.height = PH;
    const c = bc; c.setTransform(DPR, 0, 0, DPR, 0, 0);
    const r = rng(7), K = Math.max(W, H) / 1200;
    let g = c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#0f4260'); g.addColorStop(.5, '#0a2c47'); g.addColorStop(1, '#0e4658');
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    const pal = ['28,112,128', '15,76,107', '42,138,134', '18,58,94', '29,92,79', '74,63,107', '12,40,70', '60,150,140'];
    for (let i = 0; i < 72; i++) {
      const x = r() * W, y = r() * H, rad = (120 + r() * 260) * K, col = pal[Math.floor(r() * pal.length)], a = .08 + r() * .15;
      const rg = c.createRadialGradient(x, y, 0, x, y, rad);
      rg.addColorStop(0, `rgba(${col},${a})`); rg.addColorStop(1, `rgba(${col},0)`);
      c.fillStyle = rg; c.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
    const cg = c.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, Math.max(W, H) * .5);
    cg.addColorStop(0, 'rgba(3,20,42,.5)'); cg.addColorStop(1, 'rgba(3,20,42,0)');
    c.fillStyle = cg; c.fillRect(0, 0, W, H);
    [[0, 0], [W, 0], [0, H], [W, H]].forEach(([x, y]) => {
      const rad = Math.max(W, H) * .4, rg = c.createRadialGradient(x, y, 0, x, y, rad);
      rg.addColorStop(0, 'rgba(96,74,128,.22)'); rg.addColorStop(1, 'rgba(96,74,128,0)');
      c.fillStyle = rg; c.fillRect(0, 0, W, H);
    });
    c.lineCap = 'round';
    for (let i = 0; i < 950; i++) {
      const x = r() * W, y = r() * H, len = (18 + r() * 60) * K, ang = -.5 + r() * .6, lw = (3 + r() * 9) * K, a = .03 + r() * .05;
      c.strokeStyle = r() < .5 ? `rgba(120,205,205,${a})` : `rgba(4,24,48,${a * 1.3})`;
      c.lineWidth = lw; c.beginPath(); c.moveTo(x, y);
      c.quadraticCurveTo(x + Math.cos(ang) * len * .5, y + Math.sin(ang) * len * .5 - len * .2, x + Math.cos(ang) * len, y + Math.sin(ang) * len);
      c.stroke();
    }
    for (let i = 0; i < 150; i++) {
      c.fillStyle = `rgba(210,240,255,${.15 + r() * .45})`;
      c.beginPath(); c.arc(r() * W, r() * H, .5 + r() * .9, 0, 7); c.fill();
    }
  }

  /* ---------- lily pads & lotus flowers ---------- */
  const PADPAL = [
    ['#b8e068', '#7cc046', '#4a9a3a'], ['#9ad25c', '#5fae44', '#35813a'], ['#7cbf55', '#47993f', '#2a6a38'],
    ['#5a9f48', '#3a7d3e', '#245a38'], ['#c3d65a', '#8fb946', '#5a9a3c'], ['#8fd070', '#5cae58', '#2f7c46']
  ];
  const shadowSprite = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
    const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(0,12,26,.7)'); g.addColorStop(.6, 'rgba(0,12,26,.45)'); g.addColorStop(1, 'rgba(0,12,26,0)');
    x.fillStyle = g; x.fillRect(0, 0, 128, 128); return c;
  })();

  function makePadSprite(R, seed) {
    const r = rng(seed), size = Math.ceil(R * 2.15);
    const cv = document.createElement('canvas'); cv.width = cv.height = Math.max(2, Math.ceil(size * DPR));
    const c = cv.getContext('2d'); c.scale(DPR, DPR); c.translate(size / 2, size / 2);
    const notch = .16 + r() * .14, ph = r() * 6.28, pal = PADPAL[Math.floor(r() * PADPAL.length)];
    const path = k => {
      c.beginPath(); c.moveTo(0, 0);
      for (let i = 0; i <= 64; i++) {
        const a = notch + (Math.PI * 2 - notch * 2) * i / 64, rr = R * k * (1 + .022 * Math.sin(a * 6 + ph) + .012 * Math.sin(a * 11 + ph * 2));
        c.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
      }
      c.closePath();
    };
    const g = c.createRadialGradient(-R * .3, -R * .3, R * .05, 0, 0, R * 1.05);
    g.addColorStop(0, pal[0]); g.addColorStop(.55, pal[1]); g.addColorStop(1, pal[2]);
    path(1); c.fillStyle = g; c.fill();
    c.save(); path(1); c.clip();
    c.strokeStyle = 'rgba(235,255,200,.17)'; c.lineWidth = Math.max(.8, R * .012);
    for (let k = 0; k < 16; k++) {
      const a = notch + (Math.PI * 2 - notch * 2) * (k + .5) / 16;
      c.beginPath(); c.moveTo(0, 0);
      c.quadraticCurveTo(Math.cos(a + .08) * R * .5, Math.sin(a + .08) * R * .5, Math.cos(a) * R, Math.sin(a) * R); c.stroke();
    }
    const g2 = c.createRadialGradient(-R * .35, -R * .4, 0, -R * .35, -R * .4, R * .7);
    g2.addColorStop(0, 'rgba(255,255,255,.24)'); g2.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g2; c.fillRect(-R, -R, R * 2, R * 2);
    c.restore();
    path(.965); c.strokeStyle = 'rgba(255,255,255,.09)'; c.lineWidth = 1; c.stroke();
    path(1); c.strokeStyle = 'rgba(14,60,40,.55)'; c.lineWidth = 1.3; c.stroke();
    for (let i = 0; i < 2 && R > 24; i++) {
      const a = r() * 6.28, d = R * (.2 + r() * .55), x = Math.cos(a) * d, y = Math.sin(a) * d, rad = 1.4 + r() * 2;
      c.fillStyle = 'rgba(255,255,255,.3)'; c.beginPath(); c.arc(x, y, rad, 0, 7); c.fill();
      c.fillStyle = 'rgba(255,255,255,.85)'; c.beginPath(); c.arc(x - rad * .3, y - rad * .3, rad * .35, 0, 7); c.fill();
    }
    return { cv, size };
  }

  function makeFlowerSprite(R, seed) {
    const r = rng(seed), size = Math.ceil(R * 2.4);
    const cv = document.createElement('canvas'); cv.width = cv.height = Math.ceil(size * DPR);
    const c = cv.getContext('2d'); c.scale(DPR, DPR); c.translate(size / 2, size / 2);
    const layers = [
      { n: 9, len: 1, wid: .36, off: 0, c0: '#f1a0bd', c1: '#fff3f6' },
      { n: 8, len: .8, wid: .36, off: Math.PI / 8, c0: '#ec84aa', c1: '#fbd3e0' },
      { n: 6, len: .56, wid: .38, off: .2, c0: '#e46a98', c1: '#f8bcd0' }
    ];
    layers.forEach(L => {
      for (let i = 0; i < L.n; i++) {
        c.save(); c.rotate(L.off + i * Math.PI * 2 / L.n + (r() - .5) * .12);
        const len = R * L.len * (.94 + r() * .1), w = R * L.wid;
        const g = c.createLinearGradient(0, 0, 0, -len); g.addColorStop(0, L.c0); g.addColorStop(1, L.c1);
        c.beginPath(); c.moveTo(0, 0);
        c.bezierCurveTo(w, -len * .3, w * .8, -len * .85, 0, -len);
        c.bezierCurveTo(-w * .8, -len * .85, -w, -len * .3, 0, 0);
        c.fillStyle = g; c.fill();
        c.strokeStyle = 'rgba(170,60,105,.38)'; c.lineWidth = .8; c.stroke();
        c.strokeStyle = 'rgba(255,255,255,.3)'; c.beginPath(); c.moveTo(0, -len * .15); c.lineTo(0, -len * .8); c.stroke();
        c.restore();
      }
    });
    const cg = c.createRadialGradient(0, 0, 0, 0, 0, R * .22);
    cg.addColorStop(0, '#fff1a8'); cg.addColorStop(1, '#e8a93a');
    c.fillStyle = cg; c.beginPath(); c.arc(0, 0, R * .2, 0, 7); c.fill();
    c.fillStyle = '#f6c445';
    for (let i = 0; i < 16; i++) { const a = i / 16 * 6.28, d = R * (.12 + (i % 2) * .06); c.beginPath(); c.arc(Math.cos(a) * d, Math.sin(a) * d, R * .035, 0, 7); c.fill(); }
    return { cv, size };
  }

  let pads = [];
  function layoutPads() {
    const r = rng(42); pads = [];
    const add = (x, y, R) => {
      const seed = Math.floor(r() * 1e6);
      pads.push({ bx: x, by: y, r: R, rot: r() * 6.28, rotV: (r() - .5) * .03, ox: 0, oy: 0, vx: 0, vy: 0, vr: 0, ph: r() * 6.28, sprite: makePadSprite(R, seed), flower: null });
    };
    [[.01, .03, 112], [.99, .01, 118], [.0, .98, 100], [1.01, .98, 124], [.52, -.02, 70]].forEach(([nx, ny, R]) => add(nx * W, ny * H, R * S));
    const target = Math.round(clamp(W * H / 15000, 14, 64));
    let tries = 0;
    while (pads.length < target && tries++ < 5000) {
      const x = r() * (W + 120) - 60, y = r() * (H + 120) - 60;
      const nx = (x / W - .5) * 2, ny = (y / H - .5) * 2, d = Math.hypot(nx, ny * .9);
      if (r() > (d < .55 ? 0 : Math.min(1, (d - .55) / .45))) continue;
      const R = (15 + Math.pow(r(), 1.8) * 66) * S;
      if (pads.some(p => Math.hypot(p.bx - x, p.by - y) < (p.r + R) * .8)) continue;
      add(x, y, R);
    }
    const cand = pads.filter(p => p.r > 28 * S && p.r < 80 * S && p.bx > 10 && p.bx < W - 10 && p.by > 10 && p.by < H - 10);
    const want = Math.min(cand.length, W < 600 ? 4 : 8);
    for (let i = 0; i < want; i++) {
      const p = cand.splice(Math.floor(r() * cand.length), 1)[0], fr = (19 + r() * 12) * S, a = r() * 6.28, d = p.r * .32;
      p.flower = { r: fr, dx: Math.cos(a) * d, dy: Math.sin(a) * d, rot: r() * 6.28, ph: r() * 6.28, sprite: makeFlowerSprite(fr, Math.floor(r() * 1e6)) };
    }
  }

  /* ---------- koi ---------- */
  const KOI = [
    { base: '#f4efe6', pc: ['#e2402a', '#e2402a', '#f07a2c'], n: 4, fin: '250,240,230', tancho: .5 },
    { base: '#ec6a2c', pc: ['#f6efe4', '#d9381f'], n: 3, fin: '244,130,70' },
    { base: '#e7b13c', pc: ['#f2d27a', '#d98f2a'], n: 3, fin: '242,205,110' },
    { base: '#1d2531', pc: ['#e2402a', '#f4efe6'], n: 4, fin: '200,90,70' },
    { base: '#f4efe6', pc: ['#e2402a', '#1d2531'], n: 5, fin: '250,240,230', tancho: .3 },
    { base: '#d93f27', pc: ['#f4efe6'], n: 3, fin: '232,110,80' },
    { base: '#f4efe6', pc: ['#e2402a'], n: 2, fin: '250,240,230', tancho: .8 }
  ];
  const SEG = 12;
  let fish = [];
  function makeFish(i, n) {
    const za = i / n * Math.PI * 2 + Math.random() * .5, type = KOI[i % KOI.length], f = {
      zone: za, type, L: (135 + Math.random() * 50) * clamp(S, .75, 1.4), x: W / 2 + Math.cos(za) * W * .34, y: H / 2 + Math.sin(za) * H * .34,
      a: Math.random() * 6.28, speed: 30, cruise: (34 + Math.random() * 26), flee: 0, fleeSpeed: 0,
      tx: 0, ty: 0, timer: 0, wph: Math.random() * 6.28, amp: 0, ph0: Math.random() * 6.28, rise: 5 + Math.random() * 12,
      spine: [], patches: [], geo: null
    };
    for (let k = 0; k < type.n; k++) f.patches.push({ t: .12 + Math.random() * .72, off: (Math.random() - .5) * .9, rx: .06 + Math.random() * .11, ry: .4 + Math.random() * .6, col: type.pc[Math.floor(Math.random() * type.pc.length)], ang: (Math.random() - .5) * .5 });
    if (type.tancho && Math.random() < type.tancho) f.patches.push({ t: .1, off: 0, rx: .05, ry: .65, col: '#e2402a', ang: 0 });
    const seg = f.L * .8 / SEG;
    for (let k = 0; k <= SEG; k++) f.spine.push({ x: f.x - Math.cos(f.a) * seg * k, y: f.y - Math.sin(f.a) * seg * k });
    pickTarget(f); return f;
  }
  function pickTarget(f) {
    const m = 60 * S;
    for (let k = 0; k < 8; k++) {
      if (Math.random() < .75) {
        const a = f.zone + (Math.random() - .5) * 1.5, rr = .3 + Math.random() * .16;
        f.tx = W / 2 + Math.cos(a) * W * rr * 1.15; f.ty = H / 2 + Math.sin(a) * H * rr * 1.15;
      } else { f.tx = m + Math.random() * (W - 2 * m); f.ty = m + Math.random() * (H - 2 * m); }
      f.tx = clamp(f.tx, m, W - m); f.ty = clamp(f.ty, m, H - m);
      if (Math.hypot(f.tx - f.x, f.ty - f.y) > 200 * S) break;
    }
    f.timer = 5 + Math.random() * 7;
  }
  function initFish() { fish = []; const n = Math.round(clamp(W * H / 230000, 3, 5)); for (let i = 0; i < n; i++) fish.push(makeFish(i, n)); }

  function updateFish(f, dt) {
    f.timer -= dt; if (f.flee > 0) f.flee -= dt;
    if (Math.hypot(f.tx - f.x, f.ty - f.y) < 50 * S || f.timer <= 0) pickTarget(f);
    let vx = f.tx - f.x, vy = f.ty - f.y; const vl = Math.hypot(vx, vy) || 1; vx /= vl; vy /= vl;
    if (f.flee <= 0) for (const o of fish) {
      if (o === f) continue;
      const ex = f.x - o.x, ey = f.y - o.y, ed = Math.hypot(ex, ey), lim = f.L * 2.2;
      if (ed < lim && ed > 0) { const k = (1 - ed / lim) * 2.2; vx += ex / ed * k; vy += ey / ed * k; }
    }
    const diff = wrap(Math.atan2(vy, vx) - f.a), turn = (f.flee > 0 ? 3.2 : .95) * dt;
    f.a += clamp(diff, -turn, turn);
    const ts = (f.flee > 0 ? f.fleeSpeed : f.cruise * (.85 + .3 * Math.sin(T * .3 + f.ph0))) * S * (reduce ? .6 : 1);
    f.speed += (ts - f.speed) * Math.min(1, dt * (f.flee > 0 ? 6 : 1.5));
    f.x = clamp(f.x + Math.cos(f.a) * f.speed * dt, -30, W + 30);
    f.y = clamp(f.y + Math.sin(f.a) * f.speed * dt, -30, H + 30);
    f.wph += dt * (3.5 + f.speed / (S * 13));
    f.amp = f.L * (.03 + .05 * Math.min(1, f.speed / (120 * S)));
    const sp = f.spine, seg = f.L * .8 / SEG; sp[0].x = f.x; sp[0].y = f.y;
    for (let i = 1; i <= SEG; i++) {
      let dx = sp[i].x - sp[i - 1].x, dy = sp[i].y - sp[i - 1].y, d = Math.hypot(dx, dy) || 1;
      sp[i].x = sp[i - 1].x + dx / d * seg; sp[i].y = sp[i - 1].y + dy / d * seg;
    }
    f.rise -= dt;
    if (f.rise <= 0 && !reduce) { addRipple(f.x + Math.cos(f.a) * f.L * .2, f.y + Math.sin(f.a) * f.L * .2, .32); f.rise = 7 + Math.random() * 10; }
    buildGeo(f);
  }

  function buildGeo(f) {
    const sp = f.spine, N = SEG, q = [], nor = [], tan = [], Wmax = f.L * .125;
    for (let i = 0; i <= N; i++) {
      const a = sp[Math.max(i - 1, 0)], b = sp[Math.min(i + 1, N)];
      let fx = a.x - b.x, fy = a.y - b.y, d = Math.hypot(fx, fy) || 1; fx /= d; fy /= d;
      const o = Math.sin(f.wph - i * .5) * f.amp * (.1 + .9 * Math.pow(i / N, 1.3));
      q.push({ x: sp[i].x - fy * o, y: sp[i].y + fx * o });
    }
    const wid = [];
    for (let i = 0; i <= N; i++) {
      const a = q[Math.max(i - 1, 0)], b = q[Math.min(i + 1, N)];
      let fx = a.x - b.x, fy = a.y - b.y, d = Math.hypot(fx, fy) || 1; fx /= d; fy /= d;
      tan.push({ x: fx, y: fy }); nor.push({ x: -fy, y: fx });
      const t = i / N; wid.push(Wmax * Math.max(.09, Math.pow(Math.sin(Math.PI * (.1 + .9 * Math.pow(t, .8))), .75)));
    }
    const Lp = q.map((p, i) => ({ x: p.x + nor[i].x * wid[i], y: p.y + nor[i].y * wid[i] }));
    const Rp = q.map((p, i) => ({ x: p.x - nor[i].x * wid[i], y: p.y - nor[i].y * wid[i] }));
    f.geo = { q, nor, tan, wid, Lp, Rp, nose: { x: q[0].x + tan[0].x * wid[0] * 1.1, y: q[0].y + tan[0].y * wid[0] * 1.1 }, Wmax };
  }

  function bodyPath(c, g) {
    const { Lp, Rp, nose } = g, N = SEG;
    c.beginPath(); c.moveTo(Lp[0].x, Lp[0].y);
    for (let i = 1; i < N; i++) c.quadraticCurveTo(Lp[i].x, Lp[i].y, (Lp[i].x + Lp[i + 1].x) / 2, (Lp[i].y + Lp[i + 1].y) / 2);
    c.lineTo(Lp[N].x, Lp[N].y); c.lineTo(Rp[N].x, Rp[N].y);
    for (let i = N - 1; i >= 1; i--) c.quadraticCurveTo(Rp[i].x, Rp[i].y, (Rp[i].x + Rp[i - 1].x) / 2, (Rp[i].y + Rp[i - 1].y) / 2);
    c.lineTo(Rp[0].x, Rp[0].y); c.quadraticCurveTo(nose.x, nose.y, Lp[0].x, Lp[0].y); c.closePath();
  }

  function drawFish(c, f) {
    const g = f.geo, { q, nor, tan, wid } = g, N = SEG, rgb = f.type.fin;
    // tail fin
    {
      let tdx = q[N].x - q[N - 2].x, tdy = q[N].y - q[N - 2].y, d = Math.hypot(tdx, tdy) || 1; tdx /= d; tdy /= d;
      const sw = Math.sin(f.wph - N * .5 - .9) * .45, cs = Math.cos(sw), sn = Math.sin(sw);
      const dx = tdx * cs - tdy * sn, dy = tdx * sn + tdy * cs, px = -dy, py = dx, b = q[N], Lt = f.L * .34, ws = f.L * .2, hw = wid[N] * .6;
      const P = (a, s) => [b.x + dx * Lt * a + px * ws * s, b.y + dy * Lt * a + py * ws * s];
      const tipA = P(1, 1), tipB = P(1, -.9), notch = P(.58, 0), c1 = P(.55, 1), c2 = P(.8, .2), c3 = P(.8, -.2), c4 = P(.55, -.9);
      const gr = c.createLinearGradient(b.x, b.y, b.x + dx * Lt, b.y + dy * Lt);
      gr.addColorStop(0, `rgba(${rgb},.9)`); gr.addColorStop(1, `rgba(${rgb},.28)`);
      c.beginPath(); c.moveTo(b.x + px * hw, b.y + py * hw);
      c.quadraticCurveTo(c1[0], c1[1], tipA[0], tipA[1]);
      c.quadraticCurveTo(c2[0], c2[1], notch[0], notch[1]);
      c.quadraticCurveTo(c3[0], c3[1], tipB[0], tipB[1]);
      c.quadraticCurveTo(c4[0], c4[1], b.x - px * hw, b.y - py * hw);
      c.closePath(); c.fillStyle = gr; c.fill();
      c.strokeStyle = 'rgba(255,255,255,.22)'; c.lineWidth = .7;
      for (let k = -2; k <= 2; k++) { const e = P(.95, k * .38); c.beginPath(); c.moveTo(b.x, b.y); c.lineTo(e[0], e[1]); c.stroke(); }
    }
    // pectoral + pelvic fins
    [[3, .22, .06, .75], [7, .14, .04, .6]].forEach(([i, lf, wf, spread]) => {
      const tx = -tan[i].x, ty = -tan[i].y;
      for (const side of [1, -1]) {
        const a = spread + .2 * Math.sin(f.wph * .6 + side * 1.3) + (i === 3 ? 0 : 0);
        const dx = tx * Math.cos(a) + nor[i].x * side * Math.sin(a), dy = ty * Math.cos(a) + nor[i].y * side * Math.sin(a);
        c.save(); c.translate(q[i].x + nor[i].x * side * wid[i] * .8, q[i].y + nor[i].y * side * wid[i] * .8);
        c.rotate(Math.atan2(dy, dx)); c.beginPath(); c.ellipse(f.L * lf / 2, 0, f.L * lf / 2, f.L * wf, 0, 0, 7);
        c.fillStyle = `rgba(${rgb},.6)`; c.fill(); c.restore();
      }
    });
    // body
    bodyPath(c, g); c.fillStyle = f.type.base; c.fill();
    c.save(); bodyPath(c, g); c.clip();
    for (const p of f.patches) {
      const fi = p.t * N, i0 = Math.floor(fi), i1 = Math.min(i0 + 1, N), fr = fi - i0;
      const x = q[i0].x + (q[i1].x - q[i0].x) * fr, y = q[i0].y + (q[i1].y - q[i0].y) * fr;
      const nx = nor[i0].x, ny = nor[i0].y, w = wid[i0] * (1 - fr) + wid[i1] * fr;
      const px = x + nx * p.off * w, py = y + ny * p.off * w, ang = Math.atan2(-tan[i0].y, -tan[i0].x) + p.ang;
      c.fillStyle = p.col; c.globalAlpha = .96;
      c.beginPath(); c.ellipse(px, py, f.L * p.rx, w * p.ry, ang, 0, 7); c.fill();
      c.beginPath(); c.ellipse(px + Math.cos(ang) * f.L * p.rx * .6, py + Math.sin(ang) * f.L * p.rx * .6, f.L * p.rx * .6, w * p.ry * .8, ang, 0, 7); c.fill();
    }
    c.globalAlpha = 1; c.lineCap = 'round'; c.lineJoin = 'round';
    c.beginPath(); c.moveTo(q[0].x, q[0].y); for (let i = 1; i <= N; i++) c.lineTo(q[i].x, q[i].y);
    c.strokeStyle = 'rgba(255,255,255,.13)'; c.lineWidth = g.Wmax * .7; c.stroke();
    c.strokeStyle = 'rgba(0,0,0,.14)'; c.lineWidth = 1.4; c.stroke();
    c.restore();
    bodyPath(c, g); c.strokeStyle = 'rgba(0,0,0,.22)'; c.lineWidth = 1; c.stroke();
    // eyes
    c.fillStyle = '#10151c';
    for (const side of [1, -1]) { c.beginPath(); c.arc(q[1].x + nor[1].x * side * wid[1] * .82, q[1].y + nor[1].y * side * wid[1] * .82, g.Wmax * .15, 0, 7); c.fill(); }
  }

  /* ---------- scene composition ---------- */
  function drawScene(dt) {
    const c = sc; c.setTransform(DPR, 0, 0, DPR, 0, 0);
    c.globalAlpha = 1; c.drawImage(bed, 0, 0, W, H);
    // koi shadows then koi
    for (const f of fish) { if (!f.geo) continue; c.save(); c.translate(12 * S, 20 * S); bodyPath(c, f.geo); c.fillStyle = 'rgba(0,14,26,.28)'; c.fill(); c.restore(); }
    c.globalAlpha = .94;
    for (const f of fish) if (f.geo) drawFish(c, f);
    c.globalAlpha = 1;
    c.fillStyle = 'rgba(14,84,104,.11)'; c.fillRect(0, 0, W, H);
    // pads
    for (const p of pads) {
      p.vx += (-18 * p.ox - 3.2 * p.vx) * dt; p.vy += (-18 * p.oy - 3.2 * p.vy) * dt;
      p.ox += p.vx * dt; p.oy += p.vy * dt;
      p.vr += (-p.vr * 1.5) * dt; p.rot += (p.rotV + p.vr) * dt;
      p.x = p.bx + p.ox + Math.sin(T * .4 + p.ph) * 1.6; p.y = p.by + p.oy + Math.cos(T * .33 + p.ph) * 1.6;
      c.globalAlpha = .55; c.drawImage(shadowSprite, p.x - p.r * 1.2 + 5 * S, p.y - p.r * 1.2 + 9 * S, p.r * 2.4, p.r * 2.4); c.globalAlpha = 1;
    }
    for (const p of pads) {
      c.save(); c.translate(p.x, p.y); c.rotate(p.rot);
      c.drawImage(p.sprite.cv, -p.sprite.size / 2, -p.sprite.size / 2, p.sprite.size, p.sprite.size); c.restore();
    }
    for (const p of pads) {
      const fl = p.flower; if (!fl) continue;
      const cr = Math.cos(p.rot), sr = Math.sin(p.rot), fx = p.x + fl.dx * cr - fl.dy * sr, fy = p.y + fl.dx * sr + fl.dy * cr;
      c.globalAlpha = .5; c.drawImage(shadowSprite, fx - fl.r * 1.1 + 3 * S, fy - fl.r * 1.1 + 6 * S, fl.r * 2.2, fl.r * 2.2); c.globalAlpha = 1;
      c.save(); c.translate(fx, fy); c.rotate(fl.rot + Math.sin(T * .5 + fl.ph) * .06);
      c.drawImage(fl.sprite.cv, -fl.sprite.size / 2, -fl.sprite.size / 2, fl.sprite.size, fl.sprite.size); c.restore();
    }
  }

  /* ---------- render ---------- */
  const rpArr = new Float32Array(MAXR * 4);
  function render() {
    ripples = ripples.filter(r => T - r.t < 5);
    if (gl) {
      rpArr.fill(0);
      ripples.forEach((r, i) => { rpArr[i * 4] = r.x; rpArr[i * 4 + 1] = r.y; rpArr[i * 4 + 2] = T - r.t; rpArr[i * 4 + 3] = r.amp; });
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, scene);
      gl.uniform2f(uni.css, W, H); gl.uniform1f(uni.time, T); gl.uniform1f(uni.un, ripples.length);
      gl.uniform4fv(uni.rp, rpArr);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    } else {
      ctx2d.setTransform(1, 0, 0, 1, 0, 0); ctx2d.drawImage(scene, 0, 0);
      ctx2d.setTransform(DPR, 0, 0, DPR, 0, 0);
      for (const r of ripples) {
        // slow, soft rings: each is a wide faint band with a brighter crest on top
        const age = T - r.t, R = age * 42, a = Math.max(0, r.amp * Math.exp(-age * .55)) * Math.min(1, age * 3) * .2;
        if (R <= 0) continue;
        ctx2d.beginPath(); ctx2d.arc(r.x, r.y, R, 0, 7);
        ctx2d.strokeStyle = `rgba(210,240,255,${a * .45})`; ctx2d.lineWidth = 26; ctx2d.stroke();
        ctx2d.strokeStyle = `rgba(225,245,255,${a})`; ctx2d.lineWidth = 9; ctx2d.stroke();
      }
    }
  }

  /* ---------- interaction ---------- */
  const hint = document.getElementById('hint');
  let lastX = -999, lastY = -999, lastT = 0, touched = false;
  function startle(x, y) {
    for (const f of fish) {
      const dx = f.x - x, dy = f.y - y, d = Math.hypot(dx, dy);
      if (d < 420 * S) {
        const m = 60 * S;
        f.tx = clamp(f.x + dx / (d || 1) * 420, m, W - m); f.ty = clamp(f.y + dy / (d || 1) * 420, m, H - m);
        f.flee = .8 + Math.random() * .6; f.fleeSpeed = (130 + Math.random() * 90) * (1 - d / 520); f.timer = 3;
      }
    }
  }
  function nudgePads(x, y) {
    const reach = 460 * S;
    for (const p of pads) {
      const dx = p.bx - x, dy = p.by - y, d = Math.hypot(dx, dy);
      if (d > reach) continue;
      const k = 1 - d / reach;
      setTimeout(() => { p.vx += dx / (d || 1) * k * 70; p.vy += dy / (d || 1) * k * 70; p.vr += (Math.random() - .5) * k * 1.1; }, d / 115 * 1000);
    }
  }
  function onMove(e) {
    const x = e.clientX, y = e.clientY, now = performance.now();
    // the flat fallback shows each ripple as a visible ring, so it leaves a much sparser trail
    if (Math.hypot(x - lastX, y - lastY) > (gl ? 48 : 180) && now - lastT > (gl ? 70 : 450)) {
      addRipple(x, y, .42); lastX = x; lastY = y; lastT = now;
      for (const f of fish) if (Math.hypot(f.x - x, f.y - y) < 90 * S && f.flee <= 0) { const dx = f.x - x, dy = f.y - y, d = Math.hypot(dx, dy) || 1, m = 60 * S; f.tx = clamp(f.x + dx / d * 260, m, W - m); f.ty = clamp(f.y + dy / d * 260, m, H - m); f.flee = .5; f.fleeSpeed = 90; }
    }
  }
  function onDown(e) {
    const x = e.clientX, y = e.clientY;
    addRipple(x, y, 1); if (gl) setTimeout(() => addRipple(x, y, .6), 280); // the echo ripple reads as a second ring in the fallback
    startle(x, y); nudgePads(x, y);
    if (!touched) { touched = true; hint.classList.add('gone'); }
  }
  window.addEventListener('pointermove', onMove, { passive: true });
  window.addEventListener('pointerdown', onDown, { passive: true });

  document.querySelectorAll('.door').forEach(b => {
    b.addEventListener('pointerenter', () => { const r = b.getBoundingClientRect(); addRipple(r.left + r.width / 2, r.top + r.height / 2, .5); });
  });

  /* ---------- sizing & loop ---------- */
  function resize() {
    W = window.innerWidth; H = window.innerHeight; S = clamp(Math.min(W, H) / 700, .55, 1.4);
    PW = Math.round(W * DPR); PH = Math.round(H * DPR);
    scene.width = out.width = PW; scene.height = out.height = PH; bed.width = PW; bed.height = PH;
    if (gl) gl.viewport(0, 0, PW, PH);
    buildBed(); layoutPads();
    if (!fish.length) initFish(); else fish.forEach(f => { f.x = clamp(f.x, 0, W); f.y = clamp(f.y, 0, H); pickTarget(f); });
  }
  let rt; window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(resize, 150); });
  resize();

  let last = performance.now(), rain = 1.5;
  function frame(now) {
    if (!W || !H) { last = now; requestAnimationFrame(frame); return; } // hidden or zero-size window: wait for a resize
    const dt = Math.min(.05, (now - last) / 1000); last = now; T += dt;
    rain -= dt;
    if (rain <= 0 && !reduce) { addRipple(Math.random() * W, Math.random() * H, .3 + Math.random() * .2); rain = 2.4 + Math.random() * 3.4; }
    for (const f of fish) updateFish(f, dt);
    drawScene(dt); render();
    requestAnimationFrame(frame);
  }
  // opening ripple so the water is alive on first paint
  addRipple(W * .5, H * .62, .7);
  requestAnimationFrame(frame);
})();
