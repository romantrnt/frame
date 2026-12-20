import json
import shutil
import tempfile
import unittest
from pathlib import Path

from prepare import MIB, PrepareError, execute, prepare, probe


@unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "FFmpeg required")
class PrepareTests(unittest.TestCase):
    def setUp(self):
        self.workspace = tempfile.TemporaryDirectory()
        self.addCleanup(self.workspace.cleanup)
        self.root = Path(self.workspace.name)

    def media(self, filename, video_codec="libx264", audio_codec="aac", faststart=False):
        path = self.root / filename
        execute([
            "ffmpeg", "-hide_banner", "-nostdin", "-v", "error",
            "-f", "lavfi", "-i", "testsrc2=size=128x96:rate=15",
            "-f", "lavfi", "-i", "sine=frequency=440",
            "-t", "1.5", "-c:v", video_codec, "-pix_fmt", "yuv420p", "-threads", "2",
            "-c:a", audio_codec, *(["-movflags", "+faststart"] if faststart else []), str(path),
        ], 25)
        return path

    def test_direct_copy_and_webvtt(self):
        source = self.media("start.mp4", faststart=True)
        subtitle = self.root / "test.srt"
        subtitle.write_text("1\n00:00:00,200 --> 00:00:01,200\nКадр\n", encoding="utf-8")
        output = self.root / "out"
        result = prepare(source, output, subtitles=(subtitle,))
        self.assertEqual(result["action"], "direct-play")
        self.assertEqual((output / "video.mp4").read_bytes(), source.read_bytes())
        track = (output / result["tracks"][0]["src"]).read_text(encoding="utf-8")
        self.assertIn("WEBVTT", track)
        self.assertIn("Кадр", track)
        self.assertEqual(json.loads((output / "manifest.json").read_text()), result)

    def test_mkv_remux_and_ac3_audio_transcode(self):
        for codec, expected in (("aac", "remux"), ("ac3", "audio-transcode")):
            with self.subTest(codec=codec):
                source = self.media(f"{codec}.mkv", audio_codec=codec)
                output = self.root / f"out-{codec}"
                self.assertEqual(prepare(source, output)["action"], expected)
                actual = probe(output / "video.mp4", "mov", 15)["streams"]
                self.assertEqual([stream["codec_name"] for stream in actual], ["h264", "aac"])

    def test_video_transcode_requires_explicit_flag(self):
        source = self.media("video.mkv", video_codec="ffv1")
        output = self.root / "out"
        with self.assertRaisesRegex(PrepareError, "allow-transcode"):
            prepare(source, output)
        self.assertFalse(output.exists())
        self.assertEqual(prepare(source, output, allow_transcode=True)["action"], "video-transcode")
        self.assertEqual(probe(output / "video.mp4", "mov", 15)["streams"][0]["codec_name"], "h264")

    def test_existing_directory_playlist_and_size_unchanged(self):
        source = self.media("video.mp4", faststart=True)
        output = self.root / "out"
        output.mkdir()
        retained = output / "keep"
        retained.touch()
        with self.assertRaisesRegex(PrepareError, "новый каталог"):
            prepare(source, output)
        self.assertTrue(retained.is_file())

        local_playlist = self.root / "playlist.m3u8"
        local_playlist.write_text("#EXTM3U\n#EXTINF:1,\nhttps://example.invalid/media.ts\n")
        with self.assertRaises(PrepareError):
            prepare(local_playlist, self.root / "playlist")
        with self.assertRaisesRegex(PrepareError, "Недостаточно"):
            prepare(source, self.root / "small", max_bytes=128)
        self.assertFalse((self.root / "small").exists())
        self.assertFalse(list(self.root.glob("frame-prepare-*")))

    def test_webm_direct_play_and_muxer_output_limit(self):
        webm = self.media("video.webm", video_codec="libvpx", audio_codec="libopus")
        self.assertEqual(prepare(webm, self.root / "ready")["action"], "direct-play")
        large = self.root / "large.mkv"
        execute([
            "ffmpeg", "-hide_banner", "-nostdin", "-v", "error",
            "-f", "lavfi", "-i", "testsrc2=size=640x360:rate=20",
            "-t", "8", "-c:v", "libx264", "-preset", "ultrafast", "-threads", "2", str(large),
        ], 25)
        self.assertGreater(large.stat().st_size, MIB)
        output = self.root / "limited"
        with self.assertRaises(PrepareError):
            prepare(large, output, max_bytes=MIB)
        self.assertFalse(output.exists())
        self.assertFalse(list(self.root.glob("frame-prepare-*")))

    def test_mp4_moov_relocation(self):
        source = self.media("tail.mp4")
        output = self.root / "out"
        self.assertEqual(prepare(source, output)["action"], "remux")
        self.assertEqual(prepare(output / "video.mp4", self.root / "next")["action"], "direct-play")


if __name__ == "__main__":
    unittest.main()
