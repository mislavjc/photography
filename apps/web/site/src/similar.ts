import type { Photo } from './archive';

export type Table = {
  archive: string;
  model: string;
  ids: string[];
  similar: number[][];
};

export function isTable(value: unknown): value is Table {
  const table = value as Table;
  return (
    !!table &&
    typeof table.archive === 'string' &&
    typeof table.model === 'string' &&
    Array.isArray(table.ids) &&
    Array.isArray(table.similar) &&
    table.ids.length === table.similar.length &&
    table.ids.every((id) => typeof id === 'string') &&
    table.similar.every(
      (row) =>
        Array.isArray(row) &&
        row.every(
          (index) =>
            Number.isInteger(index) && index >= 0 && index < table.ids.length,
        ),
    )
  );
}

export function neighbourTable(table: Table, photos: readonly Photo[]) {
  const byId = new Map(photos.map((photo) => [photo.id, photo]));
  const rows = new Map(table.ids.map((id, index) => [id, index]));
  return (photo: Photo) => {
    const row = rows.get(photo.id);
    if (row === undefined) return;
    const matches: Photo[] = [];
    for (const index of table.similar[row]!) {
      const match = byId.get(table.ids[index]!);
      if (match && match !== photo) matches.push(match);
    }
    return matches.length ? matches : undefined;
  };
}

const lowPriority: RequestInit & { priority?: 'low' } = { priority: 'low' };

export function similarity(photos: readonly Photo[], url: string) {
  let pending:
    | Promise<((photo: Photo) => Photo[] | undefined) | undefined>
    | undefined;
  let lookup: ((photo: Photo) => Photo[] | undefined) | undefined;
  function load() {
    pending ??= fetch(url, lowPriority)
      .then((response) => {
        if (!response.ok) throw new Error(`Similar: ${response.status}`);
        return response.json();
      })
      .then((table: unknown) => {
        if (!isTable(table)) throw new Error('Invalid similar table');
        lookup = neighbourTable(table, photos);
        return lookup;
      })
      .catch(() => {
        pending = undefined;
        return undefined;
      });
    return pending;
  }
  return {
    load,
    find(photo: Photo) {
      return lookup?.(photo);
    },
  };
}
