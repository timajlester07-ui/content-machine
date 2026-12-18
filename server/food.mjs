// Coach food log on the server: the shared rules (js/food-rules.js, the same file the page runs, loaded in a
// sandbox) and the meal photos, kept as files in DATA/food/<id>.jpg (never in store.json, which every page loads).
import { readFileSync } from 'node:fs';
import { mkdir, writeFile, readFile, unlink } from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';

export function loadFood(file = new URL('../js/food-rules.js', import.meta.url)) {
  const sb = { CM: {} };
  vm.runInNewContext(readFileSync(file, 'utf8'), sb, { filename: 'food-rules.js' });
  return sb.CM.foodRules;
}

const MAX_PHOTO = 700_000;
/** A JPEG data URL from the page → its bytes, or null if it isn't a JPEG or is too big. */
export function photoBytes(dataUrl) {
  const m = String(dataUrl || '').match(/^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/);
  if (!m) return null;
  const buf = Buffer.from(m[1], 'base64');
  if (buf.length < 100 || buf.length > MAX_PHOTO || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) return null;
  return buf;
}

export function photoStore(dataDir) {
  const dir = path.join(dataDir, 'food');
  const file = (id) => path.join(dir, `${id}.jpg`);
  const okId = (id) => /^[a-z0-9]{1,20}$/i.test(String(id || ''));
  return {
    async save(id, buf) {
      await mkdir(dir, { recursive: true });
      await writeFile(file(id), buf);
    },
    async read(id) {
      if (!okId(id)) return null;
      try {
        return await readFile(file(id));
      } catch {
        return null;
      }
    },
    async remove(ids) {
      for (const id of ids || []) if (okId(id)) await unlink(file(id)).catch(() => {});
    },
  };
}
