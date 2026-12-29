// ───────────────────────── Engine ─────────────────────────
{
const $ = (i) => document.getElementById(i), cv = $('c');
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), lerp = (a, b, t) => a + (b - a) * t, sst = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
const fail = (m) => { const e = $('err'); if (e.hidden) { e.hidden = false; e.textContent = m; } console.error(m); };
addEventListener('error', (e) => fail('Something went wrong: ' + e.message + '\n' + (e.filename || '').split('/').pop() + ':' + e.lineno));
const gl = cv.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' });
if (!gl) { fail('This beach needs WebGL 2, which this browser does not offer.'); throw new Error('no webgl2'); }
const extF = gl.getExtension('EXT_color_buffer_float'), extH = extF || gl.getExtension('EXT_color_buffer_half_float');
gl.getExtension('OES_texture_float_linear'); gl.getExtension('EXT_float_blend');
const F16 = gl.RGBA16F, F32 = extF ? gl.RGBA32F : gl.RGBA16F;
if (!extH) fail('This device cannot draw to floating-point textures, which the water needs.');

// ── Small WebGL kit ──
const progs = {};
function shader(type, src) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; }
function prog(fs, vs, pre) {
  const key = fs + '|' + (vs || ''); if (progs[key]) return progs[key];
  const head = GL_COMMON + (pre || ''), p = gl.createProgram();
  const v = shader(gl.VERTEX_SHADER, vs ? head + SH[vs] : VS_QUAD), f = shader(gl.FRAGMENT_SHADER, head + SH[fs]);
  gl.attachShader(p, v); gl.attachShader(p, f); gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) fail('Shader ' + key + '\n' + (gl.getShaderInfoLog(v) || '') + (gl.getShaderInfoLog(f) || '') + (gl.getProgramInfoLog(p) || ''));
  const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i), nm = a.name.replace('[0]', ''); u[nm] = { l: gl.getUniformLocation(p, a.name), t: a.type, a: a.size > 1 || a.name.endsWith('[0]') }; }
  return (progs[key] = { p, u });
}
function set(P, vals) {
  for (const k in vals) { const u = P.u[k]; if (!u) continue; const v = vals[k];
    switch (u.t) {
      case gl.FLOAT: u.a ? gl.uniform1fv(u.l, v) : gl.uniform1f(u.l, v); break;
      case gl.FLOAT_VEC2: gl.uniform2fv(u.l, v); break; case gl.FLOAT_VEC3: gl.uniform3fv(u.l, v); break; case gl.FLOAT_VEC4: gl.uniform4fv(u.l, v); break;
      case gl.FLOAT_MAT4: gl.uniformMatrix4fv(u.l, false, v); break;
      default: { const n = P.tn++; gl.activeTexture(gl.TEXTURE0 + n); gl.bindTexture(u.t === gl.SAMPLER_2D_ARRAY ? gl.TEXTURE_2D_ARRAY : gl.TEXTURE_2D, v.tex || v); gl.uniform1i(u.l, n); }
    } }
}
function use(P, ...sets) { gl.useProgram(P.p); P.tn = 0; sets.forEach((s) => set(P, s)); return P; }
function tex(w, h, fmt, o = {}) {
  const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
  const f = { [gl.RGBA16F]: [gl.RGBA, gl.HALF_FLOAT], [gl.RGBA32F]: [gl.RGBA, gl.FLOAT], [gl.RGBA8]: [gl.RGBA, gl.UNSIGNED_BYTE] }[fmt];
  gl.texImage2D(gl.TEXTURE_2D, 0, fmt, w, h, 0, f[0], o.data ? gl.FLOAT : f[1], o.data || null);
  const lin = o.near ? gl.NEAREST : gl.LINEAR;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, o.mip ? gl.LINEAR_MIPMAP_LINEAR : lin); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, lin);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, o.clampS ? gl.CLAMP_TO_EDGE : gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, o.repT ? gl.REPEAT : gl.CLAMP_TO_EDGE);
  return { tex: t, w, h };
}
function target(w, h, fmt, o) { const t = tex(w, h, fmt, o); t.fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.tex, 0); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); return t; }
function pair(w, h, fmt, o) { let a = target(w, h, fmt, o), b = target(w, h, fmt, o); return { w, h, get r() { return a; }, get w_() { return b; }, swap() { [a, b] = [b, a]; }, free() { [a, b].forEach(drop); } }; }
const drop = (t) => { gl.deleteTexture(t.tex); if (t.fb) gl.deleteFramebuffer(t.fb); };
const vaoQ = gl.createVertexArray();
function pass(name, dst, ...sets) { gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fb); gl.viewport(0, 0, dst.w, dst.h); use(prog(name), ...sets); gl.bindVertexArray(vaoQ); gl.drawArrays(gl.TRIANGLES, 0, 3); }

// ── State ──
const S = { method: 0, keep: 0, at: 0, tool: 'look', amp: .55, per: 6, tide: 0, slope: .09, dry: 1, time: 1, sun: 34, az: -52, beach: 'gold', view: 0, q: 'auto' };
let on = LAYER.map(() => 1), Tv = new Float32Array(LAYER.map(() => 1));
const isOn = (id) => on[BYID[id].layer];
let time = 40, frame = 0;

// ── The shape of the beach ──
const fr = (x) => x - Math.floor(x);
const ha = (x, y) => fr(Math.sin(x * 127.1 + y * 311.7) * 43758.5453);
function nz(x, y, px) { const i = Math.floor(x), j = Math.floor(y); let f = x - i, g = y - j; f = f * f * (3 - 2 * f); g = g * g * (3 - 2 * g); const w = (a) => ((a % px) + px) % px; return lerp(lerp(ha(w(i), j), ha(w(i + 1), j), f), lerp(ha(w(i), j + 1), ha(w(i + 1), j + 1), f), g); }
const shoreZ = (x) => { const a = x * Math.PI * 2 / W; return 1.5 * Math.sin(a + 1) + .7 * Math.sin(2 * a + 2.2); };
function bedAt(x, z) {
  const d = shoreZ(x) * sst(-24, -4, z) - z;       // metres out to sea from the still waterline
  let y;
  if (d > 0) { const A = .4, d0 = Math.pow(2 * A / (3 * S.slope), 3); y = -A * (Math.pow(d + d0, 2 / 3) - Math.pow(d0, 2 / 3)); y = Math.max(y, -H0); }
  else { const u = -d, face = S.slope * u, top = 1.0 + .012 * u; y = top - Math.log(1 + Math.exp((top - face) * 5)) / 5; y += sst(17, 34, u) * (2.3 + 1.5 * nz(x / 8, z / 9, 8)) + sst(34, 60, u) * 2; }
  if (isOn('bar')) { const gap = isOn('rip') ? 1 - Math.exp(-Math.pow((x - 13) / 4.2, 2)) : 1; y += .62 * Math.exp(-Math.pow((d - 13.5) / 2.9, 2)) * gap; if (isOn('rip')) y -= .28 * Math.exp(-Math.pow((x - 13) / 3.6, 2)) * sst(2.5, 7, d) * sst(20, 14, d); }
  if (isOn('cusps')) { const c = Math.cos(x * Math.PI * 2 / 16 + .7); y += .12 * (c * .8 + .35 * c * c - .12) * sst(-6.5, -2.5, d) * sst(3, -.5, d); }
  y += (nz(x / 4, z / 4 + 40, 16) - .5) * .05 * sst(9, 1, Math.abs(d + 3)) + (nz(x / 2, z / 2, 32) - .5) * .05 * sst(-6, -12, d);
  return lerp(y, -H0, sst(-21, -26, z));
}
const ROCKS = [[-15.5, -1.2, 1.9, 1.35, 1.6, .4], [-12.6, .5, 1.05, .8, 1.2, 2.1], [-17.8, 1.3, 1.3, 1, 1.05, 4], [-11.2, -3.6, 1.25, .95, 1, 1.2], [-19.6, -3.9, 1.6, 1.15, 1.3, 5.2], [-13.6, 2.6, .55, .42, .6, 3], [-9.6, .9, .5, .36, .42, .3], [12.8, -3.4, .9, .8, 1.1, 2.6], [25, -.6, 1.5, 1.1, 1.25, 1.9], [27.4, 1.2, .8, .6, .7, 4.4], [22.9, 1.4, .45, .34, .4, .8]];

