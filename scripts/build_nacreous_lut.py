#!/usr/bin/env python3
"""Build the seven-band Mie lookup table used by Nacreous Clouds.

The table describes equivalent homogeneous spheres rather than faceted ice
crystals.  Ice (n = 1.310) and nitric-acid trihydrate (NAT, n = 1.430) are
treated as non-absorbing visible-index spheres.  For each species and each
``(r_eff, sigma_g)`` grid point this script integrates a lognormal size
distribution and records:

* a forward-refined angular texture containing the ensemble-averaged
  differential scattering cross-section divided by the 550 nm extinction
  cross-section;
* an extinction texture containing the ensemble extinction at each band
  divided by the ensemble extinction at 550 nm.

The angular texture therefore contains the scattering source term per unit
550 nm optical depth.  For non-absorbing spheres it is equivalently the
normalized ensemble phase function multiplied by the band's extinction ratio.
The extinction and scattering channels use analytic ``Q_ext`` and ``Q_sca``;
all normalization is done before the eight-bit log encoding.

The binary layout matches ``window.__MIE_DATA__`` in
``nacreous_clouds.html``: 320 forward-dense angles, 44 effective radii,
11 geometric standard deviations, seven 50 nm-spaced wavelength bands and two
RGBA8 layers.  The eighth texture channel is padding and is written as zero.

The seven-band XYZ weights are frozen from the page's established
CIE 1931 2 degree x 5778 K Planck convention.  RGB weights are obtained with
the D65 linear-sRGB matrix.  No display transfer function or exposure is
applied here; this is a linear HDR LUT.

Dependencies:
    numpy, scipy

Usage:
    python scripts/build_nacreous_lut.py
    python scripts/build_nacreous_lut.py --output out/nacreous-lut.json
"""

from __future__ import annotations

import argparse
import base64
import json
import math
import time
from dataclasses import dataclass, replace
from pathlib import Path
from typing import Sequence

import numpy as np
from scipy.special import spherical_jn, spherical_yn


ROOT = Path(__file__).resolve().parents[1]
DEFAULT_OUTPUT = ROOT / "out" / "nacreous-lut.json"


# ---------------------------------------------------------------------------
# Spectral and particle conventions
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class SpeciesSpec:
    """Optical constants for one spherical particle population.

    Attributes:
        key: Stable identifier used as the JSON species key and texture name.
        label: Human-readable species name embedded with the table.
        refractive_index: Real refractive index relative to air.
    """

    key: str
    label: str
    refractive_index: float


@dataclass(frozen=True)
class SpectralBands:
    """The fixed seven wavelength bands and their tristimulus weights.

    Attributes:
        wavelengths_nm: Band-center wavelengths in nanometres.
        xyz_weights: Shape ``(7, 3)`` CIE 1931 2 degree XYZ band weights.
            The Y column sums to one for an equal-energy white spectrum.
        rgb_weights: Shape ``(7, 3)`` linear-sRGB weights.
    """

    wavelengths_nm: tuple[float, ...]
    xyz_weights: np.ndarray
    rgb_weights: np.ndarray


# CIE 1931 2 degree colour-matching functions integrated against a 5778 K
# Planck spectrum over seven nearest-band 5 nm bins, normalized to unit Y.
# These are the exact weights already embedded in nacreous_clouds.html.  They
# stay here as data so regenerating the Mie table does not silently retune the
# page's colour balance.
BAND_WAVELENGTHS_NM: tuple[float, ...] = (
    400.0,
    450.0,
    500.0,
    550.0,
    600.0,
    650.0,
    700.0,
)

BAND_XYZ_WEIGHTS = np.array(
    [
        [0.02335149616326966, 0.0007223592072225319, 0.11223060263257266],
        [0.13389306627808092, 0.024071090000889608, 0.7350078649713967],
        [0.020297208912892648, 0.19987994475043733, 0.15220847257749998],
        [0.2299454346490195, 0.45358091895568226, 0.006273823132040553],
        [0.43431263969141004, 0.270956886945734, 0.0003384769658841243],
        [0.12434216019283194, 0.0485719989698945, 4.731910875277278e-06],
        [0.006120573275299216, 0.0022168011701398406, 0.0],
    ],
    dtype=np.float64,
)

# D65 XYZ -> linear sRGB.  The matrix is intentionally applied to linear XYZ;
# no sRGB OETF is applied because the LUT is consumed in linear HDR space.
XYZ_TO_LINEAR_SRGB = np.array(
    [
        [3.2406, -1.5372, -0.4986],
        [-0.9689, 1.8758, 0.0415],
        [0.0557, -0.2040, 1.0570],
    ],
    dtype=np.float64,
)

