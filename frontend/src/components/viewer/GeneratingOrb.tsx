"use client";
import { useEffect, useRef } from "react";

const VERT = `
attribute vec2 a_pos;
void main() { gl_Position = vec4(a_pos, 0.0, 1.0); }
`;

// Raymarched displaced sphere — 3D FBM noise morphs the surface in real time.
const FRAG = `
precision highp float;
uniform float u_time;
uniform vec2  u_res;

/* ── 3D value noise ──────────────────────────────────────────────────────── */
float hash1(vec3 p) {
  p = fract(p * vec3(127.1, 311.7, 74.7));
  p += dot(p, p.yxz + 19.19);
  return fract((p.x + p.y) * p.z);
}
float vnoise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash1(i),           hash1(i+vec3(1,0,0)), f.x),
        mix(hash1(i+vec3(0,1,0)), hash1(i+vec3(1,1,0)), f.x), f.y),
    mix(mix(hash1(i+vec3(0,0,1)), hash1(i+vec3(1,0,1)), f.x),
        mix(hash1(i+vec3(0,1,1)), hash1(i+vec3(1,1,1)), f.x), f.y),
    f.z
  );
}

/* ── FBM — 5 octaves ─────────────────────────────────────────────────────── */
float fbm(vec3 p) {
  float v = 0.0, a = 0.52;
  mat3 rot = mat3(0.8, 0.6, 0.0, -0.6, 0.8, 0.0, 0.0, 0.0, 1.0);
  for (int i = 0; i < 5; i++) {
    v += a * vnoise3(p);
    p  = rot * p * 2.03 + vec3(0.7, 1.3, 0.5);
    a *= 0.5;
  }
  return v;
}

/* ── Displaced sphere SDF — jolty, alive morphing ────────────────────────── */
float sdf(vec3 p) {
  float t  = u_time;
  /* Faster, more erratic displacement */
  float d1 = fbm(p * 1.8 + vec3(t * 0.52, t * 0.38, t * 0.28)) * 0.28;
  float d2 = fbm(p * 4.0 + vec3(-t * 0.72, t * 0.58, -t * 0.42)) * 0.12;
  /* Jolty pulse: heartbeat + quick jitters */
  float pulse = sin(t * 2.2) * 0.026 + sin(t * 1.4) * 0.018;
  float jolt  = abs(sin(t * 5.2)) * 0.012;   /* sudden micro-expand */
  return length(p) - 0.72 - d1 - d2 - pulse - jolt;
}

/* ── Raymarcher ──────────────────────────────────────────────────────────── */
float march(vec3 ro, vec3 rd) {
  float dist = 0.8;
  for (int i = 0; i < 72; i++) {
    float d = sdf(ro + rd * dist);
    if (d < 0.0015 || dist > 5.5) break;
    dist += max(d * 0.72, 0.003);
  }
  return dist;
}

/* ── Normal via finite differences ──────────────────────────────────────── */
vec3 normal(vec3 p) {
  float e = 0.002;
  return normalize(vec3(
    sdf(p + vec3(e,0,0)) - sdf(p - vec3(e,0,0)),
    sdf(p + vec3(0,e,0)) - sdf(p - vec3(0,e,0)),
    sdf(p + vec3(0,0,e)) - sdf(p - vec3(0,0,e))
  ));
}

void main() {
  vec2 uv = (gl_FragCoord.xy - u_res * 0.5) / min(u_res.x, u_res.y);

  vec3 ro = vec3(0.0, 0.0, 2.8);
  vec3 rd = normalize(vec3(uv, -1.5));

  /* Quick bounding-sphere reject */
  float b = dot(ro, rd);
  float c = dot(ro, ro) - 1.3 * 1.3;
  if (b * b - c < 0.0) { gl_FragColor = vec4(0.0); return; }

  float dist = march(ro, rd);
  vec3  pos  = ro + rd * dist;

  if (sdf(pos) > 0.025) { gl_FragColor = vec4(0.0); return; }

  vec3 nor = normal(pos);
  vec3 V   = normalize(-rd);

  /* ── Orbiting key light — faster for more alive feel ── */
  float lt = u_time * 0.58;
  vec3  L1 = normalize(vec3(cos(lt)*0.9 - 0.45,  0.65, sin(lt)*0.5 + 1.3));
  vec3  L2 = normalize(vec3(-0.65, -0.4, 0.55));   /* fill */

  float diff1 = max(dot(nor, L1), 0.0);
  float diff2 = max(dot(nor, L2), 0.0) * 0.14;

  /* ── Specular ── */
  vec3  H    = normalize(L1 + V);
  float NdH  = max(dot(nor, H), 0.0);
  float spec  = pow(NdH, 88.0);
  float spec2 = pow(NdH, 320.0);   /* tight hot spot */

  /* ── Fresnel rim ── */
  float fr = pow(1.0 - max(dot(V, nor), 0.0), 3.0);

  /* ── Animated base colour — more vibrant ── */
  float cs   = sin(u_time * 0.28) * 0.5 + 0.5;   /* faster hue shift */
  float yg   = nor.y * 0.5 + 0.5;
  vec3 colA  = mix(vec3(0.02, 0.06, 0.35), vec3(0.04, 0.12, 0.48), cs);
  vec3 colB  = mix(vec3(0.00, 0.42, 0.95), vec3(0.08, 0.62, 1.00), cs);
  vec3 base  = mix(colA, colB, yg);

  /* ── Surface energy flow — stronger, more alive turbulence ── */
  float turb = fbm(pos * 3.2 + vec3(u_time * 0.42, u_time * 0.28, u_time * 0.12));
  vec3 ener   = mix(vec3(0.00, 0.48, 0.98), vec3(0.20, 0.88, 1.00), turb);
  base = mix(base, ener, turb * 0.52);

  /* ── Subsurface scatter (equator glow) ── */
  float sss = (1.0 - abs(nor.y)) * 0.18;

  /* ── Final colour — more vibrant highlights ── */
  vec3 col = base * (diff1 + diff2 + 0.20)
           + vec3(0.85, 0.96, 1.00) * spec  * 2.8   /* broad specular  */
           + vec3(0.98, 1.00, 1.00) * spec2 * 2.2   /* hot-spot        */
           + vec3(0.00, 0.78, 1.00) * fr   * 0.88   /* rim             */
           + vec3(0.06, 0.58, 1.00) * sss;           /* SSS             */

  /* More transparent: rim fades out, core is semi-transparent */
  float alpha = 0.78 - fr * 0.52;
  gl_FragColor = vec4(col, alpha);
}
`;

export function GeneratingOrb({ size = 200 }: { size?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;

    // Render at device pixel ratio for crisp display on retina screens
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const px  = size * dpr;
    canvas.width  = px;
    canvas.height = px;

    const gl = canvas.getContext("webgl", { alpha: true, premultipliedAlpha: false });
    if (!gl) return;

    gl.viewport(0, 0, px, px);

    const compile = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        console.error("Shader error:", gl.getShaderInfoLog(s));
      }
      return s;
    };

    const prog = gl.createProgram()!;
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    gl.useProgram(prog);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, 1,1]), gl.STATIC_DRAW);

    const aPos = gl.getAttribLocation(prog, "a_pos");
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    const uTime = gl.getUniformLocation(prog, "u_time");
    const uRes  = gl.getUniformLocation(prog, "u_res");
    gl.uniform2f(uRes, px, px);

    const start = performance.now();
    let raf: number;

    const draw = () => {
      gl.uniform1f(uTime, (performance.now() - start) / 1000);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      raf = requestAnimationFrame(draw);
    };
    draw();

    return () => cancelAnimationFrame(raf);
  }, [size]);

  return (
    <canvas
      ref={ref}
      style={{ display: "block", width: size, height: size }}
    />
  );
}
