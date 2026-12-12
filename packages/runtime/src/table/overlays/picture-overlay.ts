import { revealContains, revealUniform } from '@mrstudio/sdk';
import type { PictureItem, PictureOverlay, RevealShape, SiteInfo, SpriteImage } from '@mrstudio/sdk';
import type { CustomLayerInterface, CustomRenderMethodInput, Map as MapLibreMap } from 'maplibre-gl';

import { CLIP_GLSL, link, matrixAt, mercatorExtent } from './field-overlay.ts';
import { rgb } from './stroke-overlay.ts';

// Large pictures kept on the graphics card (#1150). A plan's parts were painted into a drawing of
// the whole table and uploaded again on every frame of a fade or a growing circle; here each
// picture is uploaded once, as its own texture, and a frame only draws a few quads with their
// alpha, a circle to cut to, or a soft ring computed in the shader.

const VERTEX = `#version 300 es
uniform mat4 u_matrix;
uniform vec2 u_size;      // table size in metres
uniform vec2 u_origin;    // top left corner, relative to the extent's centre
uniform vec2 u_right;     // top left to top right
uniform vec2 u_down;      // top left to bottom left
uniform vec3 u_placeX;    // the unit square to table metres: x = a u + c v + e
uniform vec3 u_placeY;    //                                  y = b u + d v + f
in vec2 a_corner;         // 0 to 1
out vec2 v_unit;
out highp vec2 v_metres;
void main() {
  vec3 q = vec3(a_corner, 1.0);
  vec2 m = vec2(dot(u_placeX, q), dot(u_placeY, q));
  v_unit = a_corner;
  v_metres = m;
  vec2 uv = m / u_size;
  gl_Position = u_matrix * vec4(u_origin + uv.x * u_right + uv.y * u_down, 0.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D u_image;
uniform vec2 u_size;
uniform float u_kind;     // 0 a picture, 1 a ring
uniform float u_alpha;
uniform vec3 u_circle;    // a picture only inside it (radius < 0: everywhere)
uniform vec4 u_ring;      // centre, radius and half the line's width
uniform float u_sigma;    // the ring's glow
uniform vec3 u_colour;
in vec2 v_unit;
in vec2 v_metres;
${CLIP_GLSL}
out vec4 color;
float erf(float x) {
  // Abramowitz and Stegun 7.1.26: within 1.5e-7, plenty for a glow.
  float s = sign(x);
  x = abs(x);
  float t = 1.0 / (1.0 + 0.3275911 * x);
  float y = 1.0 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * exp(-x * x);
  return s * y;
}
void main() {
  vec2 t = v_metres / u_size;
  if (any(lessThan(t, vec2(0.0))) || any(greaterThan(t, vec2(1.0))) || !revealed(v_metres)) discard;
  if (u_kind < 0.5) {
    float a = u_alpha;
    if (u_circle.z >= 0.0) {
      float d = distance(v_metres, u_circle.xy) - u_circle.z;
      a *= clamp(0.5 - d / max(fwidth(d), 1e-6), 0.0, 1.0);
    }
    color = texture(u_image, v_unit) * a;   // uploaded premultiplied, as MapLibre blends
  } else {
    // A line along the circle with a canvas's shadow under it: the shadow is the line blurred,
    // across the line a difference of two error functions.
    float d = abs(distance(v_metres, u_ring.xy) - u_ring.z);
    float line = clamp((u_ring.w - d) / max(fwidth(d), 1e-6) + 0.5, 0.0, 1.0);
    float glow = 0.0;
    if (u_sigma > 0.0) glow = 0.5 * (erf((d + u_ring.w) / (u_sigma * 1.41421356)) - erf((d - u_ring.w) / (u_sigma * 1.41421356)));
    float a = u_alpha * line + u_alpha * glow * (1.0 - u_alpha * line);
    color = vec4(u_colour * a, a);
  }
}`;

/** How wide the small copy of each picture is that a click on the map reads (#425). */
const HIT_W = 64;

interface Mask {
  width: number;
  height: number;
  alpha: Uint8ClampedArray;
}

function maskOf(image: SpriteImage): Mask | null {
  if (image.width < 1 || image.height < 1) return null;
  const width = Math.min(HIT_W, image.width);
  const height = Math.max(1, Math.round((width * image.height) / image.width));
  try {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const g = canvas.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(image, 0, 0, width, height);
    const data = g.getImageData(0, 0, width, height).data;
    const alpha = new Uint8ClampedArray(width * height);
    for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3]!;
    return { width, height, alpha };
  } catch {
    return null;
  }
}

