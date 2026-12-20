"""Prepare a local video and WebVTT sidecars for Frame. Runs offline."""

from __future__ import annotations

import argparse
import json
import math
import os
import resource
import signal
import shutil
import subprocess
import tempfile
from pathlib import Path

MIB = 1024**2
INPUT_FORMATS = {
    ".mp4": "mov", ".m4v": "mov", ".mov": "mov",
    ".mkv": "matroska", ".webm": "matroska",
}
SUBTITLE_FORMATS = {".srt": "srt", ".vtt": "webvtt", ".ass": "ass", ".ssa": "ass"}
TEXT_CODECS = {"webvtt", "subrip", "ass", "ssa", "mov_text", "text"}


class PrepareError(Exception):
    pass


def local_file(value: Path, formats: dict[str, str]) -> tuple[Path, str]:
    if "://" in str(value):
        raise PrepareError("Укажите путь к локальному файлу.")
    try:
        path = value.expanduser().resolve(strict=True)
    except OSError as error:
        raise PrepareError(f"Файл недоступен: {value.name}") from error
    file_format = formats.get(path.suffix.lower())
    if not path.is_file() or not file_format:
        raise PrepareError(f"Неподдерживаемый локальный файл: {value.name}")
    return path, file_format


def execute(args: list[str], timeout: int, limit: int | None = None) -> bytes:
    def use_limit():
        resource.setrlimit(resource.RLIMIT_FSIZE, (limit, limit))

    try:
        process = subprocess.run(
            args, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
            check=True, timeout=timeout, preexec_fn=use_limit if limit is not None else None,
        )
    except FileNotFoundError as error:
        raise PrepareError("Установите ffmpeg и ffprobe.") from error
    except subprocess.TimeoutExpired as error:
        raise PrepareError("Превышено время обработки. Можно повысить --timeout.") from error
    except subprocess.CalledProcessError as error:
        detail = error.stderr.decode(errors="replace").strip().splitlines()[-1:]
        if error.returncode == -signal.SIGXFSZ:
            detail = ["превышен лимит выходных данных"]
        raise PrepareError(f"{args[0]} завершился с ошибкой" + (f" ({detail[0]})" if detail else "")) from error
    return process.stdout


def input_options(path: Path, format_name: str) -> list[str]:
    args = ["-protocol_whitelist", "file", "-f", format_name]
    if format_name == "mov":
        args += ["-enable_drefs", "0", "-use_absolute_path", "0"]
    return [*args, "-i", str(path)]


def probe(path: Path, format_name: str, timeout: int) -> dict:
    return json.loads(execute([
        "ffprobe", "-v", "error", "-of", "json",
        "-show_entries", "format=duration:stream=index,codec_type,codec_name,pix_fmt:stream_disposition=attached_pic:stream_tags=language",
        *input_options(path, format_name),
    ], min(45, timeout)))


def duration(result: dict) -> float:
    try:
        seconds = float(result["format"]["duration"])
    except (KeyError, ValueError, TypeError) as error:
        raise PrepareError("Не удалось определить длительность видео.") from error
    if not math.isfinite(seconds) or seconds <= 0:
        raise PrepareError("Не удалось определить длительность видео.")
    return seconds


def has_faststart(path: Path) -> bool:
    length = path.stat().st_size
    with path.open("rb") as source:
        while source.tell() + 8 <= length:
            start = source.tell()
            header = source.read(8)
            atom_size = int.from_bytes(header[:4], "big")
            header_size = 8
            if atom_size == 1:
                atom_size = int.from_bytes(source.read(8), "big")
                header_size = 16
            elif atom_size == 0:
                atom_size = length - start
            if atom_size < header_size or start + atom_size > length:
                return False
            if header[4:] in {b"moov", b"mdat"}:
                return header[4:] == b"moov"
            source.seek(start + atom_size)
    return False


