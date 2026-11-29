"""Reconstrucción pareada del fantoma físico DTU SARUS, primera secuencia B dúplex."""
import argparse
from io import BytesIO
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile

import numpy as np
from scipy.io import loadmat
from scipy.signal import hilbert

SOURCE = "https://courses.healthtech.dtu.dk/22485/ultrasound_data/convex_matrix_meas.html"
SEQUENCE = "duplex/B_mode/seq_0001"
REFERENCE_SPEED_MS = 1540.0
GRID_STEP_MM = 10.0
SEARCH_MM = 3.5
ANCHOR_MM = np.array([-1.7, 44.5])  # Piloto previo, cerca del foco en la columna central.
MODES = ("nominalHann", "phantomHann", "phantomUniform")


def pulse_echo(analytic, transmit_mm, receive_mm, weights, timing_offset_s, sample_rate_hz, speed_ms):
    """Retarda RF analítica por tiempo de ida y vuelta; suma compleja antes de detectar."""
    time_s = (transmit_mm[:, None] + receive_mm) / (1000 * speed_ms) + timing_offset_s
    index = time_s * sample_rate_hz
    left = np.floor(index).astype(np.intp)
    if left.min() < 0 or left.max() + 1 >= analytic.shape[0]:
        raise ValueError("La rejilla solicita RF fuera de la adquisición.")
    fraction = index - left
    channels = np.arange(analytic.shape[1])
    weight_sum = np.sum(weights, axis=1)
    if np.any(weight_sum <= 0):
        raise ValueError("La apertura de recepción está vacía en parte de la rejilla.")
    aligned = analytic[left, channels] * (1 - fraction) + analytic[left + 1, channels] * fraction
    return np.abs(np.sum(aligned * weights, axis=1) / weight_sum)


def cartesian(theta, depth_mm, radius_mm):
    radial = radius_mm + depth_mm
    return np.sin(theta) * radial, np.cos(theta) * radial - radius_mm


def polar(x_mm, z_mm, radius_mm):
    return np.arctan2(x_mm, z_mm + radius_mm), np.hypot(x_mm, z_mm + radius_mm) - radius_mm


def read_mat(archive, name):
    return loadmat(BytesIO(archive.read(name)), simplify_cells=True)


