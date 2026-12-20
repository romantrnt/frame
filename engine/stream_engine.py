"""Frame's isolated BitTorrent-to-HTTP Direct Play service."""

from __future__ import annotations

import asyncio
import fcntl
import hmac
import ipaddress
import logging
import os
import re
import secrets
import shutil
import time
from dataclasses import dataclass, field
from pathlib import Path, PurePosixPath
from urllib.parse import parse_qs, urlsplit

import libtorrent as lt
from aiohttp import web

LOG = logging.getLogger("frame.engine")
MIB = 1024**2
CACHE_NAME = re.compile(r"s-[A-Za-z0-9_-]{24}\Z")
TOKEN_FORMAT = re.compile(r"[A-Za-z0-9_-]{32,256}\Z")
FILE_TYPES = {".mp4": "video/mp4", ".m4v": "video/mp4", ".webm": "video/webm"}
MAX_READERS = 3
DISK_RESERVE = 256 * MIB


class EngineError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status


@dataclass(frozen=True)
class Config:
    cache: Path
    token: str
    origin: str | None = None
    host: str = "127.0.0.1"
    port: int = 7859
    hosts: tuple[str, ...] = ()
    trackers: tuple[str, ...] = ()
    bt_listen: str = "0.0.0.0:0"
    dht: bool = True
    max_sessions: int = 2
    max_bytes: int = 8192 * MIB
    upload_bytes: int = 256 * 1024
    metadata_timeout: float = 45
    piece_timeout: float = 18
    idle_timeout: float = 120
    max_lifetime: float = 21600

    @classmethod
    def from_env(cls) -> Config:
        mode = os.getenv("FRAME_ENGINE_MODE", "local")
        if mode not in {"local", "server"}:
            raise ValueError("FRAME_ENGINE_MODE ожидает local или server")
        origin = os.getenv("FRAME_ENGINE_ORIGIN") if mode == "local" else None
        host = os.getenv("FRAME_ENGINE_HOST", "127.0.0.1" if mode == "local" else "0.0.0.0")
        if mode == "local":
            parsed = urlsplit(origin or "")
            allow_dev = parsed.scheme == "http" and parsed.hostname in {"localhost", "127.0.0.1"}
            if not parsed.netloc or parsed.username or parsed.password or origin != f"{parsed.scheme}://{parsed.netloc}":
                raise ValueError("FRAME_ENGINE_ORIGIN должен содержать один origin без пути")
            if parsed.scheme != "https" and not allow_dev:
                raise ValueError("FRAME_ENGINE_ORIGIN требует HTTPS для удалённого сайта")
            if host != "127.0.0.1":
                raise ValueError("Локальный движок слушает только 127.0.0.1")

        token = os.getenv("FRAME_ENGINE_TOKEN", "")
        if not TOKEN_FORMAT.fullmatch(token):
            raise ValueError("FRAME_ENGINE_TOKEN требует 32–256 символов A-Z, a-z, 0-9, _, -")
        trackers = tuple(os.getenv("FRAME_ENGINE_TRACKERS", "").split())
        for tracker in trackers:
            parsed = urlsplit(tracker)
            if parsed.scheme not in {"https", "udp"} or not parsed.hostname or parsed.username or parsed.password:
                raise ValueError("FRAME_ENGINE_TRACKERS ожидает доверенные HTTPS или UDP трекеры")
        if len(trackers) > 8:
            raise ValueError("Допустимо до восьми доверенных трекеров")
        dht = os.getenv("FRAME_ENGINE_DHT", "1" if mode == "local" else "0")
        if dht not in {"0", "1"}:
            raise ValueError("FRAME_ENGINE_DHT ожидает 0 или 1")
        if mode == "server" and dht == "0" and not trackers:
            raise ValueError("Для серверного режима задайте доверенный трекер или включите DHT")
        max_sessions = int(os.getenv("FRAME_ENGINE_MAX_SESSIONS", "2"))
        max_bytes = int(os.getenv("FRAME_ENGINE_CACHE_MIB", "8192")) * MIB
        upload_bytes = int(os.getenv("FRAME_ENGINE_UPLOAD_KIB", "256")) * 1024
        port = int(os.getenv("FRAME_ENGINE_PORT", "7859"))
        if not 1 <= max_sessions <= 8 or not 64 * MIB <= max_bytes <= 131072 * MIB:
            raise ValueError("Допустимо 1–8 сессий и 64–131072 МиБ кеша")
        if not 16 * 1024 <= upload_bytes <= 16 * MIB or not 1 <= port <= 65535:
            raise ValueError("Недопустимый порт или лимит раздачи")
        return cls(
            cache=Path(os.getenv("FRAME_ENGINE_CACHE_DIR", ".frame-torrent-cache")).resolve(),
            token=token,
            origin=origin,
            host=host,
            port=port,
            hosts=tuple(os.getenv("FRAME_ENGINE_SERVER_HOSTS", "engine").split()) if mode == "server" else (),
            trackers=trackers,
            bt_listen=os.getenv("FRAME_ENGINE_BT_LISTEN", "0.0.0.0:0"),
            dht=dht == "1",
            max_sessions=max_sessions,
            max_bytes=max_bytes,
            upload_bytes=upload_bytes,
        )