export class MapPictureOverlay implements PictureOverlay, CustomLayerInterface {
  readonly id: string;
  readonly type = 'custom' as const;
  readonly renderingMode = '2d' as const;

  private map: MapLibreMap;
  private gl: WebGL2RenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private corner: WebGLBuffer | null = null;
  private uniforms: Record<string, WebGLUniformLocation | null> = {};
  private centre: [number, number];
  private corners: [number, number][];
  private size: [number, number];
  private images: SpriteImage[] = [];
  private masks: (Mask | null)[] = [];
  private textures: (WebGLTexture | null)[] = [];
  private items: PictureItem[] = [];
  private opacity: number;
  private gain = 1;
  private clip: RevealShape | null = null;

  constructor(map: MapLibreMap, id: string, site: SiteInfo, style: { opacity?: number } = {}) {
    this.map = map;
    this.id = id;
    this.opacity = style.opacity ?? 1;
    this.size = [site.extent.width_m, site.extent.height_m];
    const extent = mercatorExtent(site);
    this.centre = extent.centre;
    this.corners = extent.corners;
  }

  setImages(images: SpriteImage[]): void {
    this.dropTextures();
    this.images = [...images];
    this.masks = images.map(maskOf);
    this.textures = images.map(() => null);
    this.map.triggerRepaint();
  }

  draw(items: PictureItem[]): void {
    this.items = items;
    this.map.triggerRepaint();
  }

  setOpacity(opacity: number): void {
    this.opacity = opacity;
    this.map.triggerRepaint();
  }

  /** The layer's intensity, set by the runtime from host state. Not part of the layer API. */
  setGain(gain: number): void {
    this.gain = Math.min(1, Math.max(0, gain));
    this.map.triggerRepaint();
  }

  /** Where it shows, set by the runtime for the members of a Magnifier's or a Reveal line's reveal (#619). Not part of the layer API. */
  setClip(shape: RevealShape | null): void {
    this.clip = shape;
    this.map.triggerRepaint();
  }

  /** Whether a picture shown paints the point (table metres), for a click on the map (#425). */
  hit(x: number, y: number, radius: number): boolean {
    if (this.opacity * this.gain <= 0 || !revealContains(this.clip, [x, y])) return false;
    for (const item of this.items) {
      if (!('image' in item) || item.alpha < 0.1) continue;
      const mask = this.masks[item.image];
      if (!mask) continue;
      if (item.circle && Math.hypot(x - item.circle[0], y - item.circle[1]) > item.circle[2] + radius) continue;
      const [a, b, c, d, e, f] = item.place;
      const det = a * d - b * c;
      if (!det) continue;
      const u = (d * (x - e) - c * (y - f)) / det;
      const v = (-b * (x - e) + a * (y - f)) / det;
      // The radius in the unit square, roughly, so a thin line is easy to hit.
      const ru = radius / Math.max(1e-9, Math.hypot(a, b));
      const rv = radius / Math.max(1e-9, Math.hypot(c, d));
      const x0 = Math.floor((u - ru) * mask.width);
      const x1 = Math.floor((u + ru) * mask.width);
      const y0 = Math.floor((v - rv) * mask.height);
      const y1 = Math.floor((v + rv) * mask.height);
      for (let py = Math.max(0, y0); py <= Math.min(mask.height - 1, y1); py++) {
        for (let px = Math.max(0, x0); px <= Math.min(mask.width - 1, x1); px++) {
          if (mask.alpha[py * mask.width + px]! > 24) return true;
        }
      }
    }
    return false;
  }

  remove(): void {
    if (this.map.getLayer(this.id)) this.map.removeLayer(this.id);
  }

