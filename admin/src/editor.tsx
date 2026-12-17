import { useState, type FormEvent } from "react";
import { ArrowDown, ArrowUp, History, ImagePlus, Plus, Save, Trash2, X } from "lucide-react";
import { sectionNames, type Fields } from "../../shared/content";
import { change, errorText, formatDate, thumb } from "./api";
import { useApi } from "./queries";
import { Media } from "./media";

type Entry = {
  id: string;
  section: keyof typeof sectionNames;
  group_key: string;
  title: string;
  fields: Fields;
  media_id: string | null;
  alt: string;
  position: number;
  version: number;
};
const groupTitles: Record<string, string> = {
  copy: "Văn bản và nhãn",
  featured: "Ảnh nổi bật",
  seo: "Tìm kiếm và chia sẻ",
  business: "Thông tin công ty",
  projects: "Danh sách công trình",
  photos: "Danh sách ảnh",
  items: "Đánh giá",
  reasons: "Lý do",
  stats: "Số liệu",
  benefits: "Lợi ích",
  services: "Danh sách dịch vụ",
  panels: "Tấm pin",
  inverters: "Biến tần",
  pylontechModels: "Pin Pylontech",
  pylonCompare: "So sánh lưu trữ",
  acdc: "Tủ điện",
  ground: "Tiếp địa",
  cables: "Dây cáp",
  cableBrands: "Hãng dây cáp",
  racking: "Khung và giá đỡ",
  accessories: "Phụ kiện",
  smart: "Giám sát thông minh",
  solutions: "Giải pháp đề xuất",
  links: "Menu điều hướng",
};
const labels: Record<string, string> = {
  name: "Tên",
  title: "Tiêu đề",
  desc: "Mô tả",
  role: "Vai trò",
  text: "Nội dung",
  power: "Công suất",
  location: "Địa điểm",
  output: "Sản lượng",
  saving: "Tiết kiệm",
  tag: "Nhãn",
  brand: "Thương hiệu",
  origin: "Xuất xứ",
  pros: "Ưu điểm",
  cons: "Điểm lưu ý",
  rating: "Đánh giá",
  warranty: "Bảo hành",
  warrantyP: "Bảo hành sản phẩm",
  warrantyE: "Bảo hành hiệu suất",
  cap: "Dung lượng",
  volt: "Điện áp",
  cycle: "Chu kỳ",
  use: "Trường hợp sử dụng",
  value: "Nội dung",
  phonePrimary: "Hotline 1 · số gọi",
  phonePrimaryLabel: "Hotline 1 · hiển thị",
  phoneSecondary: "Hotline 2 · số gọi",
  phoneSecondaryLabel: "Hotline 2 · hiển thị",
  address: "Địa chỉ showroom",
  streetAddress: "Đường và phường",
  email: "Email",
  hours: "Giờ làm việc",
  facebook: "Trang Facebook",
  description: "Mô tả tìm kiếm",
  keywords: "Từ khóa",
  og_title: "Tiêu đề khi chia sẻ",
  og_description: "Mô tả khi chia sẻ",
  href: "Đường dẫn",
};
const entryTitle = (entry: Entry) =>
  String(
    entry.fields.title ||
      entry.fields.name ||
      entry.fields.brand ||
      entry.fields.k ||
      entry.fields.label ||
      entry.fields.value ||
      entry.title,
  );
const isGroup = (group: string) =>
  !["copy", "featured", "seo", "business", "links"].includes(group);