def magnet_identity(magnet: object) -> str:
    if not isinstance(magnet, str) or len(magnet) > 4096:
        raise EngineError(400, "Нужна magnet-ссылка BitTorrent v1.")
    try:
        parts = urlsplit(magnet)
        fields = parse_qs(parts.query, max_num_fields=32, keep_blank_values=True)
        hashes = [value for value in fields.get("xt", []) if value.lower().startswith("urn:btih:")]
        if parts.scheme != "magnet" or parts.netloc or parts.path or parts.fragment or len(hashes) != 1:
            raise ValueError()
        match = re.fullmatch(r"urn:btih:([0-9a-f]{40}|[a-z2-7]{32})", hashes[0], re.IGNORECASE | re.ASCII)
        if not match:
            raise ValueError()
        clean = lt.parse_magnet_uri("magnet:?xt=urn:btih:" + match[1])
        return str(clean.info_hashes.v1)
    except (ValueError, RuntimeError) as error:
        raise EngineError(400, "Нужна magnet-ссылка с одним хешем BitTorrent v1 (btih).") from error


def playback_indices(data: dict) -> tuple[int | None, int | None, int | None]:
    def bounded(name: str, minimum: int, maximum: int) -> int | None:
        value = data.get(name)
        if value is not None and (type(value) is not int or not minimum <= value <= maximum):
            raise EngineError(400, f"Недопустимое значение {name}.")
        return value

    return bounded("file", 0, 511), bounded("season", 0, 999), bounded("episode", 0, 9999)


def media_range(header: str | None, size: int) -> tuple[int, int, bool]:
    """Inclusive byte positions."""
    if header is None:
        return 0, size - 1, False
    match = re.fullmatch(r"bytes=(\d{0,19})-(\d{0,19})", header, re.ASCII)
    if not match or not (match[1] or match[2]):
        raise ValueError()
    if not match[1]:
        suffix = int(match[2])
        if suffix == 0:
            raise ValueError()
        return max(0, size - suffix), size - 1, True
    start = int(match[1])
    end = min(int(match[2]), size - 1) if match[2] else size - 1
    if start > end:
        raise ValueError()
    return start, end, True


def public_peer_filter() -> lt.ip_filter:
    result = lt.ip_filter()
    reserved = (
        "0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8",
        "169.254.0.0/16", "172.16.0.0/12", "192.0.0.0/24", "192.0.2.0/24",
        "192.88.99.0/24", "192.168.0.0/16", "198.18.0.0/15", "198.51.100.0/24",
        "203.0.113.0/24", "224.0.0.0/3", "::/0",
    )
    for value in reserved:
        net = ipaddress.ip_network(value)
        result.add_rule(str(net.network_address), str(net.broadcast_address), 1)
    return result


