import { PlaneGeometry, type Texture } from 'three';

// The hand plate is photographic relief, not a full skeletal scan. Keep the
// camera near the capture angle. Each half moves independently about its pad.
export function buildReliefs(texture: Texture) {
  const canvas = document.createElement('canvas');
  const width = canvas.width = 384;
  const height = canvas.height = 104;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(texture.image as HTMLImageElement, 0, 320, 1536, 416, 0, 0, width, height);
  const pixels = ctx.getImageData(0, 0, width, height).data;
  const distance = new Float32Array(width * height);
  for (let i = 0; i < distance.length; i++) distance[i] = pixels[i*4+3] > 120 ? 48 : 0;

  // Distance to the nearest contour, measured in quarter-resolution pixels.
  for (const dir of [1, -1]) {
    for (let k = 0; k < distance.length; k++) {
      const i = dir > 0 ? k : distance.length - k - 1;
      if (!distance[i]) continue;
      const x = i % width;
      const prev = i - dir * width;
      distance[i] = Math.min(distance[i], 1 + distance[prev],
        x > 0 ? 1.414 + distance[prev-1] : 48, x < width-1 ? 1.414 + distance[prev+1] : 48,
        x-dir >= 0 && x-dir < width ? 1 + distance[i-dir] : 48);
    }
  }
  // UVs are relative to the full plate. Extrema measured on the alpha contour.
  return [[741, 472], [778, 479]].map(([tipX, tipY], side) => {
    const geo = new PlaneGeometry(768, 416, width / 2, height);
    const { position, uv } = geo.attributes;
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i) + 384 + side * 768;
      const y = 528 - position.getY(i);
      const d = distance[Math.min(height-1, (y-320)/4)*width + Math.min(width-1, x/4)];
      const depth = 8 * Math.sqrt(d) * Math.min(1, Math.abs(x-tipX) / 28);
      position.setXYZ(i, x - tipX, tipY - y, depth);
      uv.setXY(i, x / 1536, 1 - y / 1024);
    }
    geo.computeVertexNormals();
    return geo;
  });
}
