import asyncio
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import libtorrent as lt
from aiohttp.test_utils import TestClient, TestServer

from stream_engine import ENGINE, Config, Playback, create_app, media_range, public_peer_filter


TOKEN = "test-token-" + "a" * 32
AUTH = {"Authorization": f"Bearer {TOKEN}"}


async def wait_for(check, timeout=12):
    async with asyncio.timeout(timeout):
        while not (result := await check()):
            await asyncio.sleep(0.1)
    return result


def fixture(root: Path):
    media = root / "Series"
    media.mkdir()
    video = media / "Frame.S02E03.mp4"
    subprocess.run([
        "ffmpeg", "-hide_banner", "-loglevel", "error", "-threads", "2",
        "-f", "lavfi", "-i", "testsrc2=size=640x360:rate=20",
        "-f", "lavfi", "-i", "sine=frequency=660",
        "-t", "35", "-c:v", "libx264", "-threads", "2", "-preset", "ultrafast",
        "-c:a", "aac", "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(video),
    ], check=True, capture_output=True)
    shutil.copyfile(video, media / "Frame.S02E04.mp4")
    # Distinct second file contents make episode selection observable.
    with (media / "Frame.S02E04.mp4").open("ab") as handle:
        handle.write(b"frame-test-marker")
    files = lt.file_storage()
    lt.add_files(files, str(media))
    torrent = lt.create_torrent(files, 64 * 1024)
    lt.set_piece_hashes(torrent, str(root))
    info = lt.torrent_info(torrent.generate())
    seeder = lt.session({
        "listen_interfaces": "127.0.0.1:0",
        "enable_dht": False, "enable_lsd": False, "enable_upnp": False,
        "enable_natpmp": False, "allow_multiple_connections_per_ip": True,
    })
    params = lt.add_torrent_params()
    params.ti = info
    params.save_path = str(root)
    params.flags |= lt.torrent_flags.seed_mode
    params.flags &= ~(lt.torrent_flags.auto_managed | lt.torrent_flags.paused)
    handle = seeder.add_torrent(params)
    return seeder, handle, info, video


class RangeTests(unittest.TestCase):
    def test_single_ranges(self):
        cases = {
            None: (0, 999, False), "bytes=0-": (0, 999, True),
            "bytes=500-4000": (500, 999, True), "bytes=-300": (700, 999, True),
            "bytes=-2000": (0, 999, True), "bytes=999-999": (999, 999, True),
        }
        for header, expected in cases.items():
            with self.subTest(header=header):
                self.assertEqual(media_range(header, 1000), expected)
        for header in ("bytes=-0", "bytes=-", "bytes=1000-", "bytes=5-3", "bytes=0-9,15-25", "bytes=９-"):
            with self.subTest(header=header):
                with self.assertRaises(ValueError):
                    media_range(header, 1000)

    def test_public_peer_filter(self):
        rules = public_peer_filter()
        for address in ("127.0.0.1", "169.254.169.254", "172.17.0.2", "192.168.1.1", "::1", "::ffff:10.0.0.1"):
            self.assertEqual(rules.access(address), 1)
        self.assertEqual(rules.access("1.1.1.1"), 0)


class ServiceTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.root = tempfile.TemporaryDirectory()
        self.addCleanup(self.root.cleanup)
        origin = "https://frame.example.test"
        config = Config(
            cache=Path(self.root.name) / "cache", token=TOKEN, origin=origin,
            dht=False, bt_listen="127.0.0.1:0", metadata_timeout=8, piece_timeout=5,
            max_bytes=64 * 1024**2,
        )
        # Only this loopback test substitutes permissive peer filter rules.
        self.app = create_app(config, lt.ip_filter())
        self.engine = self.app[ENGINE]
        self.client = TestClient(TestServer(self.app))
        self.origin = origin
        await self.client.start_server()
        self.addAsyncCleanup(self.client.close)

    async def test_authorization_and_missing_peers(self):
        source = {"magnet": "magnet:?xt=urn:btih:" + "a" * 40}
        async with self.client.get("/health") as response:
            self.assertEqual(await response.json(), {"ok": True})
        async with self.client.get("/health", headers={"Host": "untrusted.example"}) as response:
            self.assertEqual(response.status, 403)
        async with self.client.post("/sessions", json=source) as response:
            self.assertEqual(response.status, 401)
        async with self.client.post("/sessions", json=source, headers={**AUTH, "Origin": "https://another.test"}) as response:
            self.assertEqual(response.status, 403)
        async with self.client.options("/sessions", headers={
            "Origin": self.origin, "Access-Control-Request-Private-Network": "true",
        }) as response:
            self.assertEqual(response.status, 204)
            self.assertEqual(response.headers.get("Access-Control-Allow-Private-Network"), "true")
            self.assertEqual(response.headers.get("Access-Control-Allow-Origin"), self.origin)
        async with self.client.post("/sessions", json=source, headers=AUTH) as response:
            self.assertEqual(response.status, 202)
            opened = await response.json()
        status_url = f"/sessions/{opened['id']}?key={opened['key']}"
        async def error_status():
            async with self.client.get(status_url) as response:
                data = await response.json()
                return data if data["state"] == "error" else None

        status = await wait_for(error_status)
        self.assertIn("Метаданные не пришли", status["error"])
        self.assertFalse(self.engine.downloads)

    @unittest.skipUnless(shutil.which("ffmpeg"), "ffmpeg unavailable")
    async def test_metadata_validation_keeps_seed_until_video_download(self):
        seeder, seeding_handle, info, video = await asyncio.to_thread(fixture, Path(self.root.name))
        self.addCleanup(seeder.pause)
        validate_now = False
        original_inspect = Playback.inspect

        def delayed_inspect(playback, remaining):
            if validate_now:
                original_inspect(playback, remaining)

        # Hold the real validation boundary long enough to expose libtorrent's
        # upload-only peer pruning. Metadata and video still travel over BitTorrent.
        with patch.object(Playback, "inspect", delayed_inspect):
            async with self.client.post("/sessions", json={
                "magnet": lt.make_magnet_uri(info), "season": 2, "episode": 3,
            }, headers=AUTH) as response:
                self.assertEqual(response.status, 202)
                opened = await response.json()
            playback = self.engine.playbacks[opened["id"]]
            playback.handle.connect_peer(("127.0.0.1", seeder.listen_port()))

            async def has_metadata():
                return playback.handle.status().has_metadata

            await wait_for(has_metadata)
            await asyncio.sleep(1)
            self.assertEqual(playback.state, "metadata")
            self.assertEqual(playback.handle.status().total_payload_download, 0)
            self.assertEqual(playback.handle.status().num_pieces, 0)
            self.assertTrue(all(priority == 0 for priority in playback.handle.get_piece_priorities()))
            validate_now = True

            async def ready():
                return playback.state == "ready"

            await wait_for(ready)
            # No second connect_peer, tracker or DHT can rescue a dropped seed.
            async with self.client.get(opened["stream"], headers={"Range": "bytes=0-131071"}) as response:
                self.assertEqual(response.status, 206, await response.text() if response.status != 206 else None)
                self.assertEqual(await response.read(), video.read_bytes()[:131072])
            self.assertGreater(seeding_handle.status().total_payload_upload, 0)
            async with self.client.delete(f"/sessions/{opened['id']}?key={opened['key']}") as response:
                self.assertEqual(response.status, 204)

            async def deleted():
                return not playback.folder.exists() and not self.engine.deleting and not self.engine.lt.get_torrents()

            await wait_for(deleted)

    @unittest.skipUnless(shutil.which("ffmpeg"), "ffmpeg unavailable")
    async def test_real_peer_range_episode_and_cleanup(self):
        seeder, seeding_handle, info, video = await asyncio.to_thread(fixture, Path(self.root.name))
        self.addCleanup(seeder.pause)
        magnet = lt.make_magnet_uri(info)
        async with self.client.post("/sessions", json={"magnet": magnet, "season": 2, "episode": 3}, headers=AUTH) as response:
            self.assertEqual(response.status, 202)
            opened = await response.json()
        playback = self.engine.playbacks[opened["id"]]
        folder = playback.folder
        port = seeder.listen_port()
        self.assertGreater(port, 0)
        playback.handle.connect_peer(("127.0.0.1", port))
        status_url = f"/sessions/{opened['id']}?key={opened['key']}"

        async def ready_status():
            async with self.client.get(status_url) as response:
                status = await response.json()
                self.assertNotEqual(status["state"], "error", status)
                return status if status["state"] == "ready" else None

        status = await wait_for(ready_status)
        file = next(file for file in status["files"] if file["index"] == status["selected"])
        self.assertTrue(file["name"].endswith("S02E03.mp4"))
        self.assertEqual(file["type"], "video/mp4")
        async with self.client.get(f"/sessions/{opened['id']}?key=wrong") as response:
            self.assertEqual(response.status, 404)
        expected = video.read_bytes()
        seek = len(expected) - 1024
        near_end_piece = (playback.selected.offset + seek) // playback.piece_length
        first_piece = playback.selected.offset // playback.piece_length
        self.assertFalse(playback.handle.have_piece(near_end_piece))
        async with self.client.head(opened["stream"], headers={"Range": "bytes=-1024"}) as response:
            self.assertEqual(response.status, 206)
            self.assertEqual(response.headers["Content-Range"], f"bytes {seek}-{len(expected) - 1}/{len(expected)}")
        self.assertFalse(playback.handle.have_piece(near_end_piece))

        async with self.client.get(opened["stream"], headers={"Range": "bytes=-1024", "Origin": self.origin}) as response:
            self.assertEqual(response.status, 206, await response.text() if response.status != 206 else None)
            self.assertEqual(await response.read(), expected[seek:])
            self.assertEqual(response.headers["Access-Control-Allow-Origin"], self.origin)
        self.assertTrue(playback.handle.have_piece(near_end_piece))
        self.assertFalse(playback.handle.have_piece(first_piece))
        async with self.client.get(opened["stream"], headers={"Range": "bytes=128-131199"}) as response:
            self.assertEqual(response.status, 206)
            self.assertEqual(await response.read(), expected[128:131200])
        async with self.client.get(opened["stream"], headers={"Range": f"bytes={len(expected)}-"}) as response:
            self.assertEqual(response.status, 416)
        stats = await ready_status()
        self.assertGreater(seeding_handle.status().total_payload_upload, 0)
        self.assertGreater(stats["downloadedBytes"], 0)
        self.assertLess(stats["downloadedBytes"], len(expected))
        print(f"BitTorrent payload: {stats['downloadedBytes']} / {len(expected)} file bytes", flush=True)

        seeding_handle.pause()
        middle = len(expected) // 2
        middle_piece = (playback.selected.offset + middle) // playback.piece_length
        self.assertFalse(playback.handle.have_piece(middle_piece))

        async def blocked_range():
            async with self.client.get(opened["stream"], headers={"Range": f"bytes={middle}-{middle + 1023}"}) as response:
                return response.status

        task = asyncio.create_task(blocked_range())

        async def waiting_for_part():
            return bool(playback.readers)

        await wait_for(waiting_for_part, timeout=4)
        async with self.client.delete(status_url) as response:
            self.assertEqual(response.status, 204)
        self.assertEqual(await task, 410)
        async with self.client.get(status_url) as response:
            self.assertEqual(response.status, 404)

        async def deleted():
            return not folder.exists() and not self.engine.deleting and not self.engine.lt.get_torrents()

        await wait_for(deleted)


if __name__ == "__main__":
    unittest.main()