@dataclass(frozen=True)
class MediaFile:
    index: int
    name: str
    size: int
    type: str
    offset: int

    def public(self) -> dict:
        return {"index": self.index, "name": self.name, "size": self.size, "type": self.type}


@dataclass
class Playback:
    id: str
    key: str
    torrent_hash: str
    folder: Path
    handle: lt.torrent_handle
    selection: tuple[int | None, int | None, int | None]
    created: float = field(default_factory=time.monotonic)
    activity: float = field(default_factory=time.monotonic)
    files: list[MediaFile] = field(default_factory=list)
    selected: MediaFile | None = None
    state: str = "metadata"
    error: str | None = None
    stream_error: str | None = None
    reserved: int = 0
    piece_length: int = 0
    deadlines: dict[int, int] = field(default_factory=dict)
    readers: dict[object, tuple[int, int]] = field(default_factory=dict)
    pending_pieces: dict[int, asyncio.Future] = field(default_factory=dict)

    def status(self) -> dict:
        stats = self.handle.status() if self.handle.is_valid() else None
        return {
            "id": self.id, "state": self.state,
            "files": [file.public() for file in self.files],
            "selected": self.selected.index if self.selected else None,
            "peers": stats.num_peers if stats else 0,
            "downloadRate": stats.download_payload_rate if stats else 0,
            "downloadedBytes": stats.total_payload_download if stats else 0,
            "uploadRate": stats.upload_payload_rate if stats else 0,
            "progress": stats.total_done / self.reserved if stats and self.reserved else 0,
            "error": self.error,
            "streamError": self.stream_error,
        }

    def inspect(self, remaining: int) -> None:
        torrent = self.handle.torrent_file()
        storage = torrent.files()
        reserved = storage.total_size()
        piece_length = torrent.piece_length()
        if reserved <= 0 or reserved > remaining:
            raise EngineError(422, "Размер раздачи превышает доступный лимит кеша.")
        if not 1 <= storage.num_files() <= 512 or not 16384 <= piece_length <= 4 * MIB:
            raise EngineError(422, "Слишком много файлов или неподдерживаемый размер частей.")
        for index in range(storage.num_files()):
            flags = storage.file_flags(index)
            filename = storage.file_path(index)
            path = PurePosixPath(filename)
            if (
                flags & lt.file_storage.flag_symlink or path.is_absolute()
                or ".." in path.parts or "\\" in filename or ":" in filename
            ):
                raise EngineError(422, "Раздача содержит недопустимый путь.")
            file_type = FILE_TYPES.get(path.suffix.lower())
            size = storage.file_size(index)
            if file_type and size > 0 and not flags & lt.file_storage.flag_pad_file:
                self.files.append(MediaFile(index, filename, size, file_type, storage.file_offset(index)))

        if not self.files:
            raise EngineError(415, "В раздаче нет файлов MP4 или WebM для браузера.")
        self.reserved = reserved
        self.piece_length = piece_length
        self.choose()
        self.state = "ready"
        if self.selected:
            self.handle.unset_flags(lt.torrent_flags.upload_mode)

    def choose(self) -> None:
        index, season, episode = self.selection
        if index is not None:
            self.selected = next((file for file in self.files if file.index == index), None)
            if self.selected is None:
                self.stream_error = "Указанный файл недоступен. Выберите видео из списка."
            return

        if episode is None:
            self.selected = max(self.files, key=lambda file: file.size)
            return

        season_token = f"0*{season}" if season is not None else r"\d{1,3}"
        pattern = re.compile(rf"(?<!\w)(?:s{season_token}[ ._-]*e0*{episode}|{season_token}x0*{episode})(?!\d)", re.I)
        # Underscore is a common release name separator.
        candidates = [file for file in self.files if pattern.search(file.name.replace("_", " "))]
        if len(candidates) == 1:
            self.selected = candidates[0]
        else:
            self.stream_error = "Серию не удалось сопоставить однозначно. Выберите файл."

    def schedule(self) -> None:
        deadlines: dict[int, int] = {}
        for start, end in self.readers.values():
            for piece in range(start, end + 1):
                deadline = (piece - start) * 300
                deadlines[piece] = min(deadline, deadlines.get(piece, deadline))
        for old in self.deadlines.keys() - deadlines.keys():
            self.handle.reset_piece_deadline(old)
            self.handle.piece_priority(old, 0)
        for piece, deadline in deadlines.items():
            previous = self.deadlines.get(piece)
            if previous is None:
                self.handle.piece_priority(piece, 4)
            if previous != deadline and not self.handle.have_piece(piece):
                self.handle.set_piece_deadline(piece, deadline)
        self.deadlines = deadlines

    async def read(self, reader: object, position: int, end: int, timeout: float) -> bytes:
        absolute = self.selected.offset + position
        first, inside = divmod(absolute, self.piece_length)
        speed = self.handle.status().download_payload_rate
        lookahead = min(8 * MIB, max(MIB, speed * 2))
        last = min(self.selected.offset + end, absolute + lookahead - 1) // self.piece_length
        self.readers[reader] = (first, last)
        self.schedule()
        try:
            async with asyncio.timeout(timeout):
                while self.state == "ready" and not self.handle.have_piece(first):
                    await asyncio.sleep(0.1)
                if self.state != "ready":
                    raise EngineError(410, self.error or "Сеанс завершён.")
                future = self.pending_pieces.get(first)
                if future is None:
                    future = asyncio.get_running_loop().create_future()
                    self.pending_pieces[first] = future
                    self.handle.read_piece(first)
                block = await asyncio.shield(future)
        except TimeoutError as error:
            self.stream_error = "Видеоданные не пришли вовремя. Повторите попытку или смените источник."
            raise EngineError(504, self.stream_error) from error
        if block is None:
            raise EngineError(503, self.error or "Часть видео больше недоступна.")
        self.activity = time.monotonic()
        self.stream_error = None
        return block[inside:inside + end - position + 1]


