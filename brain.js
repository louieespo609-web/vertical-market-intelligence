// Decorative background: a folded 3D brain. A sweep turns lit tissue into a digital scan while lines of information stream through it.
const VERT = `#version 300 es
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNor; layout(location=2) in float aFold;
uniform mat3 uRot; uniform vec4 uView; uniform vec2 uCenter;
out vec3 vObj; out vec3 vNor; out vec3 vPos; out float vFold;
void main(){
  vObj=aPos; vFold=aFold; vNor=uRot*aNor; vPos=uRot*aPos;
  float d=4.6-vPos.z;
  gl_Position=vec4(vPos.xy*uView.xy*4.6/d+uCenter,0.,1.);
  gl_Position.z=(d-2.5)/4.5*2.-1.;
}`;
const FRAG = `#version 300 es
precision highp float;
in vec3 vObj; in vec3 vNor; in vec3 vPos; in float vFold;
uniform float uTime; uniform float uSweep; out vec4 outColor;
float grid(float v){ float w=max(fwidth(v),.0001); return 1.-smoothstep(0.,1.6,abs(fract(v-.5)-.5)/w); }
void main(){
  vec3 n=normalize(vNor), v=normalize(vec3(0.,0.,4.6)-vPos);
  if(dot(n,v)<0.) n=-n;
  float facing=max(dot(n,v),0.), rim=pow(1.-facing,2.6);
  vec3 key=normalize(vec3(-.55,.85,.65)), fill=normalize(vec3(.8,-.1,.5));
  float light=max((dot(n,key)+.25)/1.25,0.), soft=max(dot(n,fill),0.);
  float shine=pow(max(dot(n,normalize(key+v)),0.),46.);
  float fold=smoothstep(0.,1.,vFold);
  vec3 tissue=mix(vec3(.17,.055,.065),vec3(.74,.55,.52),fold);
  vec3 real=tissue*(light*1.05+.05)+tissue*soft*vec3(.08,.2,.25)+shine*fold*.5+rim*vec3(.05,.2,.25);
  float lattice=max(grid(vObj.y*17.),grid(vObj.x*17.)*.7);
  float crease=1.-smoothstep(.0,.55,vFold);
  float wave=pow(.5+.5*sin(vObj.x*7.+vObj.y*4.-uTime*2.2+vFold*2.),10.);
  vec3 scan=vec3(.012,.05,.065)+lattice*vec3(.1,.42,.48)*(.35+.65*facing)+crease*vec3(.03,.25,.3)+rim*vec3(.2,.72,.78)+wave*fold*vec3(.65,.42,.16)*.55;
  float edge=vObj.x+vFold*.05-uSweep;
  vec3 color=mix(scan,real,smoothstep(-.12,.12,edge));
  color+=exp(-abs(edge)*26.)*vec3(.45,.95,1.);
  outColor=vec4(color,1.);
}`;

// Lines of information: each is a ribbon bent on the graphics chip, so moving text costs the processor almost nothing.
const LINE_VERT = `#version 300 es
layout(location=0) in vec2 aStrip;
uniform vec2 uSize; uniform vec3 uBox; uniform vec4 uLane; uniform float uTime; uniform float uWide;
out vec2 vAt; out float vSide;
float path(float x){
  float near=exp(-pow((x-uBox.x)/(uBox.z*1.7),2.));
  return uBox.y+uLane.x*uSize.y*.56*(1.-near*.42)+sin(x*.0042+uTime*.32+uLane.y*1.7)*13.*(1.-near*.5);
}
void main(){
  float x=mix(-20.,uSize.x+20.,aStrip.x), y=path(x);
  vec2 along=normalize(vec2(4.,path(x+4.)-y));
  vec2 p=vec2(x,y)+vec2(-along.y,along.x)*aStrip.y*uWide;
  vAt=vec2(x,y); vSide=aStrip.y;
  gl_Position=vec4(p.x/uSize.x*2.-1.,1.-p.y/uSize.y*2.,0.,1.);
}`;
const LINE_FRAG = `#version 300 es
precision highp float;
in vec2 vAt; in float vSide;
uniform vec3 uBox; uniform vec4 uLane; uniform float uTime; uniform float uSweep; uniform float uWide; uniform vec3 uText; uniform sampler2D uTex;
out vec4 outColor;
void main(){
  vec3 color; float a;
  if(uText.x>=0.){
    float glow=exp(-pow((vAt.x-uBox.x-uSweep*uBox.z)/70.,2.));
    float u=(vAt.x-uTime*uLane.z)/uText.z;
    a=texture(uTex,vec2(fract(u),(uText.x+.5+vSide*.5)/uText.y)).r*(.36+glow*.6);
    color=mix(vec3(.67,.87,.91),vec3(.94,.99,1.),glow);
  } else {
    float d=abs(vSide)*uWide;
    float at=mod(vAt.x-uTime*uLane.z*3.2-uLane.y*173.,700.);
    float pulse=smoothstep(0.,80.,at)*(1.-smoothstep(88.,92.,at));
    a=(1.-smoothstep(.2,1.4,d))*(.15+pulse*.65);
    color=mix(vec3(.5,.86,.93),mod(uLane.y,5.)==1.?vec3(.94,.71,.4):vec3(.6,.93,.98),pulse);
  }
  outColor=vec4(color*a,a);
}`;
const TEXT_LANES = 9;

