/* Shared geometric-optics crystal trace kernel for ice_halo / divergent_halo.
 *
 * One restricted-dialect source is translated to both JavaScript (CPU Worker)
 * and GLSL (WebGL2 vertex shader).  The kernel covers the per-crystal geometric
 * optics only:
 *   - Fresnel reflection/transmission and internally reflected exit orders
 *   - zenith / roll / azimuth orientation sampling and the Lumice Euler basis
 *   - face-type entry sampling, including actual faceD polygons
 *   - scalar traversal and exit weights
 *
 * Host pages provide the shims: rnd(), fr(), planeX/Y/Z/D(i), areaOf(i),
 * kindOf(i), polyOn/Count/VX/VY/VZ/CdfAt, projSet/Get, emit(slot,x,y,z,w) and
 * trapX/Y/Z.  Hosts also own spectral-band choice, sun/source sampling, camera,
 * grey particles, physical optics (PGOM) and the surrounding render pipeline.
 *
 * Orientation sampling mode numbering:
 *   zenith/azimuth: 0 uniform, 1 fixed, 2 gaussian, 3 laplace.
 *   roll: 0 uniform, 1 gaussian, 2 laplace, 3 fixed (the historical values are
 *   kept so existing saved roll modes do not change meaning).
 * ice_halo stores 2=laplace/3=gaussian zenith values internally and maps through
 * HaloCrystal.canonicalZenMode before calling the kernel.  Roll and azimuth use
 * their page values directly on both pages.
 *
 * `zenLaplaceScale` is the Laplace width factor b = scale * sigma for zenith
 * and the new azimuth direction (roll keeps its legacy 0.4636 calibration).
 * The unified physical definition is HaloCrystal.ZEN_LAPLACE_SCALE = 1/sqrt(2)
 * (equal variance with the Gaussian sigma).
 */
