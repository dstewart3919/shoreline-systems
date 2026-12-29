// ── Sound: two bands of noise that follow the breaking and the wash ──
const snd = { on: false, ctx: null, k: 0, s: 0 }; let pbo = null, sync = null;
function sndStart() {
  const C = window.AudioContext || window.webkitAudioContext; if (!C) return; const c = (snd.ctx = snd.ctx || new C()); c.resume(); if (snd.g) { snd.g.gain.setTargetAtTime(.9, c.currentTime, .2); return; }
  const len = c.sampleRate * 4, b = c.createBuffer(2, len, c.sampleRate); for (let q = 0; q < 2; q++) { const d = b.getChannelData(q); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1; }
  snd.g = c.createGain(); snd.g.gain.value = 0; snd.g.gain.setTargetAtTime(.9, c.currentTime, .3); snd.g.connect(c.destination);
  const band = (type, f, q) => { const s = c.createBufferSource(), l = c.createBiquadFilter(), g = c.createGain(); s.buffer = b; s.loop = true; l.type = type; l.frequency.value = f; l.Q.value = q; g.gain.value = 0; s.connect(l); l.connect(g); g.connect(snd.g); s.start(0, Math.random() * 3); return { l, g }; };
  snd.low = band('lowpass', 420, .3); snd.mid = band('bandpass', 900, .4); snd.fizz = band('highpass', 3800, .3);
}
function meter() {
  if (!snd.on || !snd.ctx) return;
  if (sync) { const st = gl.clientWaitSync(sync, 0, 0); if (st === gl.TIMEOUT_EXPIRED) return; gl.deleteSync(sync); sync = null; const a = new Uint8Array(32); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo); gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, a); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null); let k = 0, s = 0; for (let i = 0; i < 8; i++) { k += a[i * 4]; s += a[i * 4 + 1]; } snd.k = k / 2040; snd.s = s / 2040; const t = snd.ctx.currentTime, r = S.time > 0 ? 1 : 0; snd.low.g.gain.setTargetAtTime(r * (.05 + snd.k * 1.5), t, .18); snd.mid.g.gain.setTargetAtTime(r * (.015 + snd.k * .55 + snd.s * .22), t, .14); snd.fizz.g.gain.setTargetAtTime(r * (.006 + snd.s * .24), t, .25); snd.low.l.frequency.setTargetAtTime(260 + snd.k * 900, t, .2); }
  if (frame % 4) return; pass('meter', FX.meter, base(0), { uF: X.F.r, uD: X.D }); if (!pbo) { pbo = gl.createBuffer(); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo); gl.bufferData(gl.PIXEL_PACK_BUFFER, 32, gl.STREAM_READ); } gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo); gl.readPixels(0, 0, 8, 1, gl.RGBA, gl.UNSIGNED_BYTE, 0); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null); sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
}

// ── Interface ──
let tipT; function tip(m) { const t = $('tip'); t.textContent = m; t.classList.add('show'); clearTimeout(tipT); tipT = setTimeout(() => t.classList.remove('show'), 2600); }
const REACTS = [1, 1, 1, 1, 0, 1, 0, 0, 0, 0, 0, 0];
function setMethod(m) {
  if (m === S.method && !(m === 6 && !rec.ready && !rec.on)) return; const was = S.method; S.method = m; rec.on = false; $('slice').hidden = m !== 4 || !!cmp;
  if (m === 1) clear(X.Q); if (m === 2) qinit();
  if (m === 4) { flip.init(); for (let i = 0; i < 300; i++) { flip.step(1 / 60); flip.write(); } flipAcc = 0; }
  if (m === 5) { wp.list.length = 0; const c = S.per * .82 * 3.6; wp.last = Math.floor(time / (S.per * .82)); for (let i = 0; i < 4; i++) wpCrest(Z0 + 2 + i * c * .62, wp.last - i); }
  if (m === 6) { if (rec.ready) rec.t0 = time; else { startRec(); if (was > 3 || was === 2) ana(8); tip('Recording ' + Math.round(S.per * REC / LOOP) + ' seconds of simulation'); } }
  if ((m < 2 || m === 3) && (was > 3 || was === 2)) { setSwell(); ana(8); }
}
let restT; const reshape = () => { clearTimeout(restT); restT = setTimeout(() => both(() => { computeBase(); rec.ready = false; if (S.method === 4) { flip.init(); for (let i = 0; i < 200; i++) { flip.step(1 / 60); flip.write(); } } if (S.method === 6) startRec(); }), 60); };
function toggle(t, v) { on[t.layer] = v ? 1 : 0; if (t.id === 'shade') dirty = 3; if (['bar', 'rip', 'cusps', 'rocks'].includes(t.id)) reshape(); }
function go(i, now) {
  S.at = (i + TECH.length) % TECH.length; const t = TECH[S.at]; if (t.method !== undefined) setMethod(t.method); else setMethod(S.keep); if (cmp) pairUp(); camGo(t.cam === CAM.sunward ? [1, -3, -S.az * Math.PI / 180, .15, 11] : t.cam, now); card(); if (!$('list').hidden) list();
}
function card() {
  const t = TECH[S.at], g = TECH.filter((x) => x.group === t.group).sort(fast), m = t.method !== undefined; $('grp').textContent = `${t.group}, ${g.indexOf(t) + 1} of ${g.length}`; $('nm').textContent = t.name; $('ds').textContent = t.desc;
  const v = m ? S.keep === t.method : !!on[t.layer]; $('sw').hidden = false; $('sw').setAttribute('aria-checked', v); $('swt').textContent = m ? (v ? 'In use' : 'Use') : v ? 'On' : 'Off'; $('stat').textContent = TECH[S.method].name; $('sw').hidden = !!cmp; perfLine(t);
}

