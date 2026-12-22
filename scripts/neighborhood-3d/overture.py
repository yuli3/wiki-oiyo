"""Read one small box of the open Overture Maps release straight from its public bucket.

Only the row groups whose bounding boxes touch the box are fetched (HTTP range reads), so a
neighbourhood takes seconds. The per-file row-group index is cached in OVERTURE_CACHE
(default /tmp/overture) the first time a theme is used.
"""
import io, json, os, re
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import pyarrow as pa
import pyarrow.parquet as pq
import requests

BUCKET = "https://overturemaps-us-west-2.s3.amazonaws.com/"
RELEASE = os.environ.get("OVERTURE_RELEASE", "2026-12-16.0")
CACHE = os.environ.get("OVERTURE_CACHE", "/tmp/overture")


class Remote(io.RawIOBase):
    """A parquet file on the bucket, read with HTTP range requests."""

    def __init__(self, key, size):
        self.url, self.size, self.pos = BUCKET + key, size, 0

    def readable(self):
        return True

    def seekable(self):
        return True

    def tell(self):
        return self.pos

    def seek(self, offset, whence=0):
        self.pos = offset if whence == 0 else self.pos + offset if whence == 1 else self.size + offset
        return self.pos

    def readinto(self, buf):
        n = min(len(buf), self.size - self.pos)
        if n <= 0:
            return 0
        for attempt in range(5):
            try:
                r = requests.get(self.url, headers={"Range": f"bytes={self.pos}-{self.pos + n - 1}"}, timeout=120)
                r.raise_for_status()
                break
            except requests.RequestException:
                if attempt == 4:
                    raise
        buf[: len(r.content)] = r.content
        self.pos += len(r.content)
        return len(r.content)


def _open(key, size):
    return pq.ParquetFile(pa.PythonFile(io.BufferedReader(Remote(key, size), buffer_size=1 << 20), mode="r"))


def _listing(prefix):
    out, token = [], None
    while True:
        url = BUCKET + "?list-type=2&prefix=" + prefix
        if token:
            url += "&continuation-token=" + requests.utils.quote(token, safe="")
        xml = requests.get(url, timeout=60).text
        out += [(k, int(s)) for k, s in re.findall(r"<Key>([^<]+)</Key>.*?<Size>(\d+)</Size>", xml)]
        more = re.search(r"<NextContinuationToken>([^<]+)<", xml)
        if not more:
            return out
        token = more.group(1)


def _footer(item):
    key, size = item
    md = _open(key, size).metadata
    col = {md.schema.column(i).path: i for i in range(md.num_columns)}
    groups = []
    for g in range(md.num_row_groups):
        rg = md.row_group(g)
        st = lambda name: rg.column(col[name]).statistics  # noqa: E731
        groups.append([st("bbox.xmin").min, st("bbox.xmax").max, st("bbox.ymin").min, st("bbox.ymax").max])
    return key, size, groups


def _index(theme, kind):
    os.makedirs(CACHE, exist_ok=True)
    path = os.path.join(CACHE, f"index-{RELEASE}-{theme}-{kind}.json")
    if not os.path.exists(path):
        prefix = f"release/{RELEASE}/theme={theme}/type={kind}/"
        with ThreadPoolExecutor(16) as pool:
            found = list(pool.map(_footer, _listing(prefix)))
        json.dump(found, open(path, "w"))
    return json.load(open(path))


def read_box(theme, kind, box, columns=None):
    """All features of one Overture type whose bbox touches box = (west, south, east, north)."""
    west, south, east, north = box
    jobs = [
        (key, size, g)
        for key, size, groups in _index(theme, kind)
        for g, (x0, x1, y0, y1) in enumerate(groups)
        if x0 <= east and x1 >= west and y0 <= north and y1 >= south
    ]

    def one(job):
        key, size, g = job
        t = _open(key, size).read_row_group(g, columns=columns)
        bb = t.column("bbox").combine_chunks()
        f = lambda n: bb.field(n).to_numpy(zero_copy_only=False)  # noqa: E731
        keep = (f("xmin") <= east) & (f("xmax") >= west) & (f("ymin") <= north) & (f("ymax") >= south)
        return t.filter(pa.array(keep)) if keep.any() else None

    with ThreadPoolExecutor(12) as pool:
        parts = [p for p in pool.map(one, jobs) if p is not None]
    return pa.concat_tables(parts, promote_options="permissive") if parts else None