class Engine:
    def __init__(self, config: Config, peer_filter: lt.ip_filter | None = None):
        self.config = config
        self.playbacks: dict[str, Playback] = {}
        self.downloads: dict[str, Playback] = {}
        self.deleting: dict[str, Playback] = {}
        self.broken_cache = False
        self.lt = lt.session({
            "listen_interfaces": config.bt_listen,
            "enable_dht": config.dht,
            "dht_read_only": True,
            "enable_lsd": False,
            "enable_upnp": False,
            "enable_natpmp": False,
            "ssrf_mitigation": True,
            "apply_ip_filter_to_trackers": True,
            "validate_https_trackers": True,
            "allow_idna": False,
            "connections_limit": 80,
            # upload_mode gates payload until metadata validation. Preserve seeds
            # across that temporary upload-only phase instead of dropping them
            # as redundant and waiting for libtorrent's reconnect backoff.
            "close_redundant_connections": False,
            "upload_rate_limit": config.upload_bytes,
            "max_metadata_size": 3 * MIB,
            "aio_threads": 2,
            "max_queued_disk_bytes": 8 * MIB,
            "alert_mask": int(
                lt.alert.category_t.error_notification
                | lt.alert.category_t.status_notification
                | lt.alert.category_t.storage_notification
            ),
        })
        self.lt.set_ip_filter(peer_filter if peer_filter is not None else public_peer_filter())

    def open(self, torrent_hash: str, selection: tuple[int | None, int | None, int | None]) -> Playback:
        if self.broken_cache:
            raise EngineError(503, "Кеш движка требует перезапуска.")
        if torrent_hash in self.downloads or torrent_hash in self.deleting:
            raise EngineError(409, "Раздача уже открыта или закрывается. Повторите попытку через несколько секунд.")
        if len(self.downloads) + len(self.deleting) >= self.config.max_sessions:
            raise EngineError(429, "Лимит сеансов исчерпан. Закройте другой просмотр.")
        if shutil.disk_usage(self.config.cache).free < DISK_RESERVE:
            raise EngineError(507, "Недостаточно места для кеша движка.")
        identifier = secrets.token_urlsafe(18)
        folder = self.config.cache / f"s-{identifier}"
        folder.mkdir(mode=0o700)
        args = lt.parse_magnet_uri("magnet:?xt=urn:btih:" + torrent_hash)
        args.save_path = str(folder)
        args.trackers = list(self.config.trackers)
        args.flags |= (
            lt.torrent_flags.override_trackers | lt.torrent_flags.override_web_seeds
            | lt.torrent_flags.default_dont_download | lt.torrent_flags.upload_mode
            | lt.torrent_flags.duplicate_is_error
        )
        args.flags &= ~(lt.torrent_flags.auto_managed | lt.torrent_flags.paused)
        args.storage_mode = lt.storage_mode_t.storage_mode_sparse
        args.max_connections = 35
        args.max_uploads = 2
        try:
            handle = self.lt.add_torrent(args)
        except Exception:
            folder.rmdir()
            raise
        playback = Playback(identifier, secrets.token_urlsafe(32), torrent_hash, folder, handle, selection)
        self.downloads[torrent_hash] = self.playbacks[identifier] = playback
        return playback

    def stop_download(self, playback: Playback) -> None:
        if not self.downloads.pop(playback.torrent_hash, None):
            return
        for future in playback.pending_pieces.values():
            if not future.done():
                future.set_result(None)
        playback.pending_pieces.clear()
        self.deleting[playback.torrent_hash] = playback
        self.lt.remove_torrent(playback.handle, lt.options_t.delete_files)

    def fail(self, playback: Playback, message: str) -> None:
        playback.state, playback.error = "error", message
        self.stop_download(playback)
        LOG.info("session_failed id=%s", playback.id)

    def close(self, playback: Playback) -> None:
        if self.playbacks.pop(playback.id, None):
            playback.state = "closed"
            self.stop_download(playback)

    def tick(self) -> None:
        for alert in self.lt.pop_alerts():
            if isinstance(alert, (lt.torrent_deleted_alert, lt.torrent_delete_failed_alert)):
                torrent_hash = str(alert.info_hashes.v1)
                playback = self.deleting.pop(torrent_hash, None)
                if playback:
                    try:
                        shutil.rmtree(playback.folder)
                    except FileNotFoundError:
                        pass
                    except OSError:
                        self.broken_cache = True
                        LOG.error("cache_cleanup_failed id=%s", playback.id)
            elif isinstance(alert, lt.read_piece_alert):
                if not alert.handle.is_valid():
                    continue
                playback = self.downloads.get(str(alert.handle.info_hashes().v1))
                future = playback.pending_pieces.pop(alert.piece, None) if playback else None
                if future and not future.done():
                    future.set_result(bytes(alert.buffer) if alert.size > 0 else None)

        now = time.monotonic()
        for playback in list(self.playbacks.values()):
            if now - playback.created > self.config.max_lifetime or now - playback.activity > self.config.idle_timeout:
                self.close(playback)
                continue
            if not playback.handle.is_valid() or playback.state == "error":
                continue
            stats = playback.handle.status()
            if stats.errc.value() != 0:
                self.fail(playback, "Движок не может продолжить загрузку. Проверьте диск и источник.")
            elif playback.state == "metadata" and stats.has_metadata:
                reserved = sum(item.reserved for item in self.downloads.values())
                reserved += sum(item.reserved for item in self.deleting.values())
                free = shutil.disk_usage(self.config.cache).free - DISK_RESERVE
                remaining = min(self.config.max_bytes, free) - reserved
                try:
                    playback.inspect(remaining)
                except EngineError as error:
                    self.fail(playback, str(error))
            elif playback.state == "metadata" and now - playback.created > self.config.metadata_timeout:
                self.fail(playback, "Метаданные не пришли. Подходящие пиры недоступны или отвечают слишком долго.")

    async def watch(self) -> None:
        while True:
            self.tick()
            await asyncio.sleep(0.12)


