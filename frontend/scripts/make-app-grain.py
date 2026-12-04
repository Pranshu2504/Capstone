"""
The fine leather-like grain laid over the dark theme: a small seamless tile of
warm flecks on transparency. From frontend/:

    python scripts/make-app-grain.py assets/images
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image

N = 256
rng = np.random.default_rng(11)


def noise(low, high):
    """Band-limited noise. Filtering in frequency space makes it tile exactly."""
    f = np.fft.fftfreq(N) * N
    r = np.hypot(*np.meshgrid(f, f))
    keep = np.exp(-((r / high) ** 4)) * (1 - np.exp(-((r / low) ** 4)))
    n = np.real(np.fft.ifft2(np.fft.fft2(rng.standard_normal((N, N))) * keep))
    return n / n.std()


grain = 0.75 * noise(18, 80) + 0.45 * noise(3, 14) + 0.35 * noise(60, 128)
grain /= grain.std()
strength = np.clip(grain / 2.6, 0, 1)
rgba = np.zeros((N, N, 4), np.uint8)
rgba[..., :3] = (168, 112, 74)
rgba[..., 3] = (strength * 19).astype(np.uint8)
out = Path(sys.argv[1]) / "grain.png"
Image.fromarray(rgba, "RGBA").save(out, optimize=True)
print(out, out.stat().st_size // 1024, "KB")