// ── Speed ranking ──
// Until this device has been timed, the order comes from how much work each technique does.
let perf = null, sortBy = 'speed'; try { const p = JSON.parse(localStorage.getItem('shoreline-speed')); if (p && p.ms && p.parts) { if (p.v !== 2) delete p.ms.splash; perf = p; }   // the rock splash was rebuilt, so its old time no longer counts
  sortBy = localStorage.getItem('shoreline-sort') || 'speed'; } catch (e) { /* no storage here */ }
const keepIt = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* no storage here */ } };
const FREE = ['sets', 'cross', 'surge', 'bar', 'rip', 'cusps'];   // these only change the numbers going in
const cost = (t) => (FREE.includes(t.id) ? -1 : perf && t.id in perf.ms ? (perf.ms[t.id] || EST[t.id] * 1e-6) : EST[t.id]);
const fast = (a, b) => cost(a) - cost(b);
const ranked = () => TECH.slice().sort(fast);
const ordered = () => (sortBy === 'speed' ? ranked() : [...new Set(TECH.map((t) => t.group))].flatMap((g) => TECH.filter((t) => t.group === g).sort(fast)));
const ms = (v) => (v >= 10 ? v.toFixed(1) : v.toFixed(2)) + ' ms';
const costText = (t) => (FREE.includes(t.id) ? 'Free' : !perf || !(t.id in perf.ms) ? '' : perf.ms[t.id] ? ms(perf.ms[t.id]) : 'Too small to time');
function perfLine(t) { const c = costText(t), k = ranked().indexOf(t) + 1; $('pf').textContent = FREE.includes(t.id) ? 'Free, adds no work' : c ? `${c}${/ms$/.test(c) ? ' a frame' : ''}, speed rank ${k} of ${TECH.length}` : `Speed rank about ${k} of ${TECH.length}, not tested`; }
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; if (tag === 'button') e.type = 'button'; return e; };
const QNAME = { low: 'Low', medium: 'Medium', high: 'High', ultra: 'Ultra' };
function list() {
  const l = $('list'); l.textContent = '';
  if (bench.on) { l.append(el('h2', '', bench.title), el('p', '', bench.now)); const p = el('div', 'prog'), i = el('i'); i.style.width = bench.f * 100 + '%'; p.append(i); const s = el('button', 'act', 'Stop'); s.onclick = () => { bench.stop = true; }; l.append(p, s); return; }
  const row = el('div', 'bar2'), run = el('button', 'act main', perf && perf.parts ? 'Test speed again' : 'Test speed'), qt = el('button', 'act', 'Test quality levels'); run.onclick = () => speedTest(); qt.onclick = () => qualityTest(); row.style.marginTop = '4px'; row.append(run, qt); l.append(row);
  if (perf && perf.parts) {
    const w = perf.parts.water, a = perf.parts.layers, d = perf.parts.draw, tot = perf.frame, k = 100 / Math.max(16.7, tot);
    l.append(el('p', '', `A full frame takes ${ms(tot)} here with everything on. ${tot <= 16.7 ? `That is ${Math.round(tot / 16.7 * 100)}% of the time you have at 60 frames a second.` : `That is over the 16.7 ms you have at 60 frames a second.`}`));
    const b = el('div', 'bud'), key = el('div', 'key'); [['w', w, 'Water'], ['l', a, 'Foam, sand, particles'], ['d', d, 'Drawing']].forEach(([c, v, n]) => { const i = el('i', c); i.style.width = v * k + '%'; b.append(i); const s = el('span'), j = el('i'); j.style.background = { w: '#48c4cb', l: '#f4fffd', d: '#ff9b7d' }[c]; s.append(j, `${n} ${ms(v)}`); key.append(s); });
    l.append(b, key, el('p', '', `Timed at ${QNAME[perf.q]} quality, ${perf.px}. For water, the time is its simulation. For everything else, it is what you save by turning it off.`));
  } else l.append(el('p', '', 'This order is an estimate. Test speed to time every technique on this device, which takes about half a minute.'));
  if (perf && perf.levels) { l.append(el('h3', '', 'Full frame at each quality')); for (const q in perf.levels) { const r = el('button', 'tr' + (q === qNow() ? ' sel' : '')); r.style.setProperty('--w', Math.min(100, perf.levels[q] / Math.max(...Object.values(perf.levels)) * 100) + '%'); const n = el('span', '', QNAME[q]); r.append(el('b'), n, el('span', '', `${ms(perf.levels[q])}, ${perf.levels[q] <= 13 ? 'smooth' : perf.levels[q] <= 16.7 ? 'just fits' : 'too slow for 60'}`)); r.onclick = () => { S.q = q; $('q').value = q; resScale = 1; rebuild(); tip(QNAME[q] + ' quality'); list(); }; l.append(r); } }
  const g = el('div', 'seg'); [['speed', 'Fastest first'], ['group', 'By group']].forEach(([k, n]) => { const b = el('button', '', n); b.setAttribute('aria-pressed', sortBy === k); b.onclick = () => { sortBy = k; keepIt('shoreline-sort', k); list(); }; g.append(b); }); l.append(g);
  const top = perf ? Math.max(...TECH.map((t) => perf.ms[t.id] || 0)) : 0, rk = ranked(), off = cmp ? cmp.on0 : on; let grp = '';
  ordered().forEach((t) => { if (sortBy === 'group' && t.group !== grp) l.append(el('h3', '', (grp = t.group))); const b = el('button', 'tr' + (t === TECH[S.at] ? ' sel' : '')); if (top) b.style.setProperty('--w', (perf.ms[t.id] || 0) / top * 100 + '%'); const n = el('span', '', t.name); n.style.whiteSpace = 'normal'; const sub = (sortBy === 'speed' ? t.group : '') + (t.method === undefined && !off[t.layer] ? (sortBy === 'speed' ? ', ' : '') + 'off' : ''); if (sub) n.append(el('em', '', sub)); b.append(el('b', '', rk.indexOf(t) + 1), n, el('span', '', costText(t))); b.onclick = () => { shut(); go(TECH.indexOf(t)); }; l.append(b); });
}
const shut = () => { $('list').hidden = true; $('all').setAttribute('aria-expanded', 'false'); $('all').textContent = 'See all'; };