SPECIES_SPECS: tuple[SpeciesSpec, ...] = (
    SpeciesSpec(key="ice", label="水冰（等效球）", refractive_index=1.310),
    SpeciesSpec(key="nat", label="硝酸三水合物 NAT（等效球）", refractive_index=1.430),
)


@dataclass(frozen=True)
class GridConfig:
    """Resolution and encoding constants for the LUT.

    The defaults reproduce the grids currently expected by
    ``nacreous_clouds.html``.  ``quadrature_base_count`` is the number of
    uniformly spaced points in log-radius; every lognormal median radius is
    also added to that base grid.  Adding the medians keeps the narrowest
    ``sigma_g`` rows resolved instead of snapping them to a nearby base node.

    Attributes:
        theta_count: Number of angular samples.
        theta_power: Exponent mapping uniform texture coordinate to angle:
            ``theta = pi * (i / (theta_count - 1)) ** theta_power``.
        effective_radius_min_um: Minimum effective radius in micrometres.
        effective_radius_max_um: Maximum effective radius in micrometres.
        effective_radius_count: Number of effective-radius grid points.
        sigma_g_min: Minimum geometric standard deviation.
        sigma_g_max: Maximum geometric standard deviation.
        sigma_g_count: Number of geometric-standard-deviation grid points.
        quadrature_radius_min_um: Lower radius bound of the dense size grid.
        quadrature_radius_max_um: Upper radius bound of the dense size grid.
        quadrature_base_count: Number of log-spaced base quadrature radii.
        scatter_log_min: Minimum base-10 log of stored scattering values.
        scatter_log_max: Maximum base-10 log of stored scattering values.
        extinction_log_range: Symmetric base-10 range for extinction ratios.
    """

    theta_count: int = 320
    theta_power: float = 1.6
    effective_radius_min_um: float = 0.05
    effective_radius_max_um: float = 10.0
    effective_radius_count: int = 44
    sigma_g_min: float = 1.001
    sigma_g_max: float = 1.90
    sigma_g_count: int = 11
    quadrature_radius_min_um: float = 0.004
    quadrature_radius_max_um: float = 45.0
    quadrature_base_count: int = 720
    scatter_log_min: float = -5.0
    scatter_log_max: float = 5.0
    extinction_log_range: float = 0.75

    def __post_init__(self) -> None:
        """Validate the table domain before any expensive Mie work starts."""
        if self.theta_count < 2:
            raise ValueError("theta_count must be at least 2")
        if self.theta_power <= 0.0:
            raise ValueError("theta_power must be positive")
        if not 0.0 < self.effective_radius_min_um < self.effective_radius_max_um:
            raise ValueError("effective-radius limits must be positive and ordered")
        if self.effective_radius_count < 2:
            raise ValueError("effective_radius_count must be at least 2")
        if not 1.0 < self.sigma_g_min < self.sigma_g_max:
            raise ValueError("sigma_g limits must satisfy 1 < min < max")
        if self.sigma_g_count < 2:
            raise ValueError("sigma_g_count must be at least 2")
        if not (
            0.0
            < self.quadrature_radius_min_um
            < self.quadrature_radius_max_um
        ):
            raise ValueError("quadrature-radius limits must be positive and ordered")
        if self.quadrature_base_count < 2:
            raise ValueError("quadrature_base_count must be at least 2")
        if not self.scatter_log_min < self.scatter_log_max:
            raise ValueError("scatter log limits must be ordered")
        if self.extinction_log_range <= 0.0:
            raise ValueError("extinction_log_range must be positive")


DEFAULT_GRID = GridConfig()


# ---------------------------------------------------------------------------
# Mie calculations
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class MieSample:
    """Cross sections and unpolarized angular scattering for one sphere.

    Attributes:
        q_ext: Mie extinction efficiency ``Q_ext``.
        q_sca: Mie scattering efficiency ``Q_sca``.
        dsigma_um2_per_sr: Differential scattering cross-section in
            micrometres squared per steradian on the supplied angle grid.
    """

    q_ext: float
    q_sca: float
    dsigma_um2_per_sr: np.ndarray


def angular_grid(grid: GridConfig) -> np.ndarray:
    """Return the forward-refined angular sample grid in radians.

    The mapping is the one used by the scene shader: the texture coordinate
    is uniform, and ``theta = pi * u ** theta_power``.  Because the exponent
    is greater than one, small angles receive proportionally more samples.

    Args:
        grid: Grid configuration.

    Returns:
        Strictly increasing angles from 0 to pi, shape ``(theta_count,)``.
    """

    u = np.linspace(0.0, 1.0, grid.theta_count, dtype=np.float64)
    return math.pi * u**grid.theta_power


