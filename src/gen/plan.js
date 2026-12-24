import { Day, hhmm } from '../engine/engine.js';

// Each route is a list of operations, possibly empty if a side effect was avoided.
// An operation can require previous operations on a different route, or a tool
// acquired on a separate trip. Times bound the WHOLE operation, including labour.
export function plan(world, jobs, access) {
  const day = new Day(world);
  const names = new Map(world.places.map((p) => [p.id, p.name]));
  const dist = new Map();
  function travel(a, b) {
    const key = a + ':' + b;
    if (!dist.has(key))
      dist.set(
        key,
        day.route(a, b).reduce((sum, leg) => sum + leg.min, 0),
      );
    return dist.get(key);
  }
  let budget = 3500;

  function order(ops, done, pack, place, now, commands) {
    if (!ops.length) return commands;
    if (--budget < 0) return null;
    const next = [];
    for (const op of ops) {
      const walk = travel(place, op.place);
      const start = Math.max(now + walk, op.from ? op.from + 10 : 0);
      const end = start + op.mins;
      if (end > op.by - 10) return null;
      if (op.needs.some((k) => !done.includes(k)) || (op.take && !op.spend && pack.length === world.carry)) continue;
      if (op.with && !pack.includes(op.with)) continue;
      // Prefer nearby deadlines, but fill long waits with errands for later jobs.
      const idle = start - now - walk;
      next.push({
        op,
        walk,
        start,
        end: op.stay || end,
        rank: op.by + walk + (idle + (op.stay ? op.stay - end : 0)) * 6,
      });
    }
    for (const { op, walk, start, end } of next.sort((a, b) => a.rank - b.rank)) {
      const steps = [...commands];
      if (walk) steps.push('go ' + names.get(op.place));
      if (start > now + walk) steps.push('wait until ' + hhmm(start));
      steps.push(...op.commands);
      const held = [...pack.filter((i) => i !== op.spend), ...(op.take ? [op.take] : [])];
      const result = order(
        ops.filter((x) => x !== op),
        [...done, op.id],
        held,
        op.place,
        end,
        steps,
      );
      if (result) return result;
    }
    return null;
  }

  function choose(i, ops) {
    if (i === jobs.length) {
      // Share one pickup between all users of a reusable tool. A pickup inherits
      // the earliest deadline of its users, less their own working time.
      const pickups = new Map();
      for (const op of ops)
        if (op.with) {
          const item = world.items.find((x) => x.id === op.with);
          let task = pickups.get(item.id);
          if (!task) {
            const prep = access.get(item.id);
            task = {
              id: 'take' + item.id,
              take: item.id,
              place: prep?.place ?? item.at.slice(6),
              mins: 1 + (prep?.mins ?? 0),
              from: prep?.from,
              needs: prep?.deposit ? ['deposit'] : item.id === 'handle' ? ['rack'] : [],
              commands: [...(prep?.commands ?? []), 'take ' + item.name],
              by: prep?.by ?? world.end,
            };
            pickups.set(item.id, task);
          }
          task.by = Math.min(task.by, op.by - op.mins);
        }
      // A trade needs its other half fetched first.
      for (const [id, prep] of access) {
        if (!prep.deposit || !pickups.has(id)) continue;
        const exchange = pickups.get(id);
        exchange.spend = 'chit';
        pickups.set('chit', {
          id: 'deposit',
          place: prep.deposit,
          take: 'chit',
          mins: 1,
          commands: ['take ' + world.items.find((x) => x.id === 'chit').name],
          needs: [],
          by: exchange.by - exchange.mins,
        });
      }
      budget = 2000;
      return order([...ops, ...pickups.values()], [], [], world.startPlace, world.start, []);
    }
    for (const route of jobs[i]) {
      const commands = choose(i + 1, [...ops, ...route]);
      if (commands) return commands;
    }
    return null;
  }
  return choose(0, []);
}
