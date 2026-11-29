"""Recepción lateral del bloque de foco fijo en el fantoma físico DTU SARUS."""
from collections import Counter
from hashlib import sha256
from pathlib import Path
import argparse
import json
from zipfile import ZipFile

import numpy as np
from scipy.signal import hilbert

from dtuWirePhantom import SEQUENCE, SOURCE, cartesian, pulse_echo, read_mat, width_at_half_amplitude

FIXED_FOCUS_SEQUENCE = "duplex/duplex_flow/seq_0001"


def acquire(source):
    with ZipFile(source) as archive:
        meta = read_mat(archive, "parameters.mat")
        flow = meta["opt_struct"]["duplex_flow"]
        registers = meta["sarus_sys"]["frame"]["emission"]
        tx = meta["sarus_tx"]["virt_source"][129]
        rx = meta["sarus_rx"]["record"][129]
        probe = meta["sarus_xdc"]
        settings_b = meta["opt_struct"]["B_mode"]
        focus = 1000 * float(flow["R_focus"])
        b_focus = 1000 * float(settings_b["R_focus"])
        if focus <= b_focus or not np.allclose(1000 * tx["focus"], [0, 0, focus], atol=0.001):
            raise ValueError("El foco fijo del segundo bloque no coincide con la adquisición.")
        channels = np.arange(1, len(probe["element_positions"]) + 1)
        if len(channels) != 192:
            raise ValueError("Se necesitan los 192 canales físicos del convexo.")
        sums = np.zeros((2, 4096, 192))
        hashes = Counter()
        indexes = []
        for index in range(1, 130):
            source_name = f"{FIXED_FOCUS_SEQUENCE}/elem_data_em{index:04d}.mat"
            record = read_mat(archive, source_name)
            event = registers[int(record["emission_index"]) - 1]
            signal = record["samples"]
            if not (
                event["type"] == "duplex_flow" and event["bcast_index"] == 130
                and np.array_equal(record["active_rx_elements"], channels) and signal.shape == (4096, 192)
                and signal.dtype.kind == "u" and int(record["emission_index"]) == 2 * index
            ):
                raise ValueError(f"Índice, geometría o RF incompatibles en {source_name}.")
            hashes[sha256(signal.tobytes()).hexdigest()] += 1
            indexes.append(int(record["emission_index"]))
            sums[(index - 1) % 2] += signal
        halves = sums / np.array([65, 64])[:, None, None]
        means = np.concatenate([(sums.sum(axis=0) / len(indexes))[None, :, :], halves])
        settings = {
            "focusMm": focus,
            "bFocusMm": b_focus,
            "sampleRateHz": float(meta["sarus_sys"]["rcv_fs"]),
            "speedOfSoundMs": float(meta["sarus_sys"]["c"]),
            "radiusMm": 1000 * float(probe["convex_radius"]),
            "excitationMHz": float(flow["f0"]) / 1e6,
            "transmitFNumber": float(flow["F_number"]),
            "pulseCount": len(indexes),
            "uniqueRfCount": len(hashes),
            "minRepeatsPerUniqueRf": min(hashes.values()),
            "maxRepeatsPerUniqueRf": max(hashes.values()),
            "firstEmissionIndex": indexes[0],
            "lastEmissionIndex": indexes[-1],
            "timingOffsetS": float(np.max(tx["delays"]) - rx["start_time"]),
            "phantom": str(meta["opt_struct"]["phantom_description"]),
            "phantomNumber": int(meta["opt_struct"]["phantom_number"]),
        }
        positions_mm = 1000 * probe["element_positions"][:, (0, 2)]
        signals = [hilbert(signal - np.median(signal, axis=0), axis=0) for signal in means]
        return settings, positions_mm, signals