// ── Timing. Each batch ends by reading back a pixel, so the clock stops only when the graphics chip is done ──
const px1 = new Uint8Array(4), pxf = new Float32Array(4), idle = () => new Promise((r) => requestAnimationFrame(r));
const endDraw = () => { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px1); };
const endSim = () => { gl.bindFramebuffer(gl.FRAMEBUFFER, X.S.r.fb); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.FLOAT, pxf); };
const batch = (f, n, end) => { const t = performance.now(); for (let i = 0; i < n; i++) f(); end(); return performance.now() - t; };
const mid = (a) => { const s = a.slice().sort((x, y) => x - y), n = s.length; if (n < 5) return s.reduce((x, y) => x + y, 0) / n; const c = s.slice(Math.floor(n / 4), Math.ceil(n * 3 / 4)); return c.reduce((x, y) => x + y, 0) / c.length; };   // average of the middle half
const reps = (f, end, want) => { batch(f, 2, end); let n = 2, t = batch(f, n, end); while (t < want * .6 && n < 256) { n = Math.min(256, Math.max(n + 1, Math.ceil(n * want / Math.max(t, .5)))); t = batch(f, n, end); } return n; };
const FR = 1 / 60, frameOnce = () => { step(FR); draw(0); };
async function timeIt(f, end, want = 14, rounds = 6) { end(); const n = reps(f, end, want), a = []; for (let i = 0; i < rounds; i++) { a.push(batch(f, n, end) / n); await idle(); if (bench.stop) throw 'stop'; end(); } return mid(a); }
async function timed(title, job) {   // runs a test with the page paused, then puts everything back
  if (bench.on) return; stopCmp(); clearTimeout(restT); const at = S.at, was = S.method, on0 = on.slice(), c0 = { ...cam }, q0 = S.q; Object.assign(bench, { on: true, stop: false, title, now: 'Warming up', f: 0 }); const lock = [$('card'), $('tools'), document.querySelector('.topr')]; lock.forEach((e) => { e.inert = true; }); $('set').classList.remove('open'); $('list').hidden = false; list(); await idle(); await idle();
  let ok = false; try { on.fill(1); Tv.fill(1); if (on0.some((v, i) => !v && ['bar', 'rip', 'cusps', 'rocks'].includes(LAYER[i].id))) computeBase(); camGo(CAM.wide, true); camera(0); setMethod(0); for (let i = 0; i < 12; i++) frameOnce(); endDraw(); await job(); ok = true; } catch (e) { if (e !== 'stop') fail('The speed test stopped: ' + (e.message || e)); }
  on0.forEach((v, i) => { on[i] = v; Tv[i] = v; }); if (S.q !== q0) { S.q = q0; build(); initFloat(); } else computeBase(); Object.assign(cam, c0); rec.ready = false; rec.on = false; S.at = at; setMethod(was); if (was === 6) startRec(); dirty = 3; bench.on = false; lock.forEach((e) => { e.inert = false; }); $('slice').hidden = S.method !== 4; card(); list(); $('list').scrollTop = 0; tip(ok ? 'Done' : 'Test stopped');
}
const say = async (t, f) => { bench.now = t; bench.f = f; list(); await idle(); if (bench.stop) throw 'stop'; };
function speedTest(rounds = 8) {
  return timed('Timing every technique', async () => {
    const out = {}, L = LAYER.filter((t) => !FREE.includes(t.id)), tot = METHODS.length + L.length + 1; let k = 0; const sim = () => { time += FR; solve(FR); };
    for (let m = 0; m < METHODS.length; m++) { await say(METHODS[m][1], k++ / tot); setMethod(m); if (m === 6) Object.assign(rec, { on: false, ready: true, t0: time }); $('slice').hidden = true; for (let i = 0; i < 3; i++) sim(); out[METHODS[m][0]] = Math.max(.001, await timeIt(sim, endSim, 14, Math.min(rounds, 6))); }
    rec.ready = false; await say('The whole frame', k++ / tot); setMethod(0); for (let i = 0; i < 6; i++) frameOnce(); const frameMs = await timeIt(frameOnce, endDraw, 24, rounds), drawMs = await timeIt(() => draw(0), endDraw, 24, Math.min(rounds, 6));
    const n = reps(frameOnce, endDraw, 24); if (frameMs > 50) rounds = Math.min(rounds, 4);   // keep it short on slow devices
    for (const t of L) { await say(t.name, k++ / tot); const i = t.layer, set1 = (v) => { on[i] = v; Tv[i] = v; }, d = []; let f = frameOnce, c = n, div = 1;
      if (t.id === 'shade') { f = () => pass('bedr', X.Br, base(0), { uB: X.B.r, uSun: sunD }); c = 12; div = 20; }   // shadows are refreshed every 20th frame
      const end = div > 1 ? () => { gl.bindFramebuffer(gl.FRAMEBUFFER, X.Br.fb); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.FLOAT, pxf); } : endDraw;
      for (let r = 0; r < rounds; r++) { const one = (v) => { set1(v); f(); end(); return batch(f, c, end) / c; }; let a, b; if (r % 2) { b = one(0); a = one(1); } else { a = one(1); b = one(0); } d.push((a - b) / div); await idle(); if (bench.stop) { set1(1); throw 'stop'; } } set1(1);
      const m = mid(d), sd = Math.sqrt(d.reduce((s, x) => s + (x - m) ** 2, 0) / Math.max(1, d.length - 1) / d.length); out[t.id] = m > Math.max(sd * 2, .003) && d.filter((x) => x > 0).length >= d.length * .75 ? m : 0; }   // 0 means lost in the noise
    const water = Math.min(out.swe, frameMs); perf = { v: 2, ms: out, frame: frameMs, parts: { water, draw: Math.min(drawMs, frameMs - water), layers: Math.max(0, frameMs - water - drawMs) }, q: qNow(), px: `${cv.width} × ${cv.height} pixels`, levels: perf && perf.levels }; keepIt('shoreline-speed', JSON.stringify(perf)); });
}
function qualityTest() {
  return timed('Timing each quality level', async () => { const lv = {}, qs = Object.keys(QN); for (let i = 0; i < qs.length; i++) { await say(QNAME[qs[i]] + ' quality', i / qs.length); S.q = qs[i]; build(); initFloat(); camera(0); for (let j = 0; j < 4; j++) frameOnce(); lv[qs[i]] = await timeIt(frameOnce, endDraw, 24, 6); }
    if (perf) { perf.levels = lv; keepIt('shoreline-speed', JSON.stringify(perf)); } else { perf = { ms: {}, levels: lv, only: 1 }; } });
}

