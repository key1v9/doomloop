// Notebook swap: a reader lives only the last day, holding someone else's final notebook.
import { join } from 'node:path';
import { listGames } from './catalog.js';
import { campaignWorld, RUN_DIR, safeId } from './log.js';
import { slug } from './providers/index.js';
import { verifyReplay } from './replay.js';

export const BLANK = 'blank'; // an empty notebook: how far a reader gets with no inheritance at all

/** One job per (town, author, reader). A model reading its own notebook is skipped: that is its original last day. */
export async function swapJobs({ campaign, authors, readers, world: only }) {
  const sources = (await listGames(campaign)).filter(({ header, records }) =>
    !header.swap && records.at(-1).status === 'done' && (!only || only === header.worldId));
  const real = authors.filter((author) => author !== BLANK);
  const find = (author, id) => sources.find(({ header }) => header.model.spec === author && header.worldId === id);
  const worlds = [...new Set(sources.map(({ header }) => header.worldId))].filter((id) => real.every((author) => find(author, id)));
  if (!worlds.length) throw new Error('No completed town is shared by all notebook authors');
  const jobs = [];
  for (const id of worlds) {
    const world = await campaignWorld(campaign, id);
    for (const author of authors) {
      const source = author === BLANK ? sources.find(({ header }) => header.worldId === id) : find(author, id);
      const { header } = verifyReplay(source.records, world);
      const notebook = author === BLANK ? '' : source.records.findLast((record) => record.type === 'night')?.notebook;
      if (notebook == null) throw new Error(`${author} has no notebook for ${id}`);
      for (const model of readers.filter(({ spec }) => spec !== author)) {
        jobs.push({
          world, model, config: header.config, startLoop: header.config.loops, initialNotebook: notebook, swap: { author },
          path: join(RUN_DIR, campaign, 'swap', safeId(`${slug(author)}__${slug(model.spec)}`, 'swap pair'), `${id}.jsonl`),
        });
      }
    }
  }
  return jobs;
}
