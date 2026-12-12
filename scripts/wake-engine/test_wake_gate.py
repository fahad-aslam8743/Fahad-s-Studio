import unittest
from wake_gate import WakeGate, clamp_threshold, MIN_THRESHOLD, MAX_THRESHOLD


class WakeGateTests(unittest.TestCase):
    def test_threshold_is_clamped_to_safe_range(self):
        self.assertEqual(clamp_threshold(0.05), MIN_THRESHOLD)
        self.assertEqual(clamp_threshold(0.30), MIN_THRESHOLD)
        self.assertEqual(clamp_threshold(5), MAX_THRESHOLD)
        self.assertEqual(clamp_threshold("abc"), 0.60)
        self.assertEqual(clamp_threshold(float("nan")), 0.60)

    def test_single_high_frame_never_fires(self):
        g = WakeGate(threshold=0.5)
        self.assertFalse(g.update(0.99, 10.0))

    def test_two_consecutive_frames_fire(self):
        g = WakeGate(threshold=0.5)
        self.assertFalse(g.update(0.6, 10.0))
        self.assertTrue(g.update(0.6, 10.08))

    def test_dip_resets_streak(self):
        g = WakeGate(threshold=0.5)
        g.update(0.9, 1.0)
        g.update(0.1, 1.08)
        self.assertFalse(g.update(0.9, 1.16))

    def test_near_misses_do_not_fire_at_default_or_loud_slider(self):
        for t in (0.60, 0.45, 0.30, 0.10):   # 0.30/0.10 are clamped up to 0.45
            g = WakeGate(threshold=t)
            for i, s in enumerate([0.33, 0.33, 0.33, 0.28, 0.28, 0.28]):
                self.assertFalse(g.update(s, i * 0.08), f"fired on near-miss at threshold {t}")

    def test_cooldown_blocks_retrigger(self):
        g = WakeGate(threshold=0.5)
        g.update(0.9, 0.0); self.assertTrue(g.update(0.9, 0.08))
        g.update(0.9, 0.16); self.assertFalse(g.update(0.9, 0.24))
        g.update(0.9, 3.0); self.assertTrue(g.update(0.9, 3.08))

    def test_set_threshold_clamps_live(self):
        g = WakeGate(threshold=0.6)
        self.assertEqual(g.set_threshold(0.1), MIN_THRESHOLD)


if __name__ == "__main__":
    unittest.main()
