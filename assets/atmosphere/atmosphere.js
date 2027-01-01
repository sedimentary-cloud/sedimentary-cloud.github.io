/* ==========================================================================
 * Notes — shared Hillaire-style atmospheric scattering core
 * --------------------------------------------------------------------------
 * One implementation of the atmosphere maths, ray-marched LUT shaders and
 * medium configuration used by Nacreous Clouds, Diamond Dust and Cloud Lab.
 *
 * Deliberately kept as data + shader builders:
 *   - three media: polarTwilight (Nacreous), snowDust (Diamond Dust) and
 *     cleanRayleigh (Cloud Lab's clear-sky laboratory);
 *   - two multi-scattering modes: "full" and "averageSingle";
 *   - two aerial-perspective policies: "farFieldAngular" and
 *     "cameraShadowed".
 * Pages keep their own scene shading, cloud/particle integration, LUT target
 * allocation and cache invalidation. That is where the scenes genuinely differ.
 *
 * Browser: exposes globalThis.AtmoCore.
 * Node: module.exports = AtmoCore (useful for source-contract checks).
 * ========================================================================== */
(function (root, factory) {
  const core = factory();
  if (typeof module === 'object' && module.exports) module.exports = core;
  root.AtmoCore = core;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const MEDIA = {
    polarTwilight: {
      id: 'polarTwilight',
      planetRadius: 6360e3,
      topRadius: 6460e3,
      rayleighScatter: [5.802e-6, 13.558e-6, 33.1e-6],
      rayleighScale: 8000,
      mieScatter: [1.5e-6, 1.5e-6, 1.5e-6],
      mieAbsorb: [0.3e-6, 0.3e-6, 0.3e-6],
      mieScale: 1000,
      mieG: 0.8,
      ozoneAbsorb: [1.15e-6, 1.60e-6, 0.20e-6],
      ozoneCenter: 25000,
      ozoneHalfWidth: 15000,
      hazeMode: 'fixed',
      hazeScatter: 3.0e-6,
      hazeScale: 1000,
      transW: 256,
      transH: 64,
      multiW: 32,
      multiH: 32,
      skyW: 192,
      skyH: 108,
      multiMode: 'full',
      multiGroundAlbedo: [0.82, 0.86, 0.90],
      aerialPolicy: 'farFieldAngular',
      aerialSlices: 32,
      sunLuminance: 2.85,
      // Nacreous clouds additionally use a 7-band CPU transmittance table for
      // the coloured cloud beam. It remains page-specific, but its physical
      // constants belong to the same medium profile.
      spectral: {
        wavelengthsNm: [400, 450, 500, 550, 600, 650, 700],
        rayleighScatter7: [4.25e-5, 2.62e-5, 1.70e-5, 1.15e-5, 8.07e-6, 5.83e-6, 4.33e-6],
        ozoneAbsorb7: [0, 2.34e-26, 1.25e-25, 3.39e-25, 4.46e-25, 2.47e-25, 9.75e-26],
        ozoneDobsonUnits: 300.0,
        ozoneCenterM: 22000.0,
        ozoneFwhmKm: 14.0,
        numberDensityPerDU: 2.687e20,
      },
    },
    snowDust: {
      id: 'snowDust',
      planetRadius: 6360e3,
      topRadius: 6460e3,
      rayleighScatter: [5.802e-6, 13.558e-6, 33.1e-6],
      rayleighScale: 8000,
      mieScatter: [3.996e-6, 3.996e-6, 3.996e-6],
      mieAbsorb: [4.4e-6, 4.4e-6, 4.4e-6],
      mieScale: 1200,
      mieG: 0.8,
      ozoneAbsorb: [0.650e-6, 1.881e-6, 0.085e-6],
      ozoneCenter: 25000,
      ozoneHalfWidth: 15000,
      hazeMode: 'mie',
      hazeExtinctionRef: 0.0002,
      hazeScale: 200,
      transW: 256,
      transH: 64,
      multiW: 32,
      multiH: 32,
      skyW: 192,
      skyH: 108,
      irrW: 1,
      irrH: 1,
      multiMode: 'averageSingle',
      groundAlbedo: 0.30,
      aerialPolicy: 'cameraShadowed',
      aerialW: 32,
      aerialH: 32,
      aerialD: 24,
      apNear: 0.10,
      apFar: 1400.0,
      sunLuminance: 2.85,
    },
    // Cloud Lab: an aerosol-free daytime sky. Rayleigh + standard ozone
    // absorption only; both Mie scattering and the haze layer are zero.
    cleanRayleigh: {
      id: 'cleanRayleigh',
      planetRadius: 6360e3,
      topRadius: 6460e3,
      rayleighScatter: [5.802e-6, 13.558e-6, 33.1e-6],
      rayleighScale: 8000,
      mieScatter: [0, 0, 0],
      mieAbsorb: [0, 0, 0],
      mieScale: 1200,
      mieG: 0.8,
      ozoneAbsorb: [0.650e-6, 1.881e-6, 0.085e-6],
      ozoneCenter: 25000,
      ozoneHalfWidth: 15000,
      hazeMode: 'fixed',
      hazeScatter: 0,
      hazeScale: 1000,
      transW: 256,
      transH: 64,
      multiW: 32,
      multiH: 32,
      skyW: 192,
      skyH: 108,
      multiMode: 'full',
      multiGroundAlbedo: [0.26, 0.27, 0.26],
      sunLuminance: 2.85,
    },
  };

  // Diamond Dust's camera-shadowed aerial LUT samples these page-owned shadow
  // maps. The helpers live here so the policy has a single complete definition;
  // the page aliases them for its other shaders as well.
  const glslShadow = `
float shadowPCF(vec3 world, float bias, float radius){
  vec4 lp=uLightVP*vec4(world,1.0);
  vec3 q=lp.xyz/lp.w*0.5+0.5;
  if(q.x<=0.0||q.x>=1.0||q.y<=0.0||q.y>=1.0||q.z>=1.0||q.z<=0.0) return 1.0;
  float d=q.z-bias; float s=0.0;
  for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){
    s+=step(d, texture(uShadowMap, q.xy+vec2(float(x),float(y))*uShadowTexel*radius).r);
  }
  return s/9.0;
}
float shadowVol(vec3 world, float bias){
  vec4 lp=uLightVP*vec4(world,1.0);
  vec3 q=lp.xyz/lp.w*0.5+0.5;
  if(q.x<=0.0||q.x>=1.0||q.y<=0.0||q.y>=1.0||q.z>=1.0||q.z<=0.0) return 1.0;
  float d=q.z-bias; float s=0.0;
  s+=step(d, texture(uShadowMap, q.xy+vec2(-0.62,-0.62)*uShadowTexel).r);
  s+=step(d, texture(uShadowMap, q.xy+vec2( 0.62,-0.62)*uShadowTexel).r);
  s+=step(d, texture(uShadowMap, q.xy+vec2(-0.62, 0.62)*uShadowTexel).r);
  s+=step(d, texture(uShadowMap, q.xy+vec2( 0.62, 0.62)*uShadowTexel).r);
  return s/4.0;
}
`;
  const glslMountainShadow = `
float mountainShadow(vec3 world, float bias, float radius){
  vec4 lp=uMountainLightVP*vec4(world,1.0);
  vec3 q=lp.xyz/lp.w*0.5+0.5;
  if(q.x<=0.0||q.x>=1.0||q.y<=0.0||q.y>=1.0||q.z>=1.0||q.z<=0.0) return 1.0;
  float d=q.z-bias; float s=0.0;
  for(int y=-2;y<2;y++) for(int x=-2;x<2;x++){
    vec2 o=(vec2(float(x),float(y))+0.5)*uMountainShadowTexel*radius;
    s+=step(d, texture(uMountainShadowMap, q.xy+o).r);
  }
  return s/16.0;
}
float mountainShadowVol(vec3 world, float bias){
  vec4 lp=uMountainLightVP*vec4(world,1.0);
  vec3 q=lp.xyz/lp.w*0.5+0.5;
  if(q.x<=0.0||q.x>=1.0||q.y<=0.0||q.y>=1.0||q.z>=1.0||q.z<=0.0) return 1.0;
  float d=q.z-bias; float s=0.0;
  s+=step(d, texture(uMountainShadowMap, q.xy+vec2(-0.62,-0.62)*uMountainShadowTexel).r);
  s+=step(d, texture(uMountainShadowMap, q.xy+vec2( 0.62,-0.62)*uMountainShadowTexel).r);
  s+=step(d, texture(uMountainShadowMap, q.xy+vec2(-0.62, 0.62)*uMountainShadowTexel).r);
  s+=step(d, texture(uMountainShadowMap, q.xy+vec2( 0.62, 0.62)*uMountainShadowTexel).r);
  return s/4.0;
}
`;

  function mediumOf(value) {
    if (typeof value === 'string') {
      const medium = MEDIA[value];
      if (!medium) throw new Error('Unknown atmosphere medium: ' + value);
      return medium;
    }
    if (!value || typeof value !== 'object') throw new Error('Atmosphere medium is required');
    return value;
  }

  function getMedium(name) {
    return JSON.parse(JSON.stringify(mediumOf(name)));
  }

  function glslFloat(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) throw new Error('Non-finite atmosphere constant: ' + value);
    const s = String(n);
    return /[.eE]/.test(s) ? s : s + '.0';
  }

  function glslVec3(value) {
    const a = Array.isArray(value) ? value : [value, value, value];
    if (a.length !== 3 || a.some(v => !Number.isFinite(Number(v)))) throw new Error('Invalid vec3 atmosphere constant');
    return `vec3(${glslFloat(a[0])},${glslFloat(a[1])},${glslFloat(a[2])})`;
  }

  function hazeScatter(value, percent) {
    const m = mediumOf(value);
    const p = Math.max(0, Math.min(200, Number(percent ?? 100)));
    if (!Number.isFinite(p)) throw new Error('Invalid haze percentage');
    if (m.hazeMode === 'fixed') return m.hazeScatter * p / 100;
    if (m.hazeMode === 'mie') return m.hazeExtinctionRef * p / 100;
    throw new Error('Unknown atmosphere haze mode: ' + m.hazeMode);
  }

  // Constants + the 14 common helpers. All numeric values come from the medium;
  // no page-specific tuning is hidden in this block.
  function buildGlsl(value) {
    const m = mediumOf(value);
    return `
const float ATM_PI=3.14159265359;
const float ATM_RG=${glslFloat(m.planetRadius)};
const float ATM_RT=${glslFloat(m.topRadius)};
const float ATM_HR=${glslFloat(m.rayleighScale)};
const float ATM_HM=${glslFloat(m.mieScale)};
const float ATM_HH=${glslFloat(m.hazeScale)};
const vec3 ATM_BR=${glslVec3(m.rayleighScatter)};
const vec3 ATM_BM=${glslVec3(m.mieScatter)};
const vec3 ATM_BM_ABS=${glslVec3(m.mieAbsorb)};
const vec3 ATM_BO=${glslVec3(m.ozoneAbsorb)};
const float ATM_MIE_G=${glslFloat(m.mieG)};
float atmRaySphereFar(vec3 ro,vec3 rd,float radius){
  float b=dot(ro,rd), c=dot(ro,ro)-radius*radius, d=b*b-c;
  if(d<0.0) return -1.0;
  return -b+sqrt(d);
}
float atmRaySphereNear(vec3 ro,vec3 rd,float radius){
  float b=dot(ro,rd), c=dot(ro,ro)-radius*radius, d=b*b-c;
  if(d<0.0) return -1.0;
  return -b-sqrt(d);
}
float atmDensityRayleigh(float h){ return exp(-max(h,0.0)/ATM_HR); }
float atmDensityMie(float h){ return exp(-max(h,0.0)/ATM_HM); }
float atmDensityOzone(float h){ return clamp(1.0-abs(h-${glslFloat(m.ozoneCenter)})/${glslFloat(m.ozoneHalfWidth)},0.0,1.0); }
float atmDensityHaze(float h){ return exp(-max(h,0.0)/ATM_HH); }
vec3 atmMieScatterDensity(float h,float haze){
  return ATM_BM*atmDensityMie(h)+vec3(haze)*atmDensityHaze(h);
}
vec3 atmScatteringAt(float h,float haze){
  return ATM_BR*atmDensityRayleigh(h)+atmMieScatterDensity(h,haze);
}
vec3 atmExtinctionAt(float h,float haze){
  return ATM_BR*atmDensityRayleigh(h)
    +(ATM_BM+ATM_BM_ABS)*atmDensityMie(h)
    +ATM_BO*atmDensityOzone(h)
    +vec3(haze)*atmDensityHaze(h);
}
vec2 atmTransmittanceUv(float r,float mu){
  float h=clamp((r-ATM_RG)/(ATM_RT-ATM_RG),0.0,1.0);
  return vec2(clamp(mu*0.5+0.5,0.0,1.0),sqrt(h));
}
float atmRayleighPhase(float mu){
  return 3.0/(16.0*ATM_PI)*(1.0+mu*mu);
}
float atmHgPhase(float mu,float g){
  float g2=g*g;
  return (1.0-g2)/(4.0*ATM_PI*pow(max(1.0+g2-2.0*g*mu,1e-5),1.5));
}
float atmMiePhase(float mu){ return atmHgPhase(mu,ATM_MIE_G); }
${m.groundAlbedo != null ? `const float ATM_GROUND_ALBEDO=${glslFloat(m.groundAlbedo)};\n` : ''}vec3 atmSunFrameDir(vec3 rd,vec3 sunDir){
  vec2 sh=sunDir.xz;
  float l=length(sh);
  vec3 X=l>1e-5?vec3(sh.x,0.0,sh.y)/l:vec3(1.0,0.0,0.0);
  vec3 Y=vec3(0.0,1.0,0.0);
  vec3 Z=cross(X,Y);
  return vec3(dot(rd,X),rd.y,dot(rd,Z));
}
vec2 atmSkyViewUv(vec3 localDir){
  return vec2(atan(localDir.z,localDir.x)/(2.0*ATM_PI)+0.5,
              acos(clamp(localDir.y,0.0,1.0))/(0.5*ATM_PI));
}
`;
  }

  function glsl(value) {
    return buildGlsl(value);
  }

  function shaderTransmittance(value) {
    return `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform float uHazeScatter;
${buildGlsl(value)}
void main(){
  float mu=vUv.x*2.0-1.0;
  float h=vUv.y*vUv.y*(ATM_RT-ATM_RG);
  float r=ATM_RG+h;
  vec3 ro=vec3(0.0,r,0.0);
  float sinTheta=sqrt(max(0.0,1.0-mu*mu));
  vec3 rd=vec3(sinTheta,mu,0.0);
  float tTop=atmRaySphereFar(ro,rd,ATM_RT);
  if(tTop<=0.0){ outColor=vec4(0.0,0.0,0.0,1.0); return; }
  float tGround=atmRaySphereNear(ro,rd,ATM_RG);
  if((h<1.0 && mu<0.0)||(tGround>0.0001 && tGround<tTop)){
    outColor=vec4(0.0,0.0,0.0,1.0); return;
  }
  const int STEPS=64;
  float ds=tTop/float(STEPS);
  vec3 od=vec3(0.0);
  for(int i=0;i<STEPS;i++){
    vec3 p=ro+rd*((float(i)+0.5)*ds);
    od+=atmExtinctionAt(length(p)-ATM_RG,uHazeScatter)*ds;
  }
  outColor=vec4(exp(-od),1.0);
}`;
  }

  function shaderMultiScattering(value, mode) {
    const m = mediumOf(value);
    const selected = mode || m.multiMode;
    if (selected === 'full') {
      const groundAlbedo = glslVec3(m.multiGroundAlbedo);
      return `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uTransmittanceLut;
uniform float uHazeScatter;
${buildGlsl(m)}
void main(){
  float muS=vUv.x*2.0-1.0;
  float h=vUv.y*vUv.y*(ATM_RT-ATM_RG);
  float r=ATM_RG+h;
  vec3 ro=vec3(0.0,r,0.0);
  float sinS=sqrt(max(0.0,1.0-muS*muS));
  vec3 sunDir=vec3(sinS,muS,0.0);
  // Hillaire 2020: 64 directions, 20 steps, snow bounce and higher orders.
  const int NDIR=64;
  const int NSTEP=20;
  const float ISOTROPIC=0.0795774715;
  vec3 sumL=vec3(0.0), sumM=vec3(0.0);
  for(int i=0;i<NDIR;i++){
    float ix=float(i-(i/8)*8), iy=float(i/8);
    float theta=2.0*ATM_PI*(ix+0.5)/8.0;
    float ph=acos(clamp(1.0-2.0*(iy+0.5)/8.0,-1.0,1.0));
    float sp=sin(ph);
    vec3 rd=vec3(sp*cos(theta),cos(ph),sp*sin(theta));
    float tTop=atmRaySphereFar(ro,rd,ATM_RT);
    if(tTop<=0.0) continue;
    float tGround=atmRaySphereNear(ro,rd,ATM_RG);
    float tMax=tTop;
    if(tGround>0.0001 && tGround<tTop) tMax=tGround;
    float ds=tMax/float(NSTEP);
    vec3 viewT=vec3(1.0);
    vec3 L=vec3(0.0);
    vec3 M=vec3(0.0);
    for(int j=0;j<NSTEP;j++){
      vec3 p=ro+rd*((float(j)+0.5)*ds);
      float rad=length(p);
      float hh=rad-ATM_RG;
      float nSun=dot(p/rad,sunDir);
      vec3 sunT=texture(uTransmittanceLut,atmTransmittanceUv(rad,nSun)).rgb;
      vec3 dim=atmExtinctionAt(hh,uHazeScatter);
      vec3 scat=atmScatteringAt(hh,uHazeScatter);
      vec3 stepT=exp(-dim*ds);
      vec3 src=sunT*scat*ISOTROPIC;
      vec3 denom=max(dim,vec3(1e-8));
      L+=viewT*(src-src*stepT)/denom;
      vec3 msScat=scat;
      M+=viewT*(msScat-msScat*stepT)/denom;
      viewT*=stepT;
    }
    if(tGround>0.0001 && tGround<=tTop){
      vec3 p=ro+rd*tGround;
      float rad=length(p);
      float nSun=max(dot(normalize(p),sunDir),0.0);
      vec3 sunT=texture(uTransmittanceLut,atmTransmittanceUv(rad,nSun)).rgb;
      L+=sunT*viewT*nSun*${groundAlbedo}/ATM_PI;
    }
    sumL+=L;
    sumM+=M;
  }
  vec3 L2=sumL/float(NDIR);
  vec3 msAs1=clamp(sumM/float(NDIR),0.0,0.98);
  outColor=vec4(L2/max(vec3(1.0)-msAs1,vec3(0.02)),1.0);
}`;
    }
    if (selected === 'averageSingle') {
      return `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uTransmittanceLut;
uniform float uHazeScatter;
${buildGlsl(m)}
void main(){
  float muS=vUv.x*2.0-1.0;
  float h=vUv.y*vUv.y*(ATM_RT-ATM_RG);
  float r=ATM_RG+h;
  vec3 ro=vec3(0.0,r,0.0);
  float sinS=sqrt(max(0.0,1.0-muS*muS));
  vec3 sunDir=vec3(sinS,muS,0.0);
  const int NDIR=32;
  const int NSTEP=32;
  vec3 sumL=vec3(0.0);
  for(int i=0;i<NDIR;i++){
    float z=1.0-2.0*(float(i)+0.5)/float(NDIR);
    float rr=sqrt(max(0.0,1.0-z*z));
    float ph=2.39996323*float(i);
    vec3 rd=vec3(rr*cos(ph),z,rr*sin(ph));
    float tTop=atmRaySphereFar(ro,rd,ATM_RT);
    if(tTop<=0.0) continue;
    float tGround=atmRaySphereNear(ro,rd,ATM_RG);
    if(tGround>0.0001 && tGround<tTop) continue;
    float ds=tTop/float(NSTEP);
    vec3 viewT=vec3(1.0);
    vec3 L=vec3(0.0);
    for(int j=0;j<NSTEP;j++){
      vec3 p=ro+rd*((float(j)+0.5)*ds);
      float rad=length(p);
      float hh=rad-ATM_RG;
      float cosSun=dot(rd,sunDir);
      float nSun=dot(p/rad,sunDir);
      vec3 sunT=texture(uTransmittanceLut,atmTransmittanceUv(rad,nSun)).rgb;
      vec3 src=(ATM_BR*atmDensityRayleigh(hh)*atmRayleighPhase(cosSun)
               +atmMieScatterDensity(hh,uHazeScatter)*atmMiePhase(cosSun))*sunT;
      L+=viewT*src*ds;
      viewT*=exp(-atmExtinctionAt(hh,uHazeScatter)*ds);
    }
    sumL+=L;
  }
  outColor=vec4(sumL/float(NDIR),1.0);
}`;
    }
    throw new Error('Unknown atmosphere multi-scattering mode: ' + selected);
  }

  function shaderSkyView(value) {
    return `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uTransmittanceLut,uMultiScatteringLut;
uniform float uHazeScatter,uCamAltitude,uSunZenith;
${buildGlsl(value)}
void main(){
  float theta=0.5*ATM_PI*vUv.y;
  float sinT=sin(theta), cosT=cos(theta);
  float az=(vUv.x-0.5)*2.0*ATM_PI;
  vec3 rd=vec3(sinT*cos(az),cosT,sinT*sin(az));
  float muS=clamp(uSunZenith,-1.0,1.0);
  vec3 sunDir=vec3(sqrt(max(0.0,1.0-muS*muS)),muS,0.0);
  vec3 ro=vec3(0.0,ATM_RG+max(uCamAltitude,0.0),0.0);
  float tTop=atmRaySphereFar(ro,rd,ATM_RT);
  if(tTop<=0.0){ outColor=vec4(0.0,0.0,0.0,1.0); return; }
  const int N=40;
  vec3 viewT=vec3(1.0);
  vec3 L=vec3(0.0);
  for(int i=0;i<N;i++){
    float u0=float(i)/float(N),u1=float(i+1)/float(N);
    float ta=tTop*u0*u0,tb=tTop*u1*u1;
    float ds=tb-ta;
    vec3 p=ro+rd*(0.5*(ta+tb));
    float rad=length(p);
    float hh=rad-ATM_RG;
    float cosSun=dot(rd,sunDir);
    float nSun=dot(p/rad,sunDir);
    vec2 luv=atmTransmittanceUv(rad,nSun);
    vec3 sunT=texture(uTransmittanceLut,luv).rgb;
    vec3 ms=texture(uMultiScatteringLut,luv).rgb;
    vec3 rayScat=ATM_BR*atmDensityRayleigh(hh);
    vec3 mieScat=atmMieScatterDensity(hh,uHazeScatter);
    vec3 src=(rayScat*atmRayleighPhase(cosSun)+mieScat*atmMiePhase(cosSun))*sunT
             +(rayScat+mieScat)*ms;
    L+=viewT*src*ds;
    viewT*=exp(-atmExtinctionAt(hh,uHazeScatter)*ds);
  }
  outColor=vec4(L,1.0);
}`;
  }

  function shaderIrradiance(value) {
    const m = mediumOf(value);
    if (m.irrW == null || m.irrH == null) return null;
    return `#version 300 es
precision highp float;
out vec4 outColor;
uniform sampler2D uSkyViewLut;
${buildGlsl(m)}
void main(){
  const int NAZ=16;
  const int NEL=16;
  vec3 sum=vec3(0.0);
  for(int iy=0;iy<NEL;iy++){
    float v=(float(iy)+0.5)/float(NEL);
    float theta=0.5*ATM_PI*v;
    float s=sin(theta), c=cos(theta);
    for(int ix=0;ix<NAZ;ix++){
      float u=(float(ix)+0.5)/float(NAZ);
      sum+=texture(uSkyViewLut,vec2(u,v)).rgb*c*s;
    }
  }
  outColor=vec4(sum*ATM_PI/float(NAZ*NEL),1.0);
}`;
  }

  function shaderAerial(value, policy) {
    const m = mediumOf(value);
    const selected = policy || m.aerialPolicy;
    if (selected === 'farFieldAngular') {
      return `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uTransmittanceLut,uMultiScatteringLut;
uniform float uHazeScatter,uCamAltitude,uSlice,uTMaxKm;
uniform float uElevMin;
uniform vec3 uSunDir;
${buildGlsl(m)}
void main(){
  float az=(vUv.x-0.5)*2.0*ATM_PI;
  float el=mix(uElevMin,0.5*ATM_PI,vUv.y);
  vec3 rd=vec3(cos(el)*cos(az),sin(el),cos(el)*sin(az));
  vec3 ro=vec3(0.0,ATM_RG+max(uCamAltitude,0.0),0.0);
  float tTop=atmRaySphereFar(ro,rd,ATM_RT);
  if(tTop<=0.0){ outColor=vec4(0.0,0.0,0.0,1.0); return; }
  float tGround=atmRaySphereNear(ro,rd,ATM_RG);
  float u=(uSlice+0.5)/${glslFloat(m.aerialSlices)};
  float tSlice=clamp(u*u*uTMaxKm*1000.0,0.0,tTop);
  if(tGround>0.0001) tSlice=min(tSlice,tGround);
  const int N=24;
  float ds=tSlice/float(N);
  vec3 viewT=vec3(1.0), L=vec3(0.0);
  for(int i=0;i<N;i++){
    vec3 p=ro+rd*((float(i)+0.5)*ds);
    float rad=length(p),hh=rad-ATM_RG;
    float nSun=dot(p/rad,uSunDir);
    vec2 luv=atmTransmittanceUv(rad,nSun);
    vec3 sunT=texture(uTransmittanceLut,luv).rgb;
    vec3 ms=texture(uMultiScatteringLut,luv).rgb;
    vec3 rayScat=ATM_BR*atmDensityRayleigh(hh);
    vec3 mieScat=atmMieScatterDensity(hh,uHazeScatter);
    float cosSun=dot(rd,uSunDir);
    vec3 src=(rayScat*atmRayleighPhase(cosSun)+mieScat*atmMiePhase(cosSun))*sunT
             +(rayScat+mieScat)*ms;
    L+=viewT*src*ds;
    viewT*=exp(-atmExtinctionAt(hh,uHazeScatter)*ds);
  }
  outColor=vec4(L,dot(viewT,vec3(1.0/3.0)));
}`;
    }
    if (selected === 'cameraShadowed') {
      return `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uTransmittanceLut,uMultiScatteringLut;
uniform sampler2D uShadowMap,uMountainShadowMap;
uniform mat4 uLightVP,uMountainLightVP;
uniform float uShadowTexel,uMountainShadowTexel;
uniform vec3 uCamPos,uCamF,uCamR,uCamU,uSunDir;
uniform float uTanHalf,uAspect,uHazeScatter,uSliceDepth;
uniform int uAPSamples;
${buildGlsl(m)}
${glslShadow}
${glslMountainShadow}
void main(){
  vec2 ndc=vUv*2.0-1.0;
  vec3 rd=normalize(uCamF+uCamR*ndc.x*uTanHalf*uAspect+uCamU*ndc.y*uTanHalf);
  float fwd=max(dot(rd,uCamF),1e-4);
  float tEnd=max(uSliceDepth,1e-4)/fwd;
  vec3 ro=uCamPos+vec3(0.0,ATM_RG,0.0);
  const int MAX_STEPS=32;
  vec3 viewT=vec3(1.0), L=vec3(0.0);
  for(int i=0;i<MAX_STEPS;i++){
    if(i>=uAPSamples) break;
    float u0=float(i)/float(uAPSamples),u1=float(i+1)/float(uAPSamples);
    float ta=tEnd*u0*u0,tb=tEnd*u1*u1;
    float ds=tb-ta;
    float ts=0.5*(ta+tb);
    vec3 p=ro+rd*ts;
    vec3 pos=uCamPos+rd*ts;
    float rad=length(p);
    float hh=max(rad-ATM_RG,0.0);
    float cosSun=dot(rd,uSunDir);
    float nSun=dot(p/rad,uSunDir);
    vec2 luv=atmTransmittanceUv(rad,nSun);
    vec3 sunT=texture(uTransmittanceLut,luv).rgb;
    vec3 ms=texture(uMultiScatteringLut,luv).rgb;
    vec3 rayScat=ATM_BR*atmDensityRayleigh(hh);
    vec3 mieScat=atmMieScatterDensity(hh,uHazeScatter);
    float vis=shadowVol(pos+uSunDir*0.045,0.0011)*mountainShadowVol(pos+uSunDir*0.045,0.00035);
    vec3 src=(rayScat*atmRayleighPhase(cosSun)+mieScat*atmMiePhase(cosSun))*sunT*vis
             +(rayScat+mieScat)*ms;
    L+=viewT*src*ds;
    viewT*=exp(-atmExtinctionAt(hh,uHazeScatter)*ds);
  }
  outColor=vec4(L,dot(viewT,vec3(0.2126,0.7152,0.0722)));
}`;
    }
    throw new Error('Unknown atmosphere aerial policy: ' + selected);
  }

  return {
    version: 1,
    mediaNames: Object.keys(MEDIA),
    getMedium,
    hazeScatter,
    glsl,
    shaderTransmittance,
    shaderMultiScattering,
    shaderSkyView,
    shaderIrradiance,
    shaderAerial,
    glslShadow,
    glslMountainShadow,
  };
});