ENGINE = web.AppKey("engine", Engine)


def trusted_host(request: web.Request, config: Config) -> bool:
    raw = request.headers.get("Host", "").lower()
    host = raw.rsplit(":", 1)[0] if raw.count(":") == 1 else raw
    return host in {"127.0.0.1", "localhost", *config.hosts}


@web.middleware
async def protect(request: web.Request, handler) -> web.StreamResponse:
    config = request.app[ENGINE].config
    if not trusted_host(request, config):
        return web.json_response({"error": "Недопустимый адрес движка."}, status=403)
    origin = request.headers.get("Origin")
    if origin is not None and origin != config.origin:
        return web.json_response({"error": "Это приложение не подключено к движку."}, status=403)
    try:
        if request.method == "OPTIONS":
            if origin is None:
                raise EngineError(403, "Origin не указан.")
            return web.Response(status=204, headers={
                "Access-Control-Allow-Methods": "GET, HEAD, POST, DELETE, OPTIONS",
                "Access-Control-Allow-Headers": "Authorization, Content-Type, Range",
                "Access-Control-Allow-Private-Network": "true",
                "Access-Control-Max-Age": "600",
            })
        return await handler(request)
    except EngineError as error:
        return web.json_response({"error": str(error)}, status=error.status)
    except web.HTTPException:
        raise
    except (BrokenPipeError, ConnectionResetError):
        raise
    except Exception:
        LOG.exception("engine_request_failed")
        return web.json_response({"error": "Внутренняя ошибка движка."}, status=500)


