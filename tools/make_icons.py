import struct, zlib, pathlib

root = pathlib.Path(__file__).resolve().parent.parent / "assets"
root.mkdir(parents=True, exist_ok=True)

def png(size, path):
    raw = bytearray()
    for y in range(size):
        raw.append(0)
        for x in range(size):
            m = max(1, size // 8)
            if x < m or y < m or x >= size - m or y >= size - m:
                raw += bytes([15, 18, 22, 255])
            else:
                t = (x + y) / (2 * size)
                r = int(255 - 20 * t)
                g = int(85 + 20 * t)
                b = 0
                raw += bytes([r, g, b, 255])

    def chunk(tag, data):
        return (
            struct.pack(">I", len(data))
            + tag
            + data
            + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
        )

    ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    data = (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", ihdr)
        + chunk(b"IDAT", zlib.compress(bytes(raw), 9))
        + chunk(b"IEND", b"")
    )
    path.write_bytes(data)

for s in (16, 48, 128):
    png(s, root / f"icon{s}.png")
print("wrote icons to", root)