// ── Side by side ──
let cmp = null, wipeAt = .5, wipeOn = false, cmpT = 0;
function layout() {   // which part of the canvas each picture gets, in page pixels, then canvas pixels
  const w = innerWidth, h = innerHeight, k = cv.width / w, box = (c, p) => { const t = ([x, y, a, b]) => [Math.round(x * k), Math.round(cv.height - (y + b) * k), Math.round(a * k), Math.round(b * k)]; return { c, p, v: t(p), s: t(c) }; };
  if (!cmp) { L_ = { as: w / h, sh: w < h ? .27 : .17, r: [box([0, 0, w, h], [0, 0, w, h])] }; return; }
  const d = $('tools').getBoundingClientRect(), beside = d.left > w * .3, aw = beside ? d.left - 10 : w, ah = Math.max(160, beside ? h : d.top - 8); let r;
  if (wipeOn) { const x = Math.round(aw * wipeAt), full = [0, 0, aw, ah]; r = [box([0, 0, x, ah], full), box([x, 0, aw - x, ah], full)]; }
  else if (aw / ah > 1.05) { const x = aw / 2; r = [box([0, 0, x - 1, ah], [0, 0, x - 1, ah]), box([x + 1, 0, x - 1, ah], [x + 1, 0, x - 1, ah])]; }
  else { const y = ah / 2; r = [box([0, 0, aw, y - 1], [0, 0, aw, y - 1]), box([0, y + 1, aw, y - 1], [0, y + 1, aw, y - 1])]; }
  L_ = { as: r[0].p[2] / r[0].p[3], sh: wipeOn ? .1 : 0, r };
  const across = r[1].c[0] > 0, put_ = (e, x, y) => { e.style.left = x + 'px'; e.style.top = y + 'px'; }, sw_ = Math.min(158, r[wipeOn ? 0 : 1].p[2] / (across ? wipeOn ? 2 : 1 : 1) - 16), low = across && w < 760 && !beside ? 62 : 10;
  $('sa').style.width = $('sb').style.width = sw_ + 'px'; put_($('sa'), 10, low); put_($('sb'), wipeOn ? aw - sw_ - 10 : r[1].c[0] + 10, wipeOn ? 62 : across ? (low === 10 && w / 2 < sw_ + 260 ? 62 : low) : r[1].c[1] + 8); put_($('vm'), 10, ah - 46);
  $('wipe').style.left = r[1].c[0] + 'px'; $('wipe').style.top = '0'; $('wipe').style.height = ah + 'px';
}
new ResizeObserver(() => { if (cmp) layout(); }).observe($('card'));
function fillSide(s, layer) { s.textContent = ''; const add = (p, v, n) => { const o = el('option', '', n); o.value = v; p.append(o); }; if (layer) { const g = document.createElement('optgroup'); g.label = layer.name; add(g, 'on', 'With it on'); add(g, 'off', 'With it off'); s.append(g); } const g = document.createElement('optgroup'); g.label = 'What moves the water'; TECH.filter((t) => t.method !== undefined).sort(fast).forEach((t) => add(g, 'm' + t.method, t.name)); s.append(g); }
function side(v) {   // set up whichever beach is current
  const t = TECH[S.at], ground = (a) => ['bar', 'rip', 'cusps', 'rocks'].map((i) => a[BYID[i].layer]).join(), g0 = ground(on); cmp.on0.forEach((x, i) => { on[i] = x; }); if (t.method === undefined) on[t.layer] = v === 'off' ? 0 : 1; Tv.set(on); if (ground(on) !== g0) { computeBase(); rec.ready = false; } dirty = 3; setMethod(v[0] === 'm' ? +v.slice(1) : S.keep);
}
function setSides() { side($('ca').value); swap(); side($('cb').value); swap(); $('slice').hidden = true; $('ta').textContent = $('tb').textContent = 'Timing'; clearTimeout(cmpT); cmpT = setTimeout(timeSides, 1200); }
function pairUp() { const t = TECH[S.at], m = t.method; fillSide($('ca'), m === undefined && t); fillSide($('cb'), m === undefined && t); $('ca').value = m === undefined ? 'on' : 'm' + m; $('cb').value = m === undefined ? 'off' : m === 0 ? 'm1' : 'm0'; setSides(); }
async function timeSides() {   // alternate the two sides so heat and clock changes hit both equally
  if (!cmp || bench.on) return; const c = cmp, a = [], b = [], f1 = () => { step(FR); draw(1); }; if ([rec, other.rec].some((r) => r.on)) { cmpT = setTimeout(timeSides, 800); return; } bench.on = true; bench.stop = false; 
  try { camera(0); const n = Math.min(24, reps(frameOnce, endDraw, 16)); for (let i = 0; i < 7; i++) { a.push(batch(frameOnce, n, endDraw) / n); swap(); f1(); endDraw(); b.push(batch(f1, n, endDraw) / n); swap(); frameOnce(); endDraw(); await idle(); if (cmp !== c || bench.stop) break; } } finally { bench.on = false; }
  if (cmp !== c || !a.length) return; const x = mid(a), y = mid(b), near = Math.abs(x - y) < Math.max(.05, .03 * Math.min(x, y)); $('ta').textContent = ms(x) + (near ? ', same' : x < y ? ', faster' : ''); $('tb').textContent = ms(y) + (near ? ', same' : y < x ? ', faster' : '');
}
function startCmp() { if (cmp || bench.on) return; shut(); clearTimeout(restT); split(); cmp = { on0: on.slice() }; pairUp(); ['sa', 'sb', 'vm'].forEach((i) => { $(i).hidden = false; }); $('wipe').hidden = !wipeOn; document.querySelector('.topl').hidden = true; $('cmp').setAttribute('aria-pressed', 'true'); $('cmp').textContent = 'Stop'; $('cmp').setAttribute('aria-label', 'Stop comparing'); card(); layout(); }
function stopCmp() { if (!cmp) return; clearTimeout(cmpT); bench.stop = true; const c = cmp; const g = on.join(); unsplit(); cmp = null; on.splice(0, on.length, ...c.on0); Tv.set(on); if (on.join() !== g) computeBase(); dirty = 3; const t = TECH[S.at]; setMethod(t.method !== undefined ? t.method : S.keep); ['sa', 'sb', 'vm', 'wipe'].forEach((i) => { $(i).hidden = true; }); document.querySelector('.topl').hidden = false; $('slice').hidden = S.method !== 4; $('cmp').setAttribute('aria-pressed', 'false'); $('cmp').removeAttribute('aria-label'); $('cmp').textContent = 'Compare'; card(); layout(); }
function rebuild() { const was = !!cmp; stopCmp(); build(); initFloat(); resize(); if (was) startCmp(); }
$('cmp').onclick = () => { if (bench.on) { bench.stop = true; return; } cmp ? stopCmp() : startCmp(); };
$('ca').onchange = $('cb').onchange = () => setSides();
$('vm').onclick = () => { wipeOn = !wipeOn; $('vm').textContent = wipeOn ? 'Two pictures' : 'Slide to compare'; $('wipe').hidden = !wipeOn; layout(); };
{ const w = $('wipe'); let d = false; w.onpointerdown = (e) => { d = true; w.setPointerCapture(e.pointerId); }; w.onpointerup = w.onpointercancel = () => { d = false; }; w.onpointermove = (e) => { if (d) { wipeAt = clamp(e.clientX / (L_.r[0].p[2]), .04, .96); layout(); } }; w.onkeydown = (e) => { const s = { ArrowLeft: -.05, ArrowRight: .05 }[e.key]; if (s) { wipeAt = clamp(wipeAt + s, .04, .96); layout(); e.preventDefault(); } }; }
$('pf').onclick = () => { if ($('list').hidden) $('all').click(); };
const hop = (d) => { const o = ordered(), i = o.indexOf(TECH[S.at]); go(TECH.indexOf(o[(i + d + o.length) % o.length])); };
$('prev').onclick = () => hop(-1); $('next').onclick = () => hop(1);
$('all').onclick = () => { const l = $('list'); l.hidden = !l.hidden; $('all').setAttribute('aria-expanded', !l.hidden); $('all').textContent = l.hidden ? 'See all' : 'Close'; if (!l.hidden) { list(); l.scrollTop = 0; $('set').classList.remove('open'); } };
$('sw').onclick = () => { const t = TECH[S.at]; if (t.method !== undefined) { S.keep = S.keep === t.method ? 0 : t.method; tip(S.keep === t.method ? 'This now drives the water for every technique' : 'Back to the full simulation for the other techniques'); } else toggle(t, !on[t.layer]); card(); };
$('gear').onclick = () => { const o = $('set').classList.toggle('open'); $('gear').setAttribute('aria-expanded', o); };
$('snd').onclick = () => { snd.on = !snd.on; $('snd').setAttribute('aria-pressed', snd.on); $('snd').textContent = snd.on ? 'Sound on' : 'Sound off'; if (snd.on) sndStart(); else if (snd.g) snd.g.gain.setTargetAtTime(0, snd.ctx.currentTime, .1); };
const TIPS = { look: 'Drag to turn, pinch to zoom, two fingers to move', splash: 'Touch the water to splash it', walk: 'Drag along the sand to leave footprints', dig: 'Drag on the sand to dig a channel', pile: 'Drag to pile up sand, then watch the waves take it', drop: 'Tap to drop driftwood and shells' };
document.querySelectorAll('#tools button').forEach((b) => { b.onclick = () => { S.tool = b.dataset.t; document.querySelectorAll('#tools button').forEach((x) => x.setAttribute('aria-pressed', x === b)); tip(TIPS[S.tool]); if (S.tool === 'splash' && !REACTS[S.method]) tip(TECH[S.method].name + ' cannot react to a splash'); }; });
const FMT = { amp: (v) => v.toFixed(2) + ' m', per: (v) => v + ' s', tide: (v) => (v > 0 ? '+' : '') + Math.round(v * 100) + ' cm', slope: (v) => '1 in ' + Math.round(1 / v), dry: (v) => v + '×', time: (v) => (v ? v.toFixed(1) + '×' : 'Paused'), sun: (v) => v + '°', az: (v) => v + '°' };
let land0 = null;
function apply(k) { const v = S[k]; if ($(k + 'O')) $(k + 'O').textContent = FMT[k](v); if (k === 'slope') { reshape(); clearTimeout(land0); land0 = setTimeout(remesh, 250); } if (k === 'tide') { clearTimeout(land0); land0 = setTimeout(reshape, 80); } if (k === 'sun' || k === 'az' || k === 'beach') setSun(); }
function remesh() { const q = qNow(); freeGrids(); const dz = { low: .32, medium: .24, high: .18, ultra: .125 }[q]; X.fine = gridMesh({ low: 160, medium: 256, high: 360, ultra: 512 }[q], dz); X.coarse = gridMesh(64, dz * 2); if (other) { other.X.fine = X.fine; other.X.coarse = X.coarse; } }
Object.keys(FMT).forEach((k) => { $(k).oninput = () => { S[k] = +$(k).value; apply(k); }; });
$('beach').onchange = () => { S.beach = $('beach').value; apply('beach'); }; $('view').onchange = () => { S.view = +$('view').value; }; $('q').onchange = () => { S.q = $('q').value; resScale = 1; rebuild(); };
$('allon').onclick = () => { stopCmp(); LAYER.forEach((t) => { on[t.layer] = 1; }); reshape(); card(); tip('Every layer is on'); };
$('bare').onclick = () => { stopCmp(); const keep = ['tint', 'refl', 'chop', 'bar', 'rip', 'cusps', 'rocks', 'sets', 'cross', 'surge']; LAYER.forEach((t) => { on[t.layer] = keep.includes(t.id) ? 1 : 0; }); card(); tip('Foam, wet sand and spray are off. Turn them on one at a time'); };
$('reset').onclick = () => { stopCmp(); Object.assign(S, { keep: 0, amp: .55, per: 6, tide: 0, slope: .09, dry: 1, time: 1, sun: 34, az: -52, beach: 'gold', view: 0 }); LAYER.forEach((t) => { on[t.layer] = 1; }); syncUI(); setSun(); S.method = 0; $('slice').hidden = true; build(); initFloat(); go(0); };
function syncUI() { Object.keys(FMT).forEach((k) => { $(k).value = S[k]; $(k + 'O').textContent = FMT[k](S[k]); }); $('beach').value = S.beach; $('view').value = S.view; $('q').value = S.q; }