def reconstruct(archive, depth_mm):
    meta = read_mat(archive, "parameters.mat")
    settings = meta["opt_struct"]["B_mode"]
    probe = meta["sarus_xdc"]
    system = meta["sarus_sys"]
    positions_mm = 1000 * probe["element_positions"][:, (0, 2)]
    radius_mm = 1000 * float(probe["convex_radius"])
    focus_mm = 1000 * float(settings["R_focus"])
    theta = settings["theta"]
    rate_hz, physical_speed_ms = float(system["rcv_fs"]), float(system["c"])
    f_number = float(settings["F_number"])
    if len(theta) != 129 or len(positions_mm) != 192 or not np.all(np.diff(theta) > 0):
        raise ValueError("Se esperaba el barrido SARUS DTU de 129 emisiones y 192 canales.")
    if not np.isfinite([radius_mm, focus_mm, rate_hz, physical_speed_ms, f_number]).all() or min(
        radius_mm, focus_mm, rate_hz, physical_speed_ms, f_number
    ) <= 0:
        raise ValueError("Los parámetros físicos de la adquisición deben ser finitos y positivos.")

    sectors = {mode: [] for mode in MODES}
    elements = np.arange(1, len(positions_mm) + 1)
    for line, angle in enumerate(theta):
        record = read_mat(archive, f"{SEQUENCE}/elem_data_em{line + 1:04d}.mat")
        event = system["frame"]["emission"][int(record["emission_index"]) - 1]
        samples = record["samples"]
        if (
            event["type"] != "B_mode"
            or event["bcast_index"] != line + 1
            or samples.ndim != 2
            or samples.shape[1] != len(elements)
            or samples.dtype.kind != "u"
            or not np.array_equal(record["active_rx_elements"], elements)
        ):
            raise ValueError(f"RF o índice de adquisición incompatible en la emisión {line + 1}.")
        analytic = hilbert(samples - np.median(samples, axis=0), axis=0)
        tx = meta["sarus_tx"]["virt_source"][line]
        rx = meta["sarus_rx"]["record"][line]
        focus_position = np.array(cartesian(angle, focus_mm, radius_mm))
        if not np.allclose(1000 * tx["focus"][[0, 2]], focus_position, rtol=0, atol=0.005):
            raise ValueError(f"El foco programado de la emisión {line + 1} no corresponde al rayo central.")
        offset_s = np.max(tx["delays"]) - rx["start_time"]
        points = np.column_stack(cartesian(angle, depth_mm, radius_mm))
        receive_mm = np.linalg.norm(points[:, None] - positions_mm, axis=2)
        lateral_mm = np.abs((positions_mm - cartesian(angle, 0, radius_mm)) @ np.array([np.cos(angle), -np.sin(angle)]))
        aperture = 2 * f_number * lateral_mm[None, :] / depth_mm[:, None]
        within = aperture < 1
        hann = (0.5 + 0.5 * np.cos(np.pi * np.minimum(1.0, aperture))) * within
        for mode, speed, weights in zip(MODES, (REFERENCE_SPEED_MS, physical_speed_ms, physical_speed_ms), (hann, hann, within)):
            sectors[mode].append(pulse_echo(analytic, depth_mm, receive_mm, weights, offset_s, rate_hz, speed))
    acquisition = {
        "transducer": str(probe["name"]),
        "nominalProbeMHz": float(probe["f0"]) / 1e6,
        "excitationMHz": float(settings["f0"]) / 1e6,
        "sampleRateHz": rate_hz,
        "emissions": len(theta),
        "receiveElements": len(elements),
        "radiusMm": radius_mm,
        "focusMm": focus_mm,
        "receiveFNumber": f_number,
        "phantomSpeedMs": physical_speed_ms,
        "nominalSpeedMs": REFERENCE_SPEED_MS,
        "angleRangeDeg": np.degrees(theta[[0, -1]]).tolist(),
        "radialStepMm": float(depth_mm[1] - depth_mm[0]),
    }
    return acquisition, theta, {name: np.array(lines) for name, lines in sectors.items()}


def width_at_half_amplitude(position, envelope, peak):
    half = envelope[peak] / 2
    left = np.flatnonzero(envelope[:peak] <= half)
    right = np.flatnonzero(envelope[peak + 1:] <= half)
    if half <= 0 or not left.size or not right.size:
        return None
    low, high = int(left[-1]), int(right[0]) + peak + 1
    x_low = np.interp(half, envelope[low:low + 2], position[low:low + 2])
    x_high = np.interp(half, envelope[high - 1:high + 1][::-1], position[high - 1:high + 1][::-1])
    return float(x_high - x_low)


def peak_in_region(envelope, x, z, target_x, target_z, search_mm):
    radius_sq = (x - target_x) ** 2 + (z - target_z) ** 2
    inside = radius_sq <= search_mm ** 2
    if not inside.any():
        return None
    peak = np.unravel_index(np.argmax(np.where(inside, envelope, -np.inf)), envelope.shape)
    if radius_sq[peak] > (search_mm - 0.6) ** 2 or envelope[peak] <= 2 * np.median(envelope[inside]):
        return None
    return peak


def locate_wire(envelope, x, z, target, search_mm=SEARCH_MM):
    left, right = np.minimum(x[:, 0], x[:, -1]), np.maximum(x[:, 0], x[:, -1])
    rows = np.flatnonzero((left <= target[0] + search_mm) & (right >= target[0] - search_mm))
    if not rows.size:
        return None
    start, stop = rows[0], rows[-1] + 1
    local = peak_in_region(envelope[start:stop], x[start:stop], z[start:stop], *target, search_mm)
    return None if local is None else (start + local[0], local[1])


