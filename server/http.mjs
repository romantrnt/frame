import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { pipeline } from 'node:stream/promises';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function validate(schema, value) {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const field = issue.path.join('.');
    throw new HttpError(400, field ? `Проверьте поле «${field}». ${issue.message}` : issue.message);
  }
  return parsed.data;
}

export function sendJson(res, status, value) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(value));
}

export async function readJson(req, limit = 256 * 1024) {
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new HttpError(415, 'Ожидается application/json.');
  }
  if (Number(req.headers['content-length']) > limit) {
    throw new HttpError(413, 'Размер запроса превышает ограничение.');
  }
  let total = 0;
  const chunks = [];
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    total += chunk.length;
    if (total > limit) {
      req.resume();
      throw new HttpError(413, 'Размер запроса превышает ограничение.');
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'Некорректный JSON.');
  }
}

const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.mp4': 'video/mp4',
  '.m4s': 'video/iso.segment',
  '.ts': 'video/mp2t',
  '.webm': 'video/webm',
  '.m3u8': 'application/vnd.apple.mpegurl',
  '.aac': 'audio/aac',
  '.vtt': 'text/vtt; charset=utf-8',
};
const mediaExtensions = new Set(['.mp4', '.webm', '.m3u8', '.ts', '.m4s', '.aac', '.vtt']);

export function parseRange(value, size) {
  if (value === undefined) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(value);
  if (!match || !size || (!match[1] && !match[2])) return false;
  if (!match[1]) {
    const suffix = Number(match[2]);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return false;
    return { start: Math.max(0, size - suffix), end: size - 1 };
  }
  const start = Number(match[1]);
  const end = match[2] ? Number(match[2]) : size - 1;
  if (![start, end].every(Number.isSafeInteger) || start >= size || end < start) return false;
  return { start, end: Math.min(size - 1, end) };
}

export async function staticFile(req, res, pathname, { staticDir, mediaDir }) {
  if (!['GET', 'HEAD'].includes(req.method)) throw new HttpError(405, 'Метод не поддерживается.');
  const media = pathname.startsWith('/media/');
  const root = media ? mediaDir : staticDir;
  let name;
  try {
    name = decodeURIComponent(media ? pathname.slice('/media/'.length) : pathname.slice(1));
  } catch {
    throw new HttpError(400, 'Некорректный путь.');
  }
  if (
    name.includes('\\') ||
    name.includes('\0') ||
    name.split('/').some((part) => part.startsWith('.'))
  ) {
    throw new HttpError(404, 'Файл не найден.');
  }
  if (!media && !name) name = 'index.html';
  const extension = extname(name);
  if (!Object.hasOwn(contentTypes, extension) || (media && !mediaExtensions.has(extension))) {
    throw new HttpError(404, 'Файл не найден.');
  }
  let actual;
  let details;
  try {
    const actualRoot = await realpath(root);
    actual = await realpath(resolve(actualRoot, name));
    if (!actual.startsWith(actualRoot + sep)) throw new HttpError(404, 'Файл не найден.');
    details = await stat(actual);
    if (!details.isFile()) throw new HttpError(404, 'Файл не найден.');
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') {
      throw new HttpError(404, 'Файл не найден.');
    }
    throw error;
  }
  const etag = `"${details.size.toString(16)}-${Math.floor(details.mtimeMs).toString(16)}"`;
  const headers = {
    'Content-Type': contentTypes[extension],
    'Cache-Control': extension === '.html' || media ? 'no-cache' : 'public, max-age=3600',
    'Accept-Ranges': 'bytes',
    ETag: etag,
  };
  if (req.headers['if-none-match']?.split(/\s*,\s*/).some((tag) => tag === etag || tag === '*')) {
    res.writeHead(304, headers).end();
    return;
  }
  const range = parseRange(
    req.headers['if-range'] && req.headers['if-range'] !== etag ? undefined : req.headers.range,
    details.size,
  );
  if (range === false) {
    res.writeHead(416, { ...headers, 'Content-Range': `bytes */${details.size}` }).end();
    return;
  }
  if (range) {
    headers['Content-Range'] = `bytes ${range.start}-${range.end}/${details.size}`;
    headers['Content-Length'] = range.end - range.start + 1;
  } else {
    headers['Content-Length'] = details.size;
  }
  res.writeHead(range ? 206 : 200, headers);
  if (req.method === 'HEAD' || details.size === 0) {
    res.end();
    return;
  }
  await pipeline(createReadStream(actual, range ?? {}), res);
}
