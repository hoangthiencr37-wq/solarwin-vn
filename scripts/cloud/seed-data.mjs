import { readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { root, sha, sql } from "../local/tools.mjs";

const profiles = { thumb: [480, 150000], card: [960, 350000], full: [1600, 750000] };

export async function buildSeed() {
  const seedData = JSON.parse(await readFile(path.join(root, "data/site-seed.json"), "utf8"));
  const mediaByPath = new Map();
  const unique = new Map();
  for (const source of seedData.assets) {
    const variants = [];
    for (const [size, [width, byteLimit]] of Object.entries(profiles)) {
      let image;
      for (const quality of [90, 80, 66, 48]) {
        image = await sharp(path.join(root, source))
          .rotate()
          .resize({
            width,
            height: width,
            fit: "inside",
            withoutEnlargement: true,
          })
          .webp({ quality })
          .toBuffer({ resolveWithObject: true });
        if (image.data.length <= byteLimit) break;
      }
      if (image.data.length > byteLimit)
        throw new Error(`Cannot fit ${source} in the ${size} budget`);
      variants.push({ size, ...image });
    }
    const id = await sha(variants.at(-1).data);
    mediaByPath.set(source, id);
    if (!unique.has(id)) unique.set(id, { name: path.basename(source), variants });
  }
  const writes = [{ key: "system/ready", value: "1" }];
  const statements = [];
  for (const [id, { name, variants }] of unique) {
    const total = variants.reduce((sum, v) => sum + v.info.size, 0);
    statements.push(
      `INSERT OR IGNORE INTO media_assets(id,name,bytes,status) VALUES (${sql(id)},${sql(name)},${total},'ready');`,
    );
    for (const { size, data, info } of variants) {
      const key = `image/${id}/${size}`;
      writes.push({ key, value: data.toString("base64"), base64: true });
      statements.push(
        `INSERT OR IGNORE INTO media_variants(media_id,size,object_key,bytes,width,height,checksum) VALUES(${[id, size, key, info.size, info.width, info.height, await sha(data)].map(sql).join(",")});`,
      );
    }
  }
  const entries = {};
  for (const row of seedData.entries) {
    const media = row.asset ? mediaByPath.get(row.asset) : null;
    const values = [
      row.id,
      row.section,
      row.group,
      row.title,
      JSON.stringify(row.fields),
      media,
      row.alt ?? "",
      row.base,
      row.position,
    ];
    statements.push(
      `INSERT OR IGNORE INTO content_entries(id,section,group_key,title,fields,media_id,alt,base_index,position) VALUES(${values.map(sql).join(",")});`,
    );
    (entries[`${row.section}.${row.group}`] ??= []).push({
      id: row.id,
      fields: row.fields,
      media,
      alt: row.alt,
      base: row.base,
    });
  }
  const releaseId = Date.now();
  statements.push(
    `INSERT INTO publication_releases(id,snapshot) VALUES(${releaseId},${sql(JSON.stringify({ releaseId, entries }))});`,
  );
  for (const id of unique.keys())
    statements.push(`INSERT INTO published_media VALUES(${releaseId},${sql(id)});`);
  statements.push(
    `UPDATE publication_state SET release_id=${releaseId},published_version=draft_version WHERE id=1;`,
  );
  return {
    statements,
    writes,
    content: seedData.entries.length,
    assets: unique.size,
    variants: writes.length - 1,
  };
}