// ── Touch ──
const pts = new Map(); let fdt = 1 / 60, lastStep = null, dropId = 0, pinch = 0, mid0 = null, strokeAt = null;
const stamp = (s) => { s.user = 1; stamps.push(s); };
function act(x, y, first) {
  const p = pick(x, y); strokeAt = p; if (!p) return; const t = S.tool;
  if (t === 'splash') { if (!REACTS[S.method]) { if (first) tip(TECH[S.method].name + ' cannot react to a splash'); return; } if (S.method === 5) { if (first) for (let i = 0; i < 16; i++) wp.list.push({ x: p[0], z: p[1], a: i / 16 * 6.283, A: .3, r: .9, k: .5, land: 0 }); return; } ptool = [p[0], p[1], .75, first ? .28 : fdt * 1.3]; }
  else if (t === 'walk') { if (first || !lastStep) { lastStep = { p, s: 1 }; } const d = [p[0] - lastStep.p[0], p[1] - lastStep.p[1]], l = Math.hypot(...d); if (first) stamp([p[0], p[1], Math.PI, 1]); if (l > .5) { const a = Math.atan2(d[0], -d[1]), s = (lastStep.s *= -1); stamp([p[0] + Math.cos(a) * .075 * s, p[1] + Math.sin(a) * .075 * s, a, s]); lastStep.p = p; } }
  else if (t === 'dig' || t === 'pile') { tool = [p[0], p[1], t === 'dig' ? .6 : .75, t === 'dig' ? -fdt * .8 : fdt * .9]; dirty = 2; }
  else if (t === 'drop' && first) { dropId = (dropId + 5) % 155; drop_ = [p[0], p[1], dropId, 1]; }
}
cv.onpointerdown = (e) => { if (bench.on) return; cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); $('set').classList.remove('open'); $('gear').setAttribute('aria-expanded', 'false'); if (pts.size === 1 && S.tool !== 'look' && e.button === 0) act(e.clientX, e.clientY, true); if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); mid0 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; } };
const pan = (dx_, dy) => { const k = cam.d * .0022, s = Math.sin(cam.yaw), c = Math.cos(cam.yaw); cam.x += (-dx_ * c - dy * s) * k; cam.z += (dx_ * s - dy * c) * k; cam.g = null; };
cv.onpointermove = (e) => { const p = pts.get(e.pointerId); if (!p) return; const ddx = e.clientX - p[0], ddy = e.clientY - p[1]; p[0] = e.clientX; p[1] = e.clientY;
  if (pts.size === 1) { if (S.tool !== 'look' && !(e.buttons & 2)) { act(e.clientX, e.clientY, false); return; } if (e.shiftKey || e.buttons & 2) { pan(ddx, ddy); return; } cam.g = null; cam.yaw -= ddx * .0055; cam.p += ddy * .0045; }
  else if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; cam.d *= pinch / Math.max(d, 1); pinch = d; pan(m[0] - mid0[0], m[1] - mid0[1]); mid0 = m; } };
