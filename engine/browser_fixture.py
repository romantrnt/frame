"""Serve a temporary local player and a real BitTorrent source for smoke-browser.mjs."""

import asyncio
import json
import tempfile
from pathlib import Path

import libtorrent as lt
from aiohttp import web

from stream_engine import ENGINE, Config, create_app
from test_stream_engine import fixture


async def main():
    with tempfile.TemporaryDirectory() as directory:
        tmp = Path(directory)
        seeder, seeding, torrent, file = await asyncio.to_thread(fixture, tmp)
        seeding.set_upload_limit(350 * 1024)
        token = "browser-test-token-" + "a" * 32
        details = {"magnet": lt.make_magnet_uri(torrent), "token": token}

        async def view(_request):
            return web.Response(
                text='<video crossorigin="anonymous" controls playsinline muted preload="none"></video>'
                f"<script>window.fixture = {json.dumps(details)}</script>",
                content_type="text/html",
            )

        player = web.Application()
        player.router.add_get("/", view)
        player_runner = web.AppRunner(player, access_log=None)
        await player_runner.setup()
        await web.TCPSite(player_runner, "127.0.0.1", 0).start()
        origin = f"http://127.0.0.1:{player_runner.addresses[0][1]}"
        config = Config(
            cache=tmp / "cache", token=token, origin=origin, dht=False,
            bt_listen="127.0.0.1:0", metadata_timeout=10, piece_timeout=14,
        )
        engine = create_app(config, lt.ip_filter())
        engine_runner = web.AppRunner(engine, access_log=None, handler_cancellation=True)
        await engine_runner.setup()
        await web.TCPSite(engine_runner, "127.0.0.1", 0).start()
        details["api"] = f"http://127.0.0.1:{engine_runner.addresses[0][1]}"

        async def connect():
            async with asyncio.timeout(15):
                while not engine[ENGINE].playbacks:
                    await asyncio.sleep(0.08)
                playback = next(iter(engine[ENGINE].playbacks.values()))
                playback.handle.connect_peer(("127.0.0.1", seeder.listen_port()))

        task = asyncio.create_task(connect())
        print(json.dumps({"origin": origin, "size": file.stat().st_size}), flush=True)
        try:
            await asyncio.to_thread(input)
            await task
        finally:
            await player_runner.cleanup()
            await engine_runner.cleanup()
            seeder.pause()


if __name__ == "__main__":
    asyncio.run(main())
