// The YouTube floor's files on the server's disk: each finished cartoon (<id>.mp4) and the scene file it was
// made from (<id>.work). The rules in tube.mjs decide who may add one and which are worth keeping.
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, open, readFile, readdir, rename, rm, stat, statfs, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

/** The biggest Short and the biggest episode, what always stays free for everything else Jarvis saves on this disk, the
 *  biggest scene file, and the free space an episode needs (its sketches and the joined video together). */
export const SIZE = { video: 60e6, episode: 400e6, spare: 50e6, work: 1e6, forEpisode: 1e9 };
const fail = (status, message) => Object.assign(new Error(message), { status });

export function tubeFiles(dataDir) {
  const dir = path.join(dataDir, 'tube');
  const okId = (id) => /^[a-z0-9]{1,20}$/i.test(String(id || ''));
  const file = (id, ext) => path.join(dir, `${id}.${ext}`);
  const size = (f) => stat(f).then((s) => s.size, () => 0);
  const list = () => readdir(dir).catch(() => []);

  /** Bytes left for videos, by asking the disk itself, so a bigger disk is used without changing anything here. */
  const room = () => statfs(dataDir).then((d) => d.bavail * d.bsize - SIZE.spare);

  return {
    /** Where a finished video is, for the upload to YouTube. Only for an id the record holds. */
    path: (id) => file(id, 'mp4'),

    /** Is there room for another whole video? */
    hasRoom: async () => (await room()) >= SIZE.video,
    hasEpisodeRoom: async () => (await room()) >= SIZE.forEpisode,

    /** Take a finished video from a request. It only counts once it's whole, small enough and really an MP4. */
    async saveVideo(id, req, most = SIZE.video) {
      if (!okId(id)) throw fail(404, 'Not found');
      await mkdir(dir, { recursive: true });
      // A new version takes the old one's place, so for a moment it may use that much of the spare room.
      const max = (await room()) + (await size(file(id, 'mp4')));
      const part = file(id, 'part');
      let got = 0;
      const cap = new Transform({
        transform(chunk, _, next) {
          got += chunk.length;
          if (got > most) next(fail(413, 'That video is too big.'));
          else if (got > max) next(fail(507, 'The disk is full of videos. Post or toss some first.'));
          else next(null, chunk);
        },
      });
      try {
        await pipeline(req, cap, createWriteStream(part));
        const f = await open(part);
        const head = Buffer.alloc(8);
        await f.read(head, 0, 8, 0).finally(() => f.close());
        if (head.toString('latin1', 4, 8) !== 'ftyp') throw fail(400, 'That isn’t an MP4 video.');
        await rename(part, file(id, 'mp4'));
      } catch (e) {
        await rm(part, { force: true });
        throw e;
      }
      return got;
    },
    async saveWork(id, text) {
      if (!okId(id)) throw fail(404, 'Not found');
      await mkdir(dir, { recursive: true });
      await writeFile(file(id, 'work'), text);
    },
    readWork: (id) => (okId(id) ? readFile(file(id, 'work'), 'utf8').catch(() => null) : null),
    hasWork: async (id) => okId(id) && (await size(file(id, 'work'))) > 0,

    /** Send a video. iPhones ask for it in pieces (Range) and won't play it from a server that can't answer that. */
    async sendVideo(id, req, res, saveAs) {
      const n = okId(id) ? await size(file(id, 'mp4')) : 0;
      if (!n) return false;
      const head = { 'content-type': 'video/mp4', 'accept-ranges': 'bytes', 'cache-control': 'private, max-age=86400' };
      if (saveAs) head['content-disposition'] = `attachment; filename="${saveAs}.mp4"`;
      const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
      let [from, to] = [0, n - 1];
      if (m && (m[1] || m[2])) {
        from = m[1] ? Number(m[1]) : Math.max(0, n - Number(m[2]));
        to = m[1] && m[2] ? Math.min(Number(m[2]), n - 1) : n - 1;
        if (from > to) {
          res.writeHead(416, { 'content-range': `bytes */${n}` });
          res.end();
          return true;
        }
        head['content-range'] = `bytes ${from}-${to}/${n}`;
      }
      res.writeHead(head['content-range'] ? 206 : 200, { ...head, 'content-length': to - from + 1 });
      if (req.method === 'HEAD') res.end();
      else await pipeline(createReadStream(file(id, 'mp4'), { start: from, end: to }), res).catch(() => {}); // the player hung up
      return true;
    },

    /** Remove every file whose script isn't in `ids`. */
    async prune(ids) {
      const keep = new Set(ids);
      for (const f of await list()) if (!keep.has(f.split('.')[0])) await rm(path.join(dir, f), { force: true });
    },
  };
}
