import type { Drop } from "./drops";
import { glints, paints, WATER } from "./paints";
import { Regions, type Survey } from "./regions";
import type { Shot } from "./shot";
import { MAP, type Shape } from "./size";

/** 그림 둘레에 남는 흰 종이(지도 눈금) */
const MARGIN = 32.4;
/** 떨어뜨린 물감이 마르는 데 걸리는 시간(초) */
const DRY = 5;
/** 종이 결과 물감 얼룩을 만드는 눈금의 한 변. 2의 거듭제곱 */
const GRAIN = 512;

/** 눈금마다 제 값과 오른쪽, 아래, 대각선 눈금의 값 */
function grain() {
  const value = (x: number, y: number) => {
    const q = Math.imul(x & (GRAIN - 1), 1597334677) ^ Math.imul(y & (GRAIN - 1), 3812015801);
    return (Math.imul(q, 1597334677) >>> 24) & 255;
  };
  const out = new Uint8Array(GRAIN * GRAIN * 4);
  for (let y = 0, o = 0; y < GRAIN; y++) {
    for (let x = 0; x < GRAIN; x++, o += 4) {
      out[o] = value(x, y);
      out[o + 1] = value(x + 1, y);
      out[o + 2] = value(x, y + 1);
      out[o + 3] = value(x + 1, y + 1);
    }
  }
  return out;
}

const vertex = `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos * 2. - 1., 0., 1.); }`;

const fragment = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform vec4 uPage;    // 그림의 왼쪽 위와 크기(화소)
uniform vec2 uCanvas;
uniform float uNow;
uniform float uPrint;  // 1이면 종이 결 없이 그림만 낸다
uniform vec2 uMap;     // 칸 지도의 크기
uniform sampler2D uLine;
uniform sampler2D uOld;
uniform sampler2D uInk;
uniform sampler2D uWhen;
uniform sampler2D uRim;
uniform sampler2D uGrain;
out vec4 color;
#define MAP uMap

// 선 그림을 매끈하게 키운 뒤 가장자리를 다시 세운다. 크게 들여다봐도 계단이 보이지 않는다.
float pen(vec2 uv, float unit) {
  vec2 size = vec2(textureSize(uLine, 0));
  float v;
  // 기울기를 재어 읽으면 번역이 몇 배 오래 걸린다. 그림이 반듯하게 놓이므로 셈으로 같은 값이 나온다
  if (unit > .55) v = textureLod(uLine, uv, log2(max(size.x / uPage.z, size.y / uPage.w))).r;
  else {
    vec2 at = uv * size - .5, f = fract(at);
    at -= f;
    vec2 w0 = f * (-.5 + f * (1. - .5 * f)), w1 = 1. + f * f * (-2.5 + 1.5 * f), w2 = f * (.5 + f * (2. - 1.5 * f)), w3 = f * f * (-.5 + .5 * f);
    vec2 w12 = w1 + w2, p0 = (at - .5) / size, p3 = (at + 2.5) / size, p12 = (at + .5 + w2 / w12) / size;
    v = (textureLod(uLine, vec2(p12.x, p0.y), 0.).r * w12.x * w0.y + textureLod(uLine, vec2(p0.x, p12.y), 0.).r * w0.x * w12.y
      + textureLod(uLine, p12, 0.).r * w12.x * w12.y + textureLod(uLine, vec2(p3.x, p12.y), 0.).r * w3.x * w12.y
      + textureLod(uLine, vec2(p12.x, p3.y), 0.).r * w12.x * w3.y)
      / (w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y);
  }
  float sharp = clamp((.62 - unit) * 1.1, 0., .3);
  return 1. - smoothstep(sharp, 1. - sharp * .7, v);
}

// 옆과 아래와 대각선 눈금의 값까지 한 번에 읽는다. 눈금마다 셈하면 번역에 몇 초가 걸려 화면이 멎는다
float hash(vec2 p) { return texelFetch(uGrain, ivec2(floor(p)) & ${GRAIN - 1}, 0).r; }
float noise(vec2 p) {
  vec2 f = fract(p);
  f = f * f * (3. - 2. * f);
  vec4 g = texelFetch(uGrain, ivec2(floor(p)) & ${GRAIN - 1}, 0);
  g.rg = mix(g.rb, g.ga, f.x);
  return mix(g.r, g.g, f.y);
}
float cloud(vec2 p) { return noise(p) * .55 + noise(p * 2.13 + 7.) * .29 + noise(p * 4.41 + 3.) * .16; }