const rockU = new Float32Array(ROCKS.flatMap((r) => [r[0], r[1], r[2], r[4]]));
let N, dx, X = {}, FX = {};
function computeBase() {
  const [nx, nz_] = N, a = new Float32Array(nx * nz_ * 4);
  for (let j = 0; j < nz_; j++) { const z = Z0 + (j + .5) / nz_ * L; for (let i = 0; i < nx; i++) a[(j * nx + i) * 4] = bedAt(((i + .5) / nx - .5) * W, z); }
  gl.bindTexture(gl.TEXTURE_2D, X.base.tex); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, nx, nz_, gl.RGBA, gl.FLOAT, a);
  computeField();
}
// Distance to land, wave travel time from open sea, and where each column meets the still water
let shoreX = new Float32Array(256);
function computeField() {
  const n = 256, m = 176, c = L / m, land = new Uint8Array(n * m), out = new Float32Array(n * m * 4), bed = new Float32Array(n * m);
  for (let i = 0; i < n; i++) { const x = ((i + .5) / n - .5) * W; for (let j = 0; j < m; j++) { const z = Z0 + (j + .5) * c; let y = bedAt(x, z); bed[j * n + i] = y; if (isOn('rocks')) for (const r of ROCKS) { const u = (x - r[0]) / r[2], v = (z - r[1]) / r[4]; if (u * u + v * v < .85 && r[3] * .7 > y) y = r[3] * .7; } land[j * n + i] = y > S.tide ? 1 : 0; } }
  const edt = (inside) => { const d = new Float32Array(n * m).fill(1e3); for (let k = 0; k < n * m; k++) if (land[k] === inside) d[k] = 0;
    const rel = (k, i, j, w) => { if (j < 0 || j >= m) return; const q = j * n + ((i + n) % n); if (d[q] + w < d[k]) d[k] = d[q] + w; };
    for (let it = 0; it < 2; it++) { for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) { const k = j * n + i; rel(k, i - 1, j, 1); rel(k, i, j - 1, 1); rel(k, i - 1, j - 1, 1.414); rel(k, i + 1, j - 1, 1.414); } for (let j = m - 1; j >= 0; j--) for (let i = n - 1; i >= 0; i--) { const k = j * n + i; rel(k, i + 1, j, 1); rel(k, i, j + 1, 1); rel(k, i + 1, j + 1, 1.414); rel(k, i - 1, j + 1, 1.414); } } return d; };
  const toLand = edt(1), toSea = edt(0); let sd = new Float32Array(n * m); for (let k = 0; k < n * m; k++) sd[k] = (toSea[k] - toLand[k]) * c;
  for (let it = 0; it < 3; it++) { const t = sd.slice(); for (let j = 1; j < m - 1; j++) for (let i = 0; i < n; i++) t[j * n + i] = (sd[j * n + i] * 2 + sd[j * n + (i + 1) % n] + sd[j * n + (i + n - 1) % n] + sd[(j + 1) * n + i] + sd[(j - 1) * n + i]) / 6; sd = t; }
  for (let i = 0; i < n; i++) { let t = 0, sh = 0, found = false; for (let j = 0; j < m; j++) { const h = S.tide - bed[j * n + i]; if (!found && h <= 0) { found = true; const h1 = S.tide - bed[Math.max(0, j - 1) * n + i]; sh = Z0 + (j - .5 + h1 / Math.max(1e-4, h1 - h)) * c; } t += c / (h > .1 ? Math.sqrt(9.81 * h) : 1.0); out[(j * n + i) * 4 + 1] = t; }
    shoreX[i] = sh; const js = clamp(Math.round((sh - Z0) / c - .5), 0, m - 1), ts = out[(js * n + i) * 4 + 1]; for (let j = 0; j < m; j++) { const k = (j * n + i) * 4; out[k] = sd[j * n + i]; out[k + 2] = ts; out[k + 3] = sh; } }
  gl.bindTexture(gl.TEXTURE_2D, X.sd.tex); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, n, m, gl.RGBA, gl.FLOAT, out);
}

// ── Meshes ──
function buf(target_, data) { const b = gl.createBuffer(); gl.bindBuffer(target_, b); gl.bufferData(target_, data, gl.STATIC_DRAW); return b; }
function mesh(attrs, idx) { const v = gl.createVertexArray(), b = []; gl.bindVertexArray(v); attrs.forEach(([d, n], i) => { b.push(buf(gl.ARRAY_BUFFER, d)); gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 0, 0); }); b.push(buf(gl.ELEMENT_ARRAY_BUFFER, idx)); gl.bindVertexArray(null); return { v, b, n: idx.length }; }
function gridMesh(nx, dz) {
  const zs = []; let z = -900; const far = []; let s = dz, q = Z0; while (q > -900) { s *= 1.13; q -= s; far.push(q); } far.reverse().forEach((v) => zs.push(v)); for (z = Z0; z < Z0 + L - .001; z += dz) zs.push(z); s = dz; q = Z0 + L; while (q < 90) { zs.push(q); s *= 1.12; q += s; }
  const m = zs.length, a = new Float32Array((nx + 1) * m * 2), l = new Float32Array((nx + 1) * m * 3), id = new Uint32Array(nx * (m - 1) * 6); let k = 0;
  for (let j = 0; j < m; j++) for (let i = 0; i <= nx; i++) { const x = i / nx - .5, o = j * (nx + 1) + i; a[o * 2] = x; a[o * 2 + 1] = zs[j]; if (zs[j] > Z0 + L - 4) { const w = x * W; l[o * 3] = bedAt(w, zs[j]); l[o * 3 + 1] = (bedAt(w + .3, zs[j]) - bedAt(w - .3, zs[j])) / .6; l[o * 3 + 2] = (bedAt(w, zs[j] + .3) - bedAt(w, zs[j] - .3)) / .6; } }
  for (let j = 0; j < m - 1; j++) for (let i = 0; i < nx; i++) { const o = j * (nx + 1) + i; id[k++] = o; id[k++] = o + nx + 1; id[k++] = o + 1; id[k++] = o + 1; id[k++] = o + nx + 1; id[k++] = o + nx + 2; }
  return mesh([[a, 2], [l, 3]], id);
}
function normals(p, id) { const n = new Float32Array(p.length); for (let i = 0; i < id.length; i += 3) { const [a, b, c] = [id[i] * 3, id[i + 1] * 3, id[i + 2] * 3]; const u = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]], v = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]], x = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; for (const q of [a, b, c]) for (let k = 0; k < 3; k++) n[q + k] += x[k]; } for (let i = 0; i < n.length; i += 3) { const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1; n[i] /= l; n[i + 1] /= l; n[i + 2] /= l; } return n; }
function n3(x, y, z) { const i = Math.floor(z), f = z - i, g = f * f * (3 - 2 * f); return lerp(nz(x + i * 17.3, y + i * 9.1, 1e6), nz(x + (i + 1) * 17.3, y + (i + 1) * 9.1, 1e6), g); }
function rockMesh(seed) {
  const t = (1 + Math.sqrt(5)) / 2; let v = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]], f = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  for (let s = 0; s < 4; s++) { const mid = {}, g = []; const M = (a, b) => { const k = a < b ? a + '_' + b : b + '_' + a; if (mid[k] === undefined) { mid[k] = v.length; v.push(v[a].map((x, i) => (x + v[b][i]) / 2)); } return mid[k]; }; for (const [a, b, c] of f) { const x = M(a, b), y = M(b, c), z = M(c, a); g.push([a, x, z], [b, y, x], [c, z, y], [x, y, z]); } f = g; }
  const p = new Float32Array(v.length * 3); const cuts = []; for (let i = 0; i < 9; i++) { const a = ha(i, seed) * 6.28, y = ha(i, seed + 9) * 1.5 - .5, l = Math.hypot(1, y); cuts.push([Math.cos(a) / l, y / l, Math.sin(a) / l, .72 + .22 * ha(i, seed + 5)]); }
  v.forEach((q, i) => { const l = Math.hypot(...q); let [x, y, z] = q.map((c) => c / l); let r = .82 + .42 * n3(x * 1.3 + seed * 5 + 9, y * 1.3 + 9, z * 1.3 + 9); for (const c of cuts) { const d = x * c[0] + y * c[1] + z * c[2]; if (d * r > c[3]) r = lerp(r, c[3] / d, .82); } r += .16 * (n3(x * 4 + 20, y * 4 + 20, z * 4 + seed * 3 + 20) - .5) + .07 * (n3(x * 9 + 20, y * 9 + 20, z * 9 + 20) - .5); p[i * 3] = x * r; p[i * 3 + 1] = y * r; p[i * 3 + 2] = z * r; });
  const id = new Uint16Array(f.flat()); return mesh([[p, 3], [normals(p, id), 3]], id);
}
function surf2(fn, nu, nv) { const p = new Float32Array((nu + 1) * (nv + 1) * 3), id = []; for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) p.set(fn(i / nu, j / nv), (j * (nu + 1) + i) * 3); for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const o = j * (nu + 1) + i; id.push(o, o + nu + 1, o + 1, o + 1, o + nu + 1, o + nu + 2); } const ix = new Uint16Array(id); return mesh([[p, 3], [normals(p, ix), 3]], ix); }
const WOOD = [
  surf2((u, v) => { const a = -u * 6.283, r = .017 * (1 - .55 * v) * (v < .01 || v > .99 ? .2 : 1) * (1 + .3 * Math.sin(v * 19)); return [(v - .5) * .62, .018 + Math.cos(a) * r + .03 * Math.sin(v * 3), Math.sin(a) * r + .035 * Math.sin(v * 5)]; }, 7, 12),
  surf2((u, v) => { const a = (u - .5) * 2.3, r = .062 * v * (1 + .05 * Math.cos(u * 56.55) * v); return [Math.sin(a) * r, .026 * Math.sin(Math.PI * Math.min(1, v * .92 + .06)) + .0025 * Math.cos(u * 56.55) * v, -Math.cos(a) * r + .03]; }, 72, 8),
  surf2((u, v) => { const x = (v - .5) * .7, w = .035 * Math.sin(Math.PI * clamp(v, .06, .97)) * (1 + .35 * Math.sin(v * 31)); return [x + .03 * Math.sin(v * 9 + 1), .008 + .012 * (.5 + .5 * Math.sin(v * 27 + u * 4)), -(u - .5) * 2 * w + .11 * Math.sin(v * 6)]; }, 4, 30),
  surf2((u, v) => { const a = -u * 6.283, r = .085 * (.42 + .58 * Math.pow(.5 + .5 * Math.cos(a * 5), 1.6)) * v; return [Math.cos(a) * r, .02 * (1 - v * v) + .002, Math.sin(a) * r]; }, 50, 5),
];

