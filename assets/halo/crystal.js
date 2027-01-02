/* Shared crystal geometry + orientation settings for ice_halo.html / divergent_halo.html.
 *
 * Single source for:
 *   - crystal/shape geometry from (type, L/D, upper/lower cone fractions, wedge, faceD)
 *   - editable lateral face distances, auto-derived top/bottom caps and polygon data
 *   - semantic zenith/azimuth/roll distribution kinds and each page's numeric mode encoding
 *   - the shared orientation-preset table
 *
 * Page encodings differ for historical compatibility:
 *   ice:       zenith 0 uniform, 1 fixed, 2 laplace, 3 gaussian
 *   divergent: zenith 0 uniform, 1 fixed, 2 gaussian, 3 laplace
 * Zenith and azimuth use canonical numbering (uniform 0, fixed 1, gaussian 2,
 * laplace 3).  Roll uses 0 uniform, 1 gaussian, 2 laplace, 3 fixed on both
 * pages and in the kernel; fixed was appended to preserve old mode values.
 * Consumers that need a page-independent value use the semantic kind or the
 * matching canonical encoding.
 *
 * Geometry is unit-diameter: the regular hexagonal side-face distance is
 * A_REF = sqrt(3)/4, and `height` is L/D.  Top/bottom cap distances are never
 * independent inputs; they are derived from L/D and the actual lateral faces.
 */