(function (root) {
  'use strict';

  const MATH = 'const sqrt=Math.sqrt,abs=Math.abs,min=Math.min,max=Math.max,cos=Math.cos,sin=Math.sin,'
    + 'acos=Math.acos,atan2=Math.atan2,asin=Math.asin,pow=Math.pow,log=Math.log,exp=Math.exp,floor=Math.floor,float=(x)=>x;\n';

  // Kernel dialect: @f = scalar type (dropped in JS, float in GLSL), @fv/@iv/@bv
  // declare locals, @i = int, func/proc become function/float/void on each side.
  function kernelToJS(src) {
    return MATH + src
      .replace(/@fv /g, 'let ')
      .replace(/@iv /g, 'let ')
      .replace(/@bv /g, 'let ')
      .replace(/@f /g, '')
      .replace(/@i /g, '')
      .replace(/\bproc\b/g, 'function')
      .replace(/\bfunc\b/g, 'function');
  }
  function kernelToGLSL(src) {
    return src
      .replace(/@f /g, 'float ')
      .replace(/\bconst\b/g, 'float')
      .replace(/@fv /g, 'float ')
      .replace(/@iv /g, 'int ')
      .replace(/@bv /g, 'bool ')
      .replace(/@i /g, 'int ')
      .replace(/\bproc\b/g, 'void')
      .replace(/\bfunc(?:tion)?\b/g, 'float');
  }

  const traceSrc = String.raw`function fresnel2(@f ci, @f ct, @f rr){
  @fv Rs = (rr*ci - ct)/(rr*ci + ct);
  @fv Rp = (ci - rr*ct)/(ci + rr*ct);
  return 0.5*(Rs*Rs + Rp*Rp);
}

// Cone-intensity profile. soft=0 (ice_halo always, and divergent's full-sphere
// sources) returns exactly 1.0; divergent's finite light cones use it to shape
// the outer edge while preserving total flux.
function kCapProfile(@f t, @f soft, @f pwr, @f amp){
  if(!(soft > 0.0)) return 1.0;
  if(t <= 1.0 - soft) return amp;
  @fv u = (1.0 - t)/soft;
  u = min(max(u, 0.0), 1.0);
  @fv s = u*u*(3.0 - 2.0*u);
  if(abs(pwr - 1.0) < 1e-6) return amp*s;
  return amp*pow(s, pwr);
}

// Roll: 0 uniform, 1 Gaussian, 2 Laplace (b = 0.4636 sigma), 3 fixed.
func kSampleRoll(@i rollMode, @f rollMean, @f rollStd){
  if(rollMode == 1){
    @fv u1 = max(rnd(), 1e-7);
    @fv u2 = rnd();
    return rollMean + rollStd*sqrt(-2.0*log(u1))*cos(6.283185307179586*u2);
  }
  if(rollMode == 2){
    @fv b = max(0.4636*rollStd, 1e-6);
    @fv uu = rnd() - 0.5;
    @fv sgn = (uu >= 0.0) ? 1.0 : -1.0;
    @fv au = min(abs(uu)*2.0, 0.999999);
    return rollMean - b*sgn*log(1.0 - au);
  }
  if(rollMode == 3) return rollMean;
  return 6.283185307179586*rnd();
}

// Azimuth: 0 uniform, 1 fixed, 2 Gaussian, 3 Laplace.  Gaussian/Laplace draws
// may lie outside [0,2pi); the rotation below wraps them through cos/sin.
func kSampleAz(@i azMode, @f azMean, @f azStd, @f laplaceScale){
  if(azMode == 1) return azMean;
  if(azMode == 2){
    @fv u1 = max(rnd(), 1e-7);
    @fv u2 = rnd();
    return azMean + azStd*sqrt(-2.0*log(u1))*cos(6.283185307179586*u2);
  }
  if(azMode == 3){
    @fv b = max(laplaceScale*azStd, 1e-6);
    @fv u = rnd() - 0.5;
    @fv sgn = (u >= 0.0) ? 1.0 : -1.0;
    @fv au = min(abs(u)*2.0, 0.999999);
    return azMean - b*sgn*log(1.0 - au);
  }
  return 6.283185307179586*rnd();
}

// Zenith Gaussian: folded latitude proposal + sin(theta) acceptance.
func kSampleZen(@f zenMean, @f zenStd){
  @fv L = 1.5707963267948966 - zenMean;
  @fv sg = max(zenStd, 1e-6);
  @fv thMax = min(1.5707963267948966, zenMean + 3.0*sg);
  @fv sinMax = max(1e-6, sin(thMax));
  @fv th = zenMean;
  for(@iv i=0;i<64;i++){
    @fv u1 = max(rnd(), 1e-7);
    @fv u2 = rnd();
    @fv g = sqrt(-2.0*log(u1))*cos(6.283185307179586*u2);
    th = 1.5707963267948966 - (L + sg*g);
    th = th - 6.283185307179586*floor(th/6.283185307179586);
    if(th < 0.0) th = th + 6.283185307179586;
    if(th > 3.141592653589793) th = 6.283185307179586 - th;
    if(rnd()*sinMax <= sin(th)) break;
  }
  return th;
}

// Zenith Laplace: same fold/rejection structure; b = laplaceScale * sigma.
func kSampleZenL(@f zenMean, @f zenStd, @f laplaceScale){
  @fv L = 1.5707963267948966 - zenMean;
  @fv b = max(laplaceScale*zenStd, 1e-6);
  @fv thMax = min(1.5707963267948966, zenMean + 8.0*b);
  @fv sinMax = max(1e-6, sin(thMax));
  @fv th = zenMean;
  for(@iv i=0;i<64;i++){
    @fv u1 = rnd() - 0.5;
    @fv sgn = (u1 >= 0.0) ? 1.0 : -1.0;
    @fv au = min(abs(u1)*2.0, 0.999999);
    @fv x = -b*sgn*log(1.0 - au);
    th = 1.5707963267948966 - (L + x);
    th = th - 6.283185307179586*floor(th/6.283185307179586);
    if(th < 0.0) th = th + 6.283185307179586;
    if(th > 3.141592653589793) th = 6.283185307179586 - th;
    if(rnd()*sinMax <= sin(th)) break;
  }
  return th;
}

// Trapezoid (pyramid side faces); writes the sampled point into shim globals.
proc kSampleTrap(@f a0x, @f a0y, @f a0z, @f a1x, @f a1y, @f a1z,
                 @f b0x, @f b0y, @f b0z, @f b1x, @f b1y, @f b1z, @f r1, @f r2){
  @fv w0 = sqrt((a1x-a0x)*(a1x-a0x) + (a1y-a0y)*(a1y-a0y) + (a1z-a0z)*(a1z-a0z));
  @fv w1 = sqrt((b1x-b0x)*(b1x-b0x) + (b1y-b0y)*(b1y-b0y) + (b1z-b0z)*(b1z-b0z));
  @fv dw = w1 - w0;
  @fv ss = r1;
  if(abs(dw) >= 1e-6) ss = (-w0 + sqrt(max(w0*w0 + r1*(w1*w1 - w0*w0), 0.0)))/dw;
  @fv e0x = a0x + (b0x-a0x)*ss, e0y = a0y + (b0y-a0y)*ss, e0z = a0z + (b0z-a0z)*ss;
  @fv e1x = a1x + (b1x-a1x)*ss, e1y = a1y + (b1y-a1y)*ss, e1z = a1z + (b1z-a1z)*ss;
  trapX = e0x + (e1x-e0x)*r2;
  trapY = e0y + (e1y-e0y)*r2;
  trapZ = e0z + (e1z-e0z)*r2;
}

// Trace one ray through one crystal. Returns the number of emitted exit slots.
// Dependencies (shim): rnd() fr(x) planeX/Y/Z/D(i) areaOf(i) projSet/Get(i)
// emit(slot,x,y,z,w) trapX/Y/Z and the face-kind / polygon accessors.
// maxSteps is the ray-step iteration cap; K is the output-slot capacity.
func kTraceCrystal(@f dirx, @f diry, @f dirz, @f nrefr,
                   @f S, @f A, @f h2, @f zTop, @f zBot, @f aTop, @f aBot,
                   @i faceCount, @i maxSteps, @i K, @f wmin,
                   @i zenMode, @f zenMean, @f zenStd, @f zenLaplaceScale,
                   @i rollMode, @f rollMean, @f rollStd,
                   @i azMode, @f azMean, @f azStd, @f capScale, @f capT, @f capSoft,
                   @f capSoftPow, @f capSoftAmp){
  // Orientation draw order: roll -> zen -> az.
  @fv roll = kSampleRoll(rollMode, rollMean, rollStd);
  @fv zen = zenMean;
  if(zenMode == 0){
    zen = acos(min(max(2.0*rnd() - 1.0, -1.0), 1.0));
  } else if(zenMode != 1){
    zen = (zenMode == 3) ? kSampleZenL(zenMean, zenStd, zenLaplaceScale) : kSampleZen(zenMean, zenStd);
  }
  @fv az = kSampleAz(azMode, azMean, azStd, zenLaplaceScale);
  zen = min(max(zen, 0.0), 3.141592653589793);
  // Lumice-compatible basis: R = Rz(az-pi) * Ry(-zen) * Rz(roll).
  @fv ca = cos(az - 3.141592653589793), cn = sin(az - 3.141592653589793);
  @fv czen = cos(zen), szen = sin(zen);
  @fv crr = cos(roll), srr = sin(roll);
  @fv bxx = ca*czen*crr - cn*srr, bxy = cn*czen*crr + ca*srr, bxz = szen*crr;
  @fv byx = -ca*czen*srr - cn*crr, byy = -cn*czen*srr + ca*crr, byz = -szen*srr;
  @fv sax = -ca*szen, say = -cn*szen, saz = czen;
  @fv dcx = fr(bxx*dirx + bxy*diry + bxz*dirz);
  @fv dcy = fr(byx*dirx + byy*diry + byz*dirz);
  @fv dcz = fr(sax*dirx + say*diry + saz*dirz);

  // Incident face: choose by cos * area.
  @fv ssum = 0.0;
  for(@iv i=0;i<20;i++){
    if(i >= faceCount){ projSet(i, 0.0); continue; }
    @fv nx = planeX(i), ny = planeY(i), nz = planeZ(i);
    @fv dp = -(dcx*nx + dcy*ny + dcz*nz);
    if(dp > 0.0){
      @fv p = dp*areaOf(i);
      projSet(i, p);
      ssum = ssum + p;
    } else {
      projSet(i, 0.0);
    }
  }
  if(ssum <= 1e-12) return 0.0;
  @fv pick = rnd()*ssum;
  @iv fi = faceCount - 1;
  for(@iv i=0;i<20;i++){
    if(i >= faceCount) continue;
    pick = pick - projGet(i);
    if(pick <= 0.0){ fi = i; break; }
  }
  @fv nfx = planeX(fi), nfy = planeY(fi), nfz = planeZ(fi);

  // Incident point. faceD polygons override the nominal regular-face sampling.
  @fv px = 0.0, py = 0.0, pz = 0.0;
  @fv Rv = A/cos(0.5235987755982988);
  @fv Rtop = aTop/cos(0.5235987755982988);
  @fv Rbot = aBot/cos(0.5235987755982988);
  @iv kind = kindOf(fi);
  if(polyOn() != 0){
    @iv nv = polyCount(fi);
    @fv pu = rnd();
    @iv tri = nv - 3;
    for(@iv t=0;t<18;t++){
      if(t < nv-2 && pu <= polyCdfAt(fi,t)){ tri = t; break; }
    }
    if(tri < 0) tri = 0;
    @fv u1 = rnd(), u2 = rnd();
    @fv sq = sqrt(u1);
    @fv w0 = 1.0 - sq, w1 = sq*(1.0 - u2), w2 = sq*u2;
    @fv v0x = polyVX(fi,0), v0y = polyVY(fi,0), v0z = polyVZ(fi,0);
    @fv v1x = polyVX(fi,tri+1), v1y = polyVY(fi,tri+1), v1z = polyVZ(fi,tri+1);
    @fv v2x = polyVX(fi,tri+2), v2y = polyVY(fi,tri+2), v2z = polyVZ(fi,tri+2);
    px = v0x*w0 + v1x*w1 + v2x*w2;
    py = v0y*w0 + v1y*w1 + v2y*w2;
    pz = v0z*w0 + v1z*w1 + v2z*w2;
  } else if(kind == 0){
    @fv t = float(fi)*1.0471975511965976;
    @fv ct = cos(t), stt = sin(t);
    @fv e = (2.0*rnd() - 1.0)*(A*0.5773502691896258);
    px = ct*A - stt*e; py = stt*A + ct*e; pz = h2*(rnd() - 0.5);
  } else if(kind >= 20){
    @iv k2 = kind - 20;
    @fv t0b = float(k2)*1.0471975511965976 - 0.5235987755982988;
    @fv t1b = t0b + 1.0471975511965976;
    kSampleTrap(Rv*cos(t0b), Rv*sin(t0b), -0.5*h2, Rv*cos(t1b), Rv*sin(t1b), -0.5*h2,
                Rbot*cos(t0b), Rbot*sin(t0b), zBot, Rbot*cos(t1b), Rbot*sin(t1b), zBot, rnd(), rnd());
    px = trapX; py = trapY; pz = trapZ;
  } else if(kind >= 10){
    @iv k = kind - 10;
    @fv t0 = float(k)*1.0471975511965976 - 0.5235987755982988;
    @fv t1 = t0 + 1.0471975511965976;
    kSampleTrap(Rv*cos(t0), Rv*sin(t0), 0.5*h2, Rv*cos(t1), Rv*sin(t1), 0.5*h2,
                Rtop*cos(t0), Rtop*sin(t0), zTop, Rtop*cos(t1), Rtop*sin(t1), zTop, rnd(), rnd());
    px = trapX; py = trapY; pz = trapZ;
  } else {
    @fv kf = floor(rnd()*6.0);
    @fv th0 = (30.0 + 60.0*kf)*0.017453292519943295;
    @fv th1 = (30.0 + 60.0*(kf + 1.0))*0.017453292519943295;
    @fv aa = aBot, zz = zBot;
    if(kind == 1){ aa = aTop; zz = zTop; }
    @fv Rr = aa/cos(0.5235987755982988);
    @fv uu = sqrt(rnd()), vr = rnd();
    px = Rr*cos(th0)*(1.0 - uu) + Rr*cos(th1)*(uu*(1.0 - vr));
    py = Rr*sin(th0)*(1.0 - uu) + Rr*sin(th1)*(uu*(1.0 - vr));
    pz = zz;
  }

  // Source-profile weighting: geometric scale times the optional cone profile.
  @fv capProf = kCapProfile(capT, capSoft, capSoftPow, capSoftAmp);
  @fv w = ssum/(S*0.5)*capScale*capProf;

  // Entrance refraction + external reflection.
  @fv cos0 = fr(dcx*nfx + dcy*nfy + dcz*nfz);
  @fv rr0 = 1.0/nrefr;
  @fv ci0 = max(abs(cos0), 1e-7);
  @fv ct0 = sqrt(max(0.0, 1.0 - rr0*rr0*(1.0 - ci0*ci0)));
  @fv sq0 = ct0/ci0;
  @fv R0 = fresnel2(ci0, ct0, rr0);
  @fv rx = fr(dcx - 2.0*cos0*nfx), ry = fr(dcy - 2.0*cos0*nfy), rz = fr(dcz - 2.0*cos0*nfz);
  emit(0, fr(bxx*rx + byx*ry + sax*rz),
          fr(bxy*rx + byy*ry + say*rz),
          fr(bxz*rx + byz*ry + saz*rz),
          fr(w*R0));
  @fv fdx = rr0*dcx - (rr0 - sq0)*cos0*nfx;
  @fv fdy = rr0*dcy - (rr0 - sq0)*cos0*nfy;
  @fv fdz = rr0*dcz - (rr0 - sq0)*cos0*nfz;
  @fv dl0 = sqrt(fdx*fdx + fdy*fdy + fdz*fdz);
  if(!(dl0 > 0.0)) dl0 = 1.0;
  fdx = fdx/dl0; fdy = fdy/dl0; fdz = fdz/dl0;
  w = w*(1.0 - R0);

  // Internal reflections.
  @iv slot = 1;
  for(@iv b=0;b<16;b++){
    if(b >= maxSteps || slot >= K) break;
    if(w < wmin) break;
    @fv best = 1e30;
    @iv bi = -1;
    for(@iv i2=0;i2<20;i2++){
      @fv nx = planeX(i2), ny = planeY(i2), nz = planeZ(i2);
      @fv den = fdx*nx + fdy*ny + fdz*nz;
      @fv num = planeD(i2) - (px*nx + py*ny + pz*nz);
      // Branchless: den<=0 or an out-of-range face gets an unselectable t.
      @fv tt = (den > 1e-9) ? num/den : 1e30;
      // Relative tolerance keeps fp32 near-ties from flipping the chosen face;
      // first-face-wins also keeps CPU and GPU on the same face.
      @fv take = (i2 < faceCount && tt > 1e-7 && tt < best*(1.0 - 1e-6)) ? 1.0 : 0.0;
      best = (take > 0.5) ? tt : best;
      bi = (take > 0.5) ? i2 : bi;
    }
    if(bi < 0) break;
    px = px + fdx*best; py = py + fdy*best; pz = pz + fdz*best;
    @fv nbx = planeX(bi), nby = planeY(bi), nbz = planeZ(bi);
    @fv cb = fdx*nbx + fdy*nby + fdz*nbz;
    if(cb <= 0.0) break;
    // Re-project the hit point onto the plane to control fp32 drift: otherwise
    // (d - p.n) subtracts nearly equal values and can miss the next exit face.
    @fv rp = (px*nbx + py*nby + pz*nbz) - planeD(bi);
    px = px - nbx*rp; py = py - nby*rp; pz = pz - nbz*rp;
    @fv rr1 = nrefr;
    @fv ci1 = min(max(cb, 1e-7), 1.0);
    @fv ct2 = 1.0 - rr1*rr1*(1.0 - ci1*ci1);
    // Leave a 1e-6 margin at the TIR boundary because fp32 cos(ci) is noisy.
    // Do not use continue here: some drivers break out of a two-condition
    // for-loop on continue and lose all later exit slots.
    if(ct2 > -1e-6){
      @fv ct1 = sqrt(max(ct2, 0.0));
      @fv sbn = ct1/ci1;
      @fv R1 = fresnel2(ci1, ct1, rr1);
      @fv ox = rr1*fdx - (rr1 - sbn)*cb*nbx;
      @fv oy = rr1*fdy - (rr1 - sbn)*cb*nby;
      @fv oz = rr1*fdz - (rr1 - sbn)*cb*nbz;
      @fv ol = sqrt(ox*ox + oy*oy + oz*oz);
      if(!(ol > 0.0)) ol = 1.0;
      emit(slot, bxx*(ox/ol) + byx*(oy/ol) + sax*(oz/ol),
                 bxy*(ox/ol) + byy*(oy/ol) + say*(oz/ol),
                 bxz*(ox/ol) + byz*(oy/ol) + saz*(oz/ol),
                 w*(1.0 - R1));
      slot = slot + 1;
      w = w*R1;
    }
    fdx = fdx - 2.0*cb*nbx; fdy = fdy - 2.0*cb*nby; fdz = fdz - 2.0*cb*nbz;
    @fv dl2 = sqrt(fdx*fdx + fdy*fdy + fdz*fdz);
    if(!(dl2 > 0.0)) dl2 = 1.0;
    fdx = fdx/dl2; fdy = fdy/dl2; fdz = fdz/dl2;
  }
  return float(slot);
}`;

  const traceJs = kernelToJS(traceSrc);
  const traceGlsl = kernelToGLSL(traceSrc);
  const API = { traceSrc, traceJs, traceGlsl, kernelToJS, kernelToGLSL, MATH };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  root.HaloKernel = API;
})(typeof window !== 'undefined' ? window : (typeof self !== 'undefined' ? self : globalThis));
