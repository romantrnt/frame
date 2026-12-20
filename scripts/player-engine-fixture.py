"""Start two isolated engine instances and one supervised BitTorrent seed."""
import asyncio
import json
import sys
import tempfile
import time
from pathlib import Path

import libtorrent as lt
from aiohttp import web

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "engine"))
from stream_engine import ENGINE, Config, create_app
from test_stream_engine import fixture


async def main():
    origin = sys.argv[1]
    token = "frame-player-local-test-" + "a" * 32
    with tempfile.TemporaryDirectory() as directory:
        scratch = Path(directory)
        seeder, handle, info, file = await asyncio.to_thread(fixture, scratch)
        seeder.apply_settings({"alert_mask": int(lt.alert.category_t.peer_notification | lt.alert.category_t.error_notification | lt.alert.category_t.connect_notification)})
        handle.set_upload_limit(400 * 1024)
        async with asyncio.timeout(5):
            while not seeder.listen_port() or not handle.status().is_seeding:
                await asyncio.sleep(0.05)
        files = info.files()
        file_index = next(index for index in range(files.num_files()) if files.file_name(index) == file.name)
        runners = []
        engines = []
        try:
            for mode, port in (("local", 7859), ("server", 0)):
                config = Config(
                    cache=scratch / mode, token=token, dht=False,
                    origin=origin if mode == "local" else None,
                    bt_listen="127.0.0.1:0", metadata_timeout=15,
                )
                app = create_app(config, lt.ip_filter())
                app_runner = web.AppRunner(app, access_log=None, handler_cancellation=True)
                await app_runner.setup()
                runners.append(app_runner)
                engines.append(app[ENGINE])
                await web.TCPSite(app_runner, "127.0.0.1", port).start()

            async def attach_seed():
                connected = set()
                while True:
                    for alert in seeder.pop_alerts():
                        if "disconnect" in type(alert).__name__ or "error" in type(alert).__name__:
                            seed_events.append(alert.message())
                            del seed_events[:-12]
                    for engine in engines:
                        for playback in list(engine.playbacks.values()):
                            # Exactly one discovery event: production must preserve this
                            # real connection across metadata validation without test retries.
                            if playback.id not in connected:
                                playback.handle.connect_peer(("127.0.0.1", seeder.listen_port()))
                                connected.add(playback.id)
                                connections[playback.id] = 1
                    await asyncio.sleep(0.1)

            seed_events = []
            connections = {}
            task = asyncio.create_task(attach_seed())
            def snapshot():
                stats = handle.status()
                return {
                    "seed": {"port": seeder.listen_port(), "seeding": stats.is_seeding,
                             "peers": stats.num_peers, "uploaded": stats.total_payload_upload,
                             "events": seed_events, "connectionAttempts": list(connections.values())},
                    "engines": [{
                        "mode": engine.config.cache.name,
                        "playbacks": [{**playback.status(),
                                       "age": round(time.monotonic() - playback.created, 2),
                                       "readers": list(playback.readers.values()),
                                       "pendingPieces": list(playback.pending_pieces),
                                       "selectedOffset": playback.selected.offset if playback.selected else None,
                                       "pieceLength": playback.piece_length,
                                       "cachedPieces": [index for index in range(info.num_pieces()) if playback.handle.have_piece(index)] if playback.handle.is_valid() else [],
                                       "pieces": playback.handle.status().num_pieces if playback.handle.is_valid() else 0}
                                      for playback in engine.playbacks.values()],
                        "deleting": len(engine.deleting),
                        "cacheFolders": len(list(engine.config.cache.glob("s-*"))),
                        "brokenCache": engine.broken_cache,
                    } for engine in engines],
                }
            try:
                print(json.dumps({
                    "origin": f"http://127.0.0.1:{runners[1].addresses[0][1]}",
                    "token": token, "magnet": lt.make_magnet_uri(info),
                    "file": file_index, "size": file.stat().st_size,
                }), flush=True)
                while True:
                    command = await asyncio.to_thread(sys.stdin.readline)
                    if not command.strip():
                        break
                    if command.strip() == "inspect":
                        print(json.dumps(snapshot()), flush=True)
            finally:
                task.cancel()
                await asyncio.gather(task, return_exceptions=True)
        finally:
            for runner in runners:
                await runner.cleanup()
            seeder.pause()


if __name__ == "__main__":
    asyncio.run(main())