def angular_functions(
    cos_theta: np.ndarray, nmax: int
) -> tuple[np.ndarray, np.ndarray]:
    """Build the Mie angular functions ``pi_n`` and ``tau_n``.

    Args:
        cos_theta: Array of cosines, any shape, usually one-dimensional.
        nmax: Highest Mie order to evaluate.

    Returns:
        ``pi_table, tau_table`` with leading dimension ``nmax + 1``.  Row zero
        is unused; row ``n`` corresponds to ``pi_n`` or ``tau_n``.
    """

    mu = np.asarray(cos_theta, dtype=np.float64)
    pi_table = np.zeros((nmax + 1, mu.size), dtype=np.float64)
    tau_table = np.zeros_like(pi_table)
    pi_table[1] = 1.0
    tau_table[1] = mu
    for order in range(2, nmax + 1):
        pi_table[order] = (
            (2.0 * order - 1.0) / (order - 1.0)
            * mu
            * pi_table[order - 1]
            - order / (order - 1.0) * pi_table[order - 2]
        )
        tau_table[order] = (
            order * mu * pi_table[order] - (order + 1.0) * pi_table[order - 1]
        )
    return pi_table, tau_table


def mie_coefficients(
    size_parameter: float, refractive_index: complex
) -> tuple[np.ndarray, np.ndarray, int]:
    """Compute Mie coefficients using a downward logarithmic-derivative recurrence.

    Args:
        size_parameter: Vacuum size parameter ``2*pi*r/lambda`` of the sphere
            in the host medium.  The refractive index must then be relative to
            that medium.
        refractive_index: Complex refractive index relative to the medium.

    Returns:
        ``(a_n, b_n, nmax)`` where ``a_n`` and ``b_n`` cover orders 1..nmax.

    Raises:
        ValueError: If the size parameter or refractive index is not usable.
    """

    if size_parameter <= 0.0:
        raise ValueError("size_parameter must be positive")
    if refractive_index == 0:
        raise ValueError("refractive_index must be non-zero")
    nmax = int(
        math.ceil(
            size_parameter
            + 4.05 * size_parameter ** (1.0 / 3.0)
            + 2.0
        )
    )
    orders = np.arange(1, nmax + 1, dtype=np.float64)
    z = refractive_index * size_parameter
    start_order = int(max(nmax, abs(z)) + 55)
    logarithmic_derivative = np.zeros(start_order + 1, dtype=np.complex128)
    for order in range(start_order, 0, -1):
        logarithmic_derivative[order - 1] = (
            order / z - 1.0 / (logarithmic_derivative[order] + order / z)
        )
    d = logarithmic_derivative[1 : nmax + 1]

    orders_with_zero = np.arange(0, nmax + 1)
    jn = spherical_jn(orders_with_zero, size_parameter)
    yn = spherical_yn(orders_with_zero, size_parameter)
    psi_all = size_parameter * jn
    xi_all = size_parameter * (jn + 1j * yn)
    psi, psi_previous = psi_all[1:], psi_all[:-1]
    xi, xi_previous = xi_all[1:], xi_all[:-1]

    a = ((d / refractive_index + orders / size_parameter) * psi - psi_previous) / (
        (d / refractive_index + orders / size_parameter) * xi - xi_previous
    )
    b = ((refractive_index * d + orders / size_parameter) * psi - psi_previous) / (
        (refractive_index * d + orders / size_parameter) * xi - xi_previous
    )
    return a, b, nmax


