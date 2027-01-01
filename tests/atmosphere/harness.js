/* Bakes the shared atmosphere LUTs under fixed cases and returns sampled pixels.
 * This file deliberately has no dependency on the experiment pages.
 */

const ATMO_GOLDEN_CASES = [
  {
    id: 'polar-twilight',
    medium: 'polarTwilight',
    multiMode: 'full',
    aerialPolicy: 'farFieldAngular',
    sunAltitudeDeg: -2.9,
    observerAltitudeKm: 0.01,
    hazePercent: 100,
    sunAzimuthDeg: 0,
    cameraFovDeg: 45,
    cameraAspect: 1,
  },
  {
    id: 'snow-dust-gold',
    medium: 'snowDust',
    multiMode: 'averageSingle',
    aerialPolicy: 'cameraShadowed',
    sunAltitudeDeg: 12.5,
    observerAltitudeKm: 0.00172,
    hazePercent: 50,
    sunAzimuthDeg: -13,
    cameraFovDeg: 52,
    cameraAspect: 16 / 9,
    aerialSamples: 18,
  },
];

const ATMO_GOLDEN = (() => {
  const DEG = Math.PI / 180;
  let gl, vao;

  function init() {
    const canvas = document.getElementById('atmo-test-canvas');
    gl = canvas.getContext('webgl2', {
      antialias: false, alpha: false, depth: false, stencil: false,
      preserveDrawingBuffer: true, powerPreference: 'high-performance',
    });
    if (!gl) throw new Error('WebGL2 unavailable');
    if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('EXT_color_buffer_float unavailable');
    vao = gl.createVertexArray();
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
  }

  const VS = `#version 300 es
precision highp float;
out vec2 vUv;
void main(){
  vec2 p=vec2(gl_VertexID==1?3.0:-1.0, gl_VertexID==2?3.0:-1.0);
  vUv=p*0.5+0.5;
  gl_Position=vec4(p,0.0,1.0);
}`;

  function compile(type, source, label) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, source);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      throw new Error(label + ' compile failed: ' + gl.getShaderInfoLog(sh));
    }
    return sh;
  }

  function program(fragmentSource, label) {
    const p = gl.createProgram();
    gl.attachShader(p, compile(gl.VERTEX_SHADER, VS, label + ' VS'));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fragmentSource, label + ' FS'));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      throw new Error(label + ' link failed: ' + gl.getProgramInfoLog(p));
    }
    return p;
  }

  function loc(p, name) {
    const l = gl.getUniformLocation(p, name);
    if (l === null) throw new Error('missing uniform ' + name);
    return l;
  }

  function bindTexture(p, name, unit, texture) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(loc(p, name), unit);
  }

  function target(w, h) {
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      throw new Error('incomplete RGBA16F target ' + w + 'x' + h);
    }
    return { texture, fbo, w, h };
  }

  function whiteTexture() {
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
    return texture;
  }

  function draw(p) {
    gl.useProgram(p);
    gl.bindVertexArray(vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function read(t, x, y) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
    const out = new Float32Array(4);
    gl.readPixels(x, y, 1, 1, gl.RGBA, gl.FLOAT, out);
    const err = gl.getError();
    if (err) throw new Error('readPixels error ' + err);
    return Array.from(out);
  }

  function sampleTarget(t, nx, ny) {
    const samples = [];
    for (let iy = 0; iy < ny; iy++) {
      for (let ix = 0; ix < nx; ix++) {
        const x = Math.min(t.w - 1, Math.floor((ix + 0.5) * t.w / nx));
        const y = Math.min(t.h - 1, Math.floor((iy + 0.5) * t.h / ny));
        samples.push({ x, y, value: read(t, x, y) });
      }
    }
    return samples;
  }

  function normalize(v) {
    const l = Math.hypot(...v) || 1;
    return v.map(x => x / l);
  }

  function runCase(core, c) {
    const medium = core.getMedium(c.medium);
    const hazeScatter = core.hazeScatter(c.medium, c.hazePercent);
    const sunAlt = c.sunAltitudeDeg * DEG;
    const sunAz = c.sunAzimuthDeg * DEG;
    const sunDir = normalize([
      Math.sin(sunAz) * Math.cos(sunAlt),
      Math.sin(sunAlt),
      -Math.cos(sunAz) * Math.cos(sunAlt),
    ]);
    const trans = target(medium.transW, medium.transH);
    const multi = target(medium.multiW, medium.multiH);
    const sky = target(medium.skyW, medium.skyH);
    const pTrans = program(core.shaderTransmittance(c.medium), c.id + ' transmittance');
    const pMulti = program(core.shaderMultiScattering(c.medium, c.multiMode), c.id + ' multi');
    const pSky = program(core.shaderSkyView(c.medium), c.id + ' sky');

    gl.bindFramebuffer(gl.FRAMEBUFFER, trans.fbo);
    gl.viewport(0, 0, trans.w, trans.h);
    gl.useProgram(pTrans);
    gl.uniform1f(loc(pTrans, 'uHazeScatter'), hazeScatter);
    gl.bindVertexArray(vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.bindFramebuffer(gl.FRAMEBUFFER, multi.fbo);
    gl.viewport(0, 0, multi.w, multi.h);
    gl.useProgram(pMulti);
    bindTexture(pMulti, 'uTransmittanceLut', 0, trans.texture);
    gl.uniform1f(loc(pMulti, 'uHazeScatter'), hazeScatter);
    gl.bindVertexArray(vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.bindFramebuffer(gl.FRAMEBUFFER, sky.fbo);
    gl.viewport(0, 0, sky.w, sky.h);
    gl.useProgram(pSky);
    bindTexture(pSky, 'uTransmittanceLut', 0, trans.texture);
    bindTexture(pSky, 'uMultiScatteringLut', 1, multi.texture);
    gl.uniform1f(loc(pSky, 'uHazeScatter'), hazeScatter);
    gl.uniform1f(loc(pSky, 'uCamAltitude'), c.observerAltitudeKm * 1000);
    gl.uniform1f(loc(pSky, 'uSunZenith'), sunDir[1]);
    gl.bindVertexArray(vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    const out = {
      id: c.id,
      medium: c.medium,
      multiMode: c.multiMode,
      aerialPolicy: c.aerialPolicy,
      sunAltitudeDeg: c.sunAltitudeDeg,
      observerAltitudeKm: c.observerAltitudeKm,
      hazePercent: c.hazePercent,
      hazeScatter,
      luts: {
        transmittance: { size: [trans.w, trans.h], samples: sampleTarget(trans, 4, 4) },
        multiScattering: { size: [multi.w, multi.h], samples: sampleTarget(multi, 4, 4) },
        skyView: { size: [sky.w, sky.h], samples: sampleTarget(sky, 4, 4) },
      },
    };

    const irrSource = core.shaderIrradiance(c.medium);
    if (irrSource) {
      const irr = target(medium.irrW, medium.irrH);
      const pIrr = program(irrSource, c.id + ' irradiance');
      gl.bindFramebuffer(gl.FRAMEBUFFER, irr.fbo);
      gl.viewport(0, 0, irr.w, irr.h);
      gl.useProgram(pIrr);
      bindTexture(pIrr, 'uSkyViewLut', 0, sky.texture);
      gl.bindVertexArray(vao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      out.luts.irradiance = { size: [irr.w, irr.h], samples: sampleTarget(irr, 1, 1) };
    }

    const aerialSource = core.shaderAerial(c.medium, c.aerialPolicy);
    const pAerial = program(aerialSource, c.id + ' aerial');
    if (c.aerialPolicy === 'farFieldAngular') {
      const w = medium.aerialSlices, h = medium.aerialSlices, slices = medium.aerialSlices;
      const ap = target(w, h);
      gl.bindFramebuffer(gl.FRAMEBUFFER, ap.fbo);
      gl.viewport(0, 0, w, h);
      gl.useProgram(pAerial);
      bindTexture(pAerial, 'uTransmittanceLut', 0, trans.texture);
      bindTexture(pAerial, 'uMultiScatteringLut', 1, multi.texture);
      gl.uniform1f(loc(pAerial, 'uHazeScatter'), hazeScatter);
      gl.uniform1f(loc(pAerial, 'uCamAltitude'), c.observerAltitudeKm * 1000);
      gl.uniform1f(loc(pAerial, 'uTMaxKm'), 80);
      gl.uniform1f(loc(pAerial, 'uElevMin'), -0.30);
      gl.uniform3fv(loc(pAerial, 'uSunDir'), sunDir);
      gl.bindVertexArray(vao);
      const samples = [];
      for (const z of [0, Math.floor(slices / 2), slices - 1]) {
        gl.uniform1f(loc(pAerial, 'uSlice'), z);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        for (const [x, y] of [[2, 2], [16, 16], [29, 29]]) {
          samples.push({ x, y, z, value: read(ap, Math.min(x, w - 1), Math.min(y, h - 1)) });
        }
      }
      out.luts.aerialPerspective = { size: [w, h, slices], samples };
    } else {
      const w = medium.aerialW, h = medium.aerialH, d = medium.aerialD;
      const comp = target(w, h);
      const shadow = whiteTexture();
      const identity = new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]);
      const camF = [0, 0, 1], camR = [1, 0, 0], camU = [0, 1, 0];
      gl.useProgram(pAerial);
      bindTexture(pAerial, 'uTransmittanceLut', 0, trans.texture);
      bindTexture(pAerial, 'uMultiScatteringLut', 1, multi.texture);
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, shadow); gl.uniform1i(loc(pAerial, 'uShadowMap'), 2);
      gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, shadow); gl.uniform1i(loc(pAerial, 'uMountainShadowMap'), 3);
      gl.uniformMatrix4fv(loc(pAerial, 'uLightVP'), false, identity);
      gl.uniformMatrix4fv(loc(pAerial, 'uMountainLightVP'), false, identity);
      gl.uniform1f(loc(pAerial, 'uShadowTexel'), 1);
      gl.uniform1f(loc(pAerial, 'uMountainShadowTexel'), 1);
      gl.uniform3fv(loc(pAerial, 'uCamPos'), [0, c.observerAltitudeKm * 1000, 0]);
      gl.uniform3fv(loc(pAerial, 'uCamF'), camF);
      gl.uniform3fv(loc(pAerial, 'uCamR'), camR);
      gl.uniform3fv(loc(pAerial, 'uCamU'), camU);
      gl.uniform3fv(loc(pAerial, 'uSunDir'), sunDir);
      gl.uniform1f(loc(pAerial, 'uTanHalf'), Math.tan(c.cameraFovDeg * DEG * 0.5));
      gl.uniform1f(loc(pAerial, 'uAspect'), c.cameraAspect);
      gl.uniform1f(loc(pAerial, 'uHazeScatter'), hazeScatter);
      gl.uniform1i(loc(pAerial, 'uAPSamples'), c.aerialSamples);
      gl.viewport(0, 0, w, h);
      gl.bindFramebuffer(gl.FRAMEBUFFER, comp.fbo);
      gl.bindVertexArray(vao);
      const samples = [];
      for (const z of [0, Math.floor(d / 2), d - 1]) {
        const depth = medium.apNear * Math.pow(medium.apFar / medium.apNear, (z + 0.5) / d);
        gl.uniform1f(loc(pAerial, 'uSliceDepth'), depth);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        for (const [x, y] of [[2, 2], [16, 16], [29, 29]]) {
          samples.push({ x, y, z, value: read(comp, Math.min(x, w - 1), Math.min(y, h - 1)) });
        }
      }
      out.luts.aerialPerspective = { size: [w, h, d], samples };
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return out;
  }

  async function run() {
    const core = await window.__atmoCoreReady;
    if (!core) throw new Error('atmosphere core missing');
    if (!gl) init();
    return {
      schema: 1,
      cases: ATMO_GOLDEN_CASES.map(c => runCase(core, c)),
    };
  }

  return { run, cases: ATMO_GOLDEN_CASES };
})();

window.runAtmosphereGolden = () => ATMO_GOLDEN.run();
