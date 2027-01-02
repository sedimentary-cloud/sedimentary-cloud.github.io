"""Regression tests for the tracked Nacreous Clouds Mie LUT generator."""

from __future__ import annotations

import base64
import contextlib
import io
import json
import math
import sys
import unittest
from dataclasses import replace
from pathlib import Path

import numpy as np


ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))

import build_nacreous_lut as lut  # noqa: E402


class MiePhysicsTests(unittest.TestCase):
    """Check the Mie kernel before any textures are generated."""

    def test_known_ice_benchmark(self) -> None:
        """A validated ice sphere has the expected Q_ext and Q_sca."""
        theta = lut.angular_grid(lut.DEFAULT_GRID)
        sample = lut.mie_single(1.0, 400.0, 1.31, np.cos(theta))
        self.assertAlmostEqual(sample.q_ext, 2.5415783018941687, places=10)
        self.assertAlmostEqual(sample.q_sca, 2.5415783018941682, places=10)

    def test_nonabsorbing_efficiencies_agree(self) -> None:
        """With a real refractive index, absorption is numerically zero."""
        theta = lut.angular_grid(lut.DEFAULT_GRID)
        cos_theta = np.cos(theta)
        for radius_um, wavelength_nm in ((0.05, 550.0), (1.0, 400.0), (10.0, 700.0)):
            sample = lut.mie_single(
                radius_um, wavelength_nm, 1.31, cos_theta
            )
            self.assertGreater(sample.q_ext, 0.0)
            self.assertTrue(
                math.isclose(sample.q_ext, sample.q_sca, rel_tol=1e-10),
                msg=f"non-absorbing sphere has Q_ext={sample.q_ext}, Q_sca={sample.q_sca}",
            )

    def test_normalized_phase_integrates_to_one(self) -> None:
        """The forward-dense 320-angle grid resolves the normalized phase."""
        theta = lut.angular_grid(lut.DEFAULT_GRID)
        cos_theta = np.cos(theta)
        sin_theta = np.sin(theta)
        for radius_um, wavelength_nm in (
            (0.05, 550.0),
            (1.0, 400.0),
            (5.0, 700.0),
            (10.0, 400.0),
        ):
            sample = lut.mie_single(
                radius_um, wavelength_nm, 1.31, cos_theta
            )
            phase = sample.dsigma_um2_per_sr / (
                math.pi * radius_um * radius_um * sample.q_sca
            )
            integral = 2.0 * math.pi * np.trapz(
                phase * sin_theta, theta
            )
            self.assertAlmostEqual(integral, 1.0, delta=2.0e-3)

    def test_extinction_grid_is_forward_dense(self) -> None:
        """The angular grid is monotone and denser near forward scattering."""
        theta = lut.angular_grid(lut.DEFAULT_GRID)
        self.assertEqual(theta.size, 320)
        self.assertEqual(theta[0], 0.0)
        self.assertAlmostEqual(theta[-1], math.pi)
        self.assertTrue(np.all(np.diff(theta) > 0.0))
        uniform = np.linspace(0.0, math.pi, theta.size)
        forward_limit = math.radians(5.0)
        self.assertGreater(
            int(np.count_nonzero(theta <= forward_limit)),
            int(np.count_nonzero(uniform <= forward_limit)),
        )


