// MapLibre, with its worker set up. MapLibre 6 looks for its worker file next to its own
// module, which a bundle does not keep, so the worker is shipped as an asset and named here.
// Every module imports MapLibre from this file, never from 'maplibre-gl' directly.
import * as maplibregl from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';

maplibregl.setWorkerUrl(workerUrl);

/** MapLibre's texture, as much of it as the smooth canvas below uses. MapLibre does not export the type. */
interface GlTexture {
  update(image: unknown, options?: { premultiply?: boolean; useMipmap?: boolean }, position?: unknown): void;
  bind(magFilter: number, wrap: number, minFilter?: number | null): void;
  destroy(): void;
}

/**
 * A layer's drawing (`ctx.map.addDrawing`) as the map shows it, smoothed when it is shown smaller
 * than it was drawn (#922). A drawing is a fixed 2048 pixels wide, and on a projector the table
 * is often fewer pixels than that. MapLibre's own canvas source reads such a picture at one
 * pixel in every one and a half, so a thin line (a building's outline, a lit facade) is picked up
 * on some pixels and missed on the next: the edge looks stepped and beaded. Here the graphics
 * card also keeps the picture at half, quarter… size (mipmaps) and blends the two nearest, as it
 * does for map tiles and the sprites. That costs one `generateMipmap` on the card per commit, and
 * a third more texture memory.
 */
class SmoothCanvasSource extends maplibregl.CanvasSource {
  private smooth = false;

  override prepare(): void {
    super.prepare();
    const made = (this as unknown as { texture: GlTexture | null }).texture;
    if (!made || this.smooth) return;
    // MapLibre makes the texture on the first prepare with room for one level only, so it is made
    // again, by the same class, with room for every level.
    const { context } = (this as unknown as { map: { painter: { context: { gl: WebGL2RenderingContext } } } }).map.painter;
    const { gl } = context;
    const Texture = made.constructor as new (context: unknown, image: HTMLCanvasElement, format: number, options: object) => GlTexture;
    made.destroy();
    const texture = new Texture(context, this.canvas, gl.RGBA, { premultiply: true, useMipmap: true });
    // Every later upload (a commit, a resize) keeps the levels, and every draw blends between them.
    const update = texture.update.bind(texture);
    texture.update = (image, options, position) => update(image, { ...options, useMipmap: true }, position);
    const bind = texture.bind.bind(texture);
    texture.bind = (magFilter, wrap, minFilter) => bind(magFilter, wrap, minFilter === gl.LINEAR_MIPMAP_NEAREST ? gl.LINEAR_MIPMAP_LINEAR : minFilter);
    (this as unknown as { texture: GlTexture }).texture = texture;
    for (const tile of Object.values((this as unknown as { tiles: Record<string, { texture: unknown }> }).tiles)) tile.texture = texture;
    this.smooth = true;
  }
}

/** The source type a drawing uses in place of `canvas`. */
export const SMOOTH_CANVAS = 'mrs-smooth-canvas';
void maplibregl.addSourceType(SMOOTH_CANVAS, SmoothCanvasSource as unknown as Parameters<typeof maplibregl.addSourceType>[1]);

export default maplibregl;
