import { useState, type DragEvent } from "react";
import { ImagePlus, UploadCloud, Trash2, X, Eye, ChevronLeft, ChevronRight } from "lucide-react";
import { mediaSizes, type MediaSize } from "../../shared/content";
import { api, change, errorText, formatBytes, thumb } from "./api";
import { useApi } from "./queries";

export type Asset = { id: string; name: string; bytes: number; placements: number };
type MediaListing = {
  assets: Asset[];
  hasMore: boolean;
  usage: { bytes: number; count: number; pending_bytes: number };
  limit: number;
  quota: {
    uploadAttemptsToday: number;
    dailyUploadLimit: number;
    workerFreeRequestsPerDay: number;
    kvFreeWritesPerDay: number;
  };
};

async function stripWebpMetadata(blob: Blob) {
  const input = new Uint8Array(await blob.arrayBuffer());
  const view = new DataView(input.buffer);
  if (input.length < 26 || view.getUint32(0) !== 0x52494646 || view.getUint32(8) !== 0x57454250) {
    throw new Error("Trình duyệt không tạo được ảnh WebP hợp lệ.");
  }
  // Chromium embeds an sRGB profile even for a canvas that has already converted the pixels to sRGB.
  const output = new Uint8Array(input.length);
  output.set(input.subarray(0, 12));
  let size = 12;
  for (let offset = 12; offset < input.length; ) {
    if (input.length - offset < 8) throw new Error("Dữ liệu WebP bị thiếu.");
    const type = view.getUint32(offset);
    const length = view.getUint32(offset + 4, true);
    const end = offset + 8 + length + (length % 2);
    if (end > input.length) throw new Error("Dữ liệu WebP bị thiếu.");
    if (![0x49434350, 0x45584946, 0x584d5020].includes(type)) {
      output.set(input.subarray(offset, end), size);
      if (type === 0x56503858 && length === 10) output[size + 8] &= ~0x2c;
      size += end - offset;
    }
    offset = end;
  }
  new DataView(output.buffer).setUint32(4, size - 8, true);
  return new Blob([output.subarray(0, size)], { type: "image/webp" });
}

async function optimize(file: File) {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 10_000_000) {
    throw new Error("Chọn ảnh JPEG, PNG hoặc WebP tối đa 10 MB.");
  }
  const bitmap = await createImageBitmap(file);
  try {
    if (bitmap.width * bitmap.height > 30_000_000)
      throw new Error("Ảnh vượt giới hạn 30 megapixel.");
    const form = new FormData();
    form.append("name", file.name.slice(0, 150));
    for (const size of Object.keys(mediaSizes) as MediaSize[]) {
      const [maximum, bytes] = mediaSizes[size];
      const canvas = document.createElement("canvas");
      const scale = Math.min(1, maximum / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Trình duyệt chưa hỗ trợ xử lý ảnh.");
      context.imageSmoothingQuality = "high";
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      let fitted = false;
      for (const quality of [0.88, 0.75, 0.6, 0.43]) {
        const blob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob(resolve, "image/webp", quality),
        );
        if (blob?.type === "image/webp") {
          const stripped = await stripWebpMetadata(blob);
          if (stripped.size <= bytes) {
            form.append(size, stripped, `${size}.webp`);
            fitted = true;
            break;
          }
        }
      }
      if (!fitted) throw new Error("Không thể nén ảnh xuống dung lượng cho phép.");
    }
    return form;
  } finally {
    bitmap.close();
  }
}

