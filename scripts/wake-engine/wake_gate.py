"""Pure trigger logic for the wake engine (no third-party imports, unit-testable)."""

MIN_THRESHOLD = 0.45   # below this, "Jarvis" alone (~0.33) and "Hey Travis" (~0.28) start to fire
MAX_THRESHOLD = 0.95
DEFAULT_THRESHOLD = 0.60
REQUIRED_CONSECUTIVE_FRAMES = 2   # 2 x 80 ms frames in a row must score >= threshold
COOLDOWN_SECONDS = 2.5


def clamp_threshold(value, default=DEFAULT_THRESHOLD):
    try:
        v = float(value)
    except (TypeError, ValueError):
        return default
    if v != v:  # NaN
        return default
    return max(MIN_THRESHOLD, min(MAX_THRESHOLD, v))


class WakeGate:
    def __init__(self, threshold=DEFAULT_THRESHOLD, required_frames=REQUIRED_CONSECUTIVE_FRAMES, cooldown=COOLDOWN_SECONDS):
        self.threshold = clamp_threshold(threshold)
        self.required_frames = max(1, int(required_frames))
        self.cooldown = float(cooldown)
        self._streak = 0
        self._last_fire = None

    def set_threshold(self, value):
        self.threshold = clamp_threshold(value, self.threshold)
        return self.threshold

    def reset(self):
        self._streak = 0

    def update(self, score, now):
        """Feed one frame score. Returns True exactly when a wake should fire."""
        if self._last_fire is not None and now - self._last_fire < self.cooldown:
            self._streak = 0  # frames heard during cooldown never count toward the next wake
            return False
        if score >= self.threshold:
            self._streak += 1
        else:
            self._streak = 0
            return False
        if self._streak < self.required_frames:
            return False
        self._last_fire = now
        self._streak = 0
        return True
