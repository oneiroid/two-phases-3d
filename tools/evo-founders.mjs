// The default pair that the runners start every world from, for shape 0 (square) and 1 (disc). Limits are cell counts of the world's own
// shape and the page takes them as they are, so the disc has its own numbers: the same shares of the neighbourhood (PLAN.md, phase 2h).
const PAIR = [['R5,B31..45,S30..57,W0', 'R3,B11..17,S8..18,W0'], ['R5,B25..36,S24..46,W0', 'R3,B8..13,S6..14,W0']];
export function founders(shape = 0) {if (!PAIR[shape]) throw new Error('shape is 0 (square) or 1 (disc)');return PAIR[shape]}
// Reads `shape=0` or `shape=1` off the end of an argument list; undefined when it is not there.
export function shapeArg(args) {
  const m = /^shape=(.*)$/.exec(args.at(-1) || '');
  if (!m) return undefined;
  if (m[1] !== '0' && m[1] !== '1') {console.log('shape is 0 (square) or 1 (disc)');process.exit(2)}
  args.pop();return +m[1];
}