def action_for(path: Path, streams: list[dict], allow_transcode: bool) -> tuple[str, str, list[str]]:
    video = next((stream for stream in streams if stream.get("codec_type") == "video"
                  and not stream.get("disposition", {}).get("attached_pic")), None)
    if video is None:
        raise PrepareError("В файле нет видео.")
    audio = [stream for stream in streams if stream.get("codec_type") == "audio"]
    args = ["-map", f"0:{video['index']}"]
    for track in audio:
        args += ["-map", f"0:{track['index']}"]

    video_codec = video.get("codec_name")
    pixel_format = video.get("pix_fmt")
    if video_codec in {"vp8", "vp9"} and pixel_format == "yuv420p":
        with path.open("rb") as source:
            container_ok = path.suffix.lower() == ".webm" and b"\x42\x82\x84webm" in source.read(1024)
        container = "webm"
        compatible_audio = {"opus", "vorbis"}
        encoder = "libopus"
    else:
        container_ok = path.suffix.lower() in {".mp4", ".m4v"} and has_faststart(path)
        container = "mp4"
        compatible_audio = {"aac"}
        encoder = "aac"

    video_ok = (video_codec == "h264" and pixel_format == "yuv420p") or container == "webm"
    audio_ok = all(track.get("codec_name") in compatible_audio for track in audio)
    if not video_ok:
        if not allow_transcode:
            raise PrepareError("Видеодорожка требует перекодирования. Запустите с --allow-transcode.")
        args += ["-c:v", "libx264", "-preset", "medium", "-crf", "21", "-vf",
                 "pad=ceil(iw/2)*2:ceil(ih/2)*2", "-pix_fmt", "yuv420p", "-threads:v", "2"]
        action = "video-transcode"
    elif audio_ok and container_ok and len(streams) == 1 + len(audio):
        return "direct-play", container, []
    else:
        args += ["-c:v", "copy"]
        action = "remux" if audio_ok else "audio-transcode"

    for index, track in enumerate(audio):
        if track.get("codec_name") in compatible_audio:
            args += [f"-c:a:{index}", "copy"]
        else:
            args += [f"-c:a:{index}", encoder, f"-b:a:{index}", "160k"]
    if container == "mp4":
        args += ["-movflags", "+faststart"]
    return action, container, args


def ffmpeg(source: Path, format_name: str, args: list[str], target: Path, timeout: int, limit: int):
    if limit <= 0:
        raise PrepareError("Исчерпан лимит выходных данных.")
    execute([
        "ffmpeg", "-hide_banner", "-nostdin", "-v", "error", "-xerror", "-n",
        "-threads", "2", *input_options(source, format_name), *args, str(target),
    ], timeout, limit)
    if target.stat().st_size == 0 or target.stat().st_size > limit:
        raise PrepareError("Пустой выходной файл или превышен лимит выходных данных.")


def copy_bounded(source: Path, target: Path, limit: int):
    if source.stat().st_size > limit:
        raise PrepareError("Исходное видео превышает лимит выходных данных.")
    with source.open("rb") as original, target.open("xb") as prepared:
        while True:
            data = original.read(min(2 * MIB, limit + 1))
            if not data:
                return
            if len(data) > limit:
                raise PrepareError("Исходное видео превышает лимит выходных данных.")
            prepared.write(data)
            limit -= len(data)


