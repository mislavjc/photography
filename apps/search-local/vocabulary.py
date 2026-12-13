from functools import cache

from tokenizers import Tokenizer


@cache
def tokenizer(folder):
    vocab = Tokenizer.from_file(str(folder / "tokenizer.json"))
    vocab.enable_truncation(max_length=64)
    vocab.enable_padding(length=64, pad_id=0, pad_token="<pad>")
    return vocab


def encode(folder, query):
    return tokenizer(folder).encode(query.lower()).ids
