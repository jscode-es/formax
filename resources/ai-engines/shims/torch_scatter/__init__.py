"""
Pure-PyTorch stand-in for the parts of torch_scatter that Sonata (Point Transformer V3) uses
(ForMax Parts, ADR 0045). torch_scatter has to match the installed torch and CUDA build exactly and
has no wheels for every combination; these ops exist in torch itself. Only put on sys.path when the
real package is missing.
"""
import torch

__version__ = "0.0.0+formax-shim"

_REDUCE = {"sum": "sum", "add": "sum", "mean": "mean", "max": "max", "min": "min", "mul": "prod"}


def segment_csr(src: torch.Tensor, indptr: torch.Tensor, out=None, reduce: str = "sum") -> torch.Tensor:
    """Reduces consecutive rows of `src` between indptr[i] and indptr[i + 1] (empty segments give 0)."""
    op = _REDUCE[reduce]
    lengths = (indptr[..., 1:] - indptr[..., :-1]).to(torch.long).reshape(-1)
    kwargs = {"initial": 0} if op in ("max", "min") else {}
    result = torch.segment_reduce(src, op, lengths=lengths, axis=0, unsafe=True, **kwargs)
    if out is not None:
        out.copy_(result)
        return out
    return result


def _broadcast(index: torch.Tensor, src: torch.Tensor, dim: int) -> torch.Tensor:
    if dim < 0:
        dim = src.dim() + dim
    if index.dim() == 1:
        shape = [1] * src.dim()
        shape[dim] = -1
        index = index.view(shape)
    return index.expand_as(src)


def scatter(src: torch.Tensor, index: torch.Tensor, dim: int = -1, out=None, dim_size=None, reduce: str = "sum") -> torch.Tensor:
    op = {"sum": "sum", "add": "sum", "mean": "mean", "max": "amax", "min": "amin", "mul": "prod"}[reduce]
    idx = _broadcast(index, src, dim)
    d = dim if dim >= 0 else src.dim() + dim
    size = list(src.shape)
    size[d] = int(dim_size) if dim_size is not None else (int(index.max()) + 1 if index.numel() else 0)
    base = out if out is not None else torch.zeros(size, dtype=src.dtype, device=src.device)
    return base.scatter_reduce(d, idx, src, reduce=op, include_self=out is not None)


def scatter_sum(src, index, dim=-1, out=None, dim_size=None):
    return scatter(src, index, dim, out, dim_size, "sum")


def scatter_add(src, index, dim=-1, out=None, dim_size=None):
    return scatter(src, index, dim, out, dim_size, "sum")


def scatter_mean(src, index, dim=-1, out=None, dim_size=None):
    return scatter(src, index, dim, out, dim_size, "mean")


def scatter_max(src, index, dim=-1, out=None, dim_size=None):
    """Values and the index of the source row that gave each maximum (argmax), like torch_scatter."""
    values = scatter(src, index, dim, out, dim_size, "max")
    idx = _broadcast(index, src, dim)
    d = dim if dim >= 0 else src.dim() + dim
    hit = src == values.gather(d, idx)
    positions = torch.arange(src.shape[d], device=src.device).view([-1 if i == d else 1 for i in range(src.dim())]).expand_as(src)
    big = torch.full_like(positions, src.shape[d])
    arg = torch.full(values.shape, src.shape[d], dtype=torch.long, device=src.device).scatter_reduce(d, idx, torch.where(hit, positions, big), reduce="amin", include_self=True)
    return values, arg


def scatter_min(src, index, dim=-1, out=None, dim_size=None):
    values, arg = scatter_max(-src, index, dim, None if out is None else -out, dim_size)
    return -values, arg
