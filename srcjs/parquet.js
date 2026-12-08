import { parquetMetadataAsync, parquetReadObjects, parquetSchema } from 'hyparquet';
import { gunzipSync } from 'fflate';
import { decompress } from 'fzstd';
import { encode, headers } from './engine.js';

// Older nanoparquet versions wrote only the outer name for a canonical LIST
// leaf. Repair that unambiguous footer path before passing it to hyparquet.
function repairListPaths(metadata, schema) {
  if (!String(metadata.created_by).includes('gaborcsardi/nanoparquet')) return;
  const leaves = new Map(schema.filter(node => parquetType(node) === 'List' &&
    node.children.length === 1 && node.children[0].children.length === 1 &&
    !node.children[0].children[0].children.length
  ).map(node => [node.element.name, node.children[0].children[0]]));
  for (const group of metadata.row_groups) {
    for (const column of group.columns) {
      const part = column.meta_data;
      if (part?.path_in_schema.length !== 1) continue;
      const leaf = leaves.get(part.path_in_schema[0]);
      if (leaf?.element.type === part.type) part.path_in_schema = leaf.path;
    }
  }
}

function dateValue(value, kind) {
  const iso = value.toISOString();
  if (kind === 'Date') return iso.slice(0, 10);
  return iso.replace('T', ' ').slice(0, -1).replace(/\.000$/, '');
}

function parquetValue(value, type) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'bigint') return value.toString();
  if (value instanceof Date) return dateValue(value, type);
  if (Array.isArray(value)) return value.map(item => parquetValue(item));
  if (ArrayBuffer.isView(value)) return Array.from(value, item => item.toString(16).padStart(2, '0')).join('');
  if (typeof value === 'object') return Object.fromEntries(
    Object.keys(value).sort().map(key => [key, parquetValue(value[key])])
  );
  if (typeof value === 'number' && !Number.isFinite(value)) return String(value);
  return value;
}

function parquetType(node) {
  const { type, converted_type: converted, logical_type: logical } = node.element;
  if (logical?.type === 'STRING' || converted === 'UTF8') return 'Text';
  if (logical?.type === 'DATE' || converted === 'DATE') return 'Date';
  if (logical?.type === 'TIME' || /^(TIME_MILLIS|TIME_MICROS)$/.test(converted)) return 'Time';
  if (logical?.type === 'TIMESTAMP' || type === 'INT96' || /TIMESTAMP/.test(converted)) return 'Date and time';
  if (logical?.type === 'LIST' || converted === 'LIST' || node.element.repetition_type === 'REPEATED') return 'List';
  if (logical?.type === 'DECIMAL' || converted === 'DECIMAL') return 'Decimal';
  if (type === 'INT32') return 'Integer';
  if (type === 'INT64') return 'Integer64';
  if (type === 'BOOLEAN') return 'Boolean';
  if (type === 'FLOAT' || type === 'DOUBLE') return 'Number';
  return node.children.length ? 'Record' : 'Binary';
}

export async function readParquet(file) {
  const metadata = await parquetMetadataAsync(file);
  const schema = parquetSchema(metadata).children;
  const columns = headers(schema.map(node => node.element.name));
  repairListPaths(metadata, schema);
  const types = schema.map(parquetType);
  const rows = await parquetReadObjects({ file, metadata, compressors: { GZIP: input => gunzipSync(input), ZSTD: (input, length) => decompress(input, new Uint8Array(length)) } });
  return {
    columns, types,
    rows: rows.map(row => schema.map(({ element }, i) => encode(types[i], parquetValue(row[element.name], types[i])))),
    numbers: rows.map((_, i) => i + 1),
  };
}
