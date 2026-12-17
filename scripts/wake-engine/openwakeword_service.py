#!/usr/bin/env python3
"""Local openWakeWord sidecar. Idle microphone samples never leave this process."""
import argparse
import base64
import json
import os
import queue
import sys
import threading
import time
from collections import deque
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from wake_gate import WakeGate


_emit_lock = threading.Lock()


def emit(event, **data):
    payload = json.dumps({"event": event, **data}, ensure_ascii=False)
    with _emit_lock:
        sys.stdout.write(payload + "\n")
        sys.stdout.flush()


def input_device_candidates(sd, requested=None):
    """Return usable input devices, preferring Windows' configured default.

    An explicit device choice is strict: it never silently switches to another mic.
    """
    devices = list(sd.query_devices())
    if requested is not None and str(requested).strip():
        target = str(requested).strip()
        matches = []
        try:
            index = int(target)
            if 0 <= index < len(devices):
                matches = [index]
        except ValueError:
            exact = [i for i, item in enumerate(devices)
                     if str(item.get("name", "")).casefold() == target.casefold()]
            matches = exact or [
                i for i, item in enumerate(devices)
                if target.casefold() in str(item.get("name", "")).casefold()
            ]
        if not matches:
            raise RuntimeError("The selected microphone device was not found.")
        if len(matches) > 1:
            raise RuntimeError("The selected microphone name matches multiple devices. Use its device index.")
        index = matches[0]
        if int(devices[index].get("max_input_channels", 0)) < 1:
            raise RuntimeError("The selected audio device has no microphone input.")
        return [(index, str(devices[index].get("name", f"Input {index}")))]

    try:
        default_input = int(sd.default.device[0])
    except (AttributeError, IndexError, TypeError, ValueError):
        default_input = -1

    ordered = []
    if 0 <= default_input < len(devices):
        ordered.append(default_input)
    ordered.extend(i for i, item in enumerate(devices)
                   if int(item.get("max_input_channels", 0)) > 0 and i not in ordered)
    return [
        (i, str(devices[i].get("name", f"Input {i}")))
        for i in ordered
        if int(devices[i].get("max_input_channels", 0)) > 0
    ]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", default="hey_jarvis")
    parser.add_argument("--threshold", type=float, default=0.60)
    parser.add_argument("--device", default=os.environ.get("JARVIS_WAKE_DEVICE"))
    parser.add_argument("--self-test", action="store_true")
    parser.add_argument("--list-devices", action="store_true")
    args = parser.parse_args()

    try:
        import numpy as np
        import sounddevice as sd
        from openwakeword.model import Model
        import openwakeword.utils

        if args.list_devices:
            devices = list(sd.query_devices())
            try:
                default_input = int(sd.default.device[0])
            except (AttributeError, IndexError, TypeError, ValueError):
                default_input = -1
            print(json.dumps({
                "defaultInput": default_input,
                "devices": [
                    {"index": i, "name": str(d.get("name", "")),
                     "maxInputChannels": int(d.get("max_input_channels", 0))}
                    for i, d in enumerate(devices)
                    if int(d.get("max_input_channels", 0)) > 0
                ]
            }, ensure_ascii=False), flush=True)
            return 0

        model_name = args.model
        model_path = Path.home() / "openwakeword"
        if not model_path.exists():
            openwakeword.utils.download_models()

        try:
            model = Model(wakeword_models=[model_name], inference_framework="onnx")
        except Exception:
            openwakeword.utils.download_models()
            model = Model(wakeword_models=[model_name], inference_framework="onnx")

        if args.self_test:
            frame = np.zeros(1280, dtype=np.int16)
            for _ in range(13):
                model.predict(frame)
            print("JARVIS wake model loaded and inference self-test passed (microphone not tested).")
            return 0

        gate = WakeGate(args.threshold)
        # Keep the PortAudio callback lightweight; inference runs on a worker.
        audio_frames = queue.Queue(maxsize=32)  # bounded to about 2.56 seconds
        state_lock = threading.Lock()
        preroll = deque(maxlen=26)  # about 2.08 seconds at 16 kHz / 1280-frame callback size
        stopped = threading.Event()
        paused = threading.Event()
        paused.clear()

        def read_commands():
            for line in sys.stdin:
                try:
                    msg = json.loads(line)
                    cmd = msg.get("command")
                    if cmd == "pause":
                        with state_lock:
                            paused.set()
                            gate.reset()
                            preroll.clear()
                            while True:
                                try:
                                    audio_frames.get_nowait()
                                except queue.Empty:
                                    break
                        emit("paused")
                    elif cmd == "resume":
                        with state_lock:
                            while True:
                                try:
                                    audio_frames.get_nowait()
                                except queue.Empty:
                                    break
                            paused.clear()
                        emit("resumed")
                    elif cmd == "set_threshold":
                        with state_lock:
                            value = gate.set_threshold(msg.get("threshold"))
                        emit("threshold", value=value)
                    elif cmd == "stop":
                        stopped.set()
                        break
                except Exception:
                    continue
            stopped.set()

        def process_audio_frames():
            while not stopped.is_set():
                try:
                    pcm = audio_frames.get(timeout=0.2)
                except queue.Empty:
                    continue
                if paused.is_set() or stopped.is_set():
                    continue
                try:
                    scores = model.predict(pcm)
                    score = float(scores.get(model_name, 0.0))
                except Exception as exc:
                    emit("error", code="WAKE_INFERENCE_FAILED", message=str(exc))
                    stopped.set()
                    break
                wake_payload = None
                with state_lock:
                    if paused.is_set() or stopped.is_set():
                        continue
                    preroll.append(pcm.copy())
                    if gate.update(score, time.monotonic()):
                        buffered = np.concatenate(tuple(preroll)) if preroll else pcm
                        audio_base64 = base64.b64encode(buffered.astype('<i2', copy=False).tobytes()).decode('ascii')
                        wake_payload = {
                            "score": round(score, 3),
                            "model": model_name,
                            "audioBase64": audio_base64,
                            "sampleRate": 16000,
                            "channels": 1,
                            "durationMs": round(len(buffered) * 1000 / 16000),
                        }
                        preroll.clear()
                if wake_payload:
                    emit("wake", **wake_payload)

        def audio_callback(indata, frames, timing, status):
            if status:
                emit("audio_status", message=str(status))
            if paused.is_set() or stopped.is_set():
                return
            pcm = np.asarray(indata[:, 0] * 32767, dtype=np.int16)
            with state_lock:
                if paused.is_set() or stopped.is_set():
                    return
                try:
                    audio_frames.put_nowait(pcm.copy())
                except queue.Full:
                    # Drop the oldest stale block and keep the most recent audio.
                    try:
                        audio_frames.get_nowait()
                    except queue.Empty:
                        pass
                    try:
                        audio_frames.put_nowait(pcm.copy())
                    except queue.Full:
                        pass
                preroll.clear()

        threading.Thread(target=read_commands, daemon=True).start()
        threading.Thread(target=process_audio_frames, name="wake-inference", daemon=True).start()

        try:
            candidates = input_device_candidates(sd, args.device)
        except Exception as exc:
            emit("error", code="MICROPHONE_DEVICE_INVALID", message=str(exc))
            return 4

        if not candidates:
            emit("error", code="MICROPHONE_NO_DEVICE",
                 message="Windows did not report an available microphone input. Connect or enable a microphone, then restart JARVIS.")
            return 4

        failures = []
        for device_index, device_name in candidates:
            try:
                # The ready event is deliberately emitted only after PortAudio has
                # successfully opened the chosen microphone stream.
                with sd.InputStream(
                    device=device_index,
                    samplerate=16000,
                    channels=1,
                    dtype="float32",
                    blocksize=1280,
                    callback=audio_callback,
                ):
                    emit(
                        "ready",
                        model=model_name,
                        threshold=gate.threshold,
                        local=True,
                        microphoneOpen=True,
                        deviceIndex=device_index,
                        deviceName=device_name,
                    )
                    while not stopped.wait(0.2):
                        pass
                return 0
            except Exception as exc:
                failures.append(f"{device_name} (device {device_index}): {exc}")

        detail = " | ".join(failures[-4:])
        emit(
            "error",
            code="MICROPHONE_OPEN_FAILED",
            message="JARVIS could not open an input microphone at 16 kHz. "
                    "Check Windows microphone privacy permissions and the input device. "
                    + detail,
        )
        return 4
    except Exception as exc:
        emit("error", code="WAKE_ENGINE_FAILED", message=str(exc))
        return 5


if __name__ == "__main__":
    raise SystemExit(main())