cv.onpointerup = cv.onpointercancel = (e) => { pts.delete(e.pointerId); lastStep = null; if (S.tool === 'dig' || S.tool === 'pile') dirty = 2; }; cv.oncontextmenu = (e) => e.preventDefault();
cv.addEventListener('wheel', (e) => { e.preventDefault(); cam.g = null; cam.d *= Math.exp(e.deltaY * .0012); }, { passive: false });
addEventListener('keydown', (e) => { if (bench.on || /INPUT|SELECT/.test(e.target.tagName) || e.target.id === 'wipe') return; if (e.key === 'ArrowRight') hop(1); else if (e.key === 'ArrowLeft') hop(-1); else if (e.key === ' ' && e.target.tagName !== 'BUTTON') { e.preventDefault(); $('sw').click(); } });

// ── Run ──
function resize() { const d = Math.min(devicePixelRatio || 1, mobile ? 1.6 : 1.5) * resScale; cv.width = Math.max(2, Math.round(innerWidth * d)); cv.height = Math.max(2, Math.round(innerHeight * d)); layout(); }
addEventListener('resize', resize);
let last = 0, acc = 0, cnt = 0, bad = 0;
function tick(t) {
  requestAnimationFrame(tick); if (document.hidden || bench.on) { last = t; return; } const real = clamp((t - last) / 1000, 0, .25); last = t; const dt = Math.min(real, 1 / 20); fdt = dt;
  if (pts.size === 1 && strokeAt && (S.tool === 'dig' || S.tool === 'pile' || S.tool === 'splash')) { const p = [...pts.values()][0]; act(p[0], p[1], false); }
  stepAll(dt * S.time); camera(dt); drawAll(); meter(); if (S.method === 4 && !cmp && frame % 2) flip.draw();
  acc += real; cnt++; if (acc > 1) { const f = cnt / acc; $('fps').textContent = Math.round(f) + ' frames a second'; acc = cnt = 0;
    if (S.q === 'auto' && !cmp && time > 43) { if (f < 40) bad++; else bad = Math.max(0, bad - 1); if (bad > 2) { bad = 0; if (resScale > .62) { resScale *= .85; resize(); } else if (autoQ !== 'low') { autoQ = autoQ === 'high' ? 'medium' : 'low'; resScale = .85; build(); resize(); } } } }
}
cv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); fail('The graphics chip reset. Reload the page to bring the beach back.'); });
const saved = () => ({ s: { ...S }, on: (cmp ? cmp.on0 : on).slice() });
try { window.claude?.hot?.snapshot(saved); } catch (e) { /* not hosted */ }
function boot(d) {
  if (d && d.s) { Object.assign(S, d.s); S.method = 0; (d.on || []).forEach((v, i) => { if (i in on) { on[i] = v; Tv[i] = v; } }); }
  syncUI(); setSun(); resize(); build(); initFloat(); go(S.at, true); camera(0);
  window.shore = { get Tv() { return Tv; }, FX, step, draw, drawAll, stepAll, speedTest, qualityTest, bench, startCmp, stopCmp, swap, get perf() { return perf; }, get other() { return other; }, go, camera, S, get on() { return on; }, BYID, cam, camGo, toggle, get time() { return time; }, get X() { return X; }, gl, flip, wp, setSun, build, rec };
  if (!/[?&]still/.test(location.search)) requestAnimationFrame((t) => { last = t; tick(t); });
}
if (window.claude?.hot?.ready) window.claude.hot.ready(boot); else boot(window.claude?.hot?.data);
}
