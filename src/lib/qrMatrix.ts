/**
 * Deterministic pure verification matrix generator for credential cards & certificates.
 * Produces a fixed 21x21 boolean grid with 3 finder patterns, timing guides,
 * and SHA-inspired deterministic byte bits derived from the credential payload.
 */
export function buildVerificationMatrix(payload: string): { size: number; cells: boolean[][]; checksum: string } {
  const size = 21;
  const cells: boolean[][] = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  const reserved: boolean[][] = Array.from({ length: size }, () => Array<boolean>(size).fill(false));

  const placeFinder = (top: number, left: number) => {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const rr = top + r;
        const cc = left + c;
        if (rr < 0 || rr >= size || cc < 0 || cc >= size) continue;
        reserved[rr][cc] = true;
        const inOuter = r >= 0 && r <= 6 && c >= 0 && c <= 6 && (r === 0 || r === 6 || c === 0 || c === 6);
        const inCore = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        cells[rr][cc] = inOuter || inCore;
      }
    }
  };

  placeFinder(0, 0);
  placeFinder(0, size - 7);
  placeFinder(size - 7, 0);

  for (let i = 8; i < size - 8; i++) {
    reserved[6][i] = true;
    reserved[i][6] = true;
    cells[6][i] = i % 2 === 0;
    cells[i][6] = i % 2 === 0;
  }

  // Deterministic 256-bit mixing state from payload
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  const clean = payload.trim() || 'QVN-VERIFIED';
  for (let i = 0; i < clean.length; i++) {
    const ch = clean.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (ch + i * 17), 0x85ebca6b) >>> 0;
  }

  const stream: number[] = [];
  for (let i = 0; i < 64; i++) {
    h1 = (Math.imul(h1 ^ (h2 >>> 5), 0x27d4eb2d) + i * 31) >>> 0;
    h2 = (Math.imul(h2 ^ (h1 >>> 3), 0x165667b1) ^ (clean.charCodeAt(i % clean.length) << (i % 7))) >>> 0;
    stream.push((h1 ^ h2) & 0xff);
  }

  let bitIdx = 0;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (reserved[r][c]) continue;
      const byteVal = stream[Math.floor(bitIdx / 8) % stream.length];
      const bit = (byteVal >> (bitIdx % 8)) & 1;
      // Subtle checkerboard mask for clean visual density
      const masked = (bit ^ ((r + c) % 3 === 0 ? 1 : 0)) === 1;
      cells[r][c] = masked;
      bitIdx += 1;
    }
  }

  const checksum = `${h1.toString(16).toUpperCase().padStart(8, '0').slice(0, 4)}-${h2.toString(16).toUpperCase().padStart(8, '0').slice(0, 4)}`;
  return { size, cells, checksum };
}