// ── Build everything that depends on quality ──
const mobile = matchMedia('(pointer:coarse)').matches; let autoQ = mobile ? 'medium' : 'high', resScale = 1;
const QN = { low: [256, 176], medium: [384, 264], high: [512, 352], ultra: [768, 528] };
const qNow = () => (S.q === 'auto' ? autoQ : S.q);
function freeX(grids) { for (const k in X) { const t = X[k]; if (!t) continue; if (t.free) t.free(); else if (t.tex) drop(t); } if (X.recT) gl.deleteTexture(X.recT); if (X.recF) gl.deleteFramebuffer(X.recF); if (X.rkd) gl.deleteRenderbuffer(X.rkd); if (grids) freeGrids(); X = {}; }
function freeGrids() { for (const g of [X.fine, X.coarse]) if (g) { gl.deleteVertexArray(g.v); g.b.forEach((b) => gl.deleteBuffer(b)); } }
function alloc() {
  const q = qNow(); N = QN[q]; dx = W / N[0]; const [w, h] = N; X = {}; X.S = pair(w, h, F32, { near: 1 }); X.Q = pair(w, h, F32, { near: 1 }); X.B = pair(w, h, F32, { near: 1 }); X.base = tex(w, h, F32 === gl.RGBA32F ? F32 : F16, { near: 1 });
  X.Rk = target(w, h, F32, { near: 1 }); X.D = target(w, h, F16); X.Br = target(w, h, F16); X.F = pair(w, h, F16); X.Wt = pair(w, h, F16); X.A = pair(w, h, F16); X.Sp = target(w, h, F16); X.Rw = pair(w, h, F16); for (let i = 0; i < 2; i++) { gl.bindFramebuffer(gl.FRAMEBUFFER, X.Rw.w_.fb); gl.clearColor(-5, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); X.Rw.swap(); }
  const fw = q === 'low' ? 768 : q === 'ultra' ? 1536 : 1024; X.Dt = pair(fw, Math.round(fw * DR[3] / DR[2]), F16, { clampS: 1 });
  X.sd = tex(256, 176, F16); X.hist = tex(152, 256, F16, { clampS: 1, repT: 1 });
  X.recT = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D_ARRAY, X.recT); gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA16F, w >> 1, h >> 1, 1); X.recN = 0;
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
}
function build() {
  freeX(true); alloc(); const q = qNow();
  computeBase(); const dz = q === 'low' ? .32 : q === 'medium' ? .24 : q === 'high' ? .18 : .125; X.fine = gridMesh(q === 'low' ? 160 : q === 'medium' ? 256 : q === 'high' ? 360 : 512, dz); X.coarse = gridMesh(64, dz * 2);
  drawRocks(); pass('bed', X.B.w_, base(0), { uB: X.B.r, uBase: X.base, uRk: X.Rk, uD: X.D, uTool: [0, 0, 1, 0], uSnap: 1 }); X.B.swap();
  setSwell(); ana(8); if (S.method === 2) qinit(); display(); dirty = 2; rec.on = false; rec.ready = false; if (S.method === 6) startRec();
  pass('wet', X.Wt.w_, base(0), { uWt: X.Wt.r, uD: X.D, uF: X.F.r, uB: X.B.r, uDry: S.dry }); X.Wt.swap();
}
function drawRocks() {
  if (!X.rkd) { X.rkd = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, X.rkd); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, X.Rk.w, X.Rk.h); }
  gl.bindFramebuffer(gl.FRAMEBUFFER, X.Rk.fb); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, X.rkd); gl.viewport(0, 0, X.Rk.w, X.Rk.h); gl.clearColor(-20, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST);
  // Looking straight down: x to the right, z upward in the texture, higher rock wins
  const m = new Float32Array([2 / W, 0, 0, 0, 0, 0, -.2, 0, 0, 2 / L, 0, 0, 0, -2 * Z0 / L - 1, 0, 1]);
  const P = use(prog('rockTop', 'rockV'), { uVP: m, uTile: 0, T: Tv }); ROCKS.forEach((r, i) => { P.tn = 0; set(P, { uXf: [r[0], rockY(r), r[1], r[5]], uSc: [r[2], r[3], r[4]] }); const k = FX.rocks[i % 3]; gl.bindVertexArray(k.v); gl.drawElements(gl.TRIANGLES, k.n, gl.UNSIGNED_SHORT, 0); });
  gl.disable(gl.DEPTH_TEST);
}
const rockY = (r) => Math.min(bedAt(r[0], r[1]), -.0) + r[3] * .46;