def register_lattice(envelope, x, z):
    # Los siete puntos solo registran traslación y rotación. La separación de 10 mm se conserva.
    local_mm = GRID_STEP_MM * np.array([(0, 0), (0, 3), (0, 7), (-3, 4), (3, 4), (-4, 7), (4, 7)])
    measured = []
    anchors = []
    for point in local_mm:
        peak = locate_wire(envelope, x, z, ANCHOR_MM + point, search_mm=4.2)
        if peak is not None:
            measured.append((x[peak], z[peak]))
            anchors.append(point)
    if len(anchors) < 4 or np.linalg.matrix_rank(np.array(anchors) - np.mean(anchors, axis=0)) < 2:
        raise ValueError("Los ecos disponibles no permiten registrar la matriz de hilos.")
    original, observed = np.array(anchors), np.array(measured)
    a, b = original.mean(axis=0), observed.mean(axis=0)
    u, _, vt = np.linalg.svd((original - a).T @ (observed - b))
    rotation = u @ vt
    if np.linalg.det(rotation) <= 0:
        raise ValueError("Los hitos exigen reflejar el fantoma; compruebe la secuencia.")
    offset = b - a @ rotation
    residual = np.linalg.norm(original @ rotation + offset - observed, axis=1)
    if max(residual) > 2.5:
        raise ValueError("Los hitos de registro del fantoma discrepan en más de 2,5 mm.")
    return rotation, offset, original, residual


def peak_offset(a, b, c):
    curvature = a - 2 * b + c
    return (a - c) / (2 * curvature) if b >= max(a, c) and curvature < 0 else 0.0


def characterize(envelope, theta, depth_mm, radius_mm, peak):
    line, sample = peak
    radial_samples = np.flatnonzero(np.abs(depth_mm - depth_mm[sample]) <= 2.5)
    pulse_samples = np.flatnonzero(np.abs(depth_mm - depth_mm[sample]) <= 1.1)
    lateral_samples = np.flatnonzero(np.abs(theta - theta[line]) * (radius_mm + depth_mm[sample]) <= 5.0)
    axial = envelope[line, radial_samples]
    lateral = envelope[np.ix_(lateral_samples, pulse_samples)].max(axis=1)
    if not 0 < line < len(theta) - 1 or not 0 < sample < len(depth_mm) - 1:
        raise ValueError("Un eco de borde no tiene resolución medible.")
    dtheta = theta[1] - theta[0]
    dr = depth_mm[1] - depth_mm[0]
    refined_theta = theta[line] + dtheta * peak_offset(*envelope[line - 1:line + 2, sample])
    refined_depth = depth_mm[sample] + dr * peak_offset(*envelope[line, sample - 1:sample + 2])
    x, z = cartesian(refined_theta, refined_depth, radius_mm)
    lateral_position = (radius_mm + depth_mm[sample]) * (theta[lateral_samples] - theta[line])
    return {
        "xMm": float(x),
        "zMm": float(z),
        "radiusMm": float(refined_depth),
        "thetaDeg": float(np.degrees(refined_theta)),
        "axialFwhmMm": width_at_half_amplitude(depth_mm[radial_samples], axial, sample - radial_samples[0]),
        "lateralFwhmMm": width_at_half_amplitude(lateral_position, lateral, line - lateral_samples[0]),
        "lateralStepMm": float((radius_mm + depth_mm[sample]) * dtheta),
        "echoEnergy": float(np.trapezoid(envelope[line, pulse_samples] ** 2, depth_mm[pulse_samples])),
    }


def wire_spacings(wires):
    distances = {"axial": {}, "lateral": {}}
    for (column, row), first in wires.items():
        for axis, neighbor in (("axial", (column, row + 1)), ("lateral", (column + 1, row))):
            if neighbor in wires:
                second = wires[neighbor]
                distances[axis][column, row] = float(np.hypot(first["xMm"] - second["xMm"], first["zMm"] - second["zMm"]))
    return distances


def paired_spacings(observations, fit_wires):
    before = wire_spacings({key: wire for key, wire in observations["nominalHann"].items() if key not in fit_wires})
    after = wire_spacings({key: wire for key, wire in observations["phantomHann"].items() if key not in fit_wires})
    out = {}
    for axis in before:
        pairs = sorted(before[axis].keys() & after[axis].keys())
        if not pairs:
            raise ValueError(f"No hay separaciones {axis}es evaluables en las dos reconstrucciones.")
        nominal = np.array([before[axis][p] for p in pairs])
        phantom = np.array([after[axis][p] for p in pairs])
        out[axis] = {
            "count": len(pairs),
            "nominalHannMedianMm": float(np.median(nominal)),
            "phantomHannMedianMm": float(np.median(phantom)),
            "nominalHannMedianErrorMm": float(np.median(np.abs(nominal - GRID_STEP_MM))),
            "phantomHannMedianErrorMm": float(np.median(np.abs(phantom - GRID_STEP_MM))),
        }
    return out