class QuadratureAndSchemaTests(unittest.TestCase):
    """Check size-distribution sampling and the page-compatible encoding."""

    def test_lognormal_weights_are_normalized(self) -> None:
        """Every distribution uses a normalized, non-negative weight vector."""
        quadrature = lut.build_quadrature(lut.DEFAULT_GRID)
        self.assertEqual(quadrature.weights.shape, (44 * 11, quadrature.radii_um.size))
        self.assertTrue(np.all(np.isfinite(quadrature.weights)))
        self.assertTrue(np.all(quadrature.weights >= 0.0))
        np.testing.assert_allclose(
            quadrature.weights.sum(axis=1), 1.0, rtol=0.0, atol=1e-12
        )

    def test_narrow_distribution_includes_exact_median(self) -> None:
        """The narrowest sigma row has its exact lognormal median as a node."""
        grid = lut.DEFAULT_GRID
        quadrature = lut.build_quadrature(grid)
        sigma_g = grid.sigma_g_min
        median_radius = grid.effective_radius_min_um / math.exp(
            2.5 * math.log(sigma_g) ** 2
        )
        nearest = int(np.argmin(np.abs(quadrature.radii_um - median_radius)))
        self.assertAlmostEqual(
            quadrature.radii_um[nearest], median_radius, places=14
        )
        weights = quadrature.weights[0]
        self.assertGreater(weights[nearest], 0.5)

    def test_spectral_weights_match_page_convention(self) -> None:
        """XYZ weights have unit Y and RGB is the D65 linear transform."""
        bands = lut.build_spectral_weights()
        self.assertEqual(bands.wavelengths_nm, (400.0, 450.0, 500.0, 550.0, 600.0, 650.0, 700.0))
        self.assertAlmostEqual(float(bands.xyz_weights[:, 1].sum()), 1.0)
        np.testing.assert_allclose(
            bands.rgb_weights,
            bands.xyz_weights @ lut.XYZ_TO_LINEAR_SRGB.T,
            rtol=0.0,
            atol=1e-15,
        )

    def test_reduced_build_round_trips_through_compatible_schema(self) -> None:
        """A small build decodes with the exact texture layout used by WebGL."""
        grid = replace(
            lut.DEFAULT_GRID,
            theta_count=32,
            effective_radius_count=2,
            sigma_g_count=2,
            quadrature_base_count=16,
        )
        # Exercise both species, but with tiny grids so the test stays quick.
        with contextlib.redirect_stdout(io.StringIO()):
            built = lut.build_lut(grid=grid, species_specs=lut.SPECIES_SPECS)
        payload = lut.serialize_lut(built)
        # The CLI writes compact JSON; a round trip must preserve the payload.
        decoded_payload = json.loads(json.dumps(payload))
        self.assertEqual(decoded_payload["thetaN"], 32)
        self.assertEqual(decoded_payload["thetaPower"], 1.6)
        self.assertEqual(decoded_payload["rGrid"]["n"], 2)
        self.assertEqual(decoded_payload["sigmaGrid"]["n"], 2)
        self.assertEqual(set(decoded_payload["species"]), {"ice", "nat"})
        np.testing.assert_allclose(
            np.asarray(decoded_payload["rgbWeights"]),
            np.asarray(decoded_payload["xyzWeights"])
            @ lut.XYZ_TO_LINEAR_SRGB.T,
            rtol=0.0,
            atol=1e-15,
        )

        radius_count = grid.effective_radius_count
        sigma_count = grid.sigma_g_count
        theta_count = grid.theta_count
        for species in built.species:
            self.assertEqual(species.scatter.shape, (7, radius_count, sigma_count, theta_count))
            self.assertEqual(species.extinction.shape, (7, radius_count, sigma_count))
            self.assertTrue(np.all(np.isfinite(species.scatter)))
            self.assertTrue(np.all(np.isfinite(species.extinction)))

            raw = decoded_payload["species"][species.spec.key]
            scatter_layers = [
                np.frombuffer(base64.b64decode(text), dtype=np.uint8).reshape(
                    sigma_count, radius_count, theta_count, 4
                )
                for text in raw["scatterLayers"]
            ]
            scatter_bytes = np.concatenate(scatter_layers, axis=-1)
            self.assertEqual(scatter_bytes.shape[-1], 8)
            self.assertTrue(np.all(scatter_bytes[..., 7] == 0))

            extinction_layers = [
                np.frombuffer(base64.b64decode(text), dtype=np.uint8).reshape(
                    sigma_count, radius_count, 4
                )
                for text in raw["extinctionLayers"]
            ]
            extinction_bytes = np.concatenate(extinction_layers, axis=-1)
            self.assertEqual(extinction_bytes.shape[-1], 8)
            self.assertTrue(np.all(extinction_bytes[..., 7] == 0))

            # The 550 nm extinction ratio is exactly one before quantization.
            reference = (
                10.0 ** (extinction_bytes[..., 3].astype(np.float64) / 255.0 * 1.5 - 0.75)
            )
            np.testing.assert_allclose(reference, 1.0, rtol=0.0, atol=0.009)


if __name__ == "__main__":
    unittest.main()