// ── Swell: six waves that repeat exactly along the shore ──
const sw = new Float32Array(24), sp = new Float32Array(6);
function setSwell() {
  const om = 2 * Math.PI / S.per, c0 = Math.sqrt(9.81 * (H0 + S.tide)), a = S.amp * .5, T = (id) => Tv[BYID[id].layer];
  const c = [[a * (1 - .22 * T('sets')), 0, om], [a * .62 * T('sets'), 1, om * 1.17], [a * .46 * T('cross'), 2, om * 1.33], [a * .42 * T('cross'), -2, om * 1.41], [(.035 + a * .32) * T('surge'), 0, om / 5.3], [a * .13, 3, om * 2.3]];
  c.forEach(([A, n, w], i) => { const kx = 2 * Math.PI * n / W, k = w / c0; sw.set([A, kx, Math.sqrt(Math.max(1e-4, k * k - kx * kx)), w], i * 4); sp[i] = -w * time + i * 1.9; });
}
const base = (dt) => ({ T: Tv, uT: time, uDt: dt, uTide: S.tide, uDx: dx, uN: N, uSw: sw, uSp: sp });
const recOf = { tex: null };
function ana(m, ex) { recOf.tex = X.recT; pass('ana', X.S.w_, base(0), { uB: X.B.r, uSd: X.sd, uQ: X.Q.r, uSp1: X.Sp, uHist: X.hist, uRec: recOf, uM: m, uPer: S.per, uAmp: S.amp, uRecA: 0, uRecB: -1, uRecF: 0, uHistT: 0 }, ex || {}); X.S.swap(); }
function qinit() { pass('qin', X.Q.w_, base(0), { uS: X.S.r, uB: X.B.r }); X.Q.swap(); }
function clear(p) { for (let i = 0; i < 2; i++) { gl.bindFramebuffer(gl.FRAMEBUFFER, p.w_.fb); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); p.swap(); } }
function display() { pass('disp', X.D, base(0), { uS: X.S.r, uB: X.B.r, uLanes: S.method === 3 ? 1 : 0 }); }

// ── Method 7: recording ──
const REC = 48, LOOP = 40; let rec = { on: false, ready: false, i: 0, next: 0, t0: 0 };
function startRec() {
  if (X.recN !== REC) { gl.deleteTexture(X.recT); X.recT = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D_ARRAY, X.recT); gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA16F, N[0] >> 1, N[1] >> 1, REC); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.REPEAT], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, v); X.recN = REC; X.recF = gl.createFramebuffer(); }
  Object.assign(rec, { on: true, ready: false, i: 0, next: time });
}
function recFrame() { const step = S.per / LOOP; if (time < rec.next) return; rec.next += step; gl.bindFramebuffer(gl.FRAMEBUFFER, X.recF); gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, X.recT, 0, rec.i); gl.viewport(0, 0, N[0] >> 1, N[1] >> 1); use(prog('rec'), { uS: X.S.r }); gl.bindVertexArray(vaoQ); gl.drawArrays(gl.TRIANGLES, 0, 3); if (++rec.i === REC) { rec.on = false; rec.ready = true; rec.t0 = time; tip('Playing the recording'); } }

// ── Method 6: wave particles, moved on the CPU and stamped into a height map ──
let wp = { list: [], last: 0 }; const WPN = 1400, wpA = new Float32Array(WPN * 4), wpB = new Float32Array(WPN * 4), wpv = gl.createVertexArray(), wpb = [gl.createBuffer(), gl.createBuffer()];
gl.bindVertexArray(wpv); wpb.forEach((b, i) => { gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, i ? wpB : wpA, gl.DYNAMIC_DRAW); gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 0, 0); }); gl.bindVertexArray(null);
function wpCrest(z0, n) { const g = S.amp * (.65 + .7 * ha(n, 4)), cr = isOn('cross') ? .32 * (ha(n, 8) - .5) * 2 : 0; for (let i = 0; i < 44; i++) wp.list.push({ x: (i / 44 - .5) * W + ha(i, n) * .6, z: z0 + Math.sin(i / 44 * 6.283 * 2 + n) * 1.1, a: cr, A: g * (.62 + .5 * ha(i, n + 3)), r: 2.7, k: 0, land: 0 }); }
function stepParticles(dt) {
  const n = Math.floor(time / (S.per * .82)); if (n !== wp.last) { wp.last = n; wpCrest(Z0 + 1, n); }
  const L_ = wp.list; for (let i = L_.length - 1; i >= 0; i--) { const p = L_[i], h = S.tide - bedAt(p.x, p.z); let c;
    if (h > .05 && !p.land) { c = Math.sqrt(9.81 * Math.max(h, .12)); const gx = (bedAt(p.x + .5, p.z) - bedAt(p.x - .5, p.z)); const turn = (Math.cos(p.a) * gx) * 1.4 - Math.sin(p.a) * .22; p.a = clamp(p.a + turn * dt * c * .35, -1.4, 1.4);
      const lim = .62 * h + .06; if (p.A > lim) { p.k = Math.min(1, p.k + dt * 4); p.A = lerp(p.A, lim, 1 - Math.exp(-dt * 2.2)); } else { p.A *= 1 + dt * .05 * (H0 / Math.max(h, .3) - 1); p.k *= Math.exp(-dt * .8); } p.r = Math.max(1.35, p.r - dt * .13); p.v = 2.2; }
    else { p.land = 1; p.v -= dt * 1.1; c = Math.max(0, p.v); p.A *= Math.exp(-dt * .55); p.k = c > .3 ? .8 : p.k * Math.exp(-dt * 3); if (p.v < 0) p.A *= Math.exp(-dt * 1.6); p.r = Math.min(2, p.r + dt * .2); }
    p.c = c; p.x += Math.sin(p.a) * c * dt; p.z += Math.cos(p.a) * c * dt; if (p.x > W / 2) p.x -= W; if (p.x < -W / 2) p.x += W; if (p.A < .008 || p.z > 13 || p.z < Z0 - 2) { L_[i] = L_[L_.length - 1]; L_.pop(); } }
  const m = Math.min(L_.length, WPN); for (let i = 0; i < m; i++) { const p = L_[i]; wpA.set([p.x, p.z, p.r, 0], i * 4); wpB.set([p.A * .5, p.k * .7, p.a, p.c * .55 * (p.land && p.v < 0 ? -.8 : 1)], i * 4); }
  gl.bindFramebuffer(gl.FRAMEBUFFER, X.Sp.fb); gl.viewport(0, 0, N[0], N[1]); gl.clearColor(-.06 * S.amp, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); const P = use(prog('wp', 'wpV'), base(0)); gl.bindVertexArray(wpv); gl.bindBuffer(gl.ARRAY_BUFFER, wpb[0]); gl.bufferSubData(gl.ARRAY_BUFFER, 0, wpA); gl.bindBuffer(gl.ARRAY_BUFFER, wpb[1]); gl.bufferSubData(gl.ARRAY_BUFFER, 0, wpB);
  for (const s of [-W, 0, W]) { P.tn = 0; set(P, { uShift: s }); gl.drawArrays(gl.POINTS, 0, m); } gl.disable(gl.BLEND); return m;
}