def mie_single(
    radius_um: float,
    wavelength_nm: float,
    refractive_index: complex,
    cos_theta: np.ndarray,
    *,
    pi_table: np.ndarray | None = None,
    tau_table: np.ndarray | None = None,
) -> MieSample:
    """Compute extinction, scattering and angular scattering for one sphere.

    The cross sections are returned in square micrometres and the differential
    cross-section in square micrometres per steradian.  The unpolarized
    differential cross-section uses
    ``(abs(S1)**2 + abs(S2)**2) / (2*k**2)``.

    Args:
        radius_um: Sphere radius in micrometres.
        wavelength_nm: Vacuum wavelength in nanometres.
        refractive_index: Index relative to the surrounding medium.
        cos_theta: Cosine of each scattering angle, flattened here.
        pi_table: Optional precomputed Mie angular table.  When supplied it
            must be at least as high order as the requested sphere.
        tau_table: Optional precomputed ``tau_n`` table matching ``pi_table``.

    Returns:
        A :class:`MieSample` for this sphere.

    Raises:
        ValueError: If both angular tables are not supplied together or do not
            contain all required orders.
    """

    wavelength_um = wavelength_nm * 1e-3
    size_parameter = 2.0 * math.pi * radius_um / wavelength_um
    m = complex(refractive_index)
    a, b, nmax = mie_coefficients(size_parameter, m)
    k = 2.0 * math.pi / wavelength_um
    orders = np.arange(1, nmax + 1, dtype=np.float64)
    # Q = C / (pi r^2) = (2 / x^2) * sum(...) for the Riccati-Bessel series.
    q_ext = 2.0 / (size_parameter * size_parameter) * np.sum(
        (2.0 * orders + 1.0) * np.real(a + b)
    )
    q_sca = 2.0 / (size_parameter * size_parameter) * np.sum(
        (2.0 * orders + 1.0) * (np.abs(a) ** 2 + np.abs(b) ** 2)
    )

    mu = np.asarray(cos_theta, dtype=np.float64).ravel()
    if (pi_table is None) != (tau_table is None):
        raise ValueError("pi_table and tau_table must be supplied together")
    if pi_table is None or tau_table is None:
        pi_table, tau_table = angular_functions(mu, nmax)
    elif pi_table.shape[0] <= nmax or tau_table.shape[0] <= nmax:
        raise ValueError("precomputed angular tables have too few orders")
    elif pi_table.shape[1] != mu.size or tau_table.shape[1] != mu.size:
        raise ValueError("precomputed angular tables do not match cos_theta")

    factor = (2.0 * orders + 1.0) / (orders * (orders + 1.0))
    weighted_a = factor * a
    weighted_b = factor * b
    pi = pi_table[1 : nmax + 1]
    tau = tau_table[1 : nmax + 1]
    s1 = weighted_a @ pi + weighted_b @ tau
    s2 = weighted_a @ tau + weighted_b @ pi
    dsigma = (np.abs(s1) ** 2 + np.abs(s2) ** 2) / (2.0 * k * k)
    return MieSample(q_ext=float(q_ext), q_sca=float(q_sca), dsigma_um2_per_sr=dsigma)


# ---------------------------------------------------------------------------
# Size-distribution quadrature and LUT assembly
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class DistributionQuadrature:
    """Radii and normalized lognormal weights used for a species.

    Attributes:
        radii_um: Radii of the union quadrature grid, shape ``(n_nodes,)``.
        weights: Normalized weights, shape ``(pair_count, n_nodes)``.  Pairs are
            ordered with effective radius as the outer axis and ``sigma_g`` as
            the inner axis.
    """

    radii_um: np.ndarray
    weights: np.ndarray


@dataclass(frozen=True)
class LutStats:
    """Pre-quantization extrema stored alongside one species texture.

    Attributes:
        scatter_min: Minimum stored scattering coefficient.
        scatter_max: Maximum stored scattering coefficient.
        extinction_min: Minimum 550 nm relative extinction.
        extinction_max: Maximum 550 nm relative extinction.
    """

    scatter_min: float
    scatter_max: float
    extinction_min: float
    extinction_max: float


@dataclass(frozen=True)
class SpeciesLut:
    """All LUT arrays for one particle species before JSON encoding.

    Attributes:
        spec: Species optical constants.
        scatter: Shape ``(7, r_count, sigma_count, theta_count)``, averaged
            angular scattering per unit 550 nm extinction.
        extinction: Shape ``(7, r_count, sigma_count)``, extinction ratio to
            the 550 nm band.
        stats: Pre-quantization value ranges.
    """

    spec: SpeciesSpec
    scatter: np.ndarray
    extinction: np.ndarray
    stats: LutStats


@dataclass(frozen=True)
class NacreousLut:
    """The complete seven-band LUT ready for serialization.

    Attributes:
        grid: Grid and encoding configuration.
        bands: Wavelengths and XYZ/RGB weights.
        species: Species tables in output order.
    """

    grid: GridConfig
    bands: SpectralBands
    species: tuple[SpeciesLut, ...]