def response(settings, elements, signals, row, reference):
    radius = settings["radiusMm"]
    center = np.radians(reference["thetaDeg"])
    target = reference["radiusMm"]
    lateral = np.linspace(-5.5, 5.5, 221)
    radial = np.linspace(target - 2.2, target + 2.2, 45)
    sector = center + lateral / (radius + target)
    depth, angle = np.meshgrid(radial, sector)
    positions = np.column_stack(cartesian(angle.ravel(), depth.ravel(), radius))
    receive_mm = np.linalg.norm(positions[:, None] - elements, axis=2)
    fixed_tx = np.full(len(positions), target)
    projected = np.abs((elements - cartesian(center, 0, radius)) @ np.array([np.cos(center), -np.sin(center)]))
    results = {}
    # Misma apertura dinámica F/2 del barrido B de referencia, en la profundidad del hilo.
    aperture_mm = target / 2
    normalized = 2 * projected / aperture_mm
    inside = normalized < 1
    hann = (0.5 + 0.5 * np.cos(np.pi * np.minimum(normalized, 1))) * inside
    central = np.abs(lateral) <= 2
    for name, weights in (("uniform", inside), ("hann", hann)):
        profiles = []
        for analytic in signals:
            envelope = pulse_echo(
                analytic, fixed_tx, receive_mm, np.broadcast_to(weights, receive_mm.shape),
                settings["timingOffsetS"], settings["sampleRateHz"], settings["speedOfSoundMs"],
            ).reshape(depth.shape)
            peak = np.unravel_index(np.argmax(np.where(central[:, None], envelope, -np.inf)), envelope.shape)
            # Ventana axial alrededor del mismo eco. El tiempo de emisión está fijo
            # mientras se dirige la recepción con los retardos de cada canal.
            profile = envelope[:, np.abs(radial - radial[peak[1]]) <= 0.55].max(axis=1)
            peak_lateral = int(np.argmax(profile))
            width = width_at_half_amplitude(lateral, profile, peak_lateral)
            if width is None or abs(lateral[peak_lateral]) > 1.5 or abs(radial[peak[1]] - target) >= 2.1:
                raise ValueError(f"El eco de la fila {row} no se resuelve en el interior de su región ({name}, {aperture_mm:.1f} mm).")
            profiles.append({
                "peakLateralMm": float(lateral[peak_lateral]),
                "peakRadialOffsetMm": float(radial[peak[1]] - target),
                "fwhmMm": width,
                "lateralMm": lateral.tolist(),
                "normalizedAmplitude": (profile / np.max(profile)).tolist(),
                "channels": int(np.count_nonzero(inside)),
                "chordMm": aperture_mm,
            })
        full, *halves = profiles
        full["temporalHalvesFwhmMm"] = [half["fwhmMm"] for half in halves]
        results[name] = full
    return {"row": row, "reference": reference, "profiles": {"f2": results}}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("archive", type=Path)
    parser.add_argument("prior_report", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    reference = json.loads(args.prior_report.read_text())
    s, elements, signals = acquire(args.archive)
    print(s, flush=True)
    fields = [("bFocusMm", "focusMm"), ("radiusMm", "radiusMm"), ("sampleRateHz", "sampleRateHz"),
              ("speedOfSoundMs", "phantomSpeedMs")]
    if reference["sequence"] != SEQUENCE or any(abs(s[a] - reference["acquisition"][b]) > 0.001 for a, b in fields):
        raise ValueError("La adquisición usada para registrar la matriz debe ser la del mismo archivo.")
    reference_wires = [
        (w["row"], w["measurements"]["phantomHann"]) for w in reference["wires"]
        if w["column"] == 0 and w["row"] in (7, 8, 9)
    ]
    if {i for i, _ in reference_wires} != {7, 8, 9} or any(w is None for _, w in reference_wires):
        raise ValueError("El informe B debe contener los tres hilos centrales registrados.")
    out = {
        "schemaVersion": 1,
        "referenceUrl": SOURCE,
        "sequence": FIXED_FOCUS_SEQUENCE,
        "acquisition": s,
        "echoes": [response(s, elements, signals, i, w) for i, w in reference_wires],
    }
    args.output.write_text(json.dumps(out, indent=2) + "\n")
    for echo in out["echoes"]:
        pair = echo["profiles"]["f2"]
        widths = f"uniforme {pair['uniform']['fwhmMm']:.2f} mm, Hann {pair['hann']['fwhmMm']:.2f} mm"
        print(f"{echo['reference']['radiusMm']:.2f} mm: {widths}")


if __name__ == "__main__":
    main()
