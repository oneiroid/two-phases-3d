// The state files of tools/evo-fast.c: a world as one buffer. state = {N, gen, meta, genome: [4·N·N], age: [N·N]}; alive follows from the genomes.
export function encode({N, gen, meta: m, genome, age}) {
  const b = Buffer.alloc(64 + 9 * N * N);
  [N, gen, m.seed, m.mu32, m.rlo + 256 * (m.year ?? 0), m.rhi, m.wlo + 2, m.whi + 2, m.kin, m.L, m.D, m.P, m.bw, m.sw, m.K, m.shape + 2 * (m.prof ?? 0) + 8 * (m.fair ?? 0) + 64 * (m.clim ?? 0) + 65536 * (m.head ?? 0)].forEach((v, i) => b.writeUInt32LE(v, 4 * i));
  b.set(new Uint8Array(Uint16Array.from(genome).buffer), 64);b.set(age, 64 + 8 * N * N);return b;
}
export function decode(b) {
  const [N, gen, seed, mu32, rlo, rhi, wlo, whi, kin, L, D, P, bw, sw, K, sp] = Array.from({length: 16}, (_, i) => b.readUInt32LE(4 * i));
  const genome = new Uint16Array(b.buffer.slice(b.byteOffset + 64, b.byteOffset + 64 + 8 * N * N)), age = new Uint8Array(b.subarray(64 + 8 * N * N, 64 + 9 * N * N));
  return {N, gen, meta: {seed, mu32, rlo: rlo & 255, rhi, wlo: wlo - 2, whi: whi - 2, kin, L, D, P, bw, sw, K, shape: sp & 1, prof: sp >> 1 & 3, fair: sp >> 3 & 7, clim: sp >> 6 & 255, head: sp >> 16, year: rlo >>> 8}, genome, age, alive: Uint8Array.from({length: N * N}, (_, i) => +(genome[4 * i] > 0))};
}