(function (root) {
  'use strict';

  const DEG = Math.PI / 180;
  const A_REF = Math.sqrt(3) / 4;
  const TAN30 = Math.tan(30 * DEG);

  // ── Orientation-distribution metadata ────────────────────────────────────
  const ZEN_KINDS = ['uniform', 'fixed', 'gaussian', 'laplace'];
  const AZ_KINDS = ['uniform', 'fixed', 'gaussian', 'laplace'];
  const ROLL_KINDS = ['uniform', 'fixed', 'gaussian', 'laplace'];
  // Unified zenith-Laplace width: b = sigma / sqrt(2) (equal variance with the
  // Gaussian branch).  Both pages pass this into the shared trace kernel.
  const ZEN_LAPLACE_SCALE = Math.SQRT1_2;
  const CANONICAL_ZEN_MODE = { uniform: 0, fixed: 1, gaussian: 2, laplace: 3 };
  const CANONICAL_AZ_MODE = { uniform: 0, fixed: 1, gaussian: 2, laplace: 3 };
  // Roll's historical 0/1/2 numbering is kept; fixed is appended as 3 so old
  // saved states and URLs retain gaussian=1 / laplace=2.
  const CANONICAL_ROLL_MODE = { uniform: 0, gaussian: 1, laplace: 2, fixed: 3 };
  const PAGE_MODES = {
    ice: {
      zen: { uniform: 0, fixed: 1, laplace: 2, gaussian: 3 },
      az: { uniform: 0, fixed: 1, gaussian: 2, laplace: 3 },
      roll: { uniform: 0, fixed: 3, gaussian: 1, laplace: 2 },
      zenOrder: ['uniform', 'fixed', 'laplace', 'gaussian'],
      azOrder: ['uniform', 'fixed', 'gaussian', 'laplace'],
      rollOrder: ['uniform', 'fixed', 'gaussian', 'laplace'],
    },
    divergent: {
      zen: { uniform: 0, fixed: 1, gaussian: 2, laplace: 3 },
      az: { uniform: 0, fixed: 1, gaussian: 2, laplace: 3 },
      roll: { uniform: 0, fixed: 3, gaussian: 1, laplace: 2 },
      zenOrder: ['uniform', 'fixed', 'gaussian', 'laplace'],
      azOrder: ['uniform', 'fixed', 'gaussian', 'laplace'],
      rollOrder: ['uniform', 'fixed', 'gaussian', 'laplace'],
    },
  };
  const ZEN_LABEL = {
    uniform: '均匀天顶', fixed: '固定天顶', gaussian: '高斯天顶', laplace: '拉普拉斯天顶',
  };
  const ZEN_TAG = { uniform: '随机', fixed: '固定', gaussian: '高斯', laplace: '拉普拉斯' };
  const AZ_LABEL = {
    uniform: '均匀方位', fixed: '固定方位', gaussian: '高斯方位', laplace: '拉普拉斯方位',
  };
  const AZ_TAG = { uniform: '随机', fixed: '固定', gaussian: '高斯', laplace: '拉普拉斯' };
  const ROLL_LABEL = {
    uniform: '均匀 roll', fixed: '固定 roll', gaussian: '高斯 roll', laplace: '拉普拉斯 roll',
  };

  function pageModes(profile) {
    const m = PAGE_MODES[profile];
    if (!m) throw new Error('HaloCrystal: unknown page profile "' + profile + '"');
    return m;
  }
  function zenModeOf(kind, profile) {
    const v = pageModes(profile).zen[kind];
    if (v === undefined) throw new Error('HaloCrystal: unknown zenith kind "' + kind + '"');
    return v;
  }
  function zenKindOf(mode, profile) {
    const modes = pageModes(profile).zen;
    const n = Number(mode);
    return ZEN_KINDS.find(k => modes[k] === n) || null;
  }
  function canonicalZenMode(mode, profile) {
    const kind = zenKindOf(mode, profile);
    return kind == null ? 0 : CANONICAL_ZEN_MODE[kind];
  }
  function azModeOf(kind, profile) {
    const v = pageModes(profile).az[kind];
    if (v === undefined) throw new Error('HaloCrystal: unknown azimuth kind "' + kind + '"');
    return v;
  }
  function azKindOf(mode, profile) {
    const modes = pageModes(profile).az;
    const n = Number(mode);
    return AZ_KINDS.find(k => modes[k] === n) || null;
  }
  function canonicalAzMode(mode, profile) {
    const kind = azKindOf(mode, profile);
    return kind == null ? 0 : CANONICAL_AZ_MODE[kind];
  }
  function rollModeOf(kind, profile) {
    const v = pageModes(profile).roll[kind];
    if (v === undefined) throw new Error('HaloCrystal: unknown roll kind "' + kind + '"');
    return v;
  }
  function rollKindOf(mode, profile) {
    const modes = pageModes(profile).roll;
    const n = Number(mode);
    return ROLL_KINDS.find(k => modes[k] === n) || null;
  }
  function canonicalRollMode(mode, profile) {
    const kind = rollKindOf(mode, profile);
    return kind == null ? 0 : CANONICAL_ROLL_MODE[kind];
  }
  function zenOptions(profile) {
    const m = pageModes(profile);
    return m.zenOrder.map(kind => ({ value: m.zen[kind], kind, label: ZEN_LABEL[kind] }));
  }
  function rollOptions(profile) {
    const m = pageModes(profile);
    return m.rollOrder.map(kind => ({ value: m.roll[kind], kind, label: ROLL_LABEL[kind] }));
  }
  function azOptions(profile) {
    const m = pageModes(profile);
    return m.azOrder.map(kind => ({ value: m.az[kind], kind, label: AZ_LABEL[kind] }));
  }
  function zenTagLabel(kind) { return ZEN_TAG[kind] || '未知'; }
  function azTagLabel(kind) { return AZ_TAG[kind] || '未知'; }

  // ── Shared orientation presets ───────────────────────────────────────────
  // Unified physical defaults: the four oriented presets use the Laplace
  // zenith distribution; random uses the uniform sphere.  Each page converts
  // the semantic kinds through its own numeric mode encoding above.
  const PRESET_SPECS = {
    column: { label: '柱状 column', short: '柱状', type: 0, height: 1.2, upper: 0.3, lower: 0.3, wedge: 28,
      zenKind: 'laplace', zenMean: 90, zenStd: 1.5, rollKind: 'uniform', rollMean: 0, rollStd: 0 },
    plate: { label: '片状 plate', short: '片状', type: 0, height: 0.2, upper: 0.3, lower: 0.3, wedge: 28,
      zenKind: 'laplace', zenMean: 0, zenStd: 1.5, rollKind: 'uniform', rollMean: 0, rollStd: 0 },
    parry: { label: 'Parry', short: 'Parry', type: 0, height: 1.2, upper: 0.3, lower: 0.3, wedge: 28,
      zenKind: 'laplace', zenMean: 90, zenStd: 1.5, rollKind: 'gaussian', rollMean: 0, rollStd: 1 },
    lowitz: { label: 'Lowitz', short: 'Lowitz', type: 0, height: 0.2, upper: 0.3, lower: 0.3, wedge: 28,
      zenKind: 'laplace', zenMean: 0, zenStd: 40, rollKind: 'gaussian', rollMean: 0, rollStd: 1 },
    random: { label: '随机取向', short: '随机', type: 0, height: 1.2, upper: 0.3, lower: 0.3, wedge: 28,
      zenKind: 'uniform', zenMean: 0, zenStd: 0, rollKind: 'uniform', rollMean: 0, rollStd: 0 },
  };
  const PRESET_KEYS = ['column', 'plate', 'parry', 'lowitz', 'random'];

  function presets(profile) {
    const out = {};
    for (const key of PRESET_KEYS) {
      const p = PRESET_SPECS[key];
      out[key] = {
        label: p.label, short: p.short, type: p.type,
        height: p.height, upper: p.upper, lower: p.lower, wedge: p.wedge,
        zenMode: zenModeOf(p.zenKind, profile), zenMean: p.zenMean, zenStd: p.zenStd,
        azMode: azModeOf('uniform', profile), azMean: 0, azStd: 0,
        rollMode: rollModeOf(p.rollKind, profile), rollMean: p.rollMean, rollStd: p.rollStd,
        faceD: null,
      };
    }
    return out;
  }

  // ── Polygon helpers ───────────────────────────────────────────────────────
  function polyFaceArea(pts, n) {
    let ax = 0, ay = 0, az = 0;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], q = pts[(i + 1) % pts.length];
      ax += p[1] * q[2] - p[2] * q[1];
      ay += p[2] * q[0] - p[0] * q[2];
      az += p[0] * q[1] - p[1] * q[0];
    }
    return 0.5 * Math.abs(ax * n[0] + ay * n[1] + az * n[2]);
  }

  function polyFromPlanes(planes, n) {
    const P = i => [planes[i * 4], planes[i * 4 + 1], planes[i * 4 + 2], planes[i * 4 + 3]];
    const verts = [];
    const add = p => {
      for (const q of verts) {
        if (Math.abs(q[0] - p[0]) < 1e-5 && Math.abs(q[1] - p[1]) < 1e-5 && Math.abs(q[2] - p[2]) < 1e-5) return;
      }
      verts.push(p);
    };
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) for (let k = j + 1; k < n; k++) {
      const A = P(i), B = P(j), C = P(k);
      const det = A[0] * (B[1] * C[2] - B[2] * C[1]) - A[1] * (B[0] * C[2] - B[2] * C[0]) + A[2] * (B[0] * C[1] - B[1] * C[0]);
      if (Math.abs(det) < 1e-9) continue;
      const x = (A[3] * (B[1] * C[2] - B[2] * C[1]) - A[1] * (B[3] * C[2] - B[2] * C[3]) + A[2] * (B[3] * C[1] - B[1] * C[3])) / det;
      const y = (A[0] * (B[3] * C[2] - B[2] * C[3]) - A[3] * (B[0] * C[2] - B[2] * C[0]) + A[2] * (B[0] * C[3] - B[3] * C[0])) / det;
      const z = (A[0] * (B[1] * C[3] - B[3] * C[1]) - A[1] * (B[0] * C[3] - B[3] * C[0]) + A[3] * (B[0] * C[1] - B[1] * C[0])) / det;
      let inside = true;
      for (let m = 0; m < n; m++) {
        const Q = P(m);
        if (Q[0] * x + Q[1] * y + Q[2] * z - Q[3] > 1e-4) { inside = false; break; }
      }
      if (inside) add([x, y, z]);
    }
    const faces = [];
    for (let i = 0; i < n; i++) {
      const A = P(i);
      const on = [];
      for (const v of verts) if (Math.abs(A[0] * v[0] + A[1] * v[1] + A[2] * v[2] - A[3]) < 1e-4) on.push(v);
      if (on.length < 3) continue;
      const c = [0, 0, 0];
      for (const v of on) { c[0] += v[0]; c[1] += v[1]; c[2] += v[2]; }
      c[0] /= on.length; c[1] /= on.length; c[2] /= on.length;
      let u = [0, 0, 1];
      if (Math.abs(A[2]) > 0.9) u = [1, 0, 0];
      const e1 = [A[1] * u[2] - A[2] * u[1], A[2] * u[0] - A[0] * u[2], A[0] * u[1] - A[1] * u[0]];
      const L = Math.hypot(e1[0], e1[1], e1[2]) || 1; e1[0] /= L; e1[1] /= L; e1[2] /= L;
      const e2 = [A[1] * e1[2] - A[2] * e1[1], A[2] * e1[0] - A[0] * e1[2], A[0] * e1[1] - A[1] * e1[0]];
      on.sort((p, q) => {
        const ap = Math.atan2((p[0] - c[0]) * e2[0] + (p[1] - c[1]) * e2[1] + (p[2] - c[2]) * e2[2],
                              (p[0] - c[0]) * e1[0] + (p[1] - c[1]) * e1[1] + (p[2] - c[2]) * e1[2]);
        const aq = Math.atan2((q[0] - c[0]) * e2[0] + (q[1] - c[1]) * e2[1] + (q[2] - c[2]) * e2[2],
                              (q[0] - c[0]) * e1[0] + (q[1] - c[1]) * e1[1] + (q[2] - c[2]) * e1[2]);
        return ap - aq;
      });
      faces.push({ n: [A[0], A[1], A[2]], pts: on, c, idx: i });
    }
    return { verts, faces };
  }

  // ── Top/bottom cap derivation from L/D + actual lateral face distances ───
  // The six vertical side faces' mean distance sets the actual diameter; each
  // pyramid cone's actual face planes set its mean apex height.  The caps are
  // truncated at the configured upper/lower proportions of that cone height.
  function deriveFaceCaps(pl, pyr, aspect, upper, lower, wedgeRad, Aref) {
    let sumSide = 0;
    for (let i = 0; i < 6; i++) sumSide += pl[i * 4 + 3];
    const sideMean = sumSide / 6;
    const H = aspect * sideMean / Aref;
    if (!pyr) return { top: H * 0.5, bottom: H * 0.5, aTop: sideMean, aBot: sideMean };
    const sw = Math.sin(wedgeRad), tw = Math.tan(wedgeRad);
    if (!(sw > 1e-9) || !(tw > 1e-9)) return { top: H * 0.5, bottom: H * 0.5, aTop: sideMean, aBot: sideMean };
    let sumUp = 0, sumLo = 0;
    for (let k = 0; k < 6; k++) { sumUp += pl[(6 + k) * 4 + 3]; sumLo += pl[(12 + k) * 4 + 3]; }
    const upApex = (sumUp / 6) / sw, loApex = (sumLo / 6) / sw;
    const top = H * 0.5 + (upper > 0 ? upper * (upApex - H * 0.5) : 0);
    const bottom = H * 0.5 + (lower > 0 ? lower * (loApex - H * 0.5) : 0);
    return {
      top, bottom,
      aTop: Math.max(0, Math.min(sideMean, (upApex - top) * tw)),
      aBot: Math.max(0, Math.min(sideMean, (loApex - bottom) * tw)),
    };
  }

  // ── Crystal geometry (hex prism / truncated hex pyramid) ─────────────────
  // Face order: 0..5 vertical sides; 6..11 upper cone faces; 12..17 lower cone
  // faces; 18 top cap; 19 bottom cap.  A pure prism has 8 faces (top=6, bot=7).
  // With a valid manual faceD the actual polygons are also triangulated into
  // area-CDF data so GPU/CPU entry sampling can use the true surface.
  function buildCrystalData(c) {
    // Ice-only irregular/grey particle: geometry-less stub, handled by the
    // ice page's grey shader/CPU path.  Divergent never creates this type.
    if (Number(c.type) === 2) {
      const h2 = Number(c.height) > 0 ? Number(c.height) : 1;
      return {
        planes: new Float32Array(0), areas: new Float32Array(0), faceCount: 0,
        A: A_REF, h2, zTop: 0, zBot: 0, aTop: A_REF, aBot: A_REF, S: 1,
        isPyr: 0, faceDApplied: false,
        kinds: new Uint8Array(20), polyMode: 0,
        polyN: new Uint8Array(20), polyV: new Float32Array(20 * 20 * 3), polyCdf: new Float32Array(20 * 18),
      };
    }

    const A = A_REF, h2 = c.height;
    // A pyramid with no cone height degenerates to the prism face table.
    let pyr = c.type === 1;
    if (pyr && !(c.upper > 1e-9) && !(c.lower > 1e-9)) pyr = false;

    const h1 = pyr ? c.upper : 0, h3 = pyr ? c.lower : 0;
    const w = c.wedge * DEG, sw = Math.sin(w), cw = Math.cos(w), tw = Math.tan(w);
    const zTop = h2 * 0.5 + (h1 > 0 ? h1 * A / tw : 0);
    const zBot = -h2 * 0.5 - (h3 > 0 ? h3 * A / tw : 0);
    const aTop = A - (zTop - h2 * 0.5) * tw, aBot = A - ((-h2 * 0.5) - zBot) * tw;

    const d = {
      planes: new Float32Array(80), areas: new Float32Array(20),
      A, h2, zTop, zBot, aTop, aBot, S: 0, faceCount: 8, isPyr: pyr ? 1 : 0,
      polyMode: 0, polyN: new Uint8Array(20), polyV: new Float32Array(20 * 20 * 3), polyCdf: new Float32Array(20 * 18),
    };
    d.planes.fill(0); d.areas.fill(0);
    for (let k = 0; k < 6; k++) {
      const t = k * 60 * DEG, ct = Math.cos(t), st = Math.sin(t);
      d.planes[k * 4] = ct; d.planes[k * 4 + 1] = st; d.planes[k * 4 + 2] = 0; d.planes[k * 4 + 3] = A;
    }
    const side = 2 * A * TAN30, latArea = side * h2;
    if (!pyr) {
      d.faceCount = 8;
      d.planes[24] = 0; d.planes[25] = 0; d.planes[26] = 1; d.planes[27] = zTop;
      d.planes[28] = 0; d.planes[29] = 0; d.planes[30] = -1; d.planes[31] = -zBot;
      const cap = 2 * Math.sqrt(3) * aTop * aTop;
      for (let k = 0; k < 6; k++) d.areas[k] = latArea;
      d.areas[6] = cap; d.areas[7] = cap;
      d.S = 6 * latArea + 2 * cap;
    } else {
      d.faceCount = 20;
      for (let k = 0; k < 6; k++) {
        const t = k * 60 * DEG, ct = Math.cos(t), st = Math.sin(t);
        d.planes[(6 + k) * 4] = ct * cw; d.planes[(6 + k) * 4 + 1] = st * cw; d.planes[(6 + k) * 4 + 2] = sw; d.planes[(6 + k) * 4 + 3] = A * cw + h2 * 0.5 * sw;
        d.planes[(12 + k) * 4] = ct * cw; d.planes[(12 + k) * 4 + 1] = st * cw; d.planes[(12 + k) * 4 + 2] = -sw; d.planes[(12 + k) * 4 + 3] = A * cw + h2 * 0.5 * sw;
      }
      d.planes[72] = 0; d.planes[73] = 0; d.planes[74] = 1; d.planes[75] = zTop;
      d.planes[76] = 0; d.planes[77] = 0; d.planes[78] = -1; d.planes[79] = -zBot;
      const upA = (h1 > 0) ? 0.5 * (side + 2 * aTop * TAN30) * (h1 * A / sw) : 0;
      const loA = (h3 > 0) ? 0.5 * (side + 2 * aBot * TAN30) * (h3 * A / sw) : 0;
      for (let k = 0; k < 6; k++) { d.areas[k] = latArea; d.areas[6 + k] = upA; d.areas[12 + k] = loA; }
      d.areas[18] = 2 * Math.sqrt(3) * aTop * aTop; d.areas[19] = 2 * Math.sqrt(3) * aBot * aBot;
      d.S = 6 * (latArea + upA + loA) + d.areas[18] + d.areas[19];
    }

    // Manual face distances (Lumice-style): only lateral faces are read.  Cap
    // entries in legacy full-length faceD arrays are ignored and re-derived.
    d.faceDApplied = false;
    const capTop = pyr ? 18 : 6, capBot = pyr ? 19 : 7;
    if (Array.isArray(c.faceD) && c.faceD.length === d.faceCount) {
      const pl = new Float32Array(d.planes);
      let ok = true;
      for (let i = 0; i < d.faceCount; i++) {
        if (i === capTop || i === capBot) continue;
        const v = +c.faceD[i];
        if (!(isFinite(v) && v > 1e-3)) { ok = false; break; }
        pl[i * 4 + 3] = v;
      }
      let caps = null;
      if (ok) {
        caps = deriveFaceCaps(pl, pyr, h2, c.upper, c.lower, w, A);
        if (!(caps.top > 1e-3 && caps.bottom > 1e-3)) ok = false;
        else { pl[capTop * 4 + 3] = caps.top; pl[capBot * 4 + 3] = caps.bottom; }
      }
      if (ok) {
        const poly = polyFromPlanes(pl, d.faceCount);
        if (poly.faces.length === d.faceCount) {
          const ar = new Float32Array(d.faceCount);
          let sum = 0, all = true;
          for (const f of poly.faces) {
            const a = polyFaceArea(f.pts, f.n);
            if (!(a > 1e-7)) { all = false; break; }
            ar[f.idx] = a; sum += a;
          }
          if (all && sum > 1e-6) {
            // Fan-triangulation area CDF for actual-polygon entry sampling.
            const MAXV = 20, MAXT = 18;
            const pn = new Uint8Array(20), pv = new Float32Array(20 * MAXV * 3), pc = new Float32Array(20 * MAXT);
            let pok = true;
            for (const f of poly.faces) {
              const pts = f.pts, nv = pts.length, idx = f.idx;
              if (nv < 3 || nv > MAXV || idx < 0 || idx >= d.faceCount) { pok = false; break; }
              pn[idx] = nv;
              for (let k = 0; k < nv; k++) {
                const o = (idx * MAXV + k) * 3;
                pv[o] = pts[k][0]; pv[o + 1] = pts[k][1]; pv[o + 2] = pts[k][2];
              }
              let acc = 0;
              const cb = idx * MAXT;
              for (let t = 0; t < nv - 2; t++) {
                const p0 = pts[0], p1 = pts[t + 1], p2 = pts[t + 2];
                const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
                const vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
                const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
                acc += 0.5 * Math.sqrt(cx * cx + cy * cy + cz * cz);
                pc[cb + t] = acc;
              }
              if (!(acc > 1e-9)) { pok = false; break; }
              for (let t = 0; t < nv - 2; t++) pc[cb + t] /= acc;
            }
            if (pok) {
              d.planes = pl; d.areas = ar; d.S = sum; d.faceDApplied = true;
              d.polyN = pn; d.polyV = pv; d.polyCdf = pc; d.polyMode = 1;
              d.zTop = caps.top; d.zBot = -caps.bottom; d.aTop = caps.aTop; d.aBot = caps.aBot;
              // Keep stored faceD consistent; it is still re-derived on every read.
              c.faceD[capTop] = caps.top; c.faceD[capBot] = caps.bottom;
            }
          }
        }
      }
    }

    // Face kinds (Lumice slot semantics): 0 side, 1 top cap, 2 bottom cap,
    // 10+s upper cone face, 20+s lower cone face.
    const kinds = new Uint8Array(20);
    if (pyr) {
      for (let i = 6; i < 12; i++) kinds[i] = 10 + (i - 6);
      for (let i = 12; i < 18; i++) kinds[i] = 20 + (i - 12);
      kinds[18] = 1; kinds[19] = 2;
    } else {
      kinds[6] = 1; kinds[7] = 2;
    }
    d.kinds = kinds;
    return d;
  }

  // ── Shared editing limits and slider mappings ────────────────────────────
  // Both pages use the same L/D range and the same logarithmic slider mapping.
  const LIMITS = {
    heightMin: 0.001, heightMax: 20,
    upperMin: 0, upperMax: 1,
    lowerMin: 0, lowerMax: 1,
    wedgeMin: 0.1, wedgeMax: 89.9,
    zenMeanMin: 0, zenMeanMax: 180,
    zenStdMin: 0, zenStdMax: 90,
    azMeanMin: 0, azMeanMax: 360,
    azStdMin: 0, azStdMax: 90,
    rollMeanMin: 0, rollMeanMax: 360,
    rollStdMin: 0, rollStdMax: 90,
    grayGMin: 0, grayGMax: 0.95,
    diameterMin: 1, diameterMax: 200, diameterDefault: 24,
    maxCrystals: 512,
  };

  // L/D <-> slider position (log10).  tToHeight rounds exactly as the editors did.
  function heightToT(h) {
    const lo = LIMITS.heightMin, hi = LIMITS.heightMax;
    const v = Number(h);
    const x = Math.max(lo, Math.min(hi, Number.isFinite(v) && v > 0 ? v : lo));
    return Math.log(x / lo) / Math.log(hi / lo);
  }
  function tToHeight(t) {
    const u = Math.max(0, Math.min(1, Number(t)));
    return +(LIMITS.heightMin * Math.pow(LIMITS.heightMax / LIMITS.heightMin, u)).toFixed(4);
  }
  // Lowitz keeps its wider 90° range; any value imported above the usual 40°
  // stays editable on the target page instead of being silently clamped.
  function zenStdUiMax(preset, currentStd) {
    const base = preset === 'lowitz' ? LIMITS.zenStdMax : 40;
    const cur = Number(currentStd);
    return Math.max(base, Number.isFinite(cur) ? Math.min(LIMITS.zenStdMax, cur) : 0);
  }

  // ── Interchange format (JSON) ────────────────────────────────────────────
  // The file stores semantic distribution names, never a page's numeric mode,
  // so the same file can be imported on either page.  Only the six (prism) or
  // eighteen (cone) lateral face distances are stored; top/bottom caps are
  // always re-derived by buildCrystalData.  Divergent has no grey crystals:
  // importing a file containing them there skips those entries and reports
  // `skippedGray`.  `diameterUm` is written by ice_halo only (PGOM size).
  const CRYSTAL_FORMAT = 'halo-crystals';
  const CRYSTAL_VERSION = 1;
  const CRYSTAL_SOURCE = { ice: 'ice_halo.html', divergent: 'divergent_halo.html' };

  function finiteNumber(v) { return typeof v === 'number' && Number.isFinite(v); }

  function cleanCrystalName(v, index) {
    let s = typeof v === 'string' ? v : '';
    s = s.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
    if (s.length > 120) s = s.slice(0, 120);
    return s || ('冰晶 ' + (index + 1));
  }

  function crystalSource(profile) {
    const source = CRYSTAL_SOURCE[profile];
    if (!source) throw new Error('HaloCrystal: unknown page profile "' + profile + '"');
    return source;
  }

  function readWeight(raw, who) {
    if (raw.weight === undefined || raw.weight === null) return 1;
    if (!finiteNumber(raw.weight) || raw.weight < 0) {
      throw new Error(who + '：weight 必须是非负有限数字');
    }
    return raw.weight;
  }

  function readCrystalName(raw, index, who) {
    if (raw.name === undefined || raw.name === null) return '冰晶 ' + (index + 1);
    if (typeof raw.name !== 'string') throw new Error(who + '：name 必须是字符串');
    return cleanCrystalName(raw.name, index);
  }

  function readRange(obj, key, min, max, who) {
    const v = obj[key];
    if (!finiteNumber(v)) throw new Error(who + '：' + key + ' 必须是有限数字');
    if (v < min || v > max) {
      throw new Error(who + '：' + key + ' 超出允许范围 ' + min + '–' + max + '（当前 ' + v + '）');
    }
    return v;
  }

  function shapeIsFinite(d) {
    if (!(d.faceCount > 0)) return false;
    for (let i = 0; i < d.planes.length; i++) if (!Number.isFinite(d.planes[i])) return false;
    for (let i = 0; i < d.faceCount; i++) {
      if (!(Number.isFinite(d.areas[i]) && d.areas[i] > 0)) return false;
    }
    return Number.isFinite(d.S) && d.S > 0;
  }

  // One page crystal -> one interchange entry.  A shallow clone is passed to
  // buildCrystalData so exporting never mutates the live state.
  function exportCrystalItem(c, profile, i) {
    const fallbackName = typeof c === 'object' && c && typeof c.name === 'string'
      ? c.name.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120)
      : '';
    const who = '第 ' + (i + 1) + ' 颗冰晶' + (fallbackName ? '「' + fallbackName + '」' : '');
    if (!c || typeof c !== 'object') throw new Error(who + '：不是冰晶对象');
    const name = cleanCrystalName(c.name, i);
    const weight = c.weight === undefined || c.weight === null ? 1 : Number(c.weight);
    if (!Number.isFinite(weight) || weight < 0) throw new Error(who + '：权重必须是非负有限数字');
    const type = Number(c.type);
    if (type === 2) {
      const g = c.grayG === undefined || c.grayG === null ? 0 : Number(c.grayG);
      if (!Number.isFinite(g) || g < LIMITS.grayGMin || g > LIMITS.grayGMax) {
        throw new Error(who + '：灰体不对称度 g 超出允许范围 ' + LIMITS.grayGMin + '–' + LIMITS.grayGMax);
      }
      return { name, weight, type: 'gray', grayG: g };
    }
    if (type !== 0 && type !== 1) throw new Error(who + '：未知的冰晶类型 ' + c.type);

    const out = {
      name, weight,
      type: type === 1 ? 'pyramid' : 'prism',
      height: Number(c.height),
      upper: c.upper === undefined || c.upper === null ? 0.3 : Number(c.upper),
      lower: c.lower === undefined || c.lower === null ? 0.3 : Number(c.lower),
      wedge: c.wedge === undefined || c.wedge === null ? 28 : Number(c.wedge),
    };
    for (const k of ['height', 'upper', 'lower', 'wedge']) {
      if (!Number.isFinite(out[k])) throw new Error(who + '：' + k + ' 不是有限数字');
    }
    const zenKind = zenKindOf(c.zenMode === undefined ? 0 : c.zenMode, profile);
    if (!zenKind) throw new Error(who + '：天顶分布模式 ' + c.zenMode + ' 无效');
    const azKind = azKindOf(c.azMode === undefined || c.azMode === null ? 0 : c.azMode, profile);
    if (!azKind) throw new Error(who + '：方位分布模式 ' + c.azMode + ' 无效');
    const rollKind = rollKindOf(c.rollMode === undefined || c.rollMode === null ? 0 : c.rollMode, profile);
    if (!rollKind) throw new Error(who + '：滚转分布模式 ' + c.rollMode + ' 无效');
    out.zenDist = zenKind;
    out.zenMean = c.zenMean === undefined || c.zenMean === null ? 0 : Number(c.zenMean);
    out.zenStd = c.zenStd === undefined || c.zenStd === null ? 0 : Number(c.zenStd);
    out.azDist = azKind;
    out.azMean = c.azMean === undefined || c.azMean === null ? 0 : Number(c.azMean);
    out.azStd = c.azStd === undefined || c.azStd === null ? 0 : Number(c.azStd);
    out.rollDist = rollKind;
    out.rollMean = c.rollMean === undefined || c.rollMean === null ? 0 : Number(c.rollMean);
    out.rollStd = c.rollStd === undefined || c.rollStd === null ? 0 : Number(c.rollStd);
    for (const k of ['zenMean', 'zenStd', 'azMean', 'azStd', 'rollMean', 'rollStd']) {
      if (!Number.isFinite(out[k])) throw new Error(who + '：' + k + ' 不是有限数字');
    }

    // Export actual lateral distances only when the live faceD really applied;
    // stale/invalid manual face arrays are deliberately not copied.
    const clone = Object.assign({}, c, { faceD: Array.isArray(c.faceD) ? c.faceD.slice() : c.faceD });
    let d;
    try { d = buildCrystalData(clone); } catch (e) { throw new Error(who + '：几何无效（' + (e && e.message || e) + '）'); }
    let lateral = null;
    if (d.faceDApplied) {
      lateral = [];
      const n = d.isPyr ? 18 : 6;
      for (let j = 0; j < n; j++) lateral.push(d.planes[j * 4 + 3]);
    }
    out.lateralFaceDistances = lateral;
    out.preset = PRESET_KEYS.indexOf(c.preset) >= 0 ? c.preset : 'custom';
    if (profile === 'ice') {
      const D = Number(c.D);
      out.diameterUm = Number.isFinite(D) && D >= LIMITS.diameterMin && D <= LIMITS.diameterMax
        ? D : LIMITS.diameterDefault;
    }
    return out;
  }

  function importCrystalSettings(data, profile) {
    pageModes(profile);
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      throw new Error('文件内容不是冰晶设置对象');
    }
    if (data.format !== CRYSTAL_FORMAT) {
      throw new Error('不是冰晶设置文件（format 应为 "' + CRYSTAL_FORMAT + '"）');
    }
    if (data.version !== CRYSTAL_VERSION) {
      throw new Error('不支持的冰晶设置版本 ' + JSON.stringify(data.version) + '（当前支持 ' + CRYSTAL_VERSION + '）');
    }
    if (!Array.isArray(data.crystals)) throw new Error('冰晶设置文件缺少 crystals 数组');
    if (!data.crystals.length) throw new Error('冰晶设置文件中没有冰晶');
    if (data.crystals.length > LIMITS.maxCrystals) {
      throw new Error('冰晶数量 ' + data.crystals.length + ' 超过上限 ' + LIMITS.maxCrystals);
    }

    const out = [];
    let skippedGray = 0;
    data.crystals.forEach((raw, index) => {
      const rawName = raw && typeof raw === 'object' && typeof raw.name === 'string'
        ? '「' + raw.name.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) + '」' : '';
      const who = '第 ' + (index + 1) + ' 颗冰晶' + rawName;
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error(who + '：不是对象');
      const weight = readWeight(raw, who);
      const name = readCrystalName(raw, index, who);
      const t = raw.type;
      let kind;
      if (t === 'prism' || t === 0) kind = 'prism';
      else if (t === 'pyramid' || t === 1) kind = 'pyramid';
      else if (t === 'gray' || t === 2) kind = 'gray';
      else throw new Error(who + '：未知类型 ' + JSON.stringify(t) + '（应为 prism / pyramid / gray）');

      if (kind === 'gray') {
        if (profile !== 'ice') { skippedGray++; return; }
        const g = raw.grayG === undefined || raw.grayG === null ? LIMITS.grayGMin : raw.grayG;
        if (!finiteNumber(g) || g < LIMITS.grayGMin || g > LIMITS.grayGMax) {
          throw new Error(who + '：grayG 必须是 ' + LIMITS.grayGMin + '–' + LIMITS.grayGMax + ' 的有限数字');
        }
        // Keep the usual preset fields on the internal object even though the
        // interchange entry stays minimal; the ice editor and list expect them.
        const gray = Object.assign({}, presets(profile).random, {
          id: out.length + 1, name, weight, type: 2, preset: 'random', grayG: g,
        });
        if (profile === 'ice') {
          gray.D = raw.diameterUm === undefined || raw.diameterUm === null
            ? LIMITS.diameterDefault
            : readRange(raw, 'diameterUm', LIMITS.diameterMin, LIMITS.diameterMax, who);
        }
        out.push(gray);
        return;
      }

      const c = {
        id: out.length + 1, name, weight,
        preset: typeof raw.preset === 'string' && PRESET_KEYS.indexOf(raw.preset) >= 0 ? raw.preset : 'custom',
        type: kind === 'pyramid' ? 1 : 0,
        height: readRange(raw, 'height', LIMITS.heightMin, LIMITS.heightMax, who),
        upper: readRange(raw, 'upper', LIMITS.upperMin, LIMITS.upperMax, who),
        lower: readRange(raw, 'lower', LIMITS.lowerMin, LIMITS.lowerMax, who),
        wedge: readRange(raw, 'wedge', LIMITS.wedgeMin, LIMITS.wedgeMax, who),
        faceD: null,
      };

      if (ZEN_KINDS.indexOf(raw.zenDist) < 0) {
        throw new Error(who + '：zenDist 必须是 ' + ZEN_KINDS.join(' / ') + ' 之一');
      }
      if (ROLL_KINDS.indexOf(raw.rollDist) < 0) {
        throw new Error(who + '：rollDist 必须是 ' + ROLL_KINDS.join(' / ') + ' 之一');
      }
      const rawAzDist = raw.azDist === undefined ? 'uniform' : raw.azDist;
      if (AZ_KINDS.indexOf(rawAzDist) < 0) {
        throw new Error(who + '：azDist 必须是 ' + AZ_KINDS.join(' / ') + ' 之一');
      }
      c.zenMode = zenModeOf(raw.zenDist, profile);
      c.zenMean = readRange(raw, 'zenMean', LIMITS.zenMeanMin, LIMITS.zenMeanMax, who);
      c.zenStd = readRange(raw, 'zenStd', LIMITS.zenStdMin, LIMITS.zenStdMax, who);
      c.azMode = azModeOf(rawAzDist, profile);
      c.azMean = raw.azMean === undefined ? 0 : readRange(raw, 'azMean', LIMITS.azMeanMin, LIMITS.azMeanMax, who);
      c.azStd = raw.azStd === undefined ? 0 : readRange(raw, 'azStd', LIMITS.azStdMin, LIMITS.azStdMax, who);
      c.rollMode = rollModeOf(raw.rollDist, profile);
      c.rollMean = readRange(raw, 'rollMean', LIMITS.rollMeanMin, LIMITS.rollMeanMax, who);
      c.rollStd = readRange(raw, 'rollStd', LIMITS.rollStdMin, LIMITS.rollStdMax, who);

      // Work out which lateral faces this shape actually has (a pyramid with
      // zero cone heights degenerates to the prism table).  Caps are not read
      // from the file; they are re-derived by the shared builder.
      let base;
      try { base = buildCrystalData(c); } catch (e) { throw new Error(who + '：形状参数无效（' + (e && e.message || e) + '）'); }
      if (!shapeIsFinite(base)) throw new Error(who + '：形状数值超出可计算范围');
      const lat = raw.lateralFaceDistances;
      if (lat !== undefined && lat !== null) {
        if (!Array.isArray(lat)) throw new Error(who + '：lateralFaceDistances 必须是数组或 null');
        const nLateral = base.isPyr ? 18 : 6;
        if (lat.length !== nLateral) {
          throw new Error(who + '：lateralFaceDistances 应有 ' + nLateral + ' 个侧面距离（实际 ' + lat.length + '）');
        }
        for (let j = 0; j < lat.length; j++) {
          if (!finiteNumber(lat[j]) || !(lat[j] > 1e-3)) {
            throw new Error(who + '：lateralFaceDistances[' + j + '] 必须是大于 0.001 的有限数字');
          }
        }
        const full = new Array(base.faceCount).fill(1);
        for (let j = 0; j < lat.length; j++) full[j] = lat[j];
        c.faceD = full;
        let built;
        try { built = buildCrystalData(c); } catch (e) { throw new Error(who + '：侧面面距无效（' + (e && e.message || e) + '）'); }
        if (!built.faceDApplied || !shapeIsFinite(built)) {
          throw new Error(who + '：侧面面距无法构成立体形状（可能非凸、退化或过大）');
        }
      }

      if (profile === 'ice') {
        c.D = raw.diameterUm === undefined || raw.diameterUm === null
          ? LIMITS.diameterDefault
          : readRange(raw, 'diameterUm', LIMITS.diameterMin, LIMITS.diameterMax, who);
      }
      out.push(c);
    });

    if (!out.length) {
      throw new Error('文件中没有可导入的冰晶：发散光页面不支持「不规则 · 灰体」近似，' + skippedGray + ' 颗灰体均被跳过');
    }
    return { crystals: out, skippedGray };
  }

  function exportCrystalSettings(crystals, profile) {
    if (!Array.isArray(crystals)) throw new Error('HaloCrystal: crystals 必须是数组');
    if (!crystals.length) throw new Error('没有可导出的冰晶');
    if (crystals.length > LIMITS.maxCrystals) {
      throw new Error('冰晶数量 ' + crystals.length + ' 超过上限 ' + LIMITS.maxCrystals);
    }
    const source = crystalSource(profile);
    const items = crystals.map((c, i) => exportCrystalItem(c, profile, i));
    const result = {
      format: CRYSTAL_FORMAT,
      version: CRYSTAL_VERSION,
      source,
      crystals: items,
    };
    // Round-trip through the strictest reader (ice supports every type) so an
    // export never produces a file that import must reject.
    importCrystalSettings(result, 'ice');
    return result;
  }

  const API = {
    DEG, A_REF, TAN30,
    ZEN_LAPLACE_SCALE,
    ZEN_KINDS, AZ_KINDS, ROLL_KINDS, CANONICAL_ZEN_MODE, CANONICAL_AZ_MODE, CANONICAL_ROLL_MODE,
    PAGE_MODES, ZEN_LABEL, ZEN_TAG, AZ_LABEL, AZ_TAG, ROLL_LABEL, PRESET_SPECS, PRESET_KEYS,
    LIMITS, CRYSTAL_FORMAT, CRYSTAL_VERSION,
    zenModeOf, zenKindOf, canonicalZenMode,
    azModeOf, azKindOf, canonicalAzMode,
    rollModeOf, rollKindOf, canonicalRollMode,
    zenOptions, azOptions, rollOptions, zenTagLabel, azTagLabel, presets,
    heightToT, tToHeight, zenStdUiMax,
    polyFaceArea, polyFromPlanes, deriveFaceCaps, buildCrystalData,
    exportCrystalSettings, importCrystalSettings,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  root.HaloCrystal = API;
})(typeof window !== 'undefined' ? window : (typeof self !== 'undefined' ? self : globalThis));