// 눌러 만든 수채화 종이의 오톨도톨한 결. 물감 알갱이는 움푹한 데 모인다.
float tooth(vec2 p) { return noise(p * .62) * .6 + noise(p * 1.37 + 11.) * .4; }

// 선이 없는 데서는 옆 칸의 물감과 섞여 들어간다
vec4 wash(sampler2D ink, vec2 uv, vec2 sway, float open) {
  vec4 here = textureLod(ink, uv + sway * .4 / MAP, 0.);
  if (open < .02) return here;
  vec4 sum = here * 2.;
  for (int i = 0; i < 8; i++) {
    float a = float(i) * .7854 + .3;
    float r = i % 2 == 0 ? 7. : 14.;
    sum += textureLod(ink, uv + (sway * 2.2 + vec2(cos(a), sin(a)) * r) / MAP, 0.);
  }
  return mix(here, sum / 10., open);
}

void main() {
  vec2 px = vec2(gl_FragCoord.x, uCanvas.y - gl_FragCoord.y);
  vec2 uv = (px - uPage.xy) / uPage.zw;
  vec2 p = uv * MAP;
  float unit = MAP.y / uPage.w;       // 화면 한 화소가 지도에서 차지하는 길이
  float fine = clamp(1.5 - unit * .55, 0., 1.);

  vec2 past = max(-uv * MAP, (uv - 1.) * MAP) - ${MARGIN.toFixed(1)};
  float away = length(max(past, 0.)) + min(max(past.x, past.y), 0.);
  away += (cloud(p * .05) - .5) * 5. + (noise(p * .4) - .5) * 1.6; // 손으로 뜬 종이의 가장자리
  float sheet = 1. - smoothstep(-unit * .7, unit * .7, away);

  float bump = tooth(p);
  vec3 paper = vec3(.975, .965, .938);
  paper *= 1. - (cloud(p * .011 + 3.) - .5) * .035;
  float relief = (tooth(p + vec2(.9, .9)) - bump) * fine;
  paper *= 1. + relief * .16;
  if (uPrint > .5) paper = vec3(1.);

  vec3 c = paper;
  if (all(greaterThan(uv, vec2(0.))) && all(lessThan(uv, vec2(1.)))) {
    // 물감이 닿는 끝은 종이 결을 따라 들쭉날쭉하다
    vec2 mark = textureLod(uWhen, uv, 0.).rg;
    float when = mark.r;
    float ragged = (cloud(p * .06) - .5) * .16 + (bump - .5) * .03;
    float since = uNow - when - ragged;
    float reach = uPrint > .5 ? 1. : smoothstep(0., .07, since);
    vec2 rims = textureLod(uRim, uv, 0.).rg;
    vec2 sway = (vec2(cloud(p * .11), cloud(p * .11 + 31.)) - .5) * 3.2;
    vec4 old = wash(uOld, uv, sway, rims.g);
    vec4 ink = wash(uInk, uv, sway, rims.g);
    vec4 now = mix(old, ink, reach);
    float cover = now.a;
    vec3 tint = cover > .004 ? clamp(now.rgb / cover, 0., 1.) : vec3(1.);

    float rim = rims.r * 51.;  // 칸 가장자리까지의 거리(지도 화소)
    float dense = .80;
    dense += .42 * exp(-rim / 2.6);                         // 마르며 가장자리로 몰린 물감
    dense += (cloud(p * .013 + 19.) - .5) * .62;            // 고르지 않게 고인 물
    dense += (cloud(p * .052 + 5.) - .5) * .26;
    dense += (bump - .5) * .34 * fine;                      // 알갱이
    float wet = uPrint > .5 ? 0. : (1. - smoothstep(0., ${DRY.toFixed(1)}, since)) * reach;
    float front = uPrint > .5 ? 0. : smoothstep(0., .05, since) * (1. - smoothstep(.05, .32, since));
    dense += wet * .22 + front * .55 * step(old.a, ink.a);
    vec3 through = pow(max(tint, vec3(.012)), vec3(max(dense, .2)));
    c = paper * mix(vec3(1.), through, cover);
    if (mark.g > 2.5) { // 밤하늘. 크고 작은 별이 박혀 있다
      vec2 cell = floor(p / 8.5);
      float here = hash(cell + 40.), turn = hash(cell + 90.);
      vec2 off = p / 8.5 - cell - .5 - (vec2(hash(cell + 7.), hash(cell + 23.)) - .5) * .7;
      float big = step(.8, here) * (.35 + .65 * step(.95, here));
      float glow = big * (exp(-dot(off, off) * 190.) + .28 * exp(-dot(off, off) * 26.));
      c += vec3(.80, .86, 1.) * glow * cover * reach * (.72 + .28 * sin(uNow * (1.1 + turn * 2.) + turn * 50.));
      c += vec3(.10, .12, .24) * smoothstep(.46, .86, cloud(p * .016 + 70.)) * cover * reach;
    } else if (mark.g > 1.5) { // 전복 껍데기 안쪽. 보는 자리마다 무지갯빛이 흐른다
      float band = cloud(p * .013 + 80.) * 2.6 + cloud(p * .05 + 12.) * .35 + uNow * .02;
      vec3 sheen = .5 + .5 * cos(6.2832 * (band + vec3(0., .30, .58)));
      float silk = .5 + .5 * cos(6.2832 * (band * 3. + .2));
      vec3 milk = mix(c, vec3(.93, .92, .90) * dot(c, vec3(.36, .36, .36)), .35);
      c = mix(c, milk * (.90 + .15 * sheen) + sheen * vec3(.035, .030, .045) + .035 * silk, cover * reach);
    } else if (mark.g > .5) { // 금빛 물감은 기울여 볼 때처럼 자리마다 다르게 반짝인다
      float leaf = noise(p * .9 + 60.);
      float turn = .5 + .5 * sin(uNow * .9 + leaf * 40. + p.x * .02);
      c += vec3(.36, .25, .06) * cover * reach * pow(leaf, 3.) * (.35 + turn * 1.5) * (uPrint > .5 ? .5 : 1.);
    }
    c += wet * cover * .05 * smoothstep(.42, .8, cloud(p * .03 + 40.)); // 아직 젖은 데는 빛이 비친다

    float line = pen(uv, unit);
    c = mix(c, vec3(.082, .076, .078), line * .95);
  }

  // 책상 위에 떨어지는 종이의 그림자
  vec2 low = max(-uv * MAP + vec2(3., 9.), (uv - 1.) * MAP - vec2(3., 9.)) - ${MARGIN.toFixed(1)};
  float under = length(max(low, 0.)) + min(max(low.x, low.y), 0.);
  float shade = .62 * (1. - smoothstep(-10., 30., under));
  float a = sheet + shade * (1. - sheet);
  color = uPrint > .5 ? vec4(c, 1.) : vec4(c * sheet, a);
}`;

const hash = (n: number) => {
  const s = Math.sin(n * 91.345 + 47.853) * 43758.5453;
  return s - Math.floor(s);
};

/** 같은 물감이라도 돌마다 조금씩 다르게 앉는다 */
function shade(paint: number, id: number): [number, number, number] {
  const [r, g, b] = paints[paint].rgb;
  const deep = 0.84 + 0.34 * hash(id);
  const warm = (hash(id + 0.5) - 0.5) * 0.09;
  return [r, g, b].map((v, i) => Math.round(255 * Math.min(1, Math.max(0.02, (v / 255) ** (deep * (1 + warm * (i - 1))))))) as [number, number, number];
}

/** 뽑아 낸 그림. 아랫줄부터 담겨 있다 */
export type { Shot } from "./shot";

const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

type Texture = { handle: WebGLTexture; format: number; type: number };

export class Painter {
  readonly canvas = document.createElement("canvas");
  /** 물감을 그리는 프로그램이 다 지어지면 끝난다. 그 전에는 open을 부르지 않는다 */
  readonly ready: Promise<void>;
  /** 그래픽 장치가 그림을 놓쳤을 때. 새로 만들어야 한다 */
  onlost: (() => void) | null = null;
  /** 그림의 한가운데에서 보는 자리(0~1)와, 화면에 꽉 차는 크기의 몇 배인지 */
  view = { x: 0.5, y: 0.5, zoom: 1 };
  /** 화면에서 그림이 놓일 자리(CSS 화소). 나머지는 물감 상자가 쓴다. */
  room = { left: 0, top: 0, right: 0, bottom: 0 };
  drops: Drop[] = [];

  private gl: WebGL2RenderingContext;
  private program: WebGLProgram;
  private at = new Map<string, WebGLUniformLocation | null>();
  private textures: Record<"line" | "old" | "ink" | "when" | "rim", Texture>;
  private regions: Regions | null = null;
  /** 지금 펴 놓은 도안의 크기 */
  private w = MAP.wide.w;
  private h = MAP.wide.h;
  private old = new Uint8Array(MAP.wide.w * MAP.wide.h * 4);
  private ink = new Uint8Array(MAP.wide.w * MAP.wide.h * 4);
  /** 화소마다 [물감이 닿는 때, 반짝이는 물감이면 그 번호] */
  private when = new Float32Array(MAP.wide.w * MAP.wide.h * 2);
  /** 칸마다 마지막에 떨어뜨린 물감. 없으면 -1 */
  private last = new Int8Array(0);
  private busy = 0;
  private frame = 0;
  private born = performance.now();

  constructor() {
    const gl = this.canvas.getContext("webgl2", { alpha: true, antialias: false, premultipliedAlpha: true });
    if (!gl) throw new Error("webgl2 unavailable");
    this.gl = gl;
    const program = gl.createProgram()!;
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.bindAttribLocation(program, 0, "aPos");
    gl.linkProgram(program);
    this.program = program;
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    this.textures = { ...this.sheets(), line: { handle: gl.createTexture()!, format: gl.RED, type: gl.UNSIGNED_BYTE } };
    this.make(6, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.NEAREST, GRAIN, GRAIN);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, GRAIN, GRAIN, gl.RGBA, gl.UNSIGNED_BYTE, grain());
    this.canvas.addEventListener("webglcontextlost", () => this.onlost?.());
    this.ready = this.built();
    this.ready.catch(() => {});
  }

  private make(unit: number, inner: number, format: number, type: number, filter: number, w = this.w, h = this.h): Texture {
    const { gl } = this;
    const handle = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, handle);
    gl.texStorage2D(gl.TEXTURE_2D, 1, inner, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return { handle, format, type };
  }

  /** 도안의 크기에 맞춘 물감 자리들 */
  private sheets() {
    const { gl } = this;
    return {
      old: this.make(1, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR),
      ink: this.make(2, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR),
      when: this.make(3, gl.RG32F, gl.RG, gl.FLOAT, gl.NEAREST),
      rim: this.make(4, gl.RG8, gl.RG, gl.UNSIGNED_BYTE, gl.LINEAR),
    };
  }

  /** 가로 도안에서 세로 도안으로 넘어가면 자리를 새로 짠다 */
  private fit(shape: Shape) {
    const { w, h } = MAP[shape];
    if (w === this.w && h === this.h) return;
    const { old, ink, when, rim, line } = this.textures;
    for (const one of [old, ink, when, rim]) this.gl.deleteTexture(one.handle);
    this.w = w;
    this.h = h;
    this.textures = { ...this.sheets(), line };
  }

  /** 프로그램이 다 지어지기를 기다린다. 바로 물으면 그동안 화면이 통째로 멎는다 */
  private async built() {
    const { gl, program } = this;
    const side = gl.getExtension("KHR_parallel_shader_compile");
    while (side && !gl.isContextLost() && !gl.getProgramParameter(program, side.COMPLETION_STATUS_KHR)) await pause(20);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(program) || gl.getAttachedShaders(program)?.map((shader) => gl.getShaderInfoLog(shader)).join("\n") || "link");
    }
    gl.useProgram(program);
    for (const [name, unit] of [["uLine", 0], ["uOld", 1], ["uInk", 2], ["uWhen", 3], ["uRim", 4], ["uGrain", 6]] as const) gl.uniform1i(gl.getUniformLocation(program, name), unit);
    // 그래픽 장치는 처음 그릴 때 한 번 더 번역한다. 기다리는 그림이 보이는 동안 한 점을 그려 미리 끝낸다
    this.paint(1, 1, [0, 0, 1, 1], false);
    await this.settled();
  }

  /** 여기까지 시킨 그리기가 끝날 때까지 */
  private async settled() {
    const { gl } = this;
    const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    do await pause(8);
    while (fence && gl.clientWaitSync(fence, 0, 0) === gl.TIMEOUT_EXPIRED);
    gl.deleteSync(fence);
  }

  get lost() {
    return this.gl.isContextLost();
  }

  private uniform(name: string) {
    if (!this.at.has(name)) this.at.set(name, this.gl.getUniformLocation(this.program, name));
    return this.at.get(name)!;
  }

  get now() {
    return (performance.now() - this.born) / 1000;
  }

  /** 도안을 깔고, 칠하던 것이 있으면 그대로 되살린다 */
  open(line: ImageBitmap, known: Survey, drops: readonly Drop[]) {
    const { gl } = this;
    this.fit(known.shape);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.textures.line.handle);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, line);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.regions = new Regions(known);
    this.last = new Int8Array(this.regions.count + 1).fill(-1);
    this.old.fill(0);
    this.ink.fill(0);
    this.when.fill(0);
    for (let i = 0; i < this.when.length; i += 2) this.when[i] = -1000;
    this.drops = [];
    for (const drop of drops) this.lay(drop, -1000);
    this.old.set(this.ink);
    this.upload([0, 0, this.w - 1, this.h - 1], ["old", "ink", "when", "rim"]);
    this.view = { x: 0.5, y: 0.5, zoom: 1 };
    this.wake(0.1);
  }

  /** 칠한 칸의 넓이가 도안에서 차지하는 만큼(0~1) */
  get progress() {
    return this.regions?.share((id) => this.last[id] >= 0) ?? 0;
  }

  idAt(x: number, y: number) {
    return this.regions?.at(x, y) ?? 0;
  }

  /** 이 칸에 물감이 있는지 */
  painted(id: number) {
    return this.last[id] >= 0;
  }

  /** 물감을 떨어뜨린다. 바뀐 것이 없으면 false */
  drop(paint: number, x: number, y: number) {
    const id = this.idAt(x, y);
    if (!id || !this.regions) return false;
    if (paint === WATER ? !this.painted(id) : this.last[id] === paint && this.pure(id)) return false;
    this.lay({ paint, x: Math.floor(x), y: Math.floor(y) }, this.now);
    this.refresh(id);
    return true;
  }

  /** 이 칸에 한 가지 물감만 들어 있는지 */
  private pure(id: number) {
    let seen = 0;
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const drop = this.drops[i];
      if (this.idAt(drop.x, drop.y) !== id) continue;
      if (drop.paint === WATER) break;
      if (drop.paint !== this.last[id]) return seen > 1;
      seen += 1;
      if (seen > 1) return true;
    }
    return true;
  }

  undo() {
    const drop = this.drops.pop();
    if (!drop || !this.regions) return false;
    const id = this.idAt(drop.x, drop.y);
    const { cells } = this.regions.flow(drop.x, drop.y);
    const mine = cells.slice();
    const before = new Uint8Array(mine.length * 4);
    mine.forEach((at, i) => {
      before.set(this.ink.subarray(at * 4, at * 4 + 4), i * 4);
      this.ink.fill(0, at * 4, at * 4 + 4);
    });
    this.last[id] = -1;
    const kept = this.drops;
    this.drops = [];
    for (const one of kept) {
      if (this.idAt(one.x, one.y) === id) this.lay(one, -1000);
      else this.drops.push(one);
    }
    this.drops = kept;
    const now = this.now;
    mine.forEach((at, i) => {
      this.old.set(before.subarray(i * 4, i * 4 + 4), at * 4);
      this.when[at * 2] = now;
    });
    this.refresh(id);
    return true;
  }

  clear() {
    this.old.set(this.ink);
    this.ink.fill(0);
    const now = this.now;
    for (let i = 0; i < this.when.length; i += 2) this.when[i] = now;
    this.last.fill(-1);
    this.drops = [];
    this.upload([0, 0, this.w - 1, this.h - 1], ["old", "ink", "when"]);
    this.wake(1);
  }

  private lay(drop: Drop, now: number) {
    const { regions, ink, old, when, last } = this;
    if (!regions?.at(drop.x, drop.y)) return;
    const { id, cells, far } = regions.flow(drop.x, drop.y);
    const water = drop.paint === WATER;
    const whole = last[id] < 0 || last[id] === drop.paint;
    const [r, g, b] = water ? [0, 0, 0] : shade(drop.paint, id);
    const [lr, lg, lb] = [Math.log(r + 1), Math.log(g + 1), Math.log(b + 1)];
    const speed = far / (0.24 + far / 640);
    const glint = glints[drop.paint] ?? 0;
    for (const at of cells) {
      const o = at * 4;
      old[o] = ink[o];
      old[o + 1] = ink[o + 1];
      old[o + 2] = ink[o + 2];
      old[o + 3] = ink[o + 3];
      when[at * 2] = now + regions.reach[at] / speed;
      when[at * 2 + 1] = glint;
      if (water) {
        ink[o] = ink[o + 1] = ink[o + 2] = ink[o + 3] = 0;
      } else if (whole) {
        ink[o] = r;
        ink[o + 1] = g;
        ink[o + 2] = b;
        ink[o + 3] = 255;
      } else {
        // 젖은 칸에 다른 물감을 떨어뜨리면 떨어진 데서부터 번져 섞인다
        const t = Math.min(1, Math.max(0, (regions.reach[at] / far - 0.06) / 0.86));
        const w = 1 - t * t * (3 - 2 * t);
        ink[o] = Math.exp(Math.log(ink[o] + 1) * (1 - w) + lr * w) - 1;
        ink[o + 1] = Math.exp(Math.log(ink[o + 1] + 1) * (1 - w) + lg * w) - 1;
        ink[o + 2] = Math.exp(Math.log(ink[o + 2] + 1) * (1 - w) + lb * w) - 1;
      }
    }
    last[id] = water ? -1 : drop.paint;
    this.drops.push(drop);
  }

  private refresh(id: number) {
    const b = id * 4;
    const { box } = this.regions!;
    this.upload([box[b], box[b + 1], box[b + 2], box[b + 3]], ["old", "ink", "when"]);
    this.wake(DRY + 1.6);
  }

  private upload([x0, y0, x1, y1]: number[], which: ("old" | "ink" | "when" | "rim")[]) {
    const { gl } = this;
    const from = { old: this.old, ink: this.ink, when: this.when, rim: this.regions!.rim };
    const unit = { old: 1, ink: 2, when: 3, rim: 4 };
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, this.w);
    gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, x0);
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS, y0);
    for (const name of which) {
      gl.activeTexture(gl.TEXTURE0 + unit[name]);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, x0, y0, x1 - x0 + 1, y1 - y0 + 1, this.textures[name].format, this.textures[name].type, from[name]);
    }
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
    gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
  }

  /** 움직임이 남아 있는 동안만 그린다 */
  wake(seconds = 0.1) {
    this.busy = Math.max(this.busy, this.now + seconds);
    if (!this.frame) this.frame = requestAnimationFrame(this.tick);
  }

  private tick = () => {
    this.frame = 0;
    this.render();
    if (this.now < this.busy) this.frame = requestAnimationFrame(this.tick);
  };

  /** 화면에서 그림이 놓인 네모(CSS 화소) */
  page() {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    const { left, top, right, bottom } = this.room;
    const [rw, rh] = [Math.max(40, w - left - right), Math.max(40, h - top - bottom)];
    const ratio = this.w / this.h;
    const edge = MARGIN / this.h;
    const air = Math.min(24, rh * 0.03);
    const fit = Math.min((rh - air) / (1 + edge * 2), (rw - air) / (ratio + edge * 2));
    const height = fit * this.view.zoom;
    const width = height * ratio;
    return { x: left + rw / 2 - this.view.x * width, y: top + rh / 2 - this.view.y * height, width, height };
  }

  /** 화면의 자리를 칸 지도의 자리로 */
  toMap(x: number, y: number) {
    const page = this.page();
    return { x: ((x - page.x) / page.width) * this.w, y: ((y - page.y) / page.height) * this.h };
  }

  /** (x, y)를 붙잡은 채 크기를 바꾼다 */
  zoom(by: number, x: number, y: number) {
    const before = this.toMap(x, y);
    this.view.zoom = Math.min(7, Math.max(1, this.view.zoom * by));
    const after = this.toMap(x, y);
    this.view.x += (before.x - after.x) / this.w;
    this.view.y += (before.y - after.y) / this.h;
    this.settle();
  }

  pan(dx: number, dy: number) {
    const page = this.page();
    this.view.x -= dx / page.width;
    this.view.y -= dy / page.height;
    this.settle();
  }

  /** 종이가 화면 밖으로 사라지지 않게 */
  private settle() {
    const { view } = this;
    const loose = 0.5 - 0.5 / view.zoom + (view.zoom > 1.02 ? 0.06 : 0);
    view.x = Math.min(0.5 + loose, Math.max(0.5 - loose, view.x));
    view.y = Math.min(0.5 + loose, Math.max(0.5 - loose, view.y));
    this.wake();
  }

  private render() {
    if (!this.regions) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const [w, h] = [Math.round(this.canvas.clientWidth * ratio), Math.round(this.canvas.clientHeight * ratio)];
    if (!w || !h) return;
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    const page = this.page();
    this.paint(w, h, [page.x * ratio, page.y * ratio, page.width * ratio, page.height * ratio], false);
  }

  private paint(w: number, h: number, page: [number, number, number, number], print: boolean) {
    const { gl } = this;
    gl.viewport(0, 0, w, h);
    gl.uniform2f(this.uniform("uCanvas"), w, h);
    gl.uniform4f(this.uniform("uPage"), ...page);
    gl.uniform1f(this.uniform("uNow"), this.now);
    gl.uniform1f(this.uniform("uPrint"), print ? 1 : 0);
    gl.uniform2f(this.uniform("uMap"), this.w, this.h);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  /** 종이의 둘레 없이 그림만 뽑는다. 큰 그림은 띠로 나누어 그려, 그동안에도 화면이 움직인다 */
  snap(width: number, print = true): Promise<Shot> {
    const shot = this.shoot(width, print);
    this.shots = shot.catch(() => {});
    return shot;
  }
  private shots: Promise<unknown> = Promise.resolve();
  /** 도안을 몇 번째 갈았는지 */
  private turn = 0;

  private async shoot(width: number, print: boolean): Promise<Shot> {
    const { gl } = this;
    const height = Math.round((width * this.h) / this.w);
    const pixels = new Uint8Array(width * height * 4);
    const texture = gl.createTexture();
    const frame = gl.createFramebuffer();
    const box = gl.createBuffer();
    gl.activeTexture(gl.TEXTURE5);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, width, height);
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, box);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, pixels.length, gl.STREAM_READ);
    const band = width > 1400 ? 160 : height;
    const { turn } = this;
    for (let y = 0; y < height; y += band) {
      if (turn !== this.turn) break; // 그사이 다른 도안으로 넘어갔다
      // 띠 사이에 화면의 그림이 그려졌을 수 있으므로 매번 다시 잡는다
      const rows = Math.min(band, height - y);
      gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, box);
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(0, y, width, rows);
      this.paint(width, height, [0, 0, width, height], print);
      gl.disable(gl.SCISSOR_TEST);
      gl.readPixels(0, y, width, rows, gl.RGBA, gl.UNSIGNED_BYTE, y * width * 4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      await this.settled();
    }
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, box);
    gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, pixels);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    gl.deleteBuffer(box);
    gl.deleteFramebuffer(frame);
    gl.deleteTexture(texture);
    if (gl.isContextLost() || (band < height && turn !== this.turn)) throw new Error("lost");
    return { pixels, width, height };
  }

  /** 다음 도안을 기다린다. 방금 부른 snap은 마저 끝난다 */
  rest() {
    const { gl } = this;
    this.turn += 1;
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.busy = 0;
    this.onlost = null;
    this.regions = null;
    this.drops = [];
    this.canvas.remove();
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  destroy() {
    this.rest();
    this.frame = -1;
    void this.shots.then(() => this.gl.getExtension("WEBGL_lose_context")?.loseContext());
  }
}

/** 프로그램을 짓는 데 1초 넘게 걸리므로, 하나를 지어 도안마다 돌려 쓴다 */
let idle: Painter | null = null;
let tired: ReturnType<typeof setTimeout>;

export function lease() {
  clearTimeout(tired);
  const old = idle;
  idle = null;
  if (old && !old.lost) return old;
  old?.destroy();
  return new Painter();
}

export function release(painter: Painter) {
  if (painter.lost || idle) return painter.destroy();
  painter.rest();
  idle = painter;
  // 컬러링북을 떠난 뒤까지 그래픽 메모리를 붙들고 있지 않는다
  clearTimeout(tired);
  tired = setTimeout(() => {
    idle?.destroy();
    idle = null;
  }, 90_000);
}