// ── Method 5: a FLIP fluid in one side view of the beach ──
const makeFlip = () => {
  const nx = 152, ny = 24, h = .25, MAX = 5200, x0 = -28; let n = 0; const px = new Float32Array(MAX), py = new Float32Array(MAX), vx = new Float32Array(MAX), vy = new Float32Array(MAX), C = nx * ny;
  const u = new Float32Array(C), v = new Float32Array(C), pu = new Float32Array(C), pv = new Float32Array(C), wu = new Float32Array(C), wv = new Float32Array(C), s = new Float32Array(C), type = new Uint8Array(C), dens = new Float32Array(C), bed = new Float32Array(nx + 1), first = new Int32Array(1), row = new Float32Array(nx * 4); let rest = 0, wr = 0, t = 0, base_ = -H0 - .35;
  const head = new Int32Array(C), nxt = new Int32Array(MAX), Hs = new Float32Array(nx), Us = new Float32Array(nx), Cn = new Float32Array(nx);
  function init() { t = 0; n = 0; rest = 0; for (let i = 0; i <= nx; i++) { const d = x0 + i * h; bed[i] = Math.min(bedAt(5, d + shoreZ(5) * sst(-20, -8, d)), 1.3) - base_; }
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) s[i * ny + j] = i === 0 || i === nx - 1 || j === 0 || (j + .6) * h < bed[i] ? 0 : 1;
    const lv = S.tide - base_; for (let i = 6; i < nx - 2; i++) for (let k = 0; k < 2; k++) for (let y = (bed[i]) + .07; y < lv && n < MAX; y += h / 2) { px[n] = (i + .25 + k * .5) * h + (Math.random() - .5) * .04; py[n] = y; vx[n] = vy[n] = 0; n++; } wr = 0; }
  const bedY = (x) => { const f = clamp(x / h, 0, nx - .001), i = Math.floor(f); return lerp(bed[i], bed[i + 1], f - i); };
  function separate() { head.fill(-1); const r = .118, r2 = r * r; for (let i = 0; i < n; i++) { const c = clamp(Math.floor(px[i] / h), 0, nx - 1) * ny + clamp(Math.floor(py[i] / h), 0, ny - 1); nxt[i] = head[c]; head[c] = i; }
    for (let i = 0; i < n; i++) { const cx = Math.floor(px[i] / h), cy = Math.floor(py[i] / h); for (let a = Math.max(0, cx - 1); a <= Math.min(nx - 1, cx + 1); a++) for (let b = Math.max(0, cy - 1); b <= Math.min(ny - 1, cy + 1); b++) for (let j = head[a * ny + b]; j >= 0; j = nxt[j]) { if (j <= i) continue; const x = px[j] - px[i], y = py[j] - py[i], d = x * x + y * y; if (d > r2 || d < 1e-9) continue; const l = Math.sqrt(d), k = .5 * (r - l) / l; px[i] -= x * k; py[i] -= y * k; px[j] += x * k; py[j] += y * k; } } }
  function grid(to) { const h2 = h / 2; for (let c = 0; c < 2; c++) { const g = c ? v : u, pg = c ? pv : pu, w = c ? wv : wu, q = c ? vy : vx, ox = c ? h2 : 0, oy = c ? 0 : h2; if (to) { g.fill(0); w.fill(0); }
      for (let i = 0; i < n; i++) { const x = clamp(px[i], h, (nx - 1) * h) - ox, y = clamp(py[i], h, (ny - 1) * h) - oy, a = Math.min(Math.floor(x / h), nx - 2), b = Math.min(Math.floor(y / h), ny - 2), fx = x / h - a, fy = y / h - b, d0 = (1 - fx) * (1 - fy), d1 = fx * (1 - fy), d2 = fx * fy, d3 = (1 - fx) * fy, n0 = a * ny + b, n1 = n0 + ny, n2 = n1 + 1, n3_ = n0 + 1;
        if (to) { const k = q[i]; g[n0] += k * d0; w[n0] += d0; g[n1] += k * d1; w[n1] += d1; g[n2] += k * d2; w[n2] += d2; g[n3_] += k * d3; w[n3_] += d3; }
        else { const o = c ? 1 : ny, A = (z) => (type[z] === 1 || (z >= o && type[z - o] === 1)) ? 1 : 0, v0 = A(n0) * d0, v1 = A(n1) * d1, v2 = A(n2) * d2, v3 = A(n3_) * d3, D = v0 + v1 + v2 + v3; if (D > 0) { const pic = (v0 * g[n0] + v1 * g[n1] + v2 * g[n2] + v3 * g[n3_]) / D, cor = (v0 * (g[n0] - pg[n0]) + v1 * (g[n1] - pg[n1]) + v2 * (g[n2] - pg[n2]) + v3 * (g[n3_] - pg[n3_])) / D; q[i] = .06 * pic + .94 * (q[i] + cor); } } }
      if (to) for (let i = 0; i < C; i++) if (w[i] > 0) g[i] /= w[i]; } }
  function step(dt) {
    t += dt; const om = 2 * Math.PI / S.per, amp = Math.min(1, t / 3) * S.amp * 1.25, grp = isOn('sets') ? .72 + .38 * Math.sin(om * .17 * t) : 1, wx = 1.1 + amp * Math.sin(om * t) * grp, wv_ = amp * om * Math.cos(om * t) * grp;
    for (let i = 0; i < n; i++) { vy[i] -= 9.81 * dt; px[i] += vx[i] * dt; py[i] += vy[i] * dt; } separate();
    for (let i = 0; i < n; i++) { if (px[i] < wx) { px[i] = wx; if (vx[i] < wv_) vx[i] = wv_; } if (px[i] > (nx - 1.2) * h) { px[i] = (nx - 1.2) * h; vx[i] = 0; } const b = bedY(px[i]) + .035; if (py[i] < b) { py[i] = b; const sl = (bedY(px[i] + .1) - bedY(px[i] - .1)) / .2, l = Math.hypot(1, sl), vn_ = (-vx[i] * sl + vy[i]) / l; if (vn_ < 0) { vx[i] += vn_ * sl / l; vy[i] -= vn_ / l; } vx[i] *= 1 - .35 * dt; } if (py[i] > (ny - 1.2) * h) { py[i] = (ny - 1.2) * h; vy[i] = 0; } }
    for (let i = 0; i < C; i++) type[i] = s[i] === 0 ? 2 : 0; dens.fill(0); for (let i = 0; i < n; i++) { const c = Math.floor(px[i] / h) * ny + Math.floor(py[i] / h); if (type[c] === 0) type[c] = 1; const x = px[i] - h / 2, y = py[i] - h / 2, a = clamp(Math.floor(x / h), 0, nx - 2), b = clamp(Math.floor(y / h), 0, ny - 2), fx = x / h - a, fy = y / h - b; dens[a * ny + b] += (1 - fx) * (1 - fy); dens[(a + 1) * ny + b] += fx * (1 - fy); dens[(a + 1) * ny + b + 1] += fx * fy; dens[a * ny + b + 1] += (1 - fx) * fy; }
    if (!rest) { let q = 0, k = 0; for (let i = 0; i < C; i++) if (type[i] === 1) { q += dens[i]; k++; } rest = q / k; }
    grid(true); for (let i = 1; i < nx - 1; i++) for (let j = 1; j < ny; j++) { const c = i * ny + j; if (s[c] === 0 || s[c - ny] === 0) u[c] = 0; if (s[c] === 0 || s[c - 1] === 0) v[c] = 0; if (i * h < wx) u[c] = wv_; } pu.set(u); pv.set(v);
    for (let it = 0; it < 22; it++) for (let i = 1; i < nx - 1; i++) for (let j = 1; j < ny - 1; j++) { const c = i * ny + j; if (type[c] !== 1) continue; const a = i * h < wx ? 0 : s[c - ny], b = s[c + ny], d = s[c - 1], e = s[c + 1], q = a + b + d + e; if (!q) continue; let div = u[c + ny] - u[c] + v[c + 1] - v[c]; const o = dens[c] - rest; if (o > 0) div -= .7 * o; const p = -div / q * 1.85; u[c] -= a * p; u[c + ny] += b * p; v[c] -= d * p; v[c + 1] += e * p; }
    grid(false); }
  function write() { Hs.fill(0); Us.fill(0); Cn.fill(0); for (let i = 0; i < n; i++) { const f = px[i] / h - .5, a = clamp(Math.floor(f), 0, nx - 2), w = f - a; Hs[a] += 1 - w; Hs[a + 1] += w; Us[a] += vx[i] * (1 - w); Us[a + 1] += vx[i] * w; }
    const vol = h * h / (rest || 4) / h; for (let i = 0; i < nx; i++) { const a = Math.max(0, i - 1), b = Math.min(nx - 1, i + 1), c = (Hs[a] + 2 * Hs[i] + Hs[b]) / 4, U = (Us[a] + 2 * Us[i] + Us[b]) / Math.max(c * 4, 1e-3); const hh = c * vol, by = (bed[i] + bed[i + 1]) / 2 + base_; const st = (Hs[a] - Hs[b]) * vol / (2 * h); row.set([by + hh, clamp(U, -4, 4), clamp((st - .16) * 3, 0, 1) * sst(.02, .1, hh), hh > .018 ? 1 : 0], i * 4); }
    gl.bindTexture(gl.TEXTURE_2D, X.hist.tex); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, wr, nx, 1, gl.RGBA, gl.FLOAT, row); wr = (wr + 1) % 256; }
  function draw() { const c = $('sc'), g = c.getContext('2d'), k = c.width / (nx * h), H = c.height; g.clearRect(0, 0, c.width, H); const Y = (y) => H - y * k * 1.45 + 4; g.fillStyle = '#c9a877'; g.beginPath(); g.moveTo(0, H); for (let i = 0; i <= nx; i++) g.lineTo(i * h * k, Y(bed[i])); g.lineTo(c.width, H); g.fill(); for (let i = 0; i < n; i++) { const q = Math.min(1, Math.hypot(vx[i], vy[i]) / 2.6); g.fillStyle = q > .62 ? '#f2fffd' : q > .3 ? '#8fdcd9' : '#3aa7b0'; g.fillRect(px[i] * k - 1.5, Y(py[i]) - 1.5, 3.4, 3.4); } }
  return { init, step, write, draw, get wr() { return wr; }, get n() { return n; } };
};
let flip = makeFlip();