def prepare(
    input_path: Path, output_dir: Path, allow_transcode: bool = False,
    max_bytes: int = 8192 * MIB, subtitles: tuple[Path, ...] = (), timeout: int = 1800,
) -> dict:
    source, format_name = local_file(input_path, INPUT_FORMATS)
    additional = [local_file(path, SUBTITLE_FORMATS) for path in subtitles]
    if len(additional) > 16:
        raise PrepareError("Можно добавить до 16 внешних файлов субтитров.")
    destination = output_dir.expanduser()
    if os.path.lexists(destination):
        raise PrepareError("Выберите новый каталог для результата.")
    parent = destination.parent.resolve(strict=True)
    destination = parent / destination.name
    result = probe(source, format_name, timeout)
    input_duration = duration(result)
    streams = result.get("streams", [])
    if len(streams) > 32:
        raise PrepareError("В исходном файле больше 32 дорожек.")
    action, container, ffmpeg_args = action_for(source, streams, allow_transcode)
    limit = min(max_bytes, shutil.disk_usage(parent).free - 64 * MIB)
    if limit < MIB:
        raise PrepareError("Недостаточно места для подготовки.")

    with tempfile.TemporaryDirectory(prefix="frame-prepare-", dir=parent) as directory:
        stage = Path(directory)
        video = stage / f"video.{container}"
        if action == "direct-play":
            copy_bounded(source, video, limit)
        else:
            ffmpeg(source, format_name, ffmpeg_args, video, timeout, limit)
        verification = probe(video, "mov" if container == "mp4" else "matroska", timeout)
        output_duration = duration(verification)
        if abs(input_duration - output_duration) > 1:
            raise PrepareError("Длительность результата отличается от исходной более чем на секунду.")
        # The staged directory and final result share a filesystem. Leave room for
        # the JSON and each next track, including the muxer's final writes.
        remaining = limit - video.stat().st_size
        tracks = []
        warnings = []
        subtitle_inputs = []
        for stream in streams:
            if stream.get("codec_type") != "subtitle":
                continue
            if stream.get("codec_name") not in TEXT_CODECS:
                warnings.append(f"Субтитры дорожки {stream['index']} требуют распознавания или подготовки отдельно.")
                continue
            tags = stream.get("tags", {})
            subtitle_inputs.append((source, format_name, f"0:{stream['index']}", tags.get("language", "und")))
        subtitle_inputs.extend((path, fmt, "0:s:0", "und") for path, fmt in additional)
        for index, (path, fmt, mapping, language) in enumerate(subtitle_inputs, 1):
            track = stage / f"subtitles-{index:02}.vtt"
            ffmpeg(path, fmt, ["-map", mapping, "-c:s", "webvtt"], track, timeout, min(remaining, 16 * MIB))
            if not track.read_bytes().startswith(b"WEBVTT"):
                raise PrepareError("Некорректный вывод WebVTT.")
            remaining -= track.stat().st_size
            tracks.append({"src": track.name, "srcLang": language, "kind": "subtitles", "label": f"Субтитры {index}"})

        manifest = {
            "action": action, "durationSeconds": output_duration,
            "video": {"src": video.name, "type": f"video/{container}"},
            "tracks": tracks, "warnings": warnings,
        }
        payload = json.dumps(manifest, ensure_ascii=False, indent=2).encode() + b"\n"
        if len(payload) > remaining:
            raise PrepareError("Исчерпан лимит выходных данных.")
        (stage / "manifest.json").write_bytes(payload)
        stage.chmod(0o755)
        destination.mkdir(mode=0o755)
        try:
            stage.rename(destination)
        except OSError:
            destination.rmdir()
            raise
    return manifest


def main():
    parser = argparse.ArgumentParser(description="Подготовить локальный видеофайл для Frame.")
    parser.add_argument("input", type=Path)
    parser.add_argument("new_output_dir", type=Path)
    parser.add_argument("--allow-transcode", action="store_true", help="Разрешить перекодирование видеодорожки")
    parser.add_argument("--subtitle", action="append", type=Path, default=[], help="Путь к внешнему SRT, ASS или WebVTT")
    parser.add_argument("--max-output-mib", type=int, default=8192)
    parser.add_argument("--timeout", type=int, default=1800, help="Предельное время одной операции FFmpeg в секундах")
    args = parser.parse_args()
    if not 1 <= args.max_output_mib <= 131072 or not 1 <= args.timeout <= 86400:
        parser.error("Допустимы лимит от 1 до 131072 МиБ и таймаут от 1 до 86400 с.")
    try:
        result = prepare(
            args.input, args.new_output_dir, args.allow_transcode, args.max_output_mib * MIB,
            tuple(args.subtitle), args.timeout,
        )
    except (PrepareError, OSError) as error:
        parser.exit(1, f"{error}\n")
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