def build_spectral_weights() -> SpectralBands:
    """Return the fixed seven-band XYZ and linear-RGB weights.

    The RGB weights are a direct D65 XYZ-to-linear-sRGB transform of the XYZ
    band weights.  No tone mapping is applied because the shader expects
    linear HDR radiance.

    Returns:
        Frozen spectral-band data with an exact unit-Y XYZ normalization.

    Raises:
        ValueError: If the embedded XYZ weights do not sum to unit Y.
    """

    if not math.isclose(float(BAND_XYZ_WEIGHTS[:, 1].sum()), 1.0, rel_tol=0.0, abs_tol=1e-9):
        raise ValueError("embedded XYZ weights must have unit Y sum")
    rgb_weights = BAND_XYZ_WEIGHTS @ XYZ_TO_LINEAR_SRGB.T
    return SpectralBands(
        wavelengths_nm=BAND_WAVELENGTHS_NM,
        xyz_weights=BAND_XYZ_WEIGHTS.copy(),
        rgb_weights=rgb_weights,
    )


def _log_trapezoid_weights(log_radii: np.ndarray) -> np.ndarray:
    """Return trapezoidal integration weights on a sorted log-radius grid.

    Args:
        log_radii: Strictly increasing log-radius nodes.

    Returns:
        Positive weights with shape ``(n_nodes,)``.

    Raises:
        ValueError: If fewer than two nodes are supplied.
    """

    if log_radii.size < 2:
        raise ValueError("at least two quadrature nodes are required")
    if not np.all(np.diff(log_radii) > 0.0):
        raise ValueError("quadrature nodes must be strictly increasing")
    weights = np.empty_like(log_radii)
    weights[0] = 0.5 * (log_radii[1] - log_radii[0])
    weights[-1] = 0.5 * (log_radii[-1] - log_radii[-2])
    weights[1:-1] = 0.5 * (log_radii[2:] - log_radii[:-2])
    return weights


def build_quadrature(grid: GridConfig) -> DistributionQuadrature:
    """Build the union radius grid and lognormal weights.

    A uniform log-radius base grid is combined with the exact lognormal median
    radius of every ``(r_eff, sigma_g)`` pair.  The distribution used for a
    pair is the lognormal number distribution truncated to the configured
    radius interval:

    ``r_g = r_eff / exp(2.5 * ln(sigma_g)**2)``,
    ``p(ln r) = Normal(ln r_g, ln(sigma_g)**2)``.

    Weights are normalized to one on the union grid so that the table's
    extinction and scattering channels share the same particle population.

    Args:
        grid: Grid configuration.

    Returns:
        Normalized distribution quadrature.

    Raises:
        ValueError: If a computed distribution has no usable weight.
    """

    effective_radii = np.geomspace(
        grid.effective_radius_min_um,
        grid.effective_radius_max_um,
        grid.effective_radius_count,
        dtype=np.float64,
    )
    sigma_g = np.geomspace(
        grid.sigma_g_min,
        grid.sigma_g_max,
        grid.sigma_g_count,
        dtype=np.float64,
    )
    log_sigma = np.log(sigma_g)
    log_median = (
        np.log(effective_radii)[:, None]
        - 2.5 * log_sigma[None, :] ** 2
    )
    base_radii = np.geomspace(
        grid.quadrature_radius_min_um,
        grid.quadrature_radius_max_um,
        grid.quadrature_base_count,
        dtype=np.float64,
    )
    log_base = np.log(base_radii)
    log_nodes = np.unique(np.concatenate([log_base, log_median.ravel()]))
    trapezoid_weights = _log_trapezoid_weights(log_nodes)

    log_sigma_flat = np.broadcast_to(log_sigma[None, :], log_median.shape).ravel()
    log_median_flat = log_median.ravel()
    normalized_deviation = (
        log_nodes[None, :] - log_median_flat[:, None]
    ) / log_sigma_flat[:, None]
    density = np.exp(-0.5 * normalized_deviation**2) / (
        math.sqrt(2.0 * math.pi) * log_sigma_flat[:, None]
    )
    weights = density * trapezoid_weights[None, :]
    weight_sums = weights.sum(axis=1, keepdims=True)
    if not np.all(np.isfinite(weight_sums)) or np.any(weight_sums <= 0.0):
        raise ValueError("lognormal quadrature produced an empty distribution")
    weights /= weight_sums
    return DistributionQuadrature(radii_um=np.exp(log_nodes), weights=weights)