export function Media({
  canDelete,
  onSelect,
  close,
}: {
  canDelete?: boolean;
  onSelect?: (asset: Asset) => void;
  close?: () => void;
}) {
  const [page, setPage] = useState(0);
  const [revision, reload] = useState(0);
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [status, setStatus] = useState<string[]>([]);
  const [selected, setSelected] = useState<Asset | null>(null);
  const query = useApi<MediaListing>(`/media?offset=${page * 48}`, revision);

  async function upload(files: FileList | File[]) {
    if (busy) return;
    if (files.length > 12) {
      setStatus(["Mỗi lượt chọn tối đa 12 ảnh."]);
      return;
    }
    setBusy(true);
    setStatus([]);
    for (const [index, file] of Array.from(files).entries()) {
      setStatus((current) => [
        ...current,
        `Đang tối ưu ${index + 1}/${files.length} · ${file.name}`,
      ]);
      try {
        const body = await optimize(file);
        const result = await api<{ duplicate: boolean }>("/media/uploads", {
          method: "POST",
          body,
        });
        setStatus((current) => [
          ...current.slice(0, -1),
          `${file.name} · ${result.duplicate ? "Ảnh đã có trong thư viện" : "Đã tải lên"}`,
        ]);
      } catch (error) {
        setStatus((current) => [...current.slice(0, -1), `${file.name} · ${errorText(error)}`]);
      }
    }
    setPage(0);
    reload((value) => value + 1);
    setBusy(false);
  }

  function drop(event: DragEvent) {
    event.preventDefault();
    setDragging(false);
    void upload(event.dataTransfer.files);
  }
  const listing = query.data;
  const items = listing?.assets.filter((asset) =>
    asset.name.toLocaleLowerCase("vi").includes(filter.toLocaleLowerCase("vi")),
  );
  return (
    <section className={onSelect ? "media-picker" : ""}>
      {onSelect && (
        <div className="toolbar">
          <h3>Chọn từ thư viện</h3>
          <button className="icon-button" onClick={close} aria-label="Đóng">
            <X size={19} />
          </button>
        </div>
      )}
      <label
        className={`drop-zone${dragging ? " dragging" : ""}`}
        onDrop={drop}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
      >
        <span className="drop-icon">
          <UploadCloud size={24} />
        </span>
        <span>
          <strong>{busy ? "Đang xử lý ảnh…" : "Kéo thả hoặc chọn ảnh"}</strong>
          <small>JPEG, PNG, WebP · Tối đa 10 MB mỗi file</small>
        </span>
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          disabled={busy}
          onChange={(event) => {
            if (event.target.files) void upload(event.target.files);
            event.target.value = "";
          }}
        />
        <span className="button subtle">
          <ImagePlus size={17} /> Chọn ảnh
        </span>
      </label>
      {status.length > 0 && (
        <ul className="upload-log" aria-live="polite">
          {status.map((line, index) => (
            <li key={index}>{line}</li>
          ))}
        </ul>
      )}
      <div className="toolbar media-toolbar">
        <input
          aria-label="Tìm theo tên ảnh trên trang"
          placeholder="Tìm ảnh trên trang này…"
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
        />
        {listing && (
          <span className="muted">
            {listing.usage.count} ảnh lưu trữ · {formatBytes(listing.usage.bytes)} /{" "}
            {formatBytes(listing.limit)}
          </span>
        )}
      </div>
      {listing && !onSelect && (
        <p className="muted">
          D1 ghi nhận {listing.quota.uploadAttemptsToday}/{listing.quota.dailyUploadLimit} lượt tải
          ảnh hôm nay.
          {listing.usage.pending_bytes > 0 &&
            ` Đang giữ ${formatBytes(listing.usage.pending_bytes)} cho ảnh xử lý dở.`}{" "}
          Hạn mức gói Free tham chiếu{" "}
          {listing.quota.workerFreeRequestsPerDay.toLocaleString("vi-VN")} lượt Worker và{" "}
          {listing.quota.kvFreeWritesPerDay.toLocaleString("vi-VN")} lượt ghi KV mỗi ngày. Số sử
          dụng toàn tài khoản xem trong Cloudflare.
        </p>
      )}
      {query.error && (
        <p className="error" role="alert">
          {query.error}
        </p>
      )}
      {!query.error && !listing && <p className="empty">Đang tải thư viện…</p>}
      {items?.length === 0 && <p className="empty">Không có ảnh phù hợp.</p>}
      <div className="media-grid">
        {items?.map((asset) => (
          <article className="media-card" key={asset.id}>
            <button
              className="media-image"
              onClick={() => (onSelect ? onSelect(asset) : setSelected(asset))}
              aria-label={`${onSelect ? "Chọn" : "Xem"} ${asset.name}`}
            >
              <img src={thumb(asset.id)} alt="" loading="lazy" />
            </button>
            <div className="media-caption">
              <strong title={asset.name}>{asset.name}</strong>
              <small>
                {formatBytes(asset.bytes)} · {asset.placements} vị trí
              </small>
            </div>
            {!onSelect && (
              <div className="media-actions">
                <button
                  className="icon-button"
                  aria-label="Xem ảnh"
                  onClick={() => setSelected(asset)}
                >
                  <Eye size={16} />
                </button>
                {canDelete && (
                  <button
                    className="icon-button danger"
                    aria-label={`Đưa ${asset.name} vào thùng rác`}
                    onClick={async () => {
                      if (!window.confirm(`Đưa “${asset.name}” vào thùng rác?`)) return;
                      try {
                        await change(`/media/${asset.id}/trash`);
                        reload((value) => value + 1);
                      } catch (error) {
                        setStatus([errorText(error)]);
                      }
                    }}
                  >
                    <Trash2 size={16} />
                  </button>
                )}
              </div>
            )}
          </article>
        ))}
      </div>
      {(page > 0 || listing?.hasMore) && (
        <div className="pagination">
          <button
            className="icon-button"
            aria-label="Trang trước"
            disabled={!page}
            onClick={() => setPage(page - 1)}
          >
            <ChevronLeft size={18} />
          </button>
          <span>Trang {page + 1}</span>
          <button
            className="icon-button"
            aria-label="Trang tiếp theo"
            disabled={!listing?.hasMore}
            onClick={() => setPage(page + 1)}
          >
            <ChevronRight size={18} />
          </button>
        </div>
      )}
      {selected && (
        <div className="overlay" onClick={() => setSelected(null)}>
          <div
            className="dialog image-dialog"
            role="dialog"
            aria-modal="true"
            aria-label="Xem ảnh"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="toolbar">
              <h3>{selected.name}</h3>
              <button className="icon-button" onClick={() => setSelected(null)} aria-label="Đóng">
                <X size={19} />
              </button>
            </div>
            <img src={thumb(selected.id, "full")} alt={selected.name} />
          </div>
        </div>
      )}
    </section>
  );
}
