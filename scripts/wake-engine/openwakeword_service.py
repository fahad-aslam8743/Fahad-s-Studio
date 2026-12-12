#!/usr/bin/env python3
"""Local-only JARVIS wake-word service. Audio is processed in-process; only events go to stdout."""
import argparse
import json
import os
import sys
import threading
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from wake_gate import WakeGate, clamp_threshold, DEFAULT_THRESHOLD  # noqa: E402


def emit(event, **fields):
    print(json.dumps({"event": event, **fields}), flush=True)


def load_model(model_name):
    """Load the model; if the pip package shipped without model files, download them once and retry."""
    from openwakeword.model import Model
    try:
        return Model(wakeword_models=[model_name], inference_framework="onnx")
    except Exception as first_error:
        emit("status", message="Wake model files missing; downloading them once (needs internet)...")
        try:
            import openwakeword.utils
            openwakeword.utils.download_models()
        except Exception as dl_error:
            raise RuntimeError(f"model download failed: {dl_error} (original error: {first_error})")
        return Model(wakeword_models=[model_name], inference_framework="onnx")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--threshold", type=float, default=DEFAULT_THRESHOLD)
    parser.add_argument("--model", default="hey_jarvis")
    parser.add_argument("--self-test", action="store_true", help="Load the model, run 1 s of silence through it, exit 0 on success")
    args = parser.parse_args()

    try:
        import numpy as np
        import sounddevice as sd
    except Exception as exc:
        emit("error", message=f"Local wake engine dependencies are missing: {exc}", code="DEPENDENCIES_MISSING")
        return 2

    try:
        model = load_model(args.model)
    except Exception as exc:
        emit("error", message=f"Could not load the '{args.model}' wake model: {exc}", code="MODEL_LOAD_FAILED")
        return 3

    if args.self_test:
        try:
            for _ in range(13):
                model.predict(np.zeros(1280, dtype=np.int16))
        except Exception as exc:
            emit("error", message=f"Wake model self-test failed: {exc}", code="SELF_TEST_FAILED")
            return 5
        emit("ready", model=args.model, local=True, selfTest=True)
        return 0

    paused = threading.Event()
    stopped = threading.Event()
    model_lock = threading.Lock()
    gate = WakeGate(threshold=args.threshold)
    emit("ready", model=args.model, local=True, threshold=gate.threshold)

    def read_commands():
        for line in sys.stdin:
            try:
                payload = json.loads(line)
                command = payload.get("command")
            except Exception:
                continue
            if command == "pause":
                paused.set()
                emit("paused")
            elif command == "resume":
                with model_lock:
                    model.reset()
                    gate.reset()
                paused.clear()
                emit("resumed")
            elif command == "set_threshold":
                emit("threshold", value=gate.set_threshold(payload.get("threshold")))
            elif command == "stop":
                stopped.set()
                return
        # stdin closed => parent (Electron) is gone; do not linger holding the microphone
        stopped.set()

    threading.Thread(target=read_commands, daemon=True).start()

    def audio_callback(indata, frames, time_info, status):
        if stopped.is_set() or paused.is_set():
            return
        try:
            # openWakeWord expects mono 16 kHz signed 16-bit PCM, 80 ms frames.
            pcm = (np.clip(indata[:, 0], -1.0, 1.0) * 32767).astype(np.int16)
            with model_lock:
                prediction = model.predict(pcm)
                score = float(prediction.get(args.model, 0.0))
                fire = gate.update(score, time.monotonic())
            if fire:
                emit("wake", phrase="Hey Jarvis", score=round(score, 4))
        except Exception as exc:
            emit("error", message=f"Wake inference failed: {exc}", code="INFERENCE_FAILED")

    try:
        with sd.InputStream(samplerate=16000, channels=1, dtype="float32", blocksize=1280, callback=audio_callback):
            while not stopped.wait(0.2):
                pass
    except Exception as exc:
        emit("error", message=f"Could not open the microphone: {exc}", code="MICROPHONE_FAILED")
        return 4
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
