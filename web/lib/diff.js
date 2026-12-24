// What changed since the last notebook. Word-level, whitespace kept, good enough for red pencil.
const toks = (s) => s.match(/\n|[^\S\n]+|[^\s]+/g) ?? [];
export function diff(before, after) {
  const A = toks(before).filter((x) => /\S/.test(x)), Bt = toks(after), B = Bt.filter((x) => /\S/.test(x)), n = A.length, m = B.length;
  const T = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) T[i][j] = A[i] === B[j] ? T[i + 1][j + 1] + 1 : Math.max(T[i + 1][j], T[i][j + 1]);
  const kept = new Array(m).fill(false), cuts = []; // cuts: {at: index in B, words}
  let i = 0, j = 0, run = []; const flush = () => { if (run.length) cuts.push({ at: j, words: run }); run = []; };
  while (i < n && j < m) { if (A[i] === B[j]) { flush(); kept[j] = true; i++; j++; } else if (T[i + 1][j] >= T[i][j + 1]) run.push(A[i++]); else { flush(); j++; } }
  while (i < n) run.push(A[i++]); flush();
  // A lone kept word between two new ones is noise.
  for (let q = 1; q < m - 1; q++) if (kept[q] && !kept[q - 1] && !kept[q + 1] && B[q].length < 5) kept[q] = false;
  const out = []; let q = -1, buf = '', fresh = null; const push = () => { if (buf) out.push({ text: buf, fresh: !!fresh }); buf = ''; };
  for (const x of Bt) { if (/\S/.test(x)) { q++; const f = !!before && !kept[q]; if (f !== fresh) { push(); fresh = f; } } buf += x; } push();
  return { parts: out, added: before ? kept.filter((k) => !k).length : m, cut: cuts.reduce((a, c) => a + c.words.length, 0), cuts, first: !before };
}