// ── One step of time ──
let dirty = 2, tool = [0, 0, 1, 0], ptool = [0, 0, 1, 0], drop_ = [0, 0, 0, 0], stamps = [], flipAcc = 0, rephase = [0, 0], fphase = 0, fphPrev = 0, slowT = 0;
const need = (...ids) => ids.some((i) => Tv[BYID[i].layer] > .01), bench = { on: false, stop: false };
function solve(dt) {
  const m = S.method;
  if (m === 0 || m === 1 || m === 3 || (m === 6 && !rec.ready)) {
    const n = clamp(Math.ceil(dt / (dx * (m === 1 ? .055 : .036))), 1, 14), d = dt / n; const t1 = time;
    for (let i = 0; i < n; i++) { time = t1 - dt + d * (i + 1); setSwell();
      if (m === 1) { pass('pipeq', X.Q.w_, base(d), { uS: X.S.r, uB: X.B.r, uQ: X.Q.r }); X.Q.swap(); pass('pipeh', X.S.w_, base(d), { uS: X.S.r, uB: X.B.r, uQ: X.Q.r }); }
      else pass('swe', X.S.w_, base(d), { uS: X.S.r, uB: X.B.r, uLanes: m === 3 ? 1 : 0 }); X.S.swap(); }
    if (rec.on) recFrame(); return; }
  setSwell();
  if (m === 2) { const n = clamp(Math.ceil(dt / (dx * .09)), 1, 8); for (let i = 0; i < n; i++) { pass('wave', X.Q.w_, base(dt / n), { uQ: X.Q.r, uB: X.B.r }); X.Q.swap(); } ana(2); }
  else if (m === 4) { flipAcc = Math.min(flipAcc + dt, .034); while (flipAcc > 1 / 60 - 1e-4) { flipAcc -= 1 / 60; flip.step(1 / 60); flip.write(); } ana(4, { uHistT: (flip.wr - .5) / 256 }); }
  else if (m === 5) { stepParticles(dt); ana(5); }
  else if (m === 6) { const f = ((time - rec.t0) / S.per * LOOP) % LOOP, a = Math.floor(f); ana(6, { uRecA: a, uRecF: f - a, uRecB: a < 7 ? a + LOOP : -1 }); }
  else ana(m);
}
function step(dt) {
  if (dt <= 0) dt = 0; time += dt; frame++;
  const slow = 1 - Math.exp(-Math.max(dt, .004) * 7); for (let i = 0; i < Tv.length; i++) Tv[i] = Math.abs(on[i] - Tv[i]) < .01 ? on[i] : lerp(Tv[i], on[i], slow);
  if (frame % 2 === 0 || tool[3]) { pass('bed', X.B.w_, base(dt * 2), { uB: X.B.r, uBase: X.base, uRk: X.Rk, uD: X.D, uTool: tool, uSnap: 0 }); X.B.swap(); }
  if (ptool[3]) { if (S.method === 2) { pass('pokeq', X.Q.w_, base(dt), { uQ: X.Q.r, uTool: ptool }); X.Q.swap(); } else if (S.method !== 5) { pass('poke', X.S.w_, base(dt), { uS: X.S.r, uTool: ptool }); X.S.swap(); } }
  if (dt > 0) {
    solve(dt); display(); const b = base(dt);
    pass('foam', X.F.w_, b, { uF: X.F.r, uD: X.D, uS: X.S.r, uB: X.B.r, uBr: X.Br }); X.F.swap();
    // Two copies of the foam pattern, refreshed half a cycle apart, each while it is invisible
    fphase = (time / 5) % 1; const re = [fphPrev < .5 && fphase >= .5 ? 1 : 0, fphase < fphPrev ? 1 : 0]; fphPrev = fphase;
    if (need('adv')) { pass('adv', X.A.w_, b, { uA: X.A.r, uD: X.D, uRe: re }); X.A.swap(); }
    if (need('wet', 'film', 'strand', 'marks', 'rhomb', 'holes')) { pass('wet', X.Wt.w_, b, { uWt: X.Wt.r, uD: X.D, uF: X.F.r, uB: X.B.r, uDry: S.dry }); X.Wt.swap(); }
    if (need('prints', 'halo')) { walker(dt); const st = new Float32Array(16); stamps.splice(0, 4).forEach((s, i) => st.set(s, i * 4)); pass('fine', X.Dt.w_, b, { uDtx: X.Dt.r, uD: X.D, uStamp: st, uDR: DR }); X.Dt.swap(); } else stamps.length = 0;
    if (need('splash')) { pass('rwet', X.Rw.w_, b, { uRw: X.Rw.r, uD: X.D, uBr: X.Br }); X.Rw.swap(); const J = FX.J; gl.bindFramebuffer(gl.FRAMEBUFFER, J.fb[1 - J.i]); gl.viewport(0, 0, 128, 128); use(prog('jet'), b, { uP: J.P[J.i], uV: J.V[J.i], uD: X.D, uBr: X.Br, uRocks: rockU }); gl.bindVertexArray(vaoQ); gl.drawArrays(gl.TRIANGLES, 0, 3); J.i = 1 - J.i; }
    if (need('spray', 'mist')) { gl.bindFramebuffer(gl.FRAMEBUFFER, FX.sprFb[1 - FX.sp]); gl.viewport(0, 0, 96, 96); use(prog('spr'), b, { uP: FX.P[FX.sp], uV: FX.V[FX.sp], uD: X.D, uF: X.F.r }); gl.bindVertexArray(vaoQ); gl.drawArrays(gl.TRIANGLES, 0, 3); FX.sp = 1 - FX.sp; }
    if (need('fleck', 'drift')) { pass('flt', FX.G.w_, b, { uG: FX.G.r, uD: X.D, uF: X.F.r, uBr: X.Br, uDrop: drop_, uInit: 0 }); FX.G.swap(); }
  }
  if (dirty > 0 || (frame % 20 === 0 && !bench.on) || tool[3]) { pass('bedr', X.Br, base(dt), { uB: X.B.r, uSun: sunD }); if (dirty > 0) dirty--; }
  tool[3] = 0; ptool[3] = 0; drop_[3] = 0;
}
let walk = { x: -9.4, z: 2.1, side: 1, wait: .2, dir: 1 };
function walker(dt) { if (!isOn('prints')) return; walk.wait -= dt; if (walk.wait > 0) return; walk.wait = .5; const nx = walk.x + .56 * walk.dir; const zc = (x) => 2.35 + shoreZ(x) * .35 + .5 * Math.sin(x * .55 + walk.lane); walk.lane = walk.lane || 0; const z = zc(nx), a = Math.atan2(nx - walk.x, -(z - zc(walk.x))); stamps.push([nx - Math.cos(a) * -.075 * walk.side, z + Math.sin(a) * .075 * walk.side, a, walk.side]); walk.side *= -1; walk.x = nx; if (Math.abs(walk.x) > 9.3) { walk.dir *= -1; walk.lane += 1.7; walk.wait = 3.5; } }