def survey(acquisition, sectors, theta, depth_mm):
    radius = acquisition["radiusMm"]
    speed_ratio = acquisition["nominalSpeedMs"] / acquisition["phantomSpeedMs"]
    x, z = cartesian(theta[:, None], depth_mm[None, :], radius)
    rotation, offset, anchors, residual = register_lattice(sectors["phantomHann"], x, z)
    observations = {mode: {} for mode in MODES}
    wires = []
    for row in range(-2, 10):
        for column in range(-6, 7):
            target = GRID_STEP_MM * np.array([column, row]) @ rotation + offset
            angle, depth = polar(*target, radius)
            nominal_depth = depth * speed_ratio
            angular_margin = (SEARCH_MM + 1) / (radius + depth)
            if not theta[0] + angular_margin <= angle <= theta[-1] - angular_margin:
                continue
            if depth - SEARCH_MM <= depth_mm[0] or nominal_depth + SEARCH_MM >= depth_mm[-1]:
                continue
            expected = dict.fromkeys(MODES, target)
            expected["nominalHann"] = cartesian(angle, nominal_depth, radius)
            result = dict.fromkeys(MODES)
            for mode in MODES:
                peak = locate_wire(sectors[mode], x, z, expected[mode])
                if peak is not None:
                    obs = characterize(sectors[mode], theta, depth_mm, radius, peak)
                    result[mode] = obs
                    observations[mode][column, row] = obs
            wires.append({"column": column, "row": row, "registeredPositionMm": target.tolist(), "measurements": result})
    ref = observations["phantomHann"].get((0, 0))
    if ref is None or ref["echoEnergy"] <= 0:
        raise ValueError("Falta el eco central que referencia la energía.")
    ref_energy = ref["echoEnergy"]
    for detected in observations.values():
        for obs in detected.values():
            obs["relativeEchoEnergyDb"] = float(10 * np.log10(obs.pop("echoEnergy") / ref_energy))
    return {
        "wireSpacingMm": GRID_STEP_MM,
        "surveyed": len(wires),
        "detected": {mode: len(obs) for mode, obs in observations.items()},
        "registrationAnchorsMm": anchors.tolist(),
        "registrationMaxResidualMm": float(max(residual)),
        "pairedSpacings": paired_spacings(observations, set(map(tuple, (anchors / GRID_STEP_MM).astype(int)))),
        "wires": wires,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--archive", type=Path, required=True, help="ZIP original, con parameters.mat y la primera secuencia B.")
    parser.add_argument("--out", type=Path, required=True, help="Directorio nuevo para el informe y las envolventes lineales.")
    args = parser.parse_args()
    if args.out.exists():
        parser.error("El directorio de salida ya existe.")
    depth_mm = np.arange(12.0, 160.01, 0.05)
    with ZipFile(args.archive) as archive:
        acquisition, theta, sectors = reconstruct(archive, depth_mm)
    report = {"schemaVersion": 1, "referenceUrl": SOURCE, "sequence": SEQUENCE, "acquisition": acquisition}
    report.update(survey(acquisition, sectors, theta, depth_mm))
    with TemporaryDirectory(dir=args.out.parent) as staging:
        result = Path(staging) / "acquisition"
        result.mkdir()
        with (result / "report.json").open("x") as file:
            json.dump(report, file, indent=2, allow_nan=False)
            file.write("\n")
        np.savez_compressed(result / "envelopes.npz", thetaRad=theta, radialMm=depth_mm, **sectors)
        if args.out.exists():
            raise FileExistsError(args.out)
        result.rename(args.out)
    print(json.dumps({key: report[key] for key in ("surveyed", "detected", "pairedSpacings")}, indent=2))


if __name__ == "__main__":
    main()
