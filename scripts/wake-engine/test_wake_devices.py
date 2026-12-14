import unittest
from types import SimpleNamespace

from openwakeword_service import input_device_candidates


class FakeSoundDevice:
    def __init__(self, devices, default_input=0):
        self._devices = devices
        self.default = SimpleNamespace(device=(default_input, -1))

    def query_devices(self):
        return self._devices


class WakeDeviceSelectionTests(unittest.TestCase):
    def setUp(self):
        self.devices = [
            {"name": "Speakers", "max_input_channels": 0},
            {"name": "USB Headset Microphone", "max_input_channels": 1},
            {"name": "Webcam Microphone", "max_input_channels": 2},
        ]

    def test_default_input_is_first_and_other_inputs_are_fallbacks(self):
        sd = FakeSoundDevice(self.devices, default_input=2)
        self.assertEqual(
            input_device_candidates(sd),
            [(2, "Webcam Microphone"), (1, "USB Headset Microphone")],
        )

    def test_explicit_device_index_is_strict(self):
        sd = FakeSoundDevice(self.devices, default_input=2)
        self.assertEqual(input_device_candidates(sd, "1"), [(1, "USB Headset Microphone")])

    def test_explicit_device_name_is_resolved(self):
        sd = FakeSoundDevice(self.devices, default_input=2)
        self.assertEqual(
            input_device_candidates(sd, "USB Headset"),
            [(1, "USB Headset Microphone")],
        )

    def test_explicit_output_only_device_is_rejected(self):
        sd = FakeSoundDevice(self.devices, default_input=2)
        with self.assertRaisesRegex(RuntimeError, "no microphone input"):
            input_device_candidates(sd, "0")

    def test_ambiguous_device_name_is_rejected(self):
        devices = [
            {"name": "USB Headset Mic", "max_input_channels": 1},
            {"name": "USB Headset Microphone 2", "max_input_channels": 1},
        ]
        sd = FakeSoundDevice(devices, default_input=0)
        with self.assertRaisesRegex(RuntimeError, "multiple devices"):
            input_device_candidates(sd, "USB Headset")

    def test_no_input_devices_returns_empty_list(self):
        sd = FakeSoundDevice(
            [{"name": "Speakers", "max_input_channels": 0}],
            default_input=0,
        )
        self.assertEqual(input_device_candidates(sd), [])


if __name__ == "__main__":
    unittest.main()