// ── Sun and sky ──
let sunD = [0, 1, 0], sunC = [1, 1, 1], amb = [1, 1, 1], skyDirty = true;
function setSun() { const e = S.sun * Math.PI / 180, a = S.az * Math.PI / 180, g = S.beach === 'grey' ? 1 : 0; sunD = [Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)]; const d = sst(.0, .5, sunD[1]); sunC = [2.5, lerp(1.35, 2.34, d), lerp(.62, 2.02, d)].map((c, i) => lerp(c * lerp(.75, 1, d), [.95, .97, 1][i], g * .86)); amb = [lerp(.42, .50, d), lerp(.44, .63, d), lerp(.56, .78, d)].map((c) => lerp(c, .62, g)); skyDirty = true; dirty = 2; }
function drawSky() { pass('sky', FX.sky, base(0), { uSun: sunD, uSunC: sunC, uGrey: S.beach === 'grey' ? 1 : 0 }); gl.bindTexture(gl.TEXTURE_2D, FX.sky.tex); gl.generateMipmap(gl.TEXTURE_2D); skyDirty = false; }

// ── Camera ──
const cam = { x: 0, z: 0, yaw: .62, p: .26, d: 15, g: null, eye: [0, 5, 10] };
function camGo(c, now) { cam.g = { x: c[0], z: c[1], yaw: c[2], p: c[3], d: c[4] * (innerWidth < innerHeight ? 1.12 : 1) }; if (now) { Object.assign(cam, cam.g); cam.g = null; } }
let VP = new Float32Array(16), view = {};
let L_ = { as: 1, sh: .2, r: [] };   // where on the canvas we draw, see layout()
function camera(dt) {
  if (cam.g) { const k = 1 - Math.exp(-dt * 3.2); let dy = cam.g.yaw - cam.yaw; dy -= 2 * Math.PI * Math.round(dy / (2 * Math.PI)); cam.yaw += dy * k; for (const q of ['x', 'z', 'p', 'd']) cam[q] = lerp(cam[q], cam.g[q], k); if (Math.abs(cam.g.d - cam.d) < .02 && Math.abs(dy) < .003) cam.g = null; }
  cam.p = clamp(cam.p, .04, 1.5); cam.d = clamp(cam.d, 1.6, 60); cam.z = clamp(cam.z, -26, 12); if (cam.x > W / 2) cam.x -= W; if (cam.x < -W / 2) cam.x += W;
  const ty = Math.max(bedAt(cam.x, cam.z), S.tide) + .1, cp = Math.cos(cam.p), sp_ = Math.sin(cam.p), sy = Math.sin(cam.yaw), cy = Math.cos(cam.yaw); const e = [cam.x + cam.d * sy * cp, ty + cam.d * sp_, cam.z + cam.d * cy * cp]; e[1] = Math.max(e[1], Math.max(bedAt(e[0], e[2]), S.tide + S.amp * .6) + .45); cam.eye = e;
  const f = [cam.x - e[0], ty - e[1], cam.z - e[2]], l = Math.hypot(...f); f.forEach((_, i) => { f[i] /= l; }); const rl = Math.hypot(f[2], f[0]), r = [-f[2] / rl, 0, f[0] / rl], u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
  const as = L_.as, tan = as < 1 ? .62 : .44, tx = tan * as, n = .12, fa = 2200, sh = L_.sh;
  const P = [1 / tx, 0, 0, 0, 0, 1 / tan, 0, 0, 0, -sh, -(fa + n) / (fa - n), -1, 0, 0, -2 * fa * n / (fa - n), 0], V = [r[0], u[0], -f[0], 0, r[1], u[1], -f[1], 0, r[2], u[2], -f[2], 0, -(r[0] * e[0] + r[1] * e[1] + r[2] * e[2]), -(u[0] * e[0] + u[1] * e[1] + u[2] * e[2]), f[0] * e[0] + f[1] * e[1] + f[2] * e[2], 1];
  for (let c = 0; c < 4; c++) for (let q = 0; q < 4; q++) VP[c * 4 + q] = P[q] * V[c * 4] + P[4 + q] * V[c * 4 + 1] + P[8 + q] * V[c * 4 + 2] + P[12 + q] * V[c * 4 + 3];
  view = { f, r, u, tx, tan, sh };
}
const seen = (x0, x1, y0, y1, z0, z1) => { let m = [0, 0, 0, 0, 0]; for (let i = 0; i < 8; i++) { const x = i & 1 ? x1 : x0, y = i & 2 ? y1 : y0, z = i & 4 ? z1 : z0, c = (k) => VP[k] * x + VP[4 + k] * y + VP[8 + k] * z + VP[12 + k], w = c(3), a = c(0), b = c(1); m[0] += a < -w; m[1] += a > w; m[2] += b < -w; m[3] += b > w; m[4] += w < 0; } return !m.includes(8); };
function pick(cx, cy) { const q = L_.r.find((q) => cx >= q.c[0] && cx <= q.c[0] + q.c[2] && cy >= q.c[1] && cy <= q.c[1] + q.c[3]); if (!q) return null; const [ox, oy, ow, oh] = q.p, nx = (cx - ox) / ow * 2 - 1, ny = 1 - (cy - oy) / oh * 2, v = view, d = [0, 1, 2].map((i) => v.f[i] + v.r[i] * nx * v.tx + v.u[i] * (ny - v.sh) * v.tan); let t = .5; const e = cam.eye; for (let i = 0; i < 160; i++) { const x = e[0] + d[0] * t, y = e[1] + d[1] * t, z = e[2] + d[2] * t, g = Math.max(bedAt(((x + W / 2) % W + W) % W - W / 2, z), S.tide); if (y < g + .02) return z > Z0 && z < Z0 + L ? [((x + W / 2) % W + W) % W - W / 2, z] : null; t += Math.max(.02, (y - g) * .5); if (t > 150) return null; } return null; }

