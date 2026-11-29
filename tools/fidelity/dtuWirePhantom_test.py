"""Pruebas del banco DTU. Ejecutar con Python, NumPy y SciPy."""
import unittest

import numpy as np

from dtuWirePhantom import paired_spacings, peak_in_region, pulse_echo, width_at_half_amplitude, wire_spacings


class WirePhantomTest(unittest.TestCase):
    def test_speed_changes_the_entire_pulse_echo_path(self):
        c = 1491.0
        rate = 17.5e6
        depth_mm = np.arange(50.0, 125.0, 0.025)
        time_s = np.arange(3900) / rate
        programmed_delay_s = 1.37e-6
        origins_mm = np.array([-8.0, 0.0, 8.0])
        receive_mm = np.hypot(depth_mm[:, None], origins_mm)
        weights = np.ones_like(receive_mm)
        observations = []
        for true_depth in (70.0, 110.0):
            time_of_echo = (true_depth + np.hypot(true_depth, origins_mm)) / (1000 * c) + programmed_delay_s
            signal = np.exp(-0.5 * ((time_s[:, None] - time_of_echo) / 0.2e-6) ** 2).astype(complex)
            positions = []
            for assumed_speed in (c, 1540.0):
                echo = pulse_echo(signal, depth_mm, receive_mm, weights, programmed_delay_s, rate, assumed_speed)
                positions.append(depth_mm[np.argmax(echo)])
            self.assertAlmostEqual(positions[0], true_depth, delta=0.026)
            self.assertAlmostEqual(positions[1], true_depth * 1540 / c, delta=0.12)
            observations.append(positions)
        self.assertAlmostEqual(observations[1][0] - observations[0][0], 40.0, delta=0.026)
        self.assertGreater(observations[1][1] - observations[0][1], 41.2)

    def test_half_amplitude_crossings_and_truncation(self):
        position = np.arange(-3.0, 4.0)
        envelope = np.array([0.0, 0.1, 0.6, 1.0, 0.6, 0.1, 0.0])
        self.assertAlmostEqual(width_at_half_amplitude(position, envelope, 3), 2.4)
        self.assertIsNone(width_at_half_amplitude(position[2:], envelope[2:], 1))

    def test_cropped_region_reports_a_missing_wire(self):
        axes = np.arange(-5.0, 6.0)
        x, z = np.meshgrid(axes, axes, indexing="ij")
        grid = np.ones_like(x)
        self.assertIsNone(peak_in_region(grid, x, z, 0.0, 0.0, 3.5))
        grid[5, 5] = 9.0
        self.assertEqual(peak_in_region(grid, x, z, 0.0, 0.0, 3.5), (5, 5))
        grid[5, 5] = 1.0
        grid[8, 5] = 9.0  # Pico en el borde de la región, sin espacio para identificarlo.
        self.assertIsNone(peak_in_region(grid, x, z, 0.0, 0.0, 3.5))

    def test_spacings_do_not_bridge_a_missing_wire(self):
        def wire(x, z, depth, width=True):
            return {"xMm": x, "zMm": z, "axialFwhmMm": 0.6 if width else None, "lateralFwhmMm": 1.8, "radiusMm": depth}

        wires = {(0, 0): wire(0, 0, 1), (0, 1): wire(0, 10, 11), (0, 3): wire(0, 31, 32), (1, 0): wire(10, 0, 4)}
        distances = wire_spacings(wires)
        self.assertEqual(distances, {"axial": {(0, 0): 10.0}, "lateral": {(0, 0): 10.0}})

    def test_speed_comparison_uses_common_pairs_outside_the_registration(self):
        def wire(x, z):
            return {"xMm": x, "zMm": z}

        nominal = {
            (0, 0): wire(0, 0), (1, 0): wire(10.5, 0), (2, 0): wire(21.5, 0),
            (0, 1): wire(0, 10.4), (1, 1): wire(10.5, 10.4),
        }
        physical = {
            (0, 0): wire(0, 0), (1, 0): wire(10.1, 0),
            (0, 1): wire(0, 10.05), (1, 1): wire(10.1, 10.05),
        }
        comparisons = paired_spacings({"nominalHann": nominal, "phantomHann": physical}, {(1, 1)})
        self.assertEqual([comparisons[key]["count"] for key in ("axial", "lateral")], [1, 1])
        self.assertAlmostEqual(comparisons["axial"]["nominalHannMedianErrorMm"], 0.4)
        self.assertAlmostEqual(comparisons["axial"]["phantomHannMedianErrorMm"], 0.05)


if __name__ == "__main__":
    unittest.main()