/* Space: the Milky Way is worked out once into a picture, then drifts behind the brain with separate stars in front of it. */
const FULL_VERT = `#version 300 es
out vec2 vUv;
void main(){ vUv=vec2((gl_VertexID<<1)&2,gl_VertexID&2); gl_Position=vec4(vUv*2.-1.,0.,1.); }`;
const GALAXY_FRAG = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 outColor;
float hash(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
float cloud(vec2 p){ float s=0., a=.5; for(int i=0;i<7;i++){ s+=a*noise(p); p=mat2(1.6,1.2,-1.2,1.6)*p+3.7; a*=.5; } return s; }
void main(){
  vec2 p=(vUv-.5)*vec2(3.2,2.);
  vec2 q=vec2(p.x*.88+p.y*.47,p.y*.88-p.x*.47); // along and across the galaxy
  float bend=(cloud(q*1.3+2.)-.5)*.5, across=q.y+bend*.6;
  float core=exp(-pow((q.x-.35)/.75,2.)), wide=.2+.14*core;
  float band=exp(-pow(across/wide,2.)), halo=exp(-pow(across/(wide*2.6),2.));
  float puff=cloud(q*3.2+bend*2.), fine=cloud(q*9.+7.);
  float dust=smoothstep(.42,.68,cloud(q*vec2(2.6,5.2)+11.+bend))*exp(-pow((across+.02)/(wide*.75),2.));
  float glow=band*(.35+puff*1.1)*(.55+fine*.8);
  vec3 c=vec3(.006,.009,.02)+halo*puff*vec3(.03,.05,.12);
  c+=glow*mix(vec3(.13,.17,.32),vec3(.52,.4,.29),core*band);
  c*=1.-dust*.88;
  float gas=smoothstep(.56,.8,cloud(q*2.3+23.))*halo;
  c+=gas*vec3(.3,.05,.11)*.75+smoothstep(.55,.85,cloud(p*1.7+41.))*vec3(.01,.06,.09);
  float speck=hash(floor(vUv*vec2(2048.,1280.)));
  c+=smoothstep(.985-.02*band,1.,speck)*(.1+.35*band)*(1.-dust*.8)*vec3(.9,.95,1.);
  outColor=vec4(c+(hash(gl_FragCoord.xy+.5)-.5)/255.,1.);
}`;
const SKY_FRAG = `#version 300 es
precision highp float;
in vec2 vUv; uniform sampler2D uTex; uniform vec4 uAt; out vec4 outColor;
void main(){
  vec3 c=texture(uTex,.5+(vUv-.5)*uAt.xy+uAt.zw).rgb;
  float n=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453);
  outColor=vec4(c*.8+(n-.5)/255.,1.);
}`;
const STAR_VERT = `#version 300 es
layout(location=0) in vec3 aDir; layout(location=1) in vec4 aStar;
uniform mat3 uRot; uniform vec3 uSize; uniform vec3 uBox; uniform float uTime; uniform float uPx;
out vec4 vColor; out float vBig;
void main(){
  vec3 p=uRot*aDir;
  vec2 at=p.xy/max(-p.z,.001)*uSize.z;
  gl_Position=p.z<-.05?vec4(at/uSize.xy*2.,0.,1.):vec4(2.,2.,0.,1.);
  gl_PointSize=max(1.,aStar.x*uPx*(aStar.x>2.6?5.:1.6)); vBig=step(2.6,aStar.x);
  float twinkle=.82+.18*sin(uTime*(.6+aStar.w*1.7)+aStar.w*90.);
  vec2 px=vec2(uSize.x*.5+at.x,uSize.y*.5-at.y);
  float clear=mix(.3,1.,smoothstep(.75,1.25,length(px-uBox.xy)/uBox.z)); // quieter behind the brain, so stars are not mistaken for entries
  vec3 tint=aStar.z<.5?mix(vec3(.62,.74,1.),vec3(1.),aStar.z*2.):mix(vec3(1.),vec3(1.,.78,.55),aStar.z*2.-1.);
  vColor=vec4(tint,aStar.y*twinkle*clear);
}`;
const STAR_FRAG = `#version 300 es
precision highp float;
in vec4 vColor; in float vBig; out vec4 outColor;
void main(){
  vec2 p=gl_PointCoord*2.-1.; float r=length(p);
  float a=exp(-r*r*5.);
  if(vBig>.5) a=exp(-r*r*70.)+exp(-r*5.5)*.32+(exp(-abs(p.x)*42.)*exp(-abs(p.y)*5.)+exp(-abs(p.y)*42.)*exp(-abs(p.x)*5.))*.35;
  a*=vColor.a*(1.-smoothstep(.8,1.,r));
  outColor=vec4(vColor.rgb*a,a);
}`;

/* Shape */
function makeNoise() {
  const p = new Uint8Array(512);
  let seed = 41;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const base = [...Array(256).keys()];
  for (let i = 255; i; i--) { const j = Math.floor(rand() * (i + 1)); [base[i], base[j]] = [base[j], base[i]]; }
  for (let i = 0; i < 512; i++) p[i] = base[i & 255];
  const grad = (hash, x, y, z) => {
    const k = hash & 15; const u = k < 8 ? x : y; const v = k < 4 ? y : k === 12 || k === 14 ? x : z;
    return (k & 1 ? -u : u) + (k & 2 ? -v : v);
  };
  const ease = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  const mix = (a, b, t) => a + (b - a) * t;
  return (x, y, z) => {
    const fx = Math.floor(x), fy = Math.floor(y), fz = Math.floor(z);
    const X = fx & 255, Y = fy & 255, Z = fz & 255;
    x -= fx; y -= fy; z -= fz;
    const u = ease(x), v = ease(y), w = ease(z);
    const A = p[X] + Y, AA = p[A] + Z, AB = p[A + 1] + Z, B = p[X + 1] + Y, BA = p[B] + Z, BB = p[B + 1] + Z;
    return mix(mix(mix(grad(p[AA], x, y, z), grad(p[BA], x - 1, y, z), u), mix(grad(p[AB], x, y - 1, z), grad(p[BB], x - 1, y - 1, z), u), v),
      mix(mix(grad(p[AA + 1], x, y, z - 1), grad(p[BA + 1], x - 1, y, z - 1), u), mix(grad(p[AB + 1], x, y - 1, z - 1), grad(p[BB + 1], x - 1, y - 1, z - 1), u), v), w);
  };
}
const noise = makeNoise();
const step = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// Each shape maps a direction to [x, y, z, fold]. Front is -x, up is +y.
function hemisphere(side) {
  return (dx, dy, dz) => {
    const warp = noise(dx * 2.1 + 9, dy * 2.1, dz * 2.1 + side) * 0.55;
    const ridge = Math.abs(noise(dx * 4.9 + warp + side * 5, dy * 5.5 - warp, dz * 4.9 + warp));
    let fold = step(-0.05, 0.3, ridge);
    let depth = (fold - 1) * 0.082 + noise(dx * 8, dy * 8, dz * 8 + side) * 0.009;
    // Sylvian fissure, the long groove above the temporal lobe
    const t = Math.min(1, Math.max(0, (dx + 0.6) / 1.05));
    const gap = Math.hypot(dx - (-0.6 + 1.05 * t), dy - (-0.36 + 0.44 * t));
    if (dz > 0) { const cut = Math.exp(-(gap * gap) / 0.0022); depth -= cut * 0.13; fold *= 1 - cut * 0.9; }
    const r = 1 + depth;
    let x = dx * 1.2 * r;
    let y = dy * (dy > 0 ? 0.84 : 0.6) * r;
    let z = (dz > 0 ? dz * 0.68 : dz * 0.06) * r + 0.075;
    const end = dx * dx;
    y *= 1 - (dx < 0 ? 0.13 : 0.2) * end;
    z *= 1 - (dx < 0 ? 0.2 : 0.12) * end;
    const lobe = Math.exp(-((dx + 0.22) ** 2 / 0.22 + (dy + 0.62) ** 2 / 0.09 + (dz - 0.6) ** 2 / 0.25));
    return [x - lobe * 0.08, y - lobe * 0.17, (z + lobe * 0.1) * side, fold];
  };
}
function cerebellum(dx, dy, dz) {
  const leaf = Math.abs(Math.sin(dy * 24 + noise(dx * 3, dy * 3, dz * 3) * 2.5 + dx * 3));
  const fold = step(0, 0.55, leaf);
  const r = 1 + (fold - 1) * 0.055 - Math.exp(-(dz * dz) / 0.012) * 0.1;
  return [0.7 + dx * 0.43 * r, -0.6 + dy * 0.28 * r, dz * 0.56 * r, fold];
}
function stem(dx, dy, dz) {
  const thick = 0.17 + 0.05 * step(-0.2, 0.5, dy);
  return [0.33 - dy * 0.1 + dx * thick, -0.82 + dy * 0.46, dz * thick, 0.75 + noise(dx * 5, dy * 3, dz * 5) * 0.4];
}
function build(parts) {
  const pos = [], nor = [], fold = [], index = [];
  const axes = [[0, 1, 2, 1], [0, 1, 2, -1], [1, 2, 0, 1], [1, 2, 0, -1], [2, 0, 1, 1], [2, 0, 1, -1]];
  const unit = (v) => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
  for (const [shape, n, center] of parts) {
    for (const [a, b, c, s] of axes) {
      const start = fold.length;
      for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) {
        const v = [0, 0, 0];
        v[a] = Math.tan((i / n - 0.5) * Math.PI / 2); v[b] = Math.tan((j / n - 0.5) * Math.PI / 2); v[c] = s;
        const d = unit(v);
        const t1 = unit(Math.abs(d[1]) < 0.9 ? [d[2], 0, -d[0]] : [0, -d[2], d[1]]);
        const t2 = [d[1] * t1[2] - d[2] * t1[1], d[2] * t1[0] - d[0] * t1[2], d[0] * t1[1] - d[1] * t1[0]];
        const at = (t) => shape(...unit([d[0] + t[0] * 0.008, d[1] + t[1] * 0.008, d[2] + t[2] * 0.008]));
        const p = shape(...d), p1 = at(t1), p2 = at(t2);
        const u = [p1[0] - p[0], p1[1] - p[1], p1[2] - p[2]], w = [p2[0] - p[0], p2[1] - p[1], p2[2] - p[2]];
        let m = unit([u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]);
        if (m[0] * (p[0] - center[0]) + m[1] * (p[1] - center[1]) + m[2] * (p[2] - center[2]) < 0) m = m.map((x) => -x);
        pos.push(p[0], p[1], p[2]); nor.push(...m); fold.push(p[3]);
        if (i < n && j < n) { const k = start + i * (n + 1) + j; index.push(k, k + 1, k + n + 1, k + 1, k + n + 2, k + n + 1); }
      }
    }
  }
  return { pos: new Float32Array(pos), nor: new Float32Array(nor), fold: new Float32Array(fold), index: new Uint32Array(index) };
}

function compile(gl, vert, frag) {
  const program = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vert], [gl.FRAGMENT_SHADER, frag]]) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src); gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) { console.warn(gl.getShaderInfoLog(sh)); return null; }
    gl.attachShader(program, sh);
  }
  gl.linkProgram(program);
  return gl.getProgramParameter(program, gl.LINK_STATUS) ? program : null;
}
// Its picture stays on the second texture slot, because the lines of text own the first one.
function spaceRenderer(gl) {
  const paint = compile(gl, FULL_VERT, GALAXY_FRAG), sky = compile(gl, FULL_VERT, SKY_FRAG), stars = compile(gl, STAR_VERT, STAR_FRAG);
  if (!paint || !sky || !stars) return null;
  const empty = gl.createVertexArray(), W = 2048, H = 1280;
  gl.activeTexture(gl.TEXTURE1);
  const picture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, picture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  const frame = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, picture, 0);
  gl.viewport(0, 0, W, H);
  gl.useProgram(paint); gl.bindVertexArray(empty); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.deleteFramebuffer(frame);
  gl.activeTexture(gl.TEXTURE0);

  let seed = 97;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const rows = [], COUNT = 5200;
  for (let i = 0; i < COUNT; i++) {
    const z = rand() * 2 - 1, a = rand() * Math.PI * 2, r = Math.sqrt(1 - z * z), bright = rand() ** 7;
    rows.push(r * Math.cos(a), z, r * Math.sin(a), i < 40 ? 2.7 + rand() * 1.8 : 0.9 + bright * 1.5, i < 40 ? 0.95 : 0.3 + bright * 0.65, rand(), rand());
  }
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(rows), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 28, 0);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 28, 12);
  const at = (p, n) => gl.getUniformLocation(p, n);
  const u = { tex: at(sky, 'uTex'), at: at(sky, 'uAt'), rot: at(stars, 'uRot'), size: at(stars, 'uSize'), box: at(stars, 'uBox'), time: at(stars, 'uTime'), px: at(stars, 'uPx') };
  return (t, box, a, b, px) => {
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.useProgram(sky);
    gl.bindVertexArray(empty);
    gl.uniform1i(u.tex, 1);
    const wide = box.w / box.h, cover = wide > W / H ? [0.8, 0.8 * (W / H) / wide] : [0.8 * wide / (W / H), 0.8];
    gl.uniform4f(u.at, cover[0], cover[1], a * 0.11, b * 0.09);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.useProgram(stars);
    gl.bindVertexArray(vao);
    const ca = Math.cos(a * 0.3), sa = Math.sin(a * 0.3), cb = Math.cos(b * 0.3), sb = Math.sin(b * 0.3);
    gl.uniformMatrix3fv(u.rot, false, [ca, sb * sa, -cb * sa, 0, cb, sb, sa, -sb * ca, cb * ca]);
    gl.uniform3f(u.size, box.w, box.h, Math.max(box.w, box.h) * 0.75);
    gl.uniform3f(u.box, box.x, box.y, box.r);
    gl.uniform1f(u.time, t);
    gl.uniform1f(u.px, px);
    gl.drawArrays(gl.POINTS, 0, COUNT);
  };
}
function brainRenderer(gl) {
  const program = compile(gl, VERT, FRAG);
  if (!program) return null;
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const mesh = build([[hemisphere(1), 112, [0, 0, 0.3]], [hemisphere(-1), 112, [0, 0, -0.3]], [cerebellum, 72, [0.7, -0.6, 0]], [stem, 14, [0.33, -0.82, 0]]]);
  [mesh.pos, mesh.nor, mesh.fold].forEach((data, i) => {
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, i === 2 ? 1 : 3, gl.FLOAT, false, 0, 0);
  });
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.index, gl.STATIC_DRAW);
  const loc = (n) => gl.getUniformLocation(program, n);
  const u = { rot: loc('uRot'), view: loc('uView'), center: loc('uCenter'), time: loc('uTime'), sweep: loc('uSweep') };
  return (t, box, sweep, rot) => {
    gl.useProgram(program);
    gl.bindVertexArray(vao);
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.uniformMatrix3fv(u.rot, false, rot);
    gl.uniform4f(u.view, box.r * 2 / box.w, box.r * 2 / box.h, 0, 0);
    gl.uniform2f(u.center, box.x / box.w * 2 - 1, 1 - box.y / box.h * 2);
    gl.uniform1f(u.time, t);
    gl.uniform1f(u.sweep, sweep);
    gl.drawElements(gl.TRIANGLES, mesh.index.length, gl.UNSIGNED_INT, 0);
  };
}

/* Brain of entries: faint points give the shape, bright ones are real entries, hollow ones are blanks. */
const POINT_VERT = `#version 300 es
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aColor; layout(location=2) in vec4 aData;
uniform mat3 uRot; uniform vec4 uView; uniform vec2 uCenter; uniform float uNow; uniform float uPx; uniform vec2 uFrom;
out vec4 vColor; out float vKind;
void main(){
  float grow=clamp((uNow-aData.w)/1.5,0.,1.); grow=1.-pow(1.-grow,3.);
  vec3 p=uRot*mix(vec3(.33,-1.2,0.),aPos,grow);
  float d=4.6-p.z;
  gl_Position=vec4(p.xy*uView.xy*4.6/d+uCenter,0.,1.);
  gl_PointSize=max(1.,aData.x*uPx*4.6/d);
  float near=mix(.38,1.,smoothstep(-.8,.8,p.z));
  vColor=vec4(aColor,aData.y*near*grow); vKind=aData.z;
  if(aData.z>9.){ // arriving: flies in from the feed
    float t=clamp((uNow-aData.w)/2.2,0.,1.), go=t*t*(3.-2.*t);
    vec3 q=uRot*aPos; float e=4.6-q.z;
    vec2 to=q.xy*uView.xy*4.6/e+uCenter, from=uFrom+vec2(0.,fract(aPos.x*17.)-.5)*.5;
    gl_Position=vec4(mix(from,to,go)+vec2(0.,sin(go*3.1416)*.12),0.,1.);
    gl_PointSize=max(1.,mix(13.,aData.x,go)*uPx*4.6/e);
    vColor=vec4(mix(vec3(1.),aColor,go),mix(1.,aData.y*mix(.38,1.,smoothstep(-.8,.8,q.z)),go)*step(.001,t)); vKind=aData.z-10.;
  }
}`;
const POINT_FRAG = `#version 300 es
precision highp float;
in vec4 vColor; in float vKind; uniform float uLine; out vec4 outColor;
void main(){
  float a=vColor.a;
  if(uLine<.5){
    float r=length(gl_PointCoord-.5)*2.;
    float disc=1.-smoothstep(.78,1.,r);
    a*=vKind>1.5?disc*smoothstep(.42,.6,r):disc;
  }
  outColor=vec4(vColor.rgb*a,a);
}`;
const REGIONS = [[-1, .15, .3], [-.35, .75, .2], [.3, .8, .2], [.95, .25, .3], [.85, -.6, .1], [-.55, -.2, .75], [.1, .3, .75], [.5, -.12, .7], [-.15, -.6, .7], [-.55, .4, -.6], [.35, .1, -.75], [-.8, -.25, -.45], [.75, .55, -.4], [0, .6, -.65]]; // one for each folder in corpus.js
export function hashOf(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; }
// Gives each entry its own dot in its region. Once a region is full, later entries go just beside earlier ones.
export function placer(pools) {
  const taken = new Set(), used = pools.map(() => 0);
  return ({ id, region }) => {
    const pool = pools[region], count = used[region]++, extra = Math.floor(count / pool.length);
    let k = hashOf(id) % pool.length;
    if (!extra) { while (taken.has(pool[k])) k = (k + 1) % pool.length; taken.add(pool[k]); }
    return { spot: pool[k], shift: [0, 1, 2].map((i) => extra * .012 * Math.sin(count * 2.4 + i * 2.1)) };
  };
}

function pointRenderer(gl) {
  const program = compile(gl, POINT_VERT, POINT_FRAG);
  if (!program) return null;
  const u = Object.fromEntries(['Rot', 'View', 'Center', 'Now', 'Px', 'Line', 'From'].map((n) => [n, gl.getUniformLocation(program, `u${n}`)]));
  let seed = 7;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const spots = [], byRegion = REGIONS.map(() => []);
  for (const [shape, n, c] of [[hemisphere(1), 4600, [0, 0, .25]], [hemisphere(-1), 4600, [0, 0, -.25]], [cerebellum, 1500, [.7, -.6, 0]], [stem, 420, [.33, -.82, 0]]]) {
    for (let i = 0; i < n; i++) {
      const z = rand() * 2 - 1, a = rand() * Math.PI * 2, r = Math.sqrt(1 - z * z), p = shape(r * Math.cos(a), r * Math.sin(a), z);
      const pull = rand() ** 3 * .45;
      const at = [0, 1, 2].map((k) => p[k] + (c[k] - p[k]) * pull);
      let best = 0, low = 1e9;
      REGIONS.forEach((g, k) => { const d = Math.hypot(at[0] - g[0], at[1] - g[1], at[2] - g[2]) + noise(at[0] * 3 + k * 7, at[1] * 3, at[2] * 3) * .22; if (d < low) { low = d; best = k; } });
      spots.push({ at, region: best, size: 1.3 + rand() * 1.5 });
      byRegion[best].push(spots.length - 1);
    }
  }
  const layer = () => {
    const vao = gl.createVertexArray(), buffer = gl.createBuffer();
    gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    [[3, 0], [3, 12], [4, 24]].forEach(([n, off], i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 40, off); });
    return { vao, count: 0, set(rows) { gl.bindBuffer(gl.ARRAY_BUFFER, buffer); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(rows.flat()), gl.DYNAMIC_DRAW); this.count = rows.length; } };
  };
  const shapeLayer = layer(), entryLayer = layer(), lineLayer = layer();
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  let entries = [], where = new Map(), born = new Map(), flown = new Map(), last = null;

  // list: [{ id, region, color, kind: 'solid' | 'ring', lit, fly }]. A new fly number sends the dot in from the feed.
  function set(list, { colors, dim, selected, links, now, animate, restart }) {
    if (restart) { born = new Map(); flown = new Map(); }
    const trails = [];
    const place = placer(byRegion);
    where = new Map();
    entries = list;
    let fresh = 0;
    const rows = list.map((e) => {
      const { spot, shift } = place(e);
      const at = spots[spot].at.map((v, i) => v + shift[i]);
      where.set(e.id, at);
      if (!born.has(e.id)) born.set(e.id, animate ? now + .5 + Math.min(fresh++ * .012, 1.6) : -99);
      if (e.fly && flown.get(e.id) !== e.fly) { flown.set(e.id, e.fly); born.set(e.id, animate ? now : -99); }
      const flying = flown.has(e.id) ? 10 : 0, start = born.get(e.id);
      if (flying && start > now - 3) trails.push([...at, ...rgb(e.color), 1, .9, 11, start], [...at, ...rgb(e.color), 1, .9, 11, start + .3]);
      const on = e.id === selected;
      return [...at, ...(on ? [1, 1, 1] : rgb(e.color)), on ? 17 : e.lit ? (e.kind === 'ring' ? 9.5 : 8.5) : 4, on || e.lit ? 1 : .22, (e.kind === 'ring' ? 2 : 1) + flying, start];
    });
    entryLayer.set(rows);
    shapeLayer.set(spots.map((s) => [...s.at, ...colors[s.region], s.size, dim ? .34 : .7, 1, restart && animate ? now + Math.hypot(s.at[0] - .33, s.at[1] + 1.2, s.at[2]) * .45 : restart || !animate ? -99 : s.born ?? -99].map((v, i) => { if (i === 9) s.born = v; return v; })));
    const from = selected && where.get(selected);
    lineLayer.set([...trails, ...(from ? links.filter((id) => where.has(id)).flatMap((id) => [[...from, 1, .86, .5, 1, .85, 1, -99], [...where.get(id), 1, .8, .4, 1, .3, 1, -99]]) : [])]);
  }
  function draw(now, rot, box, px) {
    last = { rot, box };
    gl.useProgram(program);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.uniformMatrix3fv(u.Rot, false, rot);
    gl.uniform4f(u.View, box.r * 2 / box.w, box.r * 2 / box.h, 0, 0);
    gl.uniform2f(u.Center, box.x / box.w * 2 - 1, 1 - box.y / box.h * 2);
    gl.uniform2f(u.From, box.fromX / box.w * 2 - 1, 1 - box.fromY / box.h * 2);
    gl.uniform1f(u.Now, now);
    gl.uniform1f(u.Px, px);
    for (const [l, mode] of [[shapeLayer, gl.POINTS], [lineLayer, gl.LINES], [entryLayer, gl.POINTS]]) {
      if (!l.count) continue;
      gl.uniform1f(u.Line, mode === gl.LINES ? 1 : 0);
      gl.bindVertexArray(l.vao);
      gl.drawArrays(mode, 0, l.count);
    }
  }
  function pick(mx, my) {
    if (!last) return null;
    const { rot: m, box } = last;
    let best = null, low = 13;
    for (const e of entries) {
      if (!e.lit) continue;
      const [x, y, z] = where.get(e.id);
      const pz = m[2] * x + m[5] * y + m[8] * z, k = 4.6 / (4.6 - pz) * box.r;
      const sx = box.x + (m[0] * x + m[3] * y + m[6] * z) * k, sy = box.y - (m[1] * x + m[4] * y + m[7] * z) * k;
      const d = Math.hypot(sx - mx, sy - my) - pz * 1.5;
      if (d < low) { low = d; best = { id: e.id, x: sx, y: sy }; }
    }
    return best;
  }
  return { set, draw, pick, rgb };
}

/* Lines of information */
function streamRenderer(gl) {
  const program = compile(gl, LINE_VERT, LINE_FRAG);
  if (!program) return null;
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const strip = [];
  for (let i = 0; i <= 90; i++) strip.push(i / 90, -1, i / 90, 1);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(strip), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const u = Object.fromEntries(['Size', 'Box', 'Lane', 'Time', 'Wide', 'Sweep', 'Text'].map((n) => [n, gl.getUniformLocation(program, `u${n}`)]));

  // All text is drawn once into one picture, a row per line, and again only when the words change.
  const sheet = document.createElement('canvas');
  const ratio = 2, row = 22;
  sheet.width = 4096; sheet.height = TEXT_LANES * row * ratio;
  const ctx = sheet.getContext('2d');
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  let current = null;
  const feed = (list) => {
    const phrases = [...new Set(list.map((s) => String(s).slice(0, 110)).filter(Boolean))].slice(0, 40);
    const key = phrases.join('|');
    if (key === current) return;
    current = key;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, sheet.width, sheet.height);
    ctx.fillStyle = '#fff';
    ctx.font = `${13 * ratio}px Consolas, "Cascadia Mono", monospace`;
    ctx.textBaseline = 'middle';
    for (let i = 0; i < TEXT_LANES && phrases.length; i++) {
      let x = 0;
      for (let k = i * 3; ; k++) {
        const text = `${phrases[k % phrases.length]}   /   `;
        const size = ctx.measureText(text).width;
        if (x + size > sheet.width) break;
        ctx.fillText(text, x, (i + 0.5) * row * ratio);
        x += size;
      }
    }
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sheet);
  };
  feed([' ']);
  // Every other line passes behind the brain.
  const draw = (t, box, sweep, behind) => {
    gl.useProgram(program);
    gl.bindVertexArray(vao);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.uniform2f(u.Size, box.w, box.h);
    gl.uniform3f(u.Box, box.x, box.y, box.r);
    gl.uniform1f(u.Time, t);
    gl.uniform1f(u.Sweep, sweep);
    const lanes = Math.max(9, Math.min(17, Math.round(box.h / 52)));
    for (let i = 0; i < lanes; i++) {
      const words = i % 2 === 0;
      if ((i % 4 === 1 || i % 8 === 2) !== behind) continue;
      gl.uniform4f(u.Lane, (i + 0.5) / lanes * 2 - 1, i, 26 + (i * 37 % 29), 0);
      gl.uniform3f(u.Text, words ? (i / 2) % TEXT_LANES : -1, TEXT_LANES, sheet.width / ratio);
      gl.uniform1f(u.Wide, words ? row / 2 : 2);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, strip.length / 2);
    }
  };
  return { draw, feed };
}

export function startBackground(canvas, button) {
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: true, powerPreference: 'low-power' });
  const brain = gl && brainRenderer(gl);
  const stream = gl && streamRenderer(gl);
  const points = gl && pointRenderer(gl);
  const space = gl && spaceRenderer(gl); // without it the background is simply black
  if (!brain || !stream || !points) { button.hidden = true; return { feed() {}, setEntries() {}, setStage() {}, zoom: () => 1, pick: () => null, turn() {}, hold() {}, moving: () => false, supported: false }; }
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const saved = localStorage.getItem('motion');
  let playing = saved ? saved === 'on' : !calm.matches;
  let clock = 9, spin = 9, last = 0, box = null, scale = 1;
  let stage = null, turnX = 0, turnY = 0, held = false, args = null, zoom = 1;

  function measure() {
    const w = innerWidth, h = innerHeight;
    scale = Math.min(devicePixelRatio || 1, 1.25);
    canvas.width = Math.round(w * scale); canvas.height = Math.round(h * scale);
    const narrow = w < 800;
    box = { w, h, r: narrow ? Math.min(w * 0.42, h * 0.3) : Math.min(w * 0.3, h * 0.46), x: narrow ? w * 0.5 : w * 0.67, y: narrow ? h * 0.7 : h * 0.55 };
  }
  function draw() {
    const sweep = Math.sin(clock * 0.42) * 1.55;
    if (gl.isContextLost()) return;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const a = 0.32 + Math.sin(spin * 0.16) * 0.55 + turnX, b = Math.max(-1.2, Math.min(1.2, 0.16 + Math.sin(spin * 0.11) * 0.07 + turnY));
    const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
    const rot = [ca, sb * sa, -cb * sa, 0, cb, sb, sa, -sb * ca, cb * ca];
    if (stage) {
      const r = stage.getBoundingClientRect();
      const at = { w: box.w, h: box.h, x: r.left + r.width / 2, y: r.top + r.height * 0.47, r: Math.min(r.width * 0.42, r.height * 0.5) * zoom, fromX: box.w > 900 ? r.right : r.left + r.width / 2, fromY: box.w > 900 ? r.top + r.height * 0.45 : r.bottom };
      space?.(clock, at, a + spin * 0.03, b, scale);
      stream.draw(clock, at, sweep, true);
      points.draw(clock, rot, at, scale * Math.min(2, Math.max(1, at.r / 270))); // dots grow with the brain
      return;
    }
    space?.(clock, box, a + spin * 0.03, b, scale);
    stream.draw(clock, box, sweep, true);
    brain(clock, box, sweep, rot);
    stream.draw(clock, box, sweep, false);
  }
  function tick(now) {
    if (!playing) return;
    requestAnimationFrame(tick);
    if (now - last < 31) return; // about 30 frames a second
    const step = Math.min((now - last) / 1000, 0.1);
    clock += step;
    if (!held) spin += step;
    last = now;
    draw();
  }
  function label() { button.textContent = playing ? 'Pause motion' : 'Play motion'; }
  button.addEventListener('click', () => {
    playing = !playing;
    localStorage.setItem('motion', playing ? 'on' : 'off');
    label();
    if (playing) { last = performance.now(); requestAnimationFrame(tick); }
  });
  addEventListener('resize', () => { measure(); draw(); });
  measure(); label(); draw();
  if (playing) { last = performance.now(); requestAnimationFrame(tick); }
  const refresh = () => { if (!playing) draw(); };
  addEventListener('scroll', () => { if (stage) refresh(); }, { passive: true });
  return {
    supported: true,
    feed(list) { stream.feed(list); refresh(); },
    setStage(el) { if (el !== stage) { stage = el; turnX = turnY = 0; held = false; } refresh(); },
    zoom(by) { zoom = by ? Math.min(3, Math.max(0.6, zoom * by)) : 1; refresh(); return zoom; },
    setEntries(list, options) { points.set(list, { ...options, colors: options.palette.map(points.rgb), now: clock, animate: playing }); refresh(); },
    pick: (x, y) => points.pick(x, y),
    turn(dx, dy) { turnX += dx * 0.006; turnY += dy * 0.006; refresh(); },
    hold(on) { held = on; },
    moving: () => playing,
  };
}