// ── Draw ──
function draw(k = 0) {
  if (skyDirty) drawSky(); const box = L_.r[k];
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(...box.v); gl.enable(gl.SCISSOR_TEST); gl.scissor(...box.s); gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT); gl.disable(gl.BLEND);
  const b = base(0), B = BEACH[S.beach], ph = .5 - .5 * Math.cos(2 * Math.PI * fphase), light = { uSun: sunD, uSunC: sunC, uAmb: amb, uEye: cam.eye, uSky: FX.sky, uView: S.view, uVP: VP };
  const tiles = []; for (let t = -4; t <= 4; t++) if (seen(t * W - W / 2, t * W + W / 2, -2, 5, -900, 90)) tiles.push(t);
  // Foam pattern copy one is hidden at phase .5, copy two at phase 0
  let P = use(prog('surf', 'surfV', GL_LIGHT), b, light, { uD: X.D, uF: X.F.r, uWt: X.Wt.r, uA: X.A.r, uBr: X.Br, uDtx: X.Dt.r, uTexA: FX.a, uTexR: FX.r, uSd: X.sd, uSand: B.sand, uAbs: B.abs, uScat: B.scat, uPh: [ph, 0], uDR: DR, uDry: S.dry });
  for (const t of tiles) { const g = Math.abs(t * W - cam.eye[0]) < W * 1.2 ? X.fine : X.coarse; gl.uniform1f(P.u.uTile.l, t); if (P.u.uFine) gl.uniform1f(P.u.uFine.l, t === 0 ? 1 : 0); gl.bindVertexArray(g.v); gl.drawElements(gl.TRIANGLES, g.n, gl.UNSIGNED_INT, 0); }
  const near = tiles.filter((t) => Math.abs(t) < 3);
  if (Tv[BYID.rocks.layer] > .3) { P = use(prog('rock', 'rockV', GL_LIGHT), b, light, { uTexA: FX.a, uTexR: FX.r, uWt: X.Wt.r, uD: X.D, uBr: X.Br, uRw: X.Rw.r }); for (const t of near) ROCKS.forEach((r, i) => { const y = rockY(r), x = r[0] + t * W, s = r[2] * 1.4; if (!seen(x - s, x + s, y - s, y + s, r[1] - s, r[1] + s)) return; gl.uniform1f(P.u.uTile.l, t); gl.uniform4fv(P.u.uXf.l, [r[0], y, r[1], r[5]]); gl.uniform3fv(P.u.uSc.l, [r[2], r[3], r[4]]); const k = FX.rocks[i % 3]; gl.bindVertexArray(k.v); gl.drawElements(gl.TRIANGLES, k.n, gl.UNSIGNED_SHORT, 0); }); }
  if (Tv[BYID.drift.layer] > .02) { P = use(prog('wood', 'woodV', GL_LIGHT), b, light, { uTexA: FX.a, uG: FX.G.r, uD: X.D }); for (const t of near) WOOD.forEach((m, i) => { gl.uniform1f(P.u.uTile.l, t); gl.uniform1f(P.u.uKind.l, i); gl.bindVertexArray(m.v); gl.drawElementsInstanced(gl.TRIANGLES, m.n, gl.UNSIGNED_SHORT, 0, 40); }); }
  gl.depthFunc(gl.LEQUAL); const v = view; use(prog('bg', 'bgV', GL_LIGHT), b, light, { uFw: v.f.map((c, i) => c - v.u[i] * v.sh * v.tan), uR: v.r.map((c) => c * v.tx), uU: v.u.map((c) => c * v.tan) }); gl.bindVertexArray(vaoQ); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.depthFunc(gl.LESS);
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); const uPx = box.v[3] / view.tan * .5;
  if (Tv[BYID.fleck.layer] > .02) { P = use(prog('fleck', 'fleckV', GL_LIGHT), b, light, { uG: FX.G.r, uD: X.D, uPx }); for (const t of near) { gl.uniform1f(P.u.uTile.l, t); gl.drawArrays(gl.POINTS, 0, 96 * 96 - 160); } }
  if (need('splash') && need('rocks')) { const J = FX.J; P = use(prog('jetF', 'jetV', GL_LIGHT), b, light, { uP: J.P[J.i], uV: J.V[J.i], uTexA: FX.a, uPx, uAs: L_.as, uTan: view.tan }); for (const t of near) if (Math.abs(t) < 2) { gl.uniform1f(P.u.uTile.l, t); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, 128 * 128); } }
  if (need('spray', 'mist')) P = use(prog('spray', 'sprV', GL_LIGHT), b, light, { uP: FX.P[FX.sp], uV: FX.V[FX.sp], uPx }); if (need('spray', 'mist')) for (const t of near) { gl.uniform1f(P.u.uTile.l, t); gl.drawArrays(gl.POINTS, 0, 96 * 96); }
  gl.disable(gl.SCISSOR_TEST); gl.depthMask(true); gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
}

// ── Once-only textures and particle stores ──
FX.rocks = [rockMesh(1), rockMesh(2), rockMesh(3)];
FX.a = target(1024, 1024, gl.RGBA8, { mip: 1, repT: 1 }); FX.r = target(512, 512, gl.RGBA8, { mip: 1, repT: 1 }); FX.sky = target(1024, 256, F16, { mip: 1 }); FX.meter = target(8, 1, gl.RGBA8, { near: 1 });
const stub = { T: Tv, uT: 0, uDt: 0, uTide: 0, uDx: 1, uN: [1, 1], uSw: sw, uSp: sp }; pass('texA', FX.a, stub); pass('texR', FX.r, stub);
const an = gl.getExtension('EXT_texture_filter_anisotropic'); [FX.a, FX.r].forEach((t) => { gl.bindTexture(gl.TEXTURE_2D, t.tex); gl.generateMipmap(gl.TEXTURE_2D); if (an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, 4); });
function store(n) {   // position and velocity textures, written together
  const P = [0, 1].map(() => tex(n, n, F32, { near: 1 })), V = [0, 1].map(() => tex(n, n, F32, { near: 1 }));
  const fb = [0, 1].map((i) => { const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); [P, V].forEach((t, k) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + k, gl.TEXTURE_2D, t[i].tex, 0)); gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); return f; });
  return { P, V, fb, i: 0 };
}
function particles() {
  const a = store(96); FX.P = a.P; FX.V = a.V; FX.sprFb = a.fb; FX.sp = 0; FX.J = store(128); FX.G = pair(96, 96, F32, { near: 1 });
}
particles();
function initFloat() { pass('flt', FX.G.w_, base(0), { uG: FX.G.r, uD: X.D, uF: X.F.r, uBr: X.Br, uDrop: drop_, uInit: 1 }); FX.G.swap(); }

// ── A second copy of the beach, for comparing ──
let other = null;
const grab = () => ({ X, rec, wp, on, Tv, stamps, walk, flipAcc, fphase, fphPrev, dirty, flip, method: S.method, fx: { P: FX.P, V: FX.V, sp: FX.sp, sprFb: FX.sprFb, G: FX.G, J: FX.J } });
function put(o) { ({ X, rec, wp, on, Tv, stamps, walk, flipAcc, fphase, fphPrev, dirty, flip } = o); S.method = o.method; Object.assign(FX, o.fx); }
function swap() { const t = grab(); put(other); other = t; }
const both = (f) => { f(); if (other) { swap(); f(); swap(); } };
function split() {   // copy the live beach, so both sides start from the same moment
  const a = grab(); put({ ...a, X: {}, rec: { on: false, ready: false, i: 0, next: 0, t0: 0 }, wp: { list: a.wp.list.map((p) => ({ ...p })), last: a.wp.last }, on: on.slice(), Tv: Tv.slice(), stamps: [], walk: { ...walk }, flip: makeFlip(), fx: {} });
  if (S.method === 4 || S.method === 6) S.method = 0;
  alloc(); particles(); X.fine = a.X.fine; X.coarse = a.X.coarse; computeBase(); drawRocks();
  const blit = (s, d) => { gl.bindFramebuffer(gl.READ_FRAMEBUFFER, s.fb); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, d.fb); gl.blitFramebuffer(0, 0, s.w, s.h, 0, 0, d.w, d.h, gl.COLOR_BUFFER_BIT, gl.NEAREST); };
  for (const k of ['S', 'Q', 'B', 'F', 'Wt', 'A', 'Dt']) blit(a.X[k].r, X[k].r); blit(a.X.D, X.D); blit(a.X.Br, X.Br); blit(a.fx.G.r, FX.G.r); dirty = 2; other = grab(); put(a);
}
function unsplit() { if (!other) return; swap(); X.fine = X.coarse = null; freeX(); [...FX.P, ...FX.V].forEach(drop); FX.sprFb.forEach((f) => gl.deleteFramebuffer(f)); [...FX.J.P, ...FX.J.V].forEach(drop); FX.J.fb.forEach((f) => gl.deleteFramebuffer(f)); FX.G.free(); swap(); other = null; }
function stepAll(dt) { const a = [...tool], b = [...ptool], c = [...drop_], st = stamps.slice(); step(dt); if (!other) return; const t = time; time -= dt; frame--; swap(); [tool, ptool, drop_] = [a, b, c]; stamps.push(...st.filter((s) => s.user)); step(dt); swap(); time = t; }
function drawAll() { if (!other) { draw(0); return; } gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.clearColor(.043, .227, .263, 1); gl.clear(gl.COLOR_BUFFER_BIT); draw(0); swap(); draw(1); swap(); }
