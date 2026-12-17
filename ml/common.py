"""Shared definitions for the NetFlow v2 standard feature set (Sarhan, Layeghy and Portmann, 2022)."""

from __future__ import annotations

import numpy as np
import pandas as pd

# The 43 NetFlow v2 features, in the order the UQ datasets publish them.
FEATURES = [
    "IPV4_SRC_ADDR", "L4_SRC_PORT", "IPV4_DST_ADDR", "L4_DST_PORT", "PROTOCOL", "L7_PROTO",
    "IN_BYTES", "IN_PKTS", "OUT_BYTES", "OUT_PKTS", "TCP_FLAGS", "CLIENT_TCP_FLAGS",
    "SERVER_TCP_FLAGS", "FLOW_DURATION_MILLISECONDS", "DURATION_IN", "DURATION_OUT", "MIN_TTL",
    "MAX_TTL", "LONGEST_FLOW_PKT", "SHORTEST_FLOW_PKT", "MIN_IP_PKT_LEN", "MAX_IP_PKT_LEN",
    "SRC_TO_DST_SECOND_BYTES", "DST_TO_SRC_SECOND_BYTES", "RETRANSMITTED_IN_BYTES",
    "RETRANSMITTED_IN_PKTS", "RETRANSMITTED_OUT_BYTES", "RETRANSMITTED_OUT_PKTS",
    "SRC_TO_DST_AVG_THROUGHPUT", "DST_TO_SRC_AVG_THROUGHPUT", "NUM_PKTS_UP_TO_128_BYTES",
    "NUM_PKTS_128_TO_256_BYTES", "NUM_PKTS_256_TO_512_BYTES", "NUM_PKTS_512_TO_1024_BYTES",
    "NUM_PKTS_1024_TO_1514_BYTES", "TCP_WIN_MAX_IN", "TCP_WIN_MAX_OUT", "ICMP_TYPE",
    "ICMP_IPV4_TYPE", "DNS_QUERY_ID", "DNS_QUERY_TYPE", "DNS_TTL_ANSWER", "FTP_COMMAND_RET_CODE",
]

# Who talked to whom. These describe the lab network, not the attack.
IDENTIFIERS = ["IPV4_SRC_ADDR", "L4_SRC_PORT", "IPV4_DST_ADDR", "L4_DST_PORT"]

# Everything that describes how the flow behaved.
BEHAVIOUR = [f for f in FEATURES if f not in IDENTIFIERS]

FEATURE_SETS = {"all": FEATURES, "behaviour": BEHAVIOUR}

LABEL = "Label"
ATTACK = "Attack"
COLUMNS = FEATURES + [LABEL, ATTACK]


def ipv4_to_int(values: pd.Series) -> pd.Series:
    """Turn dotted IPv4 strings into integers. Anything that is not IPv4 becomes 0."""
    parts = values.astype("string").str.split(".", expand=True)
    if parts.shape[1] != 4:
        return pd.Series(np.zeros(len(values), dtype=np.float64), index=values.index)
    octets = parts.apply(pd.to_numeric, errors="coerce")
    valid = octets.notna().all(axis=1) & ((octets >= 0) & (octets <= 255)).all(axis=1)
    out = (octets[0] * 16777216 + octets[1] * 65536 + octets[2] * 256 + octets[3]).astype("float64")
    return out.where(valid, 0.0).fillna(0.0)


def normalise(frame: pd.DataFrame) -> pd.DataFrame:
    """Return a frame with every feature numeric (float64), Label as 0/1 and Attack as a clean string."""
    missing = [c for c in COLUMNS if c not in frame.columns]
    if missing:
        raise ValueError(f"dataset is missing columns: {', '.join(missing)}")
    out = pd.DataFrame(index=frame.index)
    for col in FEATURES:
        if col in ("IPV4_SRC_ADDR", "IPV4_DST_ADDR") and not pd.api.types.is_numeric_dtype(frame[col]):
            out[col] = ipv4_to_int(frame[col])
        else:
            out[col] = pd.to_numeric(frame[col], errors="coerce").astype("float64")
    out[FEATURES] = out[FEATURES].replace([np.inf, -np.inf], np.nan).fillna(0.0)
    out[LABEL] = (pd.to_numeric(frame[LABEL], errors="coerce").fillna(0) > 0).astype("int8")
    out[ATTACK] = frame[ATTACK].astype("string").str.strip().fillna("Unknown")
    return out