async def headers(request: web.Request, response: web.StreamResponse) -> None:
    origin = request.headers.get("Origin")
    if origin and origin == request.app[ENGINE].config.origin:
        response.headers["Vary"] = "Origin"
        response.headers["Access-Control-Allow-Origin"] = origin
        response.headers["Access-Control-Expose-Headers"] = "Accept-Ranges, Content-Length, Content-Range"
    response.headers.update({
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff",
    })


async def health(request: web.Request) -> web.Response:
    engine = request.app[ENGINE]
    return web.json_response({"ok": not engine.broken_cache}, status=503 if engine.broken_cache else 200)


async def start(request: web.Request) -> web.Response:
    engine = request.app[ENGINE]
    auth = request.headers.get("Authorization", "")
    if not hmac.compare_digest(auth.encode(), f"Bearer {engine.config.token}".encode()):
        raise EngineError(401, "Нужен токен подключения к движку.")
    if request.content_type != "application/json":
        raise EngineError(415, "Ожидается JSON.")
    try:
        body = await request.json()
    except (ValueError, UnicodeError) as error:
        raise EngineError(400, "Некорректный JSON.") from error
    if not isinstance(body, dict):
        raise EngineError(400, "Ожидается объект JSON.")
    torrent_hash = magnet_identity(body.get("magnet"))
    selection = playback_indices(body)
    # A file change closes the old session just before reopening this hash.
    until = time.monotonic() + 1.2
    while torrent_hash in engine.deleting and time.monotonic() < until:
        await asyncio.sleep(0.12)
    playback = engine.open(torrent_hash, selection)
    return web.json_response({
        "id": playback.id,
        "key": playback.key,
        "stream": f"/sessions/{playback.id}/video?key={playback.key}",
    }, status=202)