def build_species_lut(
    spec: SpeciesSpec,
    grid: GridConfig,
    bands: SpectralBands,
) -> SpeciesLut:
    """Build one species LUT from monodisperse Mie samples.

    Every quadrature radius is evaluated at every band.  The angular tables
    are constructed once at the highest order needed for the species and
    wavelength range.  The cross sections are then averaged with the
    normalized lognormal weights.  The stored scattering channel is

    ``p_lambda(theta) * C_sca,avg(lambda) / C_ext,avg(550 nm)``,

    where ``p_lambda`` is the ensemble differential cross-section normalized
    by the analytic ensemble scattering cross-section.  It is mathematically
    equal to ``mean(dsigma/dOmega) / C_ext,avg(550 nm)`` but keeps the phase
    normalization explicit.  Cross sections are averaged as ``pi*r^2*Q``; the
    efficiency ``Q`` alone is not sufficient because a size distribution
    mixes different geometric areas.

    Args:
        spec: Species optical constants.
        grid: Grid configuration.
        bands: Wavelengths and colour weights.

    Returns:
        Species LUT arrays and pre-quantization extrema.

    Raises:
        ValueError: If a generated array contains non-finite or non-positive
            values that cannot be encoded.
    """

    wavelengths_nm = np.asarray(bands.wavelengths_nm, dtype=np.float64)
    n_wavelengths = wavelengths_nm.size
    quadrature = build_quadrature(grid)
    theta_rad = angular_grid(grid)
    cos_theta = np.cos(theta_rad)
    n_nodes = quadrature.radii_um.size
    theta_count = grid.theta_count

    max_size_parameter = (
        2.0
        * math.pi
        * float(quadrature.radii_um[-1])
        / float(wavelengths_nm.min() * 1e-3)
    )
    max_order = int(
        math.ceil(
            max_size_parameter
            + 4.05 * max_size_parameter ** (1.0 / 3.0)
            + 2.0
        )
    )
    pi_table, tau_table = angular_functions(cos_theta, max_order)

    print(
        f"  {spec.key}: {n_nodes} quadrature radii, {n_wavelengths} bands, "
        f"max order {max_order}"
    )
    base_q_ext = np.empty((n_wavelengths, n_nodes), dtype=np.float64)
    base_q_sca = np.empty_like(base_q_ext)
    base_dsigma = np.empty(
        (n_wavelengths, n_nodes, theta_count), dtype=np.float64
    )
    refractive_index = complex(spec.refractive_index, 0.0)
    for iw, wavelength_nm in enumerate(wavelengths_nm):
        for ir, radius_um in enumerate(quadrature.radii_um):
            sample = mie_single(
                float(radius_um),
                float(wavelength_nm),
                refractive_index,
                cos_theta,
                pi_table=pi_table,
                tau_table=tau_table,
            )
            base_q_ext[iw, ir] = sample.q_ext
            base_q_sca[iw, ir] = sample.q_sca
            base_dsigma[iw, ir] = sample.dsigma_um2_per_sr
        print(f"    {spec.key} {wavelength_nm:.0f} nm done")

    weights = quadrature.weights
    # Q_ext and Q_sca are dimensionless.  The renderer's source term is per
    # unit 550 nm optical depth, so average the actual cross sections
    # C = pi r^2 Q before forming any ratios or normalizing the phase function.
    geometric_area_um2 = math.pi * quadrature.radii_um**2
    ext_avg = np.einsum(
        "pq,wq->wp",
        weights,
        base_q_ext * geometric_area_um2[None, :],
        optimize=True,
    )
    sca_avg = np.einsum(
        "pq,wq->wp",
        weights,
        base_q_sca * geometric_area_um2[None, :],
        optimize=True,
    )
    dsigma_avg = np.einsum(
        "pq,wqt->wpt", weights, base_dsigma, optimize=True
    )

    reference_index = int(np.argmin(np.abs(wavelengths_nm - 550.0)))
    cext_reference = ext_avg[reference_index]
    if np.any(cext_reference <= 0.0):
        raise ValueError("non-positive 550 nm extinction for a size distribution")

    phase = dsigma_avg / sca_avg[:, :, None]
    scattering_ratio = sca_avg / cext_reference[None, :]
    scatter = phase * scattering_ratio[:, :, None]
    extinction = ext_avg / cext_reference[None, :]

    pair_shape = (grid.effective_radius_count, grid.sigma_g_count)
    scatter = scatter.reshape(n_wavelengths, *pair_shape, theta_count)
    extinction = extinction.reshape(n_wavelengths, *pair_shape)
    phase = phase.reshape(n_wavelengths, *pair_shape, theta_count)

    # Report the angular quadrature residual, not an error: the analytic
    # C_sca = pi*r^2*Q_sca is the normalization used above, while this
    # integral measures how well the forward-refined grid resolves the phase.
    sin_theta = np.sin(theta_rad)
    phase_integral = 2.0 * math.pi * np.trapz(
        phase * sin_theta[None, None, None, :], theta_rad, axis=-1
    )
    phase_error = float(np.max(np.abs(phase_integral - 1.0)))
    print(f"    {spec.key}: phase integral max |1 - integral| = {phase_error:.3e}")

    if not np.all(np.isfinite(scatter)) or np.any(scatter <= 0.0):
        raise ValueError(f"{spec.key}: scattering array has invalid values")
    if not np.all(np.isfinite(extinction)) or np.any(extinction <= 0.0):
        raise ValueError(f"{spec.key}: extinction array has invalid values")

    stats = LutStats(
        scatter_min=float(scatter.min()),
        scatter_max=float(scatter.max()),
        extinction_min=float(extinction.min()),
        extinction_max=float(extinction.max()),
    )
    print(
        f"    {spec.key}: scatter {stats.scatter_min:.4g}..{stats.scatter_max:.4g}; "
        f"extinction {stats.extinction_min:.4g}..{stats.extinction_max:.4g}"
    )
    return SpeciesLut(
        spec=spec, scatter=scatter, extinction=extinction, stats=stats
    )