export function Editor({
  section,
  canPublish,
}: {
  section: keyof typeof sectionNames;
  canPublish: boolean;
}) {
  const [revision, setRevision] = useState(0);
  const [group, setGroup] = useState(section === "Hero" ? "featured" : "");
  const [id, select] = useState("");
  const [message, setMessage] = useState("");
  const [working, setWorking] = useState(false);
  const query = useApi<{ entries: Entry[] }>(`/content?section=${section}`, revision);
  const groups = [...new Set(query.data?.entries.map((entry) => entry.group_key))];
  const activeGroup = groups.includes(group) ? group : groups[0];
  const entries = query.data?.entries.filter((entry) => entry.group_key === activeGroup) ?? [];
  const entry = entries.find((option) => option.id === id) ?? entries[0];

  async function mutate(path: string, body?: unknown) {
    if (working) return;
    setWorking(true);
    setMessage("");
    try {
      const result = await change<{ entry?: Entry }>(path, body);
      if (result.entry) select(result.entry.id);
      setRevision((value) => value + 1);
    } catch (error) {
      setMessage(errorText(error));
    } finally {
      setWorking(false);
    }
  }

  if (query.error)
    return (
      <p role="alert" className="error">
        {query.error}
      </p>
    );
  if (!query.data) return <p className="empty">Đang tải nội dung…</p>;
  return (
    <>
      {groups.length > 1 && (
        <div className="tabs" aria-label="Nhóm nội dung">
          {groups.map((option) => (
            <button
              className={activeGroup === option ? "active" : ""}
              key={option}
              onClick={() => setGroup(option)}
            >
              {groupTitles[option] || option}
            </button>
          ))}
        </div>
      )}
      {message && (
        <p className="error" role="alert">
          {message}
        </p>
      )}
      {entry ? (
        <div className="editor-grid">
          <section className="panel record-list">
            <div className="toolbar">
              <h3>{groupTitles[activeGroup] || "Nội dung"}</h3>
              {isGroup(activeGroup) && (
                <button
                  className="icon-button"
                  onClick={() => void mutate("/content", { template: entry.id })}
                  disabled={working}
                  title="Thêm mục"
                  aria-label="Thêm mục"
                >
                  <Plus size={18} />
                </button>
              )}
            </div>
            {entries.map((item) => (
              <button
                type="button"
                className={`record${entry.id === item.id ? " selected" : ""}`}
                key={item.id}
                onClick={() => select(item.id)}
              >
                {item.media_id && <img src={thumb(item.media_id)} alt="" loading="lazy" />}
                <span>{entryTitle(item)}</span>
              </button>
            ))}
          </section>
          <EntryForm
            key={entry.id}
            entry={entry}
            canPublish={canPublish}
            busy={working}
            move={(direction, version) =>
              mutate(`/content/${entry.id}/move`, { direction, version })
            }
            trash={() =>
              window.confirm("Đưa nội dung này vào thùng rác?") &&
              void mutate(`/content/${entry.id}/trash`)
            }
          />
        </div>
      ) : (
        <p className="empty">Nhóm này chưa có nội dung.</p>
      )}
    </>
  );
}