def authorized_playback(request: web.Request) -> Playback:
    playback = request.app[ENGINE].playbacks.get(request.match_info["id"])
    key = request.query.get("key", "")
    if not playback or not hmac.compare_digest(key.encode(), playback.key.encode()):
        raise EngineError(404, "Сеанс завершён или недоступен.")
    return playback


async def status(request: web.Request) -> web.Response:
    playback = authorized_playback(request)
    if playback.state == "ready" and playback.selected:
        # Browser heartbeats keep paused sessions usable and expire on tab loss.
        playback.activity = time.monotonic()
    return web.json_response(playback.status())


async def delete(request: web.Request) -> web.Response:
    request.app[ENGINE].close(authorized_playback(request))
    return web.Response(status=204)


async def video(request: web.Request) -> web.StreamResponse:
    engine = request.app[ENGINE]
    playback = authorized_playback(request)
    selected = playback.selected
    if playback.state != "ready" or selected is None:
        raise EngineError(409, playback.error or playback.stream_error or "Ожидаются метаданные.")
    try:
        position, end, partial = media_range(request.headers.get("Range"), selected.size)
    except ValueError:
        return web.Response(status=416, headers={"Content-Range": f"bytes */{selected.size}", "Accept-Ranges": "bytes"})
    response = web.StreamResponse(status=206 if partial else 200, headers={
        "Content-Type": selected.type,
        "Content-Length": str(end - position + 1),
        "Accept-Ranges": "bytes",
        "X-Accel-Buffering": "no",
    })
    if partial:
        response.headers["Content-Range"] = f"bytes {position}-{end}/{selected.size}"
    if request.method == "HEAD":
        return response
    if len(playback.readers) >= MAX_READERS:
        raise EngineError(429, "Слишком много запросов видео. Повторите попытку.")
    reader = object()
    try:
        while position <= end:
            chunk = await playback.read(reader, position, end, engine.config.piece_timeout)
            if not chunk:
                raise EngineError(503, "Не удалось прочитать готовую часть видео.")
            if not response.prepared:
                await response.prepare(request)
            await response.write(chunk)
            position += len(chunk)
        await response.write_eof()
    except EngineError:
        if not response.prepared:
            raise
        # A 2xx response has already started. Incomplete Content-Length lets the
        # media client detect interruption and retry with a fresh Range.
        if request.transport:
            request.transport.close()
    finally:
        playback.readers.pop(reader, None)
        if playback.state == "ready" and playback.handle.is_valid():
            playback.schedule()
    return response


def create_app(config: Config, peer_filter: lt.ip_filter | None = None) -> web.Application:
    app = web.Application(middlewares=[protect], client_max_size=8192)
    app[ENGINE] = Engine(config, peer_filter)
    app.on_response_prepare.append(headers)

    async def lifecycle(application: web.Application):
        cache = config.cache
        cache.mkdir(mode=0o700, parents=True, exist_ok=True)
        with (cache / ".frame-engine.lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            for folder in cache.iterdir():
                if CACHE_NAME.fullmatch(folder.name) and folder.is_dir() and not folder.is_symlink():
                    shutil.rmtree(folder)
            engine = application[ENGINE]
            task = asyncio.create_task(engine.watch())
            yield
            for playback in list(engine.playbacks.values()):
                engine.close(playback)
            try:
                async with asyncio.timeout(3):
                    while engine.deleting:
                        await asyncio.sleep(0.12)
            except TimeoutError:
                LOG.warning("cache_cleanup_deferred_until_next_start")
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)
            engine.lt.pause()

    app.cleanup_ctx.append(lifecycle)
    app.router.add_get("/health", health)
    app.router.add_post("/sessions", start)
    app.router.add_get("/sessions/{id}", status)
    app.router.add_delete("/sessions/{id}", delete)
    app.router.add_get("/sessions/{id}/video", video)
    return app


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    try:
        config = Config.from_env()
    except ValueError as error:
        raise SystemExit(str(error)) from error
    web.run_app(create_app(config), host=config.host, port=config.port, access_log=None, handler_cancellation=True)