def build_lut(
    grid: GridConfig = DEFAULT_GRID,
    species_specs: Sequence[SpeciesSpec] = SPECIES_SPECS,
) -> NacreousLut:
    """Build the complete LUT for the configured species.

    Args:
        grid: Grid configuration.
        species_specs: Species to generate, in output order.

    Returns:
        The unencoded LUT.

    Raises:
        ValueError: If no species are requested.
    """

    if not species_specs:
        raise ValueError("at least one species is required")
    bands = build_spectral_weights()
    species = tuple(
        build_species_lut(spec, grid, bands) for spec in species_specs
    )
    return NacreousLut(grid=grid, bands=bands, species=species)


# ---------------------------------------------------------------------------
# Compatibility encoding and serialization
# ---------------------------------------------------------------------------


def encode_log_uint8(values: np.ndarray, low: float, high: float) -> np.ndarray:
    """Quantize positive values on a base-10 logarithmic 8-bit scale.

    Args:
        values: Positive array to encode.
        low: Log10 value mapped to zero.
        high: Log10 value mapped to 255.

    Returns:
        Rounded ``uint8`` array of the same shape.

    Raises:
        ValueError: If the values are not finite and positive.
    """

    if not np.all(np.isfinite(values)) or np.any(values <= 0.0):
        raise ValueError("log-encoded values must be finite and positive")
    with np.errstate(divide="ignore"):
        normalized = (np.log10(values) - low) / (high - low)
    return np.rint(np.clip(normalized, 0.0, 1.0) * 255.0).astype(np.uint8)


def _scatter_layers(scatter_u8: np.ndarray) -> list[str]:
    """Encode ``(band, r, sigma, theta)`` values into two RGBA8 layer strings.

    Args:
        scatter_u8: Quantized array with shape
            ``(band_count, radius_count, sigma_count, theta_count)``.

    Returns:
        Base64 layer strings in texture upload order: depth (sigma) slowest,
        then height (radius), then width (theta), then RGBA channels.
    """

    layers: list[str] = []
    band_count, radius_count, sigma_count, theta_count = scatter_u8.shape
    for start in range(0, band_count, 4):
        block = scatter_u8[start : start + 4]
        padded = np.zeros(
            (4, radius_count, sigma_count, theta_count), dtype=np.uint8
        )
        padded[: block.shape[0]] = block
        rgba = np.ascontiguousarray(
            np.transpose(padded, (2, 1, 3, 0)), dtype=np.uint8
        )
        layers.append(base64.b64encode(rgba.tobytes()).decode("ascii"))
    return layers


def _extinction_layers(extinction_u8: np.ndarray) -> list[str]:
    """Encode ``(band, r, sigma)`` values into two RGBA8 layer strings.

    Args:
        extinction_u8: Quantized extinction ratios with shape
            ``(band_count, radius_count, sigma_count)``.

    Returns:
        Base64 layer strings with depth (sigma), height (radius), width (one
        texel) and RGBA channels in that order.
    """

    layers: list[str] = []
    band_count, radius_count, sigma_count = extinction_u8.shape
    for start in range(0, band_count, 4):
        block = extinction_u8[start : start + 4]
        padded = np.zeros((4, radius_count, sigma_count), dtype=np.uint8)
        padded[: block.shape[0]] = block
        rgba = np.ascontiguousarray(
            np.transpose(padded, (2, 1, 0)), dtype=np.uint8
        )
        layers.append(base64.b64encode(rgba.tobytes()).decode("ascii"))
    return layers


