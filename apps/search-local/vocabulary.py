import json
from functools import cache

from marisa_trie import RecordTrie
from tokenizers import Tokenizer, models

RECORD = "<IIB"
MAX_PIECE = 32


def index_vocabulary(folder):
    source = folder / "tokenizer.json"
    data = json.loads(source.read_bytes())
    model = data["model"]
    vocab = model["vocab"]
    if max(map(len, vocab)) > MAX_PIECE:
        raise ValueError("Unexpected BPE token length")

    def records():
        for word, token in vocab.items():
            if len(word) == 1:
                yield word, (token, 0, 0)
        for rank, (left, right) in enumerate(model["merges"]):
            word = left + right
            yield word, (vocab[word], rank, len(left))

    RecordTrie(RECORD, records()).save(str(folder / "merges.trie"))
    added = {t["content"] for t in data["added_tokens"]}
    model["vocab"] = {
        k: i for k, i in vocab.items() if k in added or k.startswith("<0x")
    }
    model["merges"] = []
    (folder / "indexed.json").write_text(json.dumps(data))


@cache
def tokenizer(folder):
    indexed = (folder / "indexed.json").exists()
    vocab = Tokenizer.from_file(
        str(folder / ("indexed.json" if indexed else "tokenizer.json"))
    )
    vocab.enable_truncation(max_length=64)
    vocab.enable_padding(length=64, pad_id=0, pad_token="<pad>")
    if not indexed:
        return vocab.encode
    trie = RecordTrie(RECORD).mmap(str(folder / "merges.trie"))
    base = vocab.get_vocab()

    def encode_pieces(text):
        normalized = vocab.normalizer.normalize_str(text)
        pieces = {
            word
            for i in range(len(normalized))
            for word in trie.prefixes(normalized[i : i + MAX_PIECE])
        }
        ids = base.copy()
        pairs = []
        for word in pieces:
            for token, rank, split in trie[word]:
                ids[word] = token
                if split:
                    pairs.append((rank, word[:split], word[split:]))
        merges = [(a, b) for _, a, b in sorted(pairs)]
        vocab.model = models.BPE(
            ids, merges, unk_token="<unk>", byte_fallback=True, fuse_unk=True
        )
        return vocab.encode(text)

    return encode_pieces


def encode(folder, query):
    return tokenizer(folder)(query.lower()).ids