  onAdd(_map: MapLibreMap, context: WebGLRenderingContext | WebGL2RenderingContext): void {
    const gl = context as WebGL2RenderingContext;
    this.gl = gl;
    const program = link(gl, VERTEX, FRAGMENT);
    this.program = program;
    for (const name of ['u_matrix', 'u_size', 'u_origin', 'u_right', 'u_down', 'u_placeX', 'u_placeY', 'u_image', 'u_kind', 'u_alpha', 'u_circle', 'u_ring', 'u_sigma', 'u_colour', 'u_clipKind', 'u_clip']) {
      this.uniforms[name] = gl.getUniformLocation(program, name);
    }
    this.vao = gl.createVertexArray();
    this.corner = gl.createBuffer();
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.corner);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    const corner = gl.getAttribLocation(program, 'a_corner');
    gl.enableVertexAttribArray(corner);
    gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    this.textures = this.images.map(() => null);
  }

  onRemove(): void {
    const gl = this.gl;
    if (!gl) return;
    this.dropTextures();
    gl.deleteProgram(this.program);
    gl.deleteVertexArray(this.vao);
    gl.deleteBuffer(this.corner);
    this.gl = null;
  }

  private dropTextures(): void {
    const gl = this.gl;
    if (gl) for (const texture of this.textures) if (texture) gl.deleteTexture(texture);
    this.textures = [];
  }

  /** The picture's texture, uploaded the first time it is drawn. */
  private texture(gl: WebGL2RenderingContext, index: number): WebGLTexture | null {
    const ready = this.textures[index];
    if (ready) return ready;
    const image = this.images[index];
    if (!image || image.width < 1 || image.height < 1) return null;
    let source: TexImageSource = image;
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    try {
      // An ImageBitmap ignores the premultiply setting, so it goes through a canvas, which does not.
      if (typeof ImageBitmap !== 'undefined' && image instanceof ImageBitmap) {
        const canvas = document.createElement('canvas');
        canvas.width = image.width;
        canvas.height = image.height;
        canvas.getContext('2d')!.drawImage(image, 0, 0);
        source = canvas;
      }
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    } catch (error) {
      // A picture the layer has already closed: nothing to show until the next setImages.
      console.warn(`[${this.id}] a picture could not be sent to the graphics card`, error);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.deleteTexture(texture);
      return null;
    }
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    // Shown smaller than pictured, it is blended down rather than read every other pixel (#922).
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (source !== image) (source as HTMLCanvasElement).width = 0;
    this.textures[index] = texture;
    return texture;
  }

  render(_context: WebGLRenderingContext | WebGL2RenderingContext, options: CustomRenderMethodInput): void {
    const gl = this.gl;
    if (!gl || !this.program || this.items.length === 0) return;
    const opacity = Math.min(1, this.opacity * this.gain);
    if (opacity <= 0) return;
    const [tl, tr, , bl] = this.corners as [[number, number], [number, number], [number, number], [number, number]];
    const u = this.uniforms;
    gl.useProgram(this.program);
    gl.uniformMatrix4fv(u.u_matrix!, false, matrixAt(options, this.centre));
    gl.uniform2f(u.u_size!, this.size[0], this.size[1]);
    gl.uniform2f(u.u_origin!, tl[0], tl[1]);
    gl.uniform2f(u.u_right!, tr[0] - tl[0], tr[1] - tl[1]);
    gl.uniform2f(u.u_down!, bl[0] - tl[0], bl[1] - tl[1]);
    const clip = revealUniform(this.clip);
    gl.uniform1f(u.u_clipKind!, clip.kind);
    gl.uniform3f(u.u_clip!, ...clip.values);
    gl.uniform1i(u.u_image!, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindVertexArray(this.vao);
    gl.enable(gl.BLEND);
    for (const item of this.items) {
      const alpha = Math.min(1, item.alpha) * opacity;
      if (!(alpha > 0)) continue;
      if ('image' in item) {
        const texture = this.texture(gl, item.image);
        if (!texture) continue;
        if (item.circle && item.circle[2] <= 0) continue;
        gl.bindTexture(gl.TEXTURE_2D, texture);
        const [a, b, c, d, e, f] = item.place;
        gl.uniform3f(u.u_placeX!, a, c, e);
        gl.uniform3f(u.u_placeY!, b, d, f);
        gl.uniform1f(u.u_kind!, 0);
        gl.uniform3f(u.u_circle!, ...(item.circle ?? [0, 0, -1]));
        if (item.blend === 'add') gl.blendFunc(gl.ONE, gl.ONE);
        else gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      } else {
        const [x, y, r] = item.ring;
        const half = Math.max(0, item.width) / 2;
        const sigma = Math.max(0, item.blur) / 2;
        const reach = r + half + sigma * 3 + 1e-3;
        gl.uniform3f(u.u_placeX!, 2 * reach, 0, x - reach);
        gl.uniform3f(u.u_placeY!, 0, 2 * reach, y - reach);
        gl.uniform1f(u.u_kind!, 1);
        gl.uniform4f(u.u_ring!, x, y, r, half);
        gl.uniform1f(u.u_sigma!, sigma);
        gl.uniform3f(u.u_colour!, ...rgb(item.colour));
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      }
      gl.uniform1f(u.u_alpha!, alpha);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.bindVertexArray(null);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }
}