def serialize_lut(lut: NacreousLut) -> dict[str, object]:
    """Convert an in-memory LUT to the page's JSON-ready object.

    The output is deliberately kept on the existing schema version so it can
    replace ``window.__MIE_DATA__`` without changing the browser code.  The
    only supported field changes are the seven-band payload itself and the
    existing ``thetaPower`` field.

    Args:
        lut: LUT to serialize.

    Returns:
        JSON-serializable dictionary with the fields consumed by the page.
    """

    grid = lut.grid
    scatter_low = grid.scatter_log_min
    scatter_high = grid.scatter_log_max
    extinction_range = grid.extinction_log_range
    species_payload: dict[str, object] = {}
    for species in lut.species:
        scatter_u8 = encode_log_uint8(
            species.scatter, scatter_low, scatter_high
        )
        extinction_u8 = encode_log_uint8(
            species.extinction, -extinction_range, extinction_range
        )
        species_payload[species.spec.key] = {
            "label": species.spec.label,
            "refractiveIndex": float(species.spec.refractive_index),
            "scatterLayers": _scatter_layers(scatter_u8),
            "extinctionLayers": _extinction_layers(extinction_u8),
            "stats": {
                "scatterMin": species.stats.scatter_min,
                "scatterMax": species.stats.scatter_max,
                "extinctionMin": species.stats.extinction_min,
                "extinctionMax": species.stats.extinction_max,
            },
        }

    return {
        "version": 1,
        "wavelengthsNm": [float(value) for value in lut.bands.wavelengths_nm],
        "xyzWeights": lut.bands.xyz_weights.tolist(),
        "rgbWeights": lut.bands.rgb_weights.tolist(),
        "thetaN": grid.theta_count,
        "thetaPower": grid.theta_power,
        "rGrid": {
            "min": grid.effective_radius_min_um,
            "max": grid.effective_radius_max_um,
            "n": grid.effective_radius_count,
        },
        "sigmaGrid": {
            "min": grid.sigma_g_min,
            "max": grid.sigma_g_max,
            "n": grid.sigma_g_count,
        },
        "scatterLogMin": scatter_low,
        "scatterLogMax": scatter_high,
        "extinctionLogRange": extinction_range,
        "species": species_payload,
    }


def write_lut(
    lut: NacreousLut, output_path: Path, *, newline: bool = False
) -> Path:
    """Write a LUT as compact UTF-8 JSON, creating parent directories.

    Args:
        lut: LUT to serialize.
        output_path: Destination file path.
        newline: Whether to append a trailing newline.

    Returns:
        The resolved output path.
    """

    output_path = output_path.resolve()
    output_path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(
        serialize_lut(lut), ensure_ascii=False, separators=(",", ":")
    )
    if newline:
        text += "\n"
    output_path.write_text(text, encoding="utf-8")
    return output_path


def _parse_args(argv: Sequence[str] | None) -> argparse.Namespace:
    """Parse command-line arguments."""

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--output",
        type=Path,
        default=DEFAULT_OUTPUT,
        help=f"Output JSON path (default: {DEFAULT_OUTPUT})",
    )
    parser.add_argument(
        "--quadrature-nodes",
        type=int,
        default=DEFAULT_GRID.quadrature_base_count,
        help=(
            "Number of log-spaced base quadrature radii. Exact lognormal "
            f"median radii are added to these nodes (default: "
            f"{DEFAULT_GRID.quadrature_base_count})"
        ),
    )
    return parser.parse_args(argv)


def main(argv: Sequence[str] | None = None) -> int:
    """Generate, serialize and write the LUT.

    Args:
        argv: Optional command-line arguments excluding the program name.

    Returns:
        Process exit status.
    """

    args = _parse_args(argv)
    if args.quadrature_nodes < 2:
        raise SystemExit("--quadrature-nodes must be at least 2")
    grid = replace(DEFAULT_GRID, quadrature_base_count=args.quadrature_nodes)
    started = time.perf_counter()
    print(
        f"Building nacreous Mie LUT: {len(SPECIES_SPECS)} species, "
        f"{len(BAND_WAVELENGTHS_NM)} bands, {grid.theta_count} angles, "
        f"{grid.effective_radius_count}x{grid.sigma_g_count} distributions"
    )
    lut = build_lut(grid=grid)
    output_path = write_lut(lut, args.output)
    print(
        f"Wrote {output_path} ({output_path.stat().st_size} bytes) "
        f"in {time.perf_counter() - started:.1f} s"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
