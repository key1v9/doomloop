// Relaxed reachability: a certificate that a secret cannot be done without. Grant unlimited time, travel,
// hands and goodwill, take away one key, and see which rescues can still happen. If some victim has no
// rescue left even under those terms, no cleverness replaces that key.
export function necessarySecrets(w) {
  const without = (key) => {
    const facts = new Set();
    const possible = (cond) => {
      if (!cond) return true;
      if (cond[0] === 'flag') return facts.has(cond[1]);
      if (cond[0] === 'all') return cond.slice(1).every(possible);
      if (cond[0] === 'any') return cond.slice(1).some(possible);
      return true;
    };
    const sources = [...w.rules.filter((r) => r.code !== key && (!r.say || r.say.some((g) => !g.includes(key)))), ...w.events];
    for (let size = -1; size !== facts.size; ) {
      size = facts.size;
      for (const i of w.items) {
        const box = i.at.startsWith('fix:') && w.fixtures.find((f) => i.at === 'fix:' + f.id);
        if (possible(i.if) && possible(box?.open)) facts.add('item:' + i.id);
      }
      for (const r of sources) {
        if ((r.with && !facts.has('item:' + r.with)) || !possible(r.if)) continue;
        for (const [k, a] of [...(r.then ?? []), ...(r.miss?.then ?? [])]) {
          if (k === 'set') facts.add(a);
          if (k === 'move') facts.add('item:' + a);
        }
      }
    }
    // First-order hazards strike unless their rescue flag is up.
    return w.events.some((e) => e.if?.[0] === 'not' && e.if[1][0] === 'flag' && !possible(e.if[1]) && e.then?.some(([k]) => k === 'kill'));
  };
  return w.secrets.filter((s) => without(s.key)).map((s) => s.id);
}
