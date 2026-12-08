"""
Stand-in for the bits of `xformers.ops` that TRELLIS's sparse attention uses
(memory_efficient_attention and fmha.BlockDiagonalMask), on PyTorch's
scaled_dot_product_attention. Used when xformers has no kernels for the GPU (e.g. Blackwell,
compute capability 12.x, with the published wheels): see trellis_engine.py.

Layout as in xformers: [B, N, H, C]. A BlockDiagonalMask means B == 1 and the tokens are
independent sequences laid end to end; sequences of the same length are batched together.
"""
import torch
import torch.nn.functional as F


class BlockDiagonalMask:
    def __init__(self, q_seqlen, kv_seqlen):
        self.q_seqlen = [int(n) for n in q_seqlen]
        self.kv_seqlen = [int(n) for n in kv_seqlen]

    @classmethod
    def from_seqlens(cls, q_seqlen, kv_seqlen=None):
        return cls(q_seqlen, q_seqlen if kv_seqlen is None else kv_seqlen)


class fmha:  # noqa: N801 - mirrors xformers.ops.fmha
    BlockDiagonalMask = BlockDiagonalMask


def _sdpa(q, k, v):
    # [B, N, H, C] -> [B, H, N, C] and back.
    return F.scaled_dot_product_attention(q.transpose(1, 2), k.transpose(1, 2), v.transpose(1, 2)).transpose(1, 2)


def memory_efficient_attention(query, key, value, attn_bias=None, p=0.0, scale=None):
    if attn_bias is None:
        return _sdpa(query, key, value)
    if not isinstance(attn_bias, BlockDiagonalMask):
        raise NotImplementedError(f"formax_xops: unsupported attn_bias {type(attn_bias).__name__}")
    q, k, v = query[0], key[0], value[0]  # [M, H, C]
    q_starts, kv_starts, qs, ks = [], [], 0, 0
    for lq, lk in zip(attn_bias.q_seqlen, attn_bias.kv_seqlen):
        q_starts.append(qs)
        kv_starts.append(ks)
        qs += lq
        ks += lk
    out = q.new_empty(q.shape[0], q.shape[1], v.shape[2])
    # Group sequences by (q length, kv length): one batched call per group.
    groups = {}
    for i, key_len in enumerate(zip(attn_bias.q_seqlen, attn_bias.kv_seqlen)):
        groups.setdefault(key_len, []).append(i)
    for (lq, lk), idx in groups.items():
        if lq == 0:
            continue
        qi = torch.stack([q[q_starts[i]:q_starts[i] + lq] for i in idx])
        ki = torch.stack([k[kv_starts[i]:kv_starts[i] + lk] for i in idx])
        vi = torch.stack([v[kv_starts[i]:kv_starts[i] + lk] for i in idx])
        o = _sdpa(qi, ki, vi)
        for j, i in enumerate(idx):
            out[q_starts[i]:q_starts[i] + lq] = o[j]
    return out.unsqueeze(0)