function EntryForm({
  entry,
  canPublish,
  busy,
  move,
  trash,
}: {
  entry: Entry;
  canPublish: boolean;
  busy: boolean;
  move: (direction: string, version: number) => void;
  trash: () => void;
}) {
  const [draft, setDraft] = useState(entry);
  const [saved, setSaved] = useState(entry);
  const [library, setLibrary] = useState(false);
  const [history, setHistory] = useState(false);
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);
  const imageSlot =
    entry.media_id ||
    ["featured", "projects", "photos", "panels", "inverters", "pylontechModels"].includes(
      entry.group_key,
    );
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);

  async function save(event: FormEvent) {
    event.preventDefault();
    setWorking(true);
    setMessage(null);
    try {
      const result = await change<{ entry: Entry }>(
        `/content/${draft.id}`,
        { fields: draft.fields, media_id: draft.media_id, alt: draft.alt, version: draft.version },
        "PATCH",
      );
      setDraft(result.entry);
      setSaved(result.entry);
      setMessage({ ok: true, text: "Đã lưu bản nháp." });
    } catch (error) {
      setMessage({ ok: false, text: errorText(error) });
    } finally {
      setWorking(false);
    }
  }

  return (
    <>
      <form className="panel editor-form" onSubmit={save}>
        <div className="toolbar wrap">
          <h3>{entryTitle(draft)}</h3>
          <div className="actions">
            <button
              type="button"
              className="icon-button"
              aria-label="Lịch sử chỉnh sửa"
              title="Lịch sử chỉnh sửa"
              onClick={() => setHistory(true)}
            >
              <History size={17} />
            </button>
            {isGroup(entry.group_key) && (
              <>
                <button
                  type="button"
                  className="icon-button"
                  aria-label="Chuyển lên"
                  disabled={busy || dirty}
                  onClick={() => move("up", draft.version)}
                >
                  <ArrowUp size={17} />
                </button>
                <button
                  type="button"
                  className="icon-button"
                  aria-label="Chuyển xuống"
                  disabled={busy || dirty}
                  onClick={() => move("down", draft.version)}
                >
                  <ArrowDown size={17} />
                </button>
                {canPublish && (
                  <button
                    type="button"
                    className="icon-button danger"
                    aria-label="Đưa vào thùng rác"
                    onClick={trash}
                  >
                    <Trash2 size={17} />
                  </button>
                )}
              </>
            )}
          </div>
        </div>
        {imageSlot && (
          <div className="image-field">
            {draft.media_id ? (
              <img src={thumb(draft.media_id, "card")} alt="" />
            ) : (
              <div className="image-empty">
                <ImagePlus size={27} />
              </div>
            )}
            <div>
              <div className="actions">
                <button type="button" className="button subtle" onClick={() => setLibrary(true)}>
                  <ImagePlus size={16} />
                  {draft.media_id ? "Thay ảnh" : "Chọn ảnh"}
                </button>
                {draft.media_id && (
                  <button
                    type="button"
                    className="button quiet"
                    onClick={() => setDraft({ ...draft, media_id: null })}
                  >
                    Gỡ ảnh
                  </button>
                )}
              </div>
              <label className="field">
                Văn bản thay thế
                <input
                  value={draft.alt}
                  maxLength={220}
                  onChange={(event) => setDraft({ ...draft, alt: event.target.value })}
                />
              </label>
            </div>
          </div>
        )}
        <div className="form-grid">
          {Object.entries(draft.fields).map(([key, value], index) => {
            const label =
              labels[key] || (draft.group_key === "copy" ? `Nội dung ${index + 1}` : key);
            const valueText = Array.isArray(value) ? value.join("\n") : String(value);
            const update = (input: string) => {
              const next = Array.isArray(value)
                ? input.split("\n")
                : typeof value === "number"
                  ? Number(input)
                  : input;
              setDraft({ ...draft, fields: { ...draft.fields, [key]: next } });
            };
            return (
              <label
                className={`field${valueText.length > 100 || Array.isArray(value) ? " wide" : ""}`}
                key={key}
              >
                {label}
                {valueText.length > 100 || Array.isArray(value) ? (
                  <textarea
                    value={valueText}
                    maxLength={4000}
                    rows={3}
                    onChange={(event) => update(event.target.value)}
                  />
                ) : (
                  <input
                    value={valueText}
                    type={typeof value === "number" ? "number" : "text"}
                    readOnly={key === "href"}
                    maxLength={4000}
                    onChange={(event) => update(event.target.value)}
                  />
                )}
              </label>
            );
          })}
        </div>
        {message && (
          <p role={message.ok ? "status" : "alert"} className={message.ok ? "success" : "error"}>
            {message.text}
          </p>
        )}
        <div className="form-footer">
          <button className="button primary" type="submit" disabled={working || !dirty}>
            <Save size={17} /> Lưu bản nháp
          </button>
        </div>
      </form>
      {library && (
        <div className="overlay">
          <div
            className="dialog wide-dialog"
            role="dialog"
            aria-modal="true"
            aria-label="Thư viện ảnh"
          >
            <Media
              close={() => setLibrary(false)}
              onSelect={(asset) => {
                setDraft({ ...draft, media_id: asset.id, alt: draft.alt || asset.name });
                setLibrary(false);
              }}
            />
          </div>
        </div>
      )}
      {history && (
        <HistoryDialog
          entry={entry}
          canRestore={canPublish}
          close={() => setHistory(false)}
          onRestore={async (id) => {
            try {
              await change(`/content/${entry.id}/revisions/${id}/restore`);
              setHistory(false);
              window.location.reload();
            } catch (error) {
              setMessage({ ok: false, text: errorText(error) });
              setHistory(false);
            }
          }}
        />
      )}
    </>
  );
}

function HistoryDialog({
  entry,
  canRestore,
  close,
  onRestore,
}: {
  entry: Entry;
  canRestore: boolean;
  close: () => void;
  onRestore: (id: number) => void;
}) {
  const query = useApi<{ entries: { id: number; created_at: string; actor: string }[] }>(
    `/content/${entry.id}/revisions`,
  );
  return (
    <div className="overlay">
      <section className="dialog" role="dialog" aria-modal="true" aria-label="Lịch sử chỉnh sửa">
        <div className="toolbar">
          <h3>Lịch sử chỉnh sửa</h3>
          <button type="button" className="icon-button" aria-label="Đóng" onClick={close}>
            <X size={18} />
          </button>
        </div>
        {query.error && <p className="error">{query.error}</p>}
        {query.data?.entries.length === 0 && <p className="empty">Chưa có bản sửa nào.</p>}
        {query.data?.entries.map((item) => (
          <div className="list-row" key={item.id}>
            <span>
              {formatDate(item.created_at)} · {item.actor || "Hệ thống"}
            </span>
            {canRestore && (
              <button type="button" className="button subtle" onClick={() => onRestore(item.id)}>
                Khôi phục
              </button>
            )}
          </div>
        ))}
      </section>
    </div>
  );
}
