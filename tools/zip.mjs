/**
 * ZIP mínimo, sin dependencias: escribe y lee archivos con deflate.
 * Se usa para exportar el sitio y para copias de seguridad de perfiles.
 */
import zlib from 'node:zlib';

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let index = 0; index < buffer.length; index += 1) {
    crc = CRC_TABLE[(crc ^ buffer[index]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(date) {
  const time =
    (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2);
  const day = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  return { time, date: day };
}

function safeEntryName(name) {
  const normalized = String(name).replaceAll('\\', '/').replace(/^\/+/, '');
  if (!normalized || normalized.split('/').includes('..')) return '';
  return normalized;
}

/** Crea un ZIP a partir de [{ name, data }]. `data` puede ser Buffer, texto o JSON. */
export function createZip(files, options = {}) {
  const { time, date } = dosDateTime(options.date ?? new Date());
  const level = options.level ?? 9;
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const file of files) {
    const name = safeEntryName(file.name);
    if (!name) continue;
    if (name.endsWith('/')) continue;

    const data = Buffer.isBuffer(file.data) ? file.data : Buffer.from(String(file.data), 'utf8');
    const nameBuffer = Buffer.from(name, 'utf8');
    const checksum = crc32(data);

    let method = 8;
    let body = zlib.deflateRawSync(data, { level });
    if (body.length >= data.length) {
      method = 0;
      body = data;
    }

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // nombres en UTF-8
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuffer.length, 26);
    local.writeUInt16LE(0, 28);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(0x031e, 4); // versión creadora (Unix, 3.0)
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(time, 12);
    central.writeUInt16LE(date, 14);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuffer.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);

    localParts.push(local, nameBuffer, body);
    centralParts.push(central, nameBuffer);
    offset += local.length + nameBuffer.length + body.length;
  }

  const centralBuffer = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(centralParts.length / 2, 8);
  end.writeUInt16LE(centralParts.length / 2, 10);
  end.writeUInt32LE(centralBuffer.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralBuffer, end]);
}

/** Lee un ZIP y devuelve [{ name, data }] ignorando carpetas. */
export function readZip(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 22) throw new Error('zip_invalid');

  let end = -1;
  const stop = Math.max(0, buffer.length - 65557);
  for (let index = buffer.length - 22; index >= stop; index -= 1) {
    if (buffer.readUInt32LE(index) === 0x06054b50) {
      end = index;
      break;
    }
  }
  if (end < 0) throw new Error('zip_invalid');

  const count = buffer.readUInt16LE(end + 10);
  const centralOffset = buffer.readUInt32LE(end + 16);
  if (centralOffset >= buffer.length) throw new Error('zip_invalid');

  const files = [];
  let pointer = centralOffset;

  for (let index = 0; index < count; index += 1) {
    if (pointer + 46 > buffer.length) throw new Error('zip_invalid');
    if (buffer.readUInt32LE(pointer) !== 0x02014b50) throw new Error('zip_invalid');

    const method = buffer.readUInt16LE(pointer + 10);
    const compressedSize = buffer.readUInt32LE(pointer + 20);
    const uncompressedSize = buffer.readUInt32LE(pointer + 24);
    const nameLength = buffer.readUInt16LE(pointer + 28);
    const extraLength = buffer.readUInt16LE(pointer + 30);
    const commentLength = buffer.readUInt16LE(pointer + 32);
    const localOffset = buffer.readUInt32LE(pointer + 42);
    const name = buffer.toString('utf8', pointer + 46, pointer + 46 + nameLength);

    if (localOffset + 30 > buffer.length) throw new Error('zip_invalid');
    if (buffer.readUInt32LE(localOffset) !== 0x04034b50) throw new Error('zip_invalid');
    const localNameLength = buffer.readUInt16LE(localOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localOffset + 28);
    const start = localOffset + 30 + localNameLength + localExtraLength;
    const raw = buffer.subarray(start, start + compressedSize);

    if (!name.endsWith('/')) {
      let data;
      if (method === 0) {
        data = Buffer.from(raw);
      } else if (method === 8) {
        data = zlib.inflateRawSync(raw);
      } else {
        throw new Error(`zip_method_${method}`);
      }
      if (uncompressedSize && data.length !== uncompressedSize) throw new Error('zip_corrupt');
      if (!safeEntryName(name)) throw new Error('zip_unsafe_name');
      files.push({ name, data });
    }

    pointer += 46 + nameLength + extraLength + commentLength;
  }

  return files;
}
